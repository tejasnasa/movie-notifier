import { authorised, cookieHeader, isSecureRequest, missingSetting, readConfig } from "../lib/auth.js";
import { methodOf, sendJson } from "../lib/http.js";
import { loadState, StoreError } from "../lib/store.js";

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

  if (methodOf(req) !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { error: "method_not_allowed" }, headers);
  }

  try {
    const state = await loadState(config);
    const posters = {};
    if (state && typeof state.posters === "object" && !Array.isArray(state.posters)) {
      for (const [url, poster] of Object.entries(state.posters)) {
        if (typeof poster === "string" && poster) posters[url] = poster;
      }
    }
    return sendJson(res, 200, { posters }, headers);
  } catch (err) {
    if (err instanceof StoreError) {
      console.error(`posters: ${err.message}`);
      return sendJson(res, err.status, { error: "store_error", message: err.message }, headers);
    }
    console.error("posters: unexpected error", err);
    return sendJson(res, 500, { error: "server_error", message: "The poster cache failed to load." }, headers);
  }
}
