"""BookMyShow showtimes — direct "fast path" (no browser).

Calls the same v4 showtimes API the Buy Tickets page uses, but through
curl_cffi with a Safari TLS fingerprint: Cloudflare scores the TLS/HTTP-2
handshake, not just headers, so plain urllib/requests get challenged while
this client passes. Requests carry the x-* region/app headers the endpoint
expects.

Request budget: the API is rate-limited by IP (observed: a burst of ~20
requests, then HTTP 429). This module therefore fetches the base event plus
only the format variants whose label matches a target theater's format hint
(e.g. IMAX Priya → IMAX, NSP Elegante (PXL) → PXL), paces requests, and backs
off once on 429. main.py runs every due check in one date-sorted pass and
persists a resume cursor so a throttle doesn't restart the list from the top.

Note: the SSR buy-tickets HTML also embeds a showtimes payload, but its venue
list is partial (server-side prerender truncates it; the page fetches the
rest client-side), so it is not used for detection — a partial list could
hide an opening.

Caveats:
- Cloudflare's rule set may tighten at any time. A 403/429 raises
  CloudflareBlocked so the caller stops the run instead of hammering every
  remaining check. Other failures raise FastPathError and fall back to the
  headed-browser path in bms.py. Neither path lies about data.
- Region resolution uses BookMyShow's public regions.json. If the city isn't
  canonical there, the fast path refuses — a guessed region code could
  silently query the wrong city.
- Name-based movie resolution needs the explore HTML pages → browser.
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass

try:
    from curl_cffi import requests as curl_requests
except ImportError:  # pragma: no cover - requirements.txt installs it
    curl_requests = None

from bms_common import (
    DEFAULT_EVENT_RE,
    PLAY_HOME,
    CloudflareBlocked,
    Resolution,
    UA_CHROME,
    build_buy_url,
    compose_result,
    format_variants_from_body,
    kebab,
    resolve_from_url,
)

API_URL = (
    "https://in.bookmyshow.com/api/movies-data/v4/showtimes-by-event/primary-dynamic"
)
REGIONS_URL = "https://in.bmscdn.com/discovery-catalog/response-cache/regions.json"

# Movie pages list the portrait poster before the wider listing image. The
# xlarge thumbnail is the largest portrait variant (278x417); the website
# poster is smaller but exists on some older pages.
POSTER_PATHS = ("mobile/thumbnail/xlarge", "website/poster/large")

HINTS = '"Chromium";v="145", "Not:A-Brand";v="99"'

_UA_TRIPLE = (
    # (User-Agent, sec-ch-ua brand list, sec-ch-ua-platform)
    (UA_CHROME, HINTS, '"macOS"'),
    (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
        HINTS,
        '"Windows"',
    ),
)


class FastPathError(Exception):
    """Fast path can't do its job; caller should use the headed-browser path."""


# ---------------------------------------------------------------------------
# HTTP transport
# ---------------------------------------------------------------------------
# Cloudflare scores TLS + HTTP/2 fingerprints, not just headers: plain
# urllib/requests get challenged even with a perfect browser header set.
# curl_cffi impersonates a real browser's TLS stack (Safari profiles score
# best against BookMyShow). Requests are paced and a 429 gets one backoff;
# a second 429 means the IP is being rate-limited and the whole run should
# stop instead of hammering the API.
IMPERSONATE = os.getenv("BMS_TLS_IMPERSONATE", "safari").strip() or "safari"
REQUEST_DELAY = float(os.getenv("BMS_REQUEST_DELAY", "4.0") or 4.0)
RATE_LIMIT_BACKOFF = float(os.getenv("BMS_429_BACKOFF", "30") or 30)

_last_request_at = 0.0


def _throttle() -> None:
    """Keep at least REQUEST_DELAY seconds between BookMyShow requests."""
    if REQUEST_DELAY <= 0:
        return
    wait = REQUEST_DELAY - (time.monotonic() - _last_request_at)
    if wait > 0:
        time.sleep(wait)


def _get(url: str, *, headers: dict | None = None, timeout: float = 25.0):
    """GET with a browser TLS fingerprint, pacing, and 429 backoff.

    Raises CloudflareBlocked on 403/429 (after one 30s backoff for 429) so the
    caller can end the run instead of trying the next check against a wall.
    """
    if curl_requests is None:
        raise FastPathError("curl_cffi is not installed (pip install -r requirements.txt)")

    def _once():
        global _last_request_at
        _throttle()
        try:
            r = curl_requests.get(
                url, headers=headers, impersonate=IMPERSONATE,
                timeout=timeout, allow_redirects=True,
            )
        except Exception as exc:  # noqa: BLE001 - transport-level failure
            raise FastPathError(f"network error: {type(exc).__name__}: {exc}") from exc
        finally:
            _last_request_at = time.monotonic()
        return r

    resp = _once()
    if resp.status_code == 429:
        time.sleep(RATE_LIMIT_BACKOFF)
        resp = _once()
    if resp.status_code in (403, 429):
        raise CloudflareBlocked(
            f"Cloudflare blocked BookMyShow (HTTP {resp.status_code})"
        )
    return resp


def fetch_poster(movie_url: str, *, timeout: float = 25.0) -> str | None:
    """Return the movie's portrait poster URL from its BookMyShow page.

    "" means the page loaded but has no matching poster; None means the page
    could not be read (transport/HTTP trouble) and the caller should retry on
    the next run. CloudflareBlocked propagates so a blocked runner stops like
    any other request. The page is fetched with the same pacing as the API.
    """
    match = DEFAULT_EVENT_RE.search(movie_url)
    if not match:
        return ""
    et = match.group(1).lower()
    try:
        resp = _get(movie_url, timeout=timeout)
    except FastPathError:
        return None
    if resp.status_code == 404:
        return ""
    if resp.status_code != 200:
        return None
    text = resp.text or ""
    for path in POSTER_PATHS:
        pattern = re.compile(
            rf"https://assets-in\.bmscdn\.com/iedb/movies/images/{path}/[^\"'\s]+?\.jpg"
        )
        for url in pattern.findall(text):
            if f"-{et}-" in url.lower():
                return url
    return ""


def _variant_selected(label: str, hints: list[str] | None) -> bool:
    """True when a variant label matches one of the wanted format tokens.

    hints is None for legacy callers (fetch every variant); an empty list
    means the caller has no format-specific venues and only needs the base.
    """
    if hints is None:
        return True
    text = str(label or "").strip()
    if not text:
        return True  # unlabelled variant: fetch it rather than risk a miss
    norm = re.sub(r"[^a-z0-9]", "", text.lower())
    return any(h and h in norm for h in hints)


@dataclass
class RegionInfo:
    code: str
    slug: str
    lat: str
    lon: str
    geohash: str
    trusted: bool       # True = came from BookMyShow's own regions.json


def _guess_region(city: str) -> RegionInfo:
    return RegionInfo(code=(city.upper()[:6] or "UNKNOWN"), slug=city, lat="", lon="", geohash="", trusted=False)


_SKIPPED_THIS_PROCESS = False


def _fastpath_disabled() -> bool:
    if _SKIPPED_THIS_PROCESS:
        return True
    return os.getenv("BMS_FASTPATH", "").strip().lower() in ("false", "0", "no", "off")


def _skip_rest_of_process() -> None:
    global _SKIPPED_THIS_PROCESS
    _SKIPPED_THIS_PROCESS = True


# ---------------------------------------------------------------------------
# region resolution
# ---------------------------------------------------------------------------

def load_region(city: str, *, timeout: float = 15.0) -> RegionInfo:
    """slug -> RegionCode/lat/long/geohash from BMS's public regions.json."""
    req = urllib.request.Request(
        REGIONS_URL,
        headers={"User-Agent": UA_CHROME, "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8-sig", "replace")  # bmscdn sends a BOM
        data = json.loads(raw)
    except Exception:
        return _guess_region(city)
    for tc in (data.get("BookMyShow", {}) or {}).get("TopCities", []) or []:
        slugs = {(tc.get("RegionSlug") or "").lower()}
        for a in tc.get("Alias") or []:
            slugs.add(str(a).split(":")[0].strip().lower())
        if city in slugs:
            return RegionInfo(
                code=tc.get("RegionCode") or city.upper()[:6],
                slug=tc.get("RegionSlug") or city,
                lat=str(tc.get("Lat") or ""),
                lon=str(tc.get("Long") or ""),
                geohash=str(tc.get("GeoHash") or ""),
                trusted=True,
            )
    return _guess_region(city)


# ---------------------------------------------------------------------------
# API call
# ---------------------------------------------------------------------------

def _headers(ri: RegionInfo, ua_pair) -> dict:
    ua, brands, platform = ua_pair
    return {
        "User-Agent": ua,
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": f"{PLAY_HOME}/movies/{ri.slug}/buytickets/",
        "sec-ch-ua": brands,
        "sec-ch-ua-mobile": "?0",
        "sec-ch-ua-platform": platform,
        "x-app-code": "WEB",
        "x-region-code": ri.code,
        "x-region-slug": ri.slug,
        "x-geohash": ri.geohash,
        "x-latitude": ri.lat or "0",
        "x-longitude": ri.lon or "0",
        "x-location-selection": "manual",
        "x-lsid": "",
    }


def fetch_primary_dynamic(
    et: str, datecode: str, ri: RegionInfo, *, timeout: float = 20.0, fetcher=None
) -> dict:
    """GET the primary-dynamic showtimes payload. Raises FastPathError on trouble.

    fetcher: optional callable(url, headers) -> (status, text) used instead of
    curl_cffi, e.g. a fetch() run inside a real browser page that has already
    passed Cloudflare (the browser supplies UA / client hints / cookies).
    """
    params = {
        "eventCode": et,
        "dateCode": datecode,
        "isDesktop": "true",
        "regionCode": ri.code,
        "xLocationShared": "false",
        "memberId": "",
        "lsId": "",
        "subCode": "",
        "lat": ri.lat or "0",
        "lon": ri.lon or "0",
    }
    url = API_URL + "?" + urllib.parse.urlencode(params)
    if fetcher is not None:
        hdrs = {k: v for k, v in _headers(ri, _UA_TRIPLE[0]).items()
                if k.lower().startswith("x-") or k == "Accept"}
        try:
            status, text = fetcher(url, hdrs)
        except Exception as exc:  # noqa: BLE001
            raise FastPathError(f"in-page API call failed: {type(exc).__name__}: {exc}") from exc
        if status != 200:
            raise FastPathError(f"in-page API HTTP {status}")
        try:
            return json.loads(text)
        except json.JSONDecodeError as exc:
            raise FastPathError(f"in-page API returned non-JSON: {exc}") from exc
    # Keep the header set consistent with the Safari TLS profile: the API
    # requires its x-* region/app headers, but a Chrome UA + sec-ch-ua pair on
    # a Safari handshake is exactly the inconsistency Cloudflare scores.
    hdrs = {
        k: v for k, v in _headers(ri, _UA_TRIPLE[0]).items()
        if k.lower().startswith("x-") or k == "Accept"
    }
    resp = _get(url, headers=hdrs, timeout=timeout)
    if resp.status_code != 200:
        detail = (resp.text or "")[:120].replace("\n", " ")
        raise FastPathError(f"API HTTP {resp.status_code} {detail}")
    try:
        return json.loads(resp.text)
    except json.JSONDecodeError as exc:
        raise FastPathError(f"API returned non-JSON body ({len(resp.text)} bytes): {exc}") from exc


# ---------------------------------------------------------------------------
# response parsing (v4 shape; tolerates showtimesSections/SSR shapes too)
# ---------------------------------------------------------------------------

def _row_from_card(card: dict) -> dict | None:
    ad = card.get("additionalData") or {}
    name = ad.get("venueName") or ad.get("regionalName") or ""
    if not name:
        return None
    chips = list(card.get("showtimes") or [])
    if not chips:
        for sec in (card.get("showtimesSections") or []):
            chips.extend(sec.get("showtimes") or [])
    per_date: dict = {}
    attrs_by_date: dict = {}
    for chip in chips:
        sa = chip.get("additionalData") or {}
        dc = str(sa.get("showDateCode") or sa.get("dateCode") or "")
        per_date[dc] = per_date.get(dc, 0) + 1
        # screen labels (e.g. "LUXE", "PXL") — used for format-only filters
        fmt = ((chip.get("cta") or {}).get("analytics") or {}).get("format")
        for a in (chip.get("screenAttr"), fmt):
            a = str(a or "").strip()
            if a and a not in attrs_by_date.setdefault(dc, []):
                attrs_by_date[dc].append(a)
    return {
        "name": str(name)[:140],
        "code": str(ad.get("venueCode") or ""),
        "shows": len(chips),
        "perDate": per_date,
        "attrsByDate": attrs_by_date,
    }


def parse_body(body: dict) -> dict:
    """Extract rows/display name/body date/date-strip styles from the payload."""
    top = body.get("data") if isinstance(body, dict) else None
    if not isinstance(top, dict):
        raise FastPathError("unexpected API payload shape (no data block)")

    rows: list = []
    for w in (top.get("showtimeWidgets") or []):
        if w.get("type") != "groupList":
            continue
        for g in (w.get("data") or []):
            if g.get("type") not in ("venueGroup", "groupList", None):
                continue
            for card in (g.get("data") or []):
                if card.get("type") != "venue-card":
                    continue
                row = _row_from_card(card)
                if row:
                    rows.append(row)

    additional = top.get("additionalData") or {}
    title = (top.get("header") or {}).get("title") or {}
    display = str(title.get("text") or "") if isinstance(title, dict) else ""

    date_styles: dict = {}
    for w in (top.get("topStickyWidgets") or []):
        if w.get("type") != "horizontal-block-list":
            continue
        for item in (w.get("data") or []):
            if getattr(item, "get", lambda *_: None) and item.get("id"):
                date_styles[str(item["id"])] = str(item.get("styleId") or "")

    return {
        "rows": rows,
        "display_name": display,
        "body_date": str(additional.get("dateCode") or ""),
        "body_et": str(additional.get("eventCode") or ""),
        "date_styles": date_styles,
    }

MAX_VARIANTS = 8  # base plus at most this many extra format event codes


def _merged_rows(variant_rows: list[dict]) -> tuple[list, dict]:
    """Union venue rows across all format variants of the movie.

    Same venue can sell several formats (2D + IMAX): shows are summed per
    date, format labels collected. Returns (merged rows, venue->formats map).
    """
    order: list[str] = []
    merged: dict[str, dict] = {}
    for vrow, _vlabel in variant_rows:
        for v in vrow:
            key = (v.get("code") or v["name"]).strip().upper() or v["name"]
            m = merged.get(key)
            if not m:
                merged[key] = {
                    "name": v["name"],
                    "code": v.get("code", ""),
                    "shows": int(v.get("shows", 0) or 0),
                    "perDate": dict(v.get("perDate") or {}),
                    "attrsByDate": {d: list(a) for d, a in (v.get("attrsByDate") or {}).items()},
                    "formats": [_vlabel] if _vlabel else [],
                }
                order.append(key)
                continue
            m["shows"] += int(v.get("shows", 0) or 0)
            for d, attrs in (v.get("attrsByDate") or {}).items():
                cur = m["attrsByDate"].setdefault(d, [])
                cur.extend(a for a in attrs if a not in cur)
            for d, c in (v.get("perDate") or {}).items():
                m["perDate"][d] = m["perDate"].get(d, 0) + int(c)
            if _vlabel and _vlabel not in m["formats"]:
                m["formats"].append(_vlabel)
    return [merged[k] for k in order], {m["name"]: m["formats"] for m in merged.values()}


def fetch_event_and_rows(et: str, datecode: str, ri: RegionInfo, fetcher=None) -> tuple[list, dict, dict]:
    """Fetch one event code's primary-dynamic payload and row-parse it.

    Returns (venue rows, parsed summary, raw body). The parsed summary also
    carries ['format_variants'] — the (etcode, format label) pairs advertised
    by this payload's format-selector.
    """
    body = fetch_primary_dynamic(et, datecode, ri, fetcher=fetcher)
    parsed = parse_body(body)
    if parsed["body_et"] and parsed["body_et"].upper() != et:
        raise FastPathError(
            f"API returned a different event ({parsed['body_et']}) than requested ({et})"
        )
    parsed["format_variants"] = format_variants_from_body(body, et)
    return parsed["rows"], parsed, body


# ---------------------------------------------------------------------------
# top-level fast-path run
# ---------------------------------------------------------------------------

def run_monitor_fast(cfg: dict, log=print, dump_dir=None, fetcher=None) -> dict | None:
    """Answer with zero browser usage when possible.

    Returns a result dict (main.py contract) or None to signal 'use bms.py'
    (the headed-browser path). Errors surface as FastPathError.
    """
    source = "browser-api" if fetcher is not None else "api"
    if fetcher is None and _fastpath_disabled():
        raise FastPathError("fast path disabled via BMS_FASTPATH")

    movie = str(cfg["movie"]).strip()
    if re.match(r"^https?://", movie, re.I):
        resolution = resolve_from_url(movie)
    elif DEFAULT_EVENT_RE.fullmatch(movie):
        et = DEFAULT_EVENT_RE.fullmatch(movie).group(1).upper()
        resolution = Resolution(name=movie, slug="", et=et, via="et-code")
    else:
        raise FastPathError("movie name needs the headed-browser resolver (explore pages)")

    et = resolution.et
    ri = load_region(cfg["city"])
    log(f"fast path: et={et} region={ri.code} (trusted={ri.trusted})")
    if not ri.trusted:
        # A guessed region code could silently query the wrong city — both a
        # false positive (wrong-city venues) and a false negative (empty for a
        # valid-but-misguished region) are possible. The browser path resolves
        # the region from the live page instead.
        raise FastPathError(f"city '{cfg['city']}' not in regions.json — falling back")

    base_rows, parsed, base_body = fetch_event_and_rows(et, cfg["datecode"], ri, fetcher)

    if dump_dir is not None:
        try:
            dump_dir.mkdir(parents=True, exist_ok=True)
            (dump_dir / "primary_dynamic_v4.json").write_text(
                json.dumps(base_body, indent=2, default=str), encoding="utf-8"
            )
        except Exception:
            pass

    # --- expand format variants ------------------------------------------
    # BookMyShow tickets IMAX 2D / 4DX / other-language formats under their own
    # event codes; a venue selling only a variant never shows up in the base
    # venue list (e.g. PVR IMAX Priya Delhi sells Street Fighter IMAX under
    # ET00522122 while the base 2D code lists 31 other cinemas).
    all_rows: list[tuple[list, str]] = [(base_rows, "")]
    variant_fetch_errors: list[str] = []
    tried: list[str] = []
    hints = cfg.get("format_hints")
    if hints is not None:
        hints = [re.sub(r"[^a-z0-9]", "", str(h).lower()) for h in hints]
    for vcode, vlabel in parsed["format_variants"]:
        if vcode == et or vcode in tried or len(tried) >= MAX_VARIANTS:
            continue
        if not _variant_selected(vlabel, hints):
            continue
        try:
            vrows, _vparsed, _vbody = fetch_event_and_rows(vcode, cfg["datecode"], ri, fetcher)
            tried.append(vcode)
            all_rows.append((vrows, vlabel))
            log(f"fast path: variant {vcode} ({vlabel or 'other format'}): {len(vrows)} venues")
        except CloudflareBlocked:
            raise
        except Exception as exc:  # noqa: BLE001 — a variant failing must not kill the run
            variant_fetch_errors.append(f"{vcode}: {exc}")
            log(f"fast path: variant {vcode} fetch failed ({exc}) — continuing")

    rows, venue_formats = _merged_rows(all_rows)
    ets_used = [et] + list(tried)

    if not resolution.slug:
        # ET-code input: take the real movie title from the payload; slug for
        # the book link is a best-effort kebab of it.
        name = parsed["display_name"] or resolution.name
        resolution = Resolution(name=name, slug=kebab(name), et=et, via="et-code")
    elif parsed["display_name"]:
        resolution = Resolution(
            name=parsed["display_name"], slug=resolution.slug, et=et, via="movie-url"
        )

    buy_url = build_buy_url(cfg["city"], resolution.slug, et, cfg["datecode"])
    state = "on-date" if parsed["body_date"] in ("", cfg["datecode"]) else f"sole-date:{parsed['body_date']}"
    extras = {
        "query_key": f"api-v4:{','.join(ets_used)}:{cfg['datecode']}:{ri.code}",
        "region_code": ri.code,
        "region_trusted": ri.trusted,
        "date_styles": parsed["date_styles"],
        "variant_ets": list(tried),
        "venue_formats": venue_formats,
        "variant_fetch_errors": variant_fetch_errors,
    }

    if rows:
        return compose_result(
            source=source, resolution=resolution, buy_url=buy_url, rows=rows,
            target=cfg["datecode"], date_state=state, extras=extras,
        )

    log("fast path: zero venues across base + all format variants; region canonical — trustworthy")
    return compose_result(
        source=source, resolution=resolution, buy_url=buy_url, rows=[],
        target=cfg["datecode"], date_state="on-date", extras=extras,
    )
