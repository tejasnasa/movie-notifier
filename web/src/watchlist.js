export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `movie-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function blankMovie() {
  return { id: newId(), name: "", url: "", dates: [], theaters: [] };
}

export function theatersOf(movie) {
  return (movie.theaters || []).map((entry) =>
    typeof entry === "string" ? { match: entry.toLowerCase(), label: entry } : entry,
  );
}

export function theaterLabel(entry) {
  return entry.label || entry.match || "Theater";
}

export function initials(name) {
  return String(name || "")
    .replace(/^(the|a|an)\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});

export function formatDate(iso) {
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime()) ? iso : DATE_FORMAT.format(date);
}

export function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

const TIMESTAMP_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Kolkata",
});

export function formatTimestamp(iso) {
  if (!iso) return "Not recorded";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "Not recorded" : TIMESTAMP_FORMAT.format(date);
}

export function isBmsUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return (url.protocol === "https:" || url.protocol === "http:") && (host === "bookmyshow.com" || host.endsWith(".bookmyshow.com"));
  } catch {
    return false;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(value) {
  const email = String(value || "").trim();
  return email.length <= 254 && EMAIL.test(email);
}

export function paletteFor(name) {
  const palettes = [
    ["#6b4a24", "#c58a3b"],
    ["#20344c", "#5d84b3"],
    ["#3b2448", "#8c63ad"],
    ["#1f3d34", "#57a07f"],
    ["#4a2626", "#b5675e"],
    ["#2e314a", "#7c81c4"],
  ];
  let hash = 0;
  for (const char of String(name)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return palettes[hash % palettes.length];
}
