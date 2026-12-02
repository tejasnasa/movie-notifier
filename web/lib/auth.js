import { timingSafeEqual } from "node:crypto";

export const COOKIE_NAME = "mn_token";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export function readConfig(env = process.env) {
  return {
    siteToken: (env.SITE_TOKEN || "").trim(),
    githubToken: (env.GITHUB_TOKEN || "").trim(),
    githubRepo: (env.GITHUB_REPO || "").trim(),
    githubBranch: (env.GITHUB_BRANCH || "main").trim(),
    watchlistFile: (env.WATCHLIST_FILE || "").trim(),
    vercel: Boolean(env.VERCEL),
  };
}

export function missingSetting(config) {
  if (!config.siteToken) return "SITE_TOKEN";
  if (!config.watchlistFile && config.vercel) {
    if (!config.githubToken) return "GITHUB_TOKEN";
    if (!config.githubRepo) return "GITHUB_REPO";
  }
  return null;
}

export function tokensMatch(candidate, expected) {
  if (!expected) return false;
  const a = Buffer.from(String(candidate ?? ""), "utf8");
  const b = Buffer.from(String(expected), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function queryToken(req) {
  try {
    const url = new URL(req?.url || "/", "http://internal.invalid");
    const token = url.searchParams.get("k");
    return { present: token !== null, token: token || "" };
  } catch {
    return { present: false, token: "" };
  }
}

function cookieToken(header) {
  if (!header) return { present: false, token: "" };
  for (const pair of String(header).split(";")) {
    const at = pair.indexOf("=");
    if (at < 0) continue;
    if (pair.slice(0, at).trim() !== COOKIE_NAME) continue;
    let value = pair.slice(at + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      return { present: true, token: "" };
    }
    return { present: true, token: value };
  }
  return { present: false, token: "" };
}

function bearerToken(header) {
  const match = /^Bearer[ ]+(.+)$/i.exec(String(header || "").trim());
  return match ? { present: true, token: match[1].trim() } : { present: false, token: "" };
}

export function authorised(req, config) {
  const headers = req?.headers || {};
  const expected = config.siteToken;

  const query = queryToken(req);
  if (query.present && tokensMatch(query.token, expected)) {
    return { valid: true, fromQuery: true };
  }

  const cookie = cookieToken(headers.cookie);
  if (cookie.present && tokensMatch(cookie.token, expected)) {
    return { valid: true, fromQuery: false };
  }

  const bearer = bearerToken(headers.authorization);
  if (bearer.present && tokensMatch(bearer.token, expected)) {
    return { valid: true, fromQuery: false };
  }

  return { valid: false, fromQuery: false };
}

export function isSecureRequest(req) {
  const proto = String(req?.headers?.["x-forwarded-proto"] || "").split(",")[0].trim();
  if (proto) return proto === "https";
  return Boolean(req?.socket?.encrypted);
}

export function cookieHeader(token, secure) {
  const flags = [`${COOKIE_NAME}=${encodeURIComponent(String(token))}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${COOKIE_MAX_AGE_SECONDS}`];
  if (secure) flags.push("Secure");
  return flags.join("; ");
}
