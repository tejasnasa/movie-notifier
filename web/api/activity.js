import { authorised, cookieHeader, isSecureRequest, missingSetting, readConfig } from "../lib/auth.js";
import { buildActivity } from "../lib/activity.js";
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
    return sendJson(res, 200, buildActivity(state), headers);
  } catch (err) {
    if (err instanceof StoreError) {
      console.error(`activity: ${err.message}`);
      return sendJson(res, err.status, { error: "store_error", message: err.message }, headers);
    }
    console.error("activity: unexpected error", err);
    return sendJson(res, 500, { error: "server_error", message: "The activity log failed to load." }, headers);
  }
}
