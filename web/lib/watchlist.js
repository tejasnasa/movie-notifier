export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

const LIMITS = {
  movies: 60,
  dates: 120,
  theaters: 40,
  recipients: 20,
  name: 200,
  url: 2000,
  city: 120,
  theater: 200,
  format: 80,
  email: 254,
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emptyDoc() {
  return { version: 1, city: "delhi", recipients: [], movies: [] };
}

function text(value, label, max) {
  if (typeof value !== "string") throw new ValidationError(`${label} must be text`);
  const trimmed = value.trim();
  if (!trimmed) throw new ValidationError(`${label} is required`);
  if (trimmed.length > max) throw new ValidationError(`${label} is too long`);
  return trimmed;
}

function optionalText(value, label, max) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new ValidationError(`${label} must be text`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ValidationError(`${label} is too long`);
  return trimmed;
}

function checkUrl(value) {
  const raw = text(value, "BookMyShow link", LIMITS.url);
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new ValidationError("BookMyShow link must be a full URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ValidationError("BookMyShow link must start with http:// or https://");
  }
  const host = url.hostname.toLowerCase();
  if (host !== "bookmyshow.com" && !host.endsWith(".bookmyshow.com")) {
    throw new ValidationError("BookMyShow link must point at bookmyshow.com");
  }
  return url.toString();
}

function checkDates(value) {
  if (!Array.isArray(value)) throw new ValidationError("Dates must be a list");
  if (value.length > LIMITS.dates) throw new ValidationError(`Pick at most ${LIMITS.dates} dates`);
  const seen = new Set();
  for (const entry of value) {
    if (typeof entry !== "string" || !DATE.test(entry)) {
      throw new ValidationError("Each date must look like 2026-12-31");
    }
    const parsed = new Date(`${entry}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== entry) {
      throw new ValidationError(`${entry} is not a real date`);
    }
    seen.add(entry);
  }
  if (seen.size === 0) throw new ValidationError("Pick at least one date");
  return [...seen].sort();
}

function checkRecipients(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError("Email recipients must be a list");
  if (value.length > LIMITS.recipients) {
    throw new ValidationError(`Add at most ${LIMITS.recipients} email recipients`);
  }
  const seen = new Set();
  for (const entry of value) {
    if (typeof entry !== "string") throw new ValidationError("Each email recipient must be text");
    const email = entry.trim();
    if (!email) continue;
    if (email.length > LIMITS.email || !EMAIL.test(email)) {
      throw new ValidationError(`${email} is not an email address`);
    }
    seen.add(email.toLowerCase());
  }
  return [...seen];
}

function checkTheaters(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError("Theaters must be a list");
  if (value.length > LIMITS.theaters) throw new ValidationError(`Add at most ${LIMITS.theaters} theaters`);
  const byMatch = new Map();
  for (const entry of value) {
    const source = typeof entry === "string" ? { match: entry } : entry;
    if (!source || typeof source !== "object") throw new ValidationError("Each theater must be text or an object");
    const match = text(source.match ?? source.label, "Theater name", LIMITS.theater).toLowerCase();
    const label = optionalText(source.label, "Theater label", LIMITS.theater) || titleCase(match);
    const format = optionalText(source.format, "Screen format", LIMITS.format).toLowerCase();
    const key = `${match}|${format}`;
    if (!byMatch.has(key)) byMatch.set(key, { match, label, ...(format ? { format } : {}) });
  }
  return [...byMatch.values()];
}

function checkMovie(value, index) {
  if (!value || typeof value !== "object") throw new ValidationError(`Movie ${index + 1} is not an object`);
  const name = text(value.name, "Movie name", LIMITS.name);
  const url = checkUrl(value.url);
  const dates = checkDates(value.dates);
  const theaters = checkTheaters(value.theaters);
  const id = typeof value.id === "string" && value.id.trim() && value.id.length <= 80 ? value.id.trim() : `movie-${index + 1}`;
  return { id, name, url, dates, theaters };
}

export function normalizeDoc(input) {
  if (!input || typeof input !== "object") throw new ValidationError("Watchlist must be an object");
  const movies = input.movies;
  if (!Array.isArray(movies)) throw new ValidationError("Watchlist needs a movies list");
  if (movies.length > LIMITS.movies) throw new ValidationError(`Track at most ${LIMITS.movies} movies`);
  const seen = new Set();
  const clean = movies.map((movie, index) => checkMovie(movie, index));
  for (const movie of clean) {
    if (seen.has(movie.id)) movie.id = `${movie.id}-${seen.size + 1}`;
    seen.add(movie.id);
  }
  return {
    version: 1,
    city: (optionalText(input.city, "City", LIMITS.city) || "delhi").toLowerCase(),
    recipients: checkRecipients(input.recipients),
    movies: clean,
  };
}

function titleCase(value) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
