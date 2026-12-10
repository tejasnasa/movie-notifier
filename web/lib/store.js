import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { emptyDoc, normalizeDoc, ValidationError } from "./watchlist.js";

const DEFAULT_FILE = fileURLToPath(new URL("../../watchlist.json", import.meta.url));
const GITHUB_API = "https://api.github.com";

const WATCHLIST_NAME = "watchlist.json";
const STATE_NAME = "state.json";

export class StoreError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.name = "StoreError";
    this.status = status;
  }
}

export function storageMode(config) {
  if (config.githubToken && config.githubRepo) return "github";
  if (config.watchlistFile) return "file";
  if (!config.vercel) return "file";
  return "unconfigured";
}

function watchlistFile(config) {
  return config.watchlistFile ? path.resolve(config.watchlistFile) : DEFAULT_FILE;
}

// state.json sits next to watchlist.json in the repository (or beside a
// WATCHLIST_FILE pointed at a checkout during local development).
function repoFile(config, name) {
  return path.join(path.dirname(watchlistFile(config)), name);
}

function githubHeaders(config) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${config.githubToken}`,
    "User-Agent": "movie-notifier-watchlist",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

async function readRaw(config, name = WATCHLIST_NAME) {
  const mode = storageMode(config);
  if (mode === "unconfigured") {
    throw new StoreError("Watchlist storage is not configured. Set GITHUB_TOKEN and GITHUB_REPO.", 503);
  }
  if (mode === "file") {
    const file = repoFile(config, name);
    try {
      return { text: await readFile(file, "utf8"), revision: null };
    } catch (err) {
      if (err?.code === "ENOENT") return { text: null, revision: null };
      throw new StoreError(`Could not read ${path.basename(file)}: ${err?.message || "unknown error"}`);
    }
  }

  const response = await githubFetch(
    config,
    `/repos/${config.githubRepo}/contents/${name}?ref=${encodeURIComponent(config.githubBranch)}`,
    { method: "GET" },
  );
  if (response.status === 404) return { text: null, revision: null };
  if (!response.ok) throw await githubError(response, `read ${name}`);
  const payload = await response.json();
  const text = Buffer.from(String(payload.content || ""), "base64").toString("utf8");
  return { text, revision: payload.sha || null };
}

async function writeRaw(config, text, revision) {
  const mode = storageMode(config);
  if (mode === "unconfigured") {
    throw new StoreError("Watchlist storage is not configured. Set GITHUB_TOKEN and GITHUB_REPO.", 503);
  }
  if (mode === "file") {
    const file = watchlistFile(config);
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, text, "utf8");
    await rename(temp, file);
    return;
  }

  const body = {
    message: "watchlist: update from web",
    content: Buffer.from(text, "utf8").toString("base64"),
    branch: config.githubBranch,
  };
  if (revision) body.sha = revision;

  let response = await githubFetch(config, `/repos/${config.githubRepo}/contents/watchlist.json`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
  if (response.status === 409 || response.status === 422) {
    const fresh = await readRaw(config);
    body.sha = fresh.revision;
    response = await githubFetch(config, `/repos/${config.githubRepo}/contents/watchlist.json`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }
  if (!response.ok) throw await githubError(response, "save the watchlist");
}

async function githubFetch(config, endpoint, init) {
  try {
    return await fetch(`${GITHUB_API}${endpoint}`, {
      ...init,
      headers: { ...githubHeaders(config), ...(init.body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch (err) {
    throw new StoreError(`Could not reach GitHub: ${err?.message || "network error"}`, 502);
  }
}

async function githubError(response, action) {
  let detail = "";
  try {
    const payload = await response.json();
    detail = payload?.message || "";
  } catch {
    // The status line is enough when GitHub sends no JSON.
  }
  if (response.status === 401 || response.status === 403) {
    return new StoreError(`GitHub refused to let this deployment ${action}. Check GITHUB_TOKEN's repository and contents permissions.`, 502);
  }
  return new StoreError(`GitHub could not ${action} (HTTP ${response.status}${detail ? `: ${detail}` : ""}).`, 502);
}

export async function loadWatchlist(config) {
  const { text } = await readRaw(config);
  if (text === null) return { doc: emptyDoc(), mode: storageMode(config) };

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new StoreError("watchlist.json is not valid JSON. Fix it in the repository.");
  }
  try {
    return { doc: normalizeDoc(parsed), mode: storageMode(config) };
  } catch (err) {
    if (err instanceof ValidationError) {
      throw new StoreError(`The saved watchlist is invalid: ${err.message}`);
    }
    throw err;
  }
}

// The watcher's state file is written by python main.py, never by this app.
// A missing file just means the watcher has not run (or not committed) yet.
export async function loadState(config) {
  const { text } = await readRaw(config, STATE_NAME);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new StoreError("state.json is not valid JSON. Run the watcher once to rewrite it.");
  }
}

export async function saveWatchlist(config, input) {
  const doc = normalizeDoc(input);
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  const { revision } = await readRaw(config);
  await writeRaw(config, text, revision);
  return { doc, mode: storageMode(config) };
}
