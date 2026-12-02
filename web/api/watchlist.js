import { authorised, cookieHeader, isSecureRequest, missingSetting, readConfig } from "../lib/auth.js";
import { methodOf, readJson, sendJson } from "../lib/http.js";
import { loadWatchlist, saveWatchlist, StoreError } from "../lib/store.js";
import { ValidationError } from "../lib/watchlist.js";

export default async function handler(req, res) {
  const config = readConfig();
  const missing = missingSetting(config);
  if (missing) {
    return sendJson(res, 503, {
      error: "not_configured",
      message: `${missing} is not set; set it in this deployment's environment`,
    });
  }

  const auth = authorised(req, config);
  if (!auth.valid) return sendJson(res, 401, { error: "unauthorized" });

  const headers = auth.fromQuery
    ? { "Set-Cookie": cookieHeader(config.siteToken, isSecureRequest(req)) }
    : {};

  const method = methodOf(req);
  if (method !== "GET" && method !== "PUT" && method !== "POST") {
    res.setHeader("Allow", "GET, PUT, POST");
    return sendJson(res, 405, { error: "method_not_allowed" }, headers);
  }

  try {
    if (method === "GET") {
      const { doc, mode } = await loadWatchlist(config);
      return sendJson(res, 200, { doc, storage: mode }, headers);
    }

    const body = await readJson(req);
    if (!body || typeof body !== "object") {
      return sendJson(res, 400, { error: "bad_request", message: "Send the watchlist as JSON" }, headers);
    }
    const source = body.doc && typeof body.doc === "object" ? body.doc : body;
    const { doc, mode } = await saveWatchlist(config, source);
    return sendJson(res, 200, { doc, storage: mode }, headers);
  } catch (err) {
    if (err instanceof ValidationError) {
      return sendJson(res, 400, { error: "invalid_watchlist", message: err.message }, headers);
    }
    if (err instanceof StoreError) {
      console.error(`watchlist: ${err.message}`);
      return sendJson(res, err.status, { error: "store_error", message: err.message }, headers);
    }
    console.error("watchlist: unexpected error", err);
    return sendJson(res, 500, { error: "server_error", message: "The watchlist request failed." }, headers);
  }
}
