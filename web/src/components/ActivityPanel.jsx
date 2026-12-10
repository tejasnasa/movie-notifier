import { useCallback, useEffect, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { getActivity } from "../api.js";
import { formatDate, formatTimestamp } from "../watchlist.js";
import { ActivityIcon, RefreshIcon } from "./icons.jsx";

const CHECK_STATUS = {
  open: { label: "Open", stamp: "is-open" },
  open_elsewhere: { label: "Heads-up", stamp: "is-headsup" },
  format_pending: { label: "Format pending", stamp: "is-headsup" },
  watching: { label: "Watching", stamp: "is-watching" },
};

const EMAIL_KIND = {
  alert: { label: "Alert email", stamp: "is-open" },
  "heads-up": { label: "Heads-up email", stamp: "is-headsup" },
};

function statusOf(check) {
  return CHECK_STATUS[check.status] || {
    label: check.status.replace(/_/g, " "),
    stamp: "is-watching",
  };
}

function When({ at }) {
  if (!at) return <span className="faint">Not recorded</span>;
  return (
    <time className="mono" dateTime={at}>
      {formatTimestamp(at)}
    </time>
  );
}

function Venues({ venues }) {
  if (!venues.length) return <span className="faint">None recorded</span>;
  return (
    <span className="venue-list">
      {venues.map((venue) => (
        <span className="chip chip-venue" key={venue}>
          {venue}
        </span>
      ))}
    </span>
  );
}

function Stat({ value, label, tone }) {
  return (
    <div className={tone ? `stat ${tone}` : "stat"}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}

export function ActivityPanel({ onLocked }) {
  const [activity, setActivity] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setActivity(await getActivity());
      setError("");
      setStatus("ready");
    } catch (err) {
      if (err?.status === 401) {
        onLocked?.();
        return;
      }
      setError(err?.message || "The activity log could not be loaded.");
      setStatus("error");
    }
  }, [onLocked]);

  useEffect(() => {
    // Reading state.json is the external sync; the state lands asynchronously.
    // oxlint-disable-next-line react/set-state-in-effect
    void load();
  }, [load]);

  if (status === "loading") {
    return (
      <section className="activity" aria-busy="true">
        <p className="activity-note">Reading the watcher's state file…</p>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className="activity">
        <div className="activity-empty">
          <span className="empty-icon" aria-hidden="true">
            <ActivityIcon size={24} />
          </span>
          <h2>Can't load the activity log</h2>
          <p>{error}</p>
          <Button data-variant="solid" onClick={load}>
            Try again
          </Button>
        </div>
      </section>
    );
  }

  const { emails, checks, totals, cloudflare, lastCommitAt } = activity;

  if (emails.length === 0 && checks.length === 0) {
    return (
      <section className="activity">
        <div className="activity-empty">
          <span className="empty-icon" aria-hidden="true">
            <ActivityIcon size={24} />
          </span>
          <h2>Nothing recorded yet</h2>
          <p>
            No checks or emails yet. Once the watcher runs, every alert it sends and every
            movie it is watching shows up here.
          </p>
          <Button onClick={load}>
            <RefreshIcon /> Refresh
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="activity">
      <div className="activity-head">
        <div>
          <h2>Activity</h2>
          <p className="activity-sub">
            Alerts the watcher has sent, and where every tracked date stands. Timestamps are IST.
            {lastCommitAt ? ` Last watcher commit ${formatTimestamp(lastCommitAt)}.` : ""}
          </p>
        </div>
        <Button onClick={load} className="activity-refresh">
          <RefreshIcon /> Refresh
        </Button>
      </div>

      <div className="stat-grid">
        <Stat value={totals.alerts} label="Alert emails" tone="is-open" />
        <Stat value={totals.headsUpDates ?? 0} label="Heads-up dates" tone="is-headsup" />
        <Stat value={totals.open} label="Dates open" />
        <Stat value={totals.watching} label="Still watching" />
      </div>

      {cloudflare.consecutiveBlocks > 0 ? (
        <p className="notice">
          BookMyShow blocked the runner for {cloudflare.consecutiveBlocks} run
          {cloudflare.consecutiveBlocks === 1 ? "" : "s"} in a row
          {cloudflare.lastBlockedAt ? `, most recently ${formatTimestamp(cloudflare.lastBlockedAt)}` : ""}.
          Checks resume automatically when the block clears.
        </p>
      ) : null}

      {totals.errors > 0 ? (
        <p className="notice is-error">
          {totals.errors} check{totals.errors === 1 ? "" : "s"} ended in an error. The message is
          shown beside each date below.
        </p>
      ) : null}

      <section className="ledger" aria-labelledby="emails-heading">
        <div className="ledger-head">
          <h3 id="emails-heading">Emails sent</h3>
          <span className="ledger-count">
            {emails.length} email{emails.length === 1 ? "" : "s"}
          </span>
        </div>
        {emails.length === 0 ? (
          <p className="ledger-empty">
            No alert emails yet. This fills in the moment tickets open for one of your movies.
          </p>
        ) : (
          <table className="log-table" aria-label="Sent emails">
            <thead>
              <tr>
                <th scope="col">Sent</th>
                <th scope="col">Movie</th>
                <th scope="col">Date</th>
                <th scope="col">Email</th>
                <th scope="col">Theaters</th>
              </tr>
            </thead>
            <tbody>
              {emails.map((email) => (
                <tr key={email.id}>
                  <td data-label="Sent">
                    <When at={email.at} />
                  </td>
                  <td data-label="Movie" className="cell-movie">
                    {email.movie}
                  </td>
                  <td data-label="Date" className="cell-date">
                    {email.date ? formatDate(email.date) : "Unknown"}
                  </td>
                  <td data-label="Email">
                    <span className={`stamp ${EMAIL_KIND[email.kind]?.stamp || ""}`}>
                      {EMAIL_KIND[email.kind]?.label || email.kind}
                    </span>
                  </td>
                  <td data-label="Theaters">
                    <Venues venues={email.venues} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="ledger" aria-labelledby="checks-heading">
        <div className="ledger-head">
          <h3 id="checks-heading">Tracked dates</h3>
          <span className="ledger-count">
            {checks.length} record{checks.length === 1 ? "" : "s"}
          </span>
        </div>
        <table className="log-table" aria-label="Tracked checks">
          <thead>
            <tr>
              <th scope="col">Movie</th>
              <th scope="col">Date</th>
              <th scope="col">Status</th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            {checks.map((check) => {
              const status = statusOf(check);
              const venues = check.venues.length ? check.venues : check.headsUpVenues;
              return (
                <tr key={check.id}>
                  <td data-label="Movie" className="cell-movie">
                    {check.movie}
                  </td>
                  <td data-label="Date" className="cell-date">
                    {check.date ? formatDate(check.date) : "Unknown"}
                  </td>
                  <td data-label="Status">
                    <span className={`stamp ${status.stamp}`}>{status.label}</span>
                  </td>
                  <td data-label="Detail">
                    {venues.length ? <Venues venues={venues} /> : null}
                    {check.error ? (
                      <span className="error-text" title={check.error.message}>
                        {check.error.at ? `${formatTimestamp(check.error.at)} — ` : ""}
                        {check.error.message.length > 150
                          ? `${check.error.message.slice(0, 150)}…`
                          : check.error.message}
                      </span>
                    ) : null}
                    {!venues.length && !check.error ? (
                      <span className="faint">No alert yet</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <p className="activity-foot">
        Built from the watcher's <code>state.json</code>. It keeps the latest alert for each
        movie and date, so this is what the watcher knows now rather than a full mail archive.
      </p>
    </section>
  );
}
