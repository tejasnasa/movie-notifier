# movie-notifier

Get an email the moment BookMyShow opens ticket sales for a specific movie /
date / city (optionally only when a specific theater appears) — checked on a
schedule by a free GitHub Actions job, delivered by [Resend](https://resend.com).

```
┌────────────────── GitHub Actions (scheduled cron) ───────────────────┐
│  movie-notifier                                                      │
│    1. resolve movie (name / ET code / URL) → ET code + slug           │
│    2. FAST PATH: curl_cffi (Safari TLS fingerprint) calls the         │
│       showtimes API — base + only the format variants you need        │
│    3. fallback: headed browser (Xvfb) if the fast path can't answer   │
│    4. venues found? → "Tickets OPEN" email via Resend                 │
│    5. remember last state in state.json (committed back to the repo)  │
└───────────────────────────────────────────────────────────────────────┘
```

## How it works

- **The fast path (default, no browser at all):** the watcher calls the v4
  showtimes API — the same endpoint the Buy Tickets page uses — with
  [curl_cffi](https://github.com/lexiforest/curl_cffi) using a **Safari TLS
  fingerprint**. Cloudflare scores the TLS/HTTP-2 handshake, not just
  headers, so this passes where a plain `urllib`/`requests` client gets
  challenged. It still sends the API's `x-app-code` / `x-region-code` / geo
  headers; regions come from BookMyShow's public `regions.json`.
  - **Format variants are fetched selectively.** BookMyShow sells IMAX 2D /
    PXL / 4DX / ICE under their *own* event codes, and an IMAX-only cinema
    won't appear in the base code's venue list. The base payload's
    format-selector names the variants; the watcher fetches only those whose
    label matches a target theater's format hint (e.g. `IMAX Priya` → IMAX,
    `NSP Elegante (PXL)` → PXL). A check costs 1–3 requests instead of
    base + every variant.
  - **Round-robin checks, one paced pass per run.** Checks are a date-sorted
    list (near-term dates first). A run starts at its saved cursor, and when
    it reaches the end of the list it wraps back to check 1 and keeps going
    until `MAX_CHECKS_PER_RUN` (default 40) checks have run — so a run never
    ends on a short tail, and a ~33-check watchlist always uses its full
    budget (the last few checks simply repeat; alert dedupe makes that
    harmless). Requests are paced at `BMS_REQUEST_DELAY` (default 4s ≈ 15
    requests/minute), so a pass finishes in a few minutes every 15-minute run.
    If a 429 interrupts the pass, the next run resumes at the check that
    stopped rather than replaying the first ones.
  - Why not read the SSR HTML instead? Its embedded venue list is partial
    (the server prerender truncates; the page fetches the rest client-side),
    so using it could hide an opening. The API list is complete.
  - A movie *name* needs the explore pages → browser path. If the city isn't
    canonical in `regions.json`, or Cloudflare starts challenging, the run
    falls back to the headed browser. The fast path never answers with data
    it isn't sure about, so it can't produce false "open"/"not open" results.
- **The browser fallback:** the buy-tickets pages server-render a partial
  showtimes payload into `window.__INITIAL_STATE__.showtimesFunctionalApi`
  (an RTK Query cache), then fetch the rest client-side. The browser path
  calls the API in-page (where it has Cloudflare cookies) and only falls back
  to walking that state if the in-page call fails.
- BookMyShow's Cloudflare hard-blocks headless Chromium (403), so the browser
  fallback runs a **headed** (visible-looking) browser inside a virtual
  framebuffer (Xvfb) on the GitHub runner — no display required.
- Trigger semantics (you get at most 2 alert emails):
  - `status=watching` — website checked, no venues listed for your date.
  - `status=open_elsewhere` — tickets opened, but your theater filter hasn't
    matched yet → heads-up email sent **once**.
  - `status=open` — your filter matches (or no filter set) → final email.
  - Broken site / failed checks → one failure email per *new* error signature,
    never hourly spam.
  - **Consecutive Cloudflare blocks are visible.** A tail-end 429 (most
    checks done, cursor resumes the rest) does not count. The run tracks a
    streak of runs that lost more than half their checks in `state.json`;
    after `CLOUDFLARE_ALERT_AFTER` (default 3) it sends an alert email and
    exits nonzero, so a silently
    skipped monitor can't stay green forever.
- `state.json` in the repo root remembers status per monitor config
  (movie+city+date+theater hash), so alerts fire exactly-once. A no-op
  heartbeat commit happens at most once every 20h, which keeps GitHub from
  auto-disabling the scheduled workflow (60-day inactivity rule).

## Setup

### 1. Resend

1. In the [Resend dashboard](https://dashboard.resend.com): add & verify the
   domain you'll send from.
2. Create an **API key**.
3. Note a sender like `Movie Notifier <alerts@your-domain.in>`.

### 2. GitHub repo

1. Create a **public** repo (public = unlimited free Actions minutes).
2. Push all files in this folder (including `.github/workflows/notify.yml` and
   `state.json` placeholder if present).
3. GitHub will auto-enable Actions on the default branch.

### 3. Variables (and the one secret)

Repo → *Settings* → *Secrets and variables* → *Actions*:

- **Secrets tab** → *New repository secret* — only one:

| Secret           | Value                     | Required |
|------------------|---------------------------|----------|
| `RESEND_API_KEY` | Resend API key (`re_...`) | yes      |

- **Variables tab** → *New repository variable* — the sender:

| Variable       | Value                                              | Required |
|----------------|----------------------------------------------------|----------|
| `EMAIL_FROM`   | `Movie Notifier <alerts@your-domain.in>`           | yes      |

**Recipients are set in the dashboard, not on GitHub.** Add as many addresses
as you like under **Alert emails** in `web/`; they are saved in
`watchlist.json` and every alert goes to all of them.

Movies, dates, city and theaters live in **`watchlist.json`** at the repo
root. Edit it with the web dashboard (below) or by hand. When the file is
absent the bot falls back to the hard-coded `TARGETS` in `main.py`.

The workflow falls back to the old secret name for the sender
(`vars.EMAIL_FROM || secrets.EMAIL_FROM`), so an existing `EMAIL_FROM` secret
keeps working — but new setups should use a variable (it's easier to update
later). `EMAIL_TO` is ignored when the watchlist has recipients; it remains a
local `.env` fallback for runs without a `watchlist.json`.

### The watchlist dashboard (`web/`)

`web/` is a React + Vite site with an access-token login. It edits
`watchlist.json` and, on Vercel, commits the change through the GitHub API.
The watcher picks the new list up on its next hourly run.

**Deploy**

1. Create a Vercel project from this repository with **Root Directory** `web`.
2. Add these environment variables to the project:

   | Variable | Value |
   | --- | --- |
   | `SITE_TOKEN` | a long random string — the password for the page |
   | `GITHUB_TOKEN` | a fine-grained PAT with **Contents: Read and write** on this repo |
   | `GITHUB_REPO` | `tejasnasa/movie-notifier` |
   | `GITHUB_BRANCH` | `main` (optional) |

3. Deploy, then open `https://<project>.vercel.app/?k=<SITE_TOKEN>` once.
   The token goes into an HttpOnly cookie and is stripped from the URL; after
   that you can bookmark the plain URL.
4. Add the alert email addresses under **Alert emails**, then add a movie with
   its BookMyShow link, pick the dates on the calendar, and press **Save
   changes**. The dashboard commits `watchlist.json`; the next Actions run
   reads it.

**Local**

```powershell
cd web
npm install
copy .env.example .env.local   # set SITE_TOKEN
npm run dev                    # Vite on :5173, API on :8787
```

Without `GITHUB_*`, local development writes the repo's `watchlist.json`
directly, so you can try the UI without a PAT.

### Choosing the BookMyShow link

Paste the **full BookMyShow movie-page URL**: open the movie on
bookmyshow.com and copy the address, e.g.
`https://in.bookmyshow.com/movies/bengaluru/jailer-2/ET00518674`. The URL is
what the fast path uses, so it is the most reliable input. `<CITY>` in the
path is ignored by the watcher (it uses the watchlist's `city`); the ET code
is not.

### First run / testing

- Actions tab → **movie-notifier** → *Run workflow*. Set **debug = true** to
  save the extracted state as a debug artifact (raw API payloads, page text).
- To test the external trigger by hand (no cron-job.org needed), paste your
  PAT and run in PowerShell:
  ```powershell
  curl.exe -X POST "https://api.github.com/repos/tejasnasa/movie-notifier/dispatches" `
    -H "Authorization: Bearer YOUR_PAT" `
    -H "Accept: application/vnd.github+json" `
    -H "User-Agent: movie-notifier-cron" `
    -d '{"event_type":"monitor"}'
  ```
  `204 No Content` = queued; a run appears in the Actions tab within seconds.

### Triggering from cron-job.org every hour (recommended)

GitHub's built-in scheduler is loose — runs can be late by many minutes and
occasionally skipped. For a reliable hourly check, let an HTTP cron service
fire the workflow instead. The session below uses [cron-job.org](https://cron-job.org)
(free, 1 POST/hour is well within its limits); EasyCron / SetCronJob work the
same way.

#### 1. Create a personal access token (PAT)

GitHub needs a token to accept external triggers. Use a **fine-grained PAT**
locked to this repo and nothing more:

1. GitHub → *Settings* → *Developer settings* → *Personal access tokens* →
   **Fine-grained tokens** → *Generate new token*.
2. Name: `movie-notifier-trigger`. Expiration: pick what you're comfortable
   with (default 90 days — add a calendar reminder to renew).
3. **Repository access** → *Only selected repositories* → `movie-notifier`.
4. **Permissions** → *Repository permissions* → **Contents: Read and write**
   (this is what allows the token to fire `repository_dispatch` events).
   Everything else stays "No access".
5. Copy the token (`github_pat_…`). It never goes into this repo or GitHub
   secrets — it lives only inside cron-job.org.

#### 2. Set up the cron job

1. Sign up at [cron-job.org](https://cron-job.org) → *Cronjobs* →
   **CREATE CRONJOB**.
2. Title: `movie-notifier hourly`.
3. Schedule: **every 1 hour** (every day; pick any minute of the hour, e.g.
   `0` — since it POSTs, GitHub starts the run within seconds).
4. URL:
   `https://api.github.com/repos/tejasnasa/movie-notifier/dispatches`
5. Request method: **POST**, request content type: **application/json**
   (or add the `Content-Type` header explicitly below).
6. Request body:
   ```json
   {"event_type": "monitor"}
   ```
7. Request headers:
   | Header        | Value                              |
   |---------------|------------------------------------|
   | Authorization | `Bearer <paste-your-PAT>`          |
   | Accept        | `application/vnd.github+json`      |
   | User-Agent    | `movie-notifier-cron`              |
   | Content-Type  | `application/json`                 |
8. **Save**. Within seconds the Actions tab shows a run with the event
   *repository_dispatch (monitor)* — from now on every check lands on time to
   the minute.
9. Optional but recommended: cron-job.org sends **failure notifications** to
   your email, so a broken trigger or expired PAT gets noticed immediately.

> Need debug artifacts from an external trigger? Send the body
> `{"event_type":"monitor","client_payload":{"debug":"true"}}` for one run,
> then switch back to the plain body.

GitHub's own hourly `schedule` stays in the workflow as a silent fallback:
if cron-job.org or the PAT ever breaks, the state dedupe makes the GitHub
scheduler's extra runs harmless (no duplicate emails) — you just lose
punctuality, not coverage.

## Changing the alert semantics

- **Re-arm an alert** (email again next time it opens): delete the monitor's
  record in `state.json` (the object keyed by a 16-char hash) or the whole
  `monitors` map, and commit.
- **Force-send now**: run workflow_dispatch (or locally `python main.py --force`)
  — sends the current milestone alert again.
- **Change date/theater/movie**: edit the watchlist in the web dashboard (or
  `watchlist.json` directly); the config hash changes, so a fresh monitor is
  created and alerts re-arm automatically.

## Local usage

```powershell
pip install -r requirements.txt
python -m playwright install chromium
copy .env.example .env    # then edit
python main.py            # actual run (needs a screen; Cloudflare blocks headless)
python main.py --dry-run  # check detection without sending email/writing state
python main.py --dump     # also save debug/ artifacts
```

The web dashboard has its own local run:

```powershell
cd web
npm install
copy .env.example .env.local   # set SITE_TOKEN
npm run dev                    # http://localhost:5173
```


Notes:
- Local runs update `state.json` but can't commit (no git repo) — that's fine.
- `HEADLESS=false` (default) applies to the browser fallback only; the fast
  path never opens a browser. Set `BMS_FASTPATH=false` in `.env` to force the
  browser path (useful for debugging the fallback).
- The dummy/invalid test key produces `Resend HTTP 401` on purpose; use a real
  key when you want mail to actually go out.

## Files

| File                          | Purpose                                |
|-------------------------------|----------------------------------------|
| `main.py`                     | config, decision logic, emails, state  |
| `bms.py`                      | monitor orchestration + browser fallback (Playwright SSR extraction) |
| `bms_api.py`                  | fast path: direct showtimes API client (no browser) |
| `bms_common.py`               | shared resolution/venue-row helpers    |
| `resend_email.py`             | Resend HTTP API client (std-lib only)  |
| `state_store.py`              | state.json + git heartbeat commit      |
| `.github/workflows/notify.yml`| hourly cron job                        |
| `state.json`                  | alert memory (committed to repo)       |
| `watchlist.json`              | movies, dates, city, theaters and alert recipients |
| `web/`                        | token-protected React dashboard that edits it |

## Debugging a failing run

1. Actions → run logs (the bot prints `fast path:` / `resolved via …`, venue
   list, decision). If the log starts with
   `fast path skipped (FastPathError: … — using the headed browser)`, the
   browser fallback handled the run — the reason tells you why (movie name
   input, city not in regions.json, Cloudflare challenge, payload change).
2. Run workflow_dispatch with `debug=true` → artifacts contain
   `debug/state_summary.json` (RTK cache rows), `primary_dynamic_v4.json`
   (fast-path payload) / `primary_dynamic_*.json` (SSR payload) and
   `page_text.txt`.
3. Common causes: movie not in top lists (→ use URL), Cloudflare challenge
   (transient; the workflow auto-retries), Resend domain not verified.
4. To test the browser fallback on purpose, set `BMS_FASTPATH=false`.

## Limitations & disclaimers

- The fast path calls BookMyShow's own showtimes API with a faked
  browser-fingerprint header set; the site's bot filter may tighten at any
  time (e.g. start requiring a real JS challenge or TLS fingerprinting), at
  which point the run silently switches to the headed-browser method — check
  the log line to see which source answered (`source=api` vs `source=state`).
- Scrapes BookMyShow's public pages; a redesign of `__INITIAL_STATE__` or the
  buy-tickets route might require a small parser fix. Generic fallbacks
  (network interception, DOM empty-state check) are in place.
- Runs at most one page-load per hour (zero when the fast path answers) —
  respectful of the site & their rate limits.
- Ticket data is checked as BookMyShow publishes it; actual availability at
  click-time may have changed.
