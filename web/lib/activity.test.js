import { expect, test } from "vitest";
import { buildActivity } from "./activity.js";

test("builds alert emails and check rows from the watcher state", () => {
  const activity = buildActivity({
    last_commit_at: "2026-12-09T09:30:00+05:30",
    monitors: {
      dune: {
        status: "open",
        movie: "Dune: Part Three",
        date: "20261217",
        url: "https://in.bookmyshow.com/movies/delhi/dune/ET00491771",
        notified_at: "2026-12-08T18:47:15+05:30",
        notified_venues: ["PVR: Select Citywalk, Saket: Delhi"],
      },
    },
  });

  expect(activity.lastCommitAt).toBe("2026-12-09T09:30:00+05:30");
  expect(activity.totals).toMatchObject({
    alerts: 1,
    headsUp: 0,
    headsUpDates: 0,
    open: 1,
    watching: 0,
    errors: 0,
  });
  expect(activity.emails).toEqual([
    {
      id: "dune:alert",
      kind: "alert",
      movie: "Dune: Part Three",
      date: "2026-12-17",
      at: "2026-12-08T18:47:15+05:30",
      venues: ["PVR: Select Citywalk, Saket: Delhi"],
    },
  ]);
  expect(activity.checks[0]).toMatchObject({
    id: "dune",
    movie: "Dune: Part Three",
    date: "2026-12-17",
    status: "open",
    url: "https://in.bookmyshow.com/movies/delhi/dune/ET00491771",
  });
});

test("records a heads-up without a timestamp and sorts the newest email first", () => {
  const activity = buildActivity({
    monitors: {
      older: {
        status: "open_elsewhere",
        movie_display: "Godzilla Minus Zero",
        date: "20261220",
        headsup_venues: ["PVR: Priya, New Delhi"],
      },
      newer: {
        status: "open",
        movie: "Street Fighter",
        date: "20261021",
        notified_at: "2026-10-21T18:47:15+05:30",
        notified_venues: ["PVR: Vegas, Delhi"],
      },
    },
  });

  expect(activity.emails.map((email) => email.movie)).toEqual([
    "Street Fighter",
    "Godzilla Minus Zero",
  ]);
  expect(activity.emails[1]).toMatchObject({ kind: "heads-up", at: "", date: "2026-12-20" });
  expect(activity.checks.find((check) => check.id === "older")).toMatchObject({
    movie: "Godzilla Minus Zero",
    headsUpVenues: ["PVR: Priya, New Delhi"],
  });
});

test("keeps the last check error and tolerates a missing state file", () => {
  const withError = buildActivity({
    monitors: {
      sf: {
        status: "watching",
        movie: "Street Fighter",
        date: "20261021",
        last_error: "MonitorError: no showtimes data could be read",
        error_at: "2026-11-01T00:11:15+05:30",
      },
    },
  });

  expect(withError.totals.errors).toBe(1);
  expect(withError.checks[0].error).toEqual({
    message: "MonitorError: no showtimes data could be read",
    at: "2026-11-01T00:11:15+05:30",
  });

  const empty = buildActivity(null);
  expect(empty.emails).toEqual([]);
  expect(empty.checks).toEqual([]);
  expect(empty.totals).toEqual({
    alerts: 0,
    headsUp: 0,
    headsUpDates: 0,
    open: 0,
    watching: 0,
    errors: 0,
  });
});
