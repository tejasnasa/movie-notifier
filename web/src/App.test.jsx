import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "./App.jsx";

const EMPTY = { version: 1, city: "delhi", movies: [] };

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: async () => body,
  };
}

let doc;
let unlocked;
let fetchMock;

beforeEach(() => {
  doc = structuredClone(EMPTY);
  unlocked = true;
  fetchMock = vi.fn(async (url, options = {}) => {
    const method = options.method || "GET";
    if (url === "/api/session") {
      const body = JSON.parse(options.body || "{}");
      if (body.token === "secret-token") {
        unlocked = true;
        return response({ ok: true });
      }
      return response({ error: "unauthorized", message: "That token didn't match." }, 401);
    }
    if (url === "/api/watchlist") {
      if (!unlocked) return response({ error: "unauthorized" }, 401);
      if (method === "PUT") {
        doc = JSON.parse(options.body).doc;
        return response({ doc: structuredClone(doc), storage: "file" });
      }
      return response({ doc: structuredClone(doc), storage: "file" });
    }
    return response({ error: "not_found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function todayCell() {
  return document.querySelector('[data-slot="calendar-day"][aria-current="date"]');
}

test("locks the page until the right token is entered", async () => {
  unlocked = false;
  const user = userEvent.setup();
  render(<App />);

  expect(await screen.findByRole("heading", { name: "Unlock the tracker" })).toBeTruthy();
  const token = screen.getByLabelText("Access token");

  await user.type(token, "wrong");
  await user.click(screen.getByRole("button", { name: "Unlock" }));
  expect(await screen.findByText("That token didn't match. Try again.")).toBeTruthy();

  await user.clear(token);
  await user.type(token, "secret-token");
  await user.click(screen.getByRole("button", { name: "Unlock" }));
  expect(await screen.findByRole("heading", { name: "Your watchlist" })).toBeTruthy();
});

test("adds a movie with a date and theater, then saves it", async () => {
  const user = userEvent.setup();
  render(<App />);

  await user.click(await screen.findByRole("button", { name: "Add a movie" }));
  expect(await screen.findByRole("heading", { name: "Add movie" })).toBeTruthy();

  await user.type(screen.getByLabelText("Movie name"), "Dune: Part Three");
  await user.type(
    screen.getByLabelText("BookMyShow link"),
    "https://in.bookmyshow.com/movies/delhi/dune-part-three/ET00491771",
  );

  const day = todayCell();
  const date = day.getAttribute("data-value");
  await user.click(day);

  await user.type(screen.getByLabelText("Venue name or part of it"), "priya");
  await user.click(screen.getByRole("button", { name: "Add theater" }));
  const chosen = screen.getByRole("list", { name: "Chosen theaters" });
  expect(within(chosen).getByText("priya")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Save movie" }));
  expect(await screen.findByRole("heading", { name: "Dune: Part Three" })).toBeTruthy();
  expect(screen.queryByText("Unsaved changes")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(doc.movies).toHaveLength(1));
  expect(doc.movies[0]).toMatchObject({
    name: "Dune: Part Three",
    dates: [date],
    theaters: [{ match: "priya", label: "priya" }],
  });
});

test("cancelling the editor adds nothing and requires a date to save", async () => {
  const user = userEvent.setup();
  render(<App />);

  await user.click(await screen.findByRole("button", { name: "Add a movie" }));
  await screen.findByRole("dialog");
  await user.type(screen.getByLabelText("Movie name"), "A Movie With No Date");
  await user.type(
    screen.getByLabelText("BookMyShow link"),
    "https://in.bookmyshow.com/movies/delhi/a-movie/ET00111111",
  );
  await user.click(screen.getByRole("button", { name: "Save movie" }));
  expect(await screen.findByText("Pick at least one date to watch.")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText("No movies yet")).toBeTruthy();
  expect(fetchMock.mock.calls.some(([, options]) => options?.method === "PUT")).toBe(false);
});

test("agent can add a movie through the page's controls", async () => {
  const agent = createAgent();
  render(<App />);
  await screen.findByRole("heading", { name: "Your watchlist" });

  const snapshot = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more");
  for (const entry of snapshot) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
  }
  const labels = snapshot.map((entry) => entry.label);
  for (const label of ["Add a movie", "City", "Add your first movie"]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }

  const opened = await agent.act({
    steps: [
      { ref: "Add a movie", action: "press" },
      { ref: "Movie name", action: "setValue", args: ["The Hunger Games: Sunrise on the Reaping"] },
      {
        ref: "BookMyShow link",
        action: "setValue",
        args: ["https://in.bookmyshow.com/movies/delhi/the-hunger-games-sunrise-on-the-reaping/ET00496180"],
      },
      { ref: "Release dates", action: "setValue", args: [["2026-12-17", "2026-12-18"]] },
      { ref: "Venue name or part of it", action: "setValue", args: ["priya"] },
      { ref: "Add theater", action: "press" },
      { ref: "Save movie", action: "press" },
      { ref: "Save changes", action: "press" },
    ],
  });
  expect(opened.ok, opened.error?.message).toBe(true);

  await waitFor(() => expect(doc.movies).toHaveLength(1));
  expect(doc.movies[0].name).toBe("The Hunger Games: Sunrise on the Reaping");
  expect(doc.movies[0].dates).toEqual(["2026-12-17", "2026-12-18"]);
});

test("removing a movie asks for confirmation and honors data-agent-confirm", async () => {
  doc = {
    version: 1,
    city: "delhi",
    movies: [
      {
        id: "dune",
        name: "Dune: Part Three",
        url: "https://in.bookmyshow.com/movies/delhi/dune-part-three/ET00491771",
        dates: ["2026-12-17"],
        theaters: [],
      },
    ],
  };
  let approved = false;
  const agent = createAgent({ allow: (step) => !step.confirm || approved });
  render(<App />);

  expect(await screen.findByRole("heading", { name: "Dune: Part Three" })).toBeTruthy();
  const removal = {
    steps: [
      { ref: "Remove Dune: Part Three", action: "press" },
      { ref: "Remove movie", action: "press" },
    ],
  };

  const refused = await agent.act(removal);
  expect(refused.ok).toBe(false);
  expect(screen.queryByRole("heading", { name: "Dune: Part Three" })).toBeTruthy();

  approved = true;
  // The refused press leaves the confirmation open, so answer it again.
  const removed = await agent.act({
    steps: [{ ref: "Remove movie", action: "press" }],
  });
  expect(removed.ok, removed.error?.message).toBe(true);
  await waitFor(() =>
    expect(screen.queryByRole("heading", { name: "Dune: Part Three" })).toBeNull(),
  );
});
