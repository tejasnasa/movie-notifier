import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import watchlistHandler from "../api/watchlist.js";
import activityHandler from "../api/activity.js";
import postersHandler from "../api/posters.js";
import sessionHandler from "../api/session.js";

const WEB_ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIST = path.join(WEB_ROOT, "dist");
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1";
const SERVE_DIST = process.argv.includes("--serve-dist");

await loadEnvLocal();

const ROUTES = {
  "/api/watchlist": watchlistHandler,
  "/api/activity": activityHandler,
  "/api/posters": postersHandler,
  "/api/session": sessionHandler,
};

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

const server = createServer((req, res) => {
  const pathname = new URL(req.url || "/", "http://internal.invalid").pathname;
  const handler = ROUTES[pathname];
  if (handler) {
    Promise.resolve(handler(req, res)).catch((err) => {
      console.error(err);
      if (!res.headersSent) res.statusCode = 500;
      res.end(JSON.stringify({ error: "server_error" }));
    });
    return;
  }
  if (!SERVE_DIST) {
    res.statusCode = 404;
    res.end("This server only answers /api/*. Run `npm run dev` for the page.");
    return;
  }
  serveStatic(pathname, res);
});

async function serveStatic(pathname, res) {
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const target = path.resolve(DIST, relative);
  if (target !== DIST && !target.startsWith(DIST + path.sep)) {
    res.statusCode = 403;
    res.end("forbidden");
    return;
  }
  try {
    const body = await readFile(target);
    res.statusCode = 200;
    res.setHeader("Content-Type", CONTENT_TYPES[path.extname(target).toLowerCase()] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.end(body);
  } catch {
    // A single-page app: unknown paths get the page.
    if (path.extname(target)) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    try {
      const body = await readFile(path.join(DIST, "index.html"));
      res.statusCode = 200;
      res.setHeader("Content-Type", CONTENT_TYPES[".html"]);
      res.end(body);
    } catch {
      res.statusCode = 404;
      res.end("run `npm run build` first");
    }
  }
}

async function loadEnvLocal() {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(WEB_ROOT, name);
    if (!existsSync(file)) continue;
    const text = await readFile(file, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const at = trimmed.indexOf("=");
      const key = trimmed.slice(0, at).trim();
      const value = trimmed.slice(at + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
      if (key && process.env[key] === undefined) process.env[key] = value;
    }
  }
}

server.listen(PORT, HOST, () => {
  console.log(`watchlist API on http://${HOST}:${PORT}${SERVE_DIST ? " (serving dist/)" : ""}`);
});
