const DATE_CODE = /^(\d{4})(\d{2})(\d{2})$/;

function text(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function strings(value) {
  return Array.isArray(value) ? value.filter((entry) => text(entry)) : [];
}

function isoDate(value) {
  const match = DATE_CODE.exec(String(value || ""));
  return match ? `${match[1]}-${match[2]}-${match[3]}` : "";
}

function latest(...values) {
  return values.filter(Boolean).sort().at(-1) || "";
}

// Turns python's state.json into the two things the Activity page shows:
// the alert emails the watcher sent, and the current status of every
// movie/date it has a record for. It keeps the latest alert per record,
// not a full mail archive.
export function buildActivity(state) {
  const source = state && typeof state === "object" ? state : {};
  const monitors = source.monitors && typeof source.monitors === "object" ? source.monitors : {};
  const checks = [];
  const emails = [];

  for (const [id, record] of Object.entries(monitors)) {
    if (!record || typeof record !== "object") continue;

    const movie = text(record.movie_display) || text(record.movie) || "Untitled movie";
    const date = isoDate(record.date);
    const venues = strings(record.notified_venues);
    const headsUpVenues = strings(record.headsup_venues);
    const notifiedAt = text(record.notified_at);
    const headsupAt = text(record.headsup_at);
    const error = text(record.last_error)
      ? { message: text(record.last_error), at: text(record.error_at) }
      : null;

    checks.push({
      id,
      movie,
      url: text(record.url),
      date,
      status: text(record.status) || "watching",
      venues,
      headsUpVenues,
      notifiedAt,
      headsupAt,
      error,
      updatedAt: latest(notifiedAt, headsupAt, error?.at),
    });

    if (venues.length) {
      emails.push({ id: `${id}:alert`, kind: "alert", movie, date, at: notifiedAt, venues });
    }
    if (headsUpVenues.length) {
      emails.push({
        id: `${id}:heads-up`,
        kind: "heads-up",
        movie,
        date,
        at: headsupAt,
        venues: headsUpVenues,
      });
    }
  }

  emails.sort((a, b) => (b.at || "").localeCompare(a.at || "") || a.movie.localeCompare(b.movie));
  checks.sort(
    (a, b) =>
      (b.date || "").localeCompare(a.date || "") ||
      a.movie.localeCompare(b.movie) ||
      a.id.localeCompare(b.id),
  );

  const cloudflare = source.cloudflare && typeof source.cloudflare === "object" ? source.cloudflare : {};

  return {
    generatedAt: new Date().toISOString(),
    lastCommitAt: text(source.last_commit_at),
    lastHeartbeatAt: text(source.last_heartbeat_at),
    cloudflare: {
      consecutiveBlocks: Number(cloudflare.consecutive_blocks) || 0,
      alerted: Boolean(cloudflare.alerted),
      lastBlockedAt: text(cloudflare.last_blocked_at),
      lastOkAt: text(cloudflare.last_ok_at),
    },
    totals: {
      alerts: emails.filter((entry) => entry.kind === "alert").length,
      headsUp: emails.filter((entry) => entry.kind === "heads-up").length,
      open: checks.filter((check) => check.status === "open").length,
      headsUpDates: checks.filter((check) => check.status === "open_elsewhere").length,
      watching: checks.filter((check) => check.status === "watching").length,
      errors: checks.filter((check) => check.error).length,
    },
    emails,
    checks,
  };
}
