import { expect, test } from "vitest";
import { emptyDoc, normalizeDoc, ValidationError } from "./watchlist.js";

const movie = {
  name: "Dune: Part Three",
  url: "https://in.bookmyshow.com/movies/delhi/dune-part-three/ET00491771",
  dates: ["2026-12-17"],
  theaters: [],
};

test("normalizes recipients by trimming and deduping case-insensitively", () => {
  const doc = normalizeDoc({
    city: "Delhi",
    recipients: [" First@Example.com ", "first@example.com", ""],
    movies: [movie],
  });
  expect(doc.city).toBe("delhi");
  expect(doc.recipients).toEqual(["first@example.com"]);
});

test("rejects an invalid recipient", () => {
  expect(() => normalizeDoc({ recipients: ["not-an-email"], movies: [] })).toThrow(ValidationError);
});

test("emptyDoc starts with no recipients", () => {
  expect(emptyDoc().recipients).toEqual([]);
});
