import { authorised, cookieHeader, isSecureRequest, readConfig, tokensMatch } from "../lib/auth.js";
import { methodOf, readJson, sendJson } from "../lib/http.js";

export default async function handler(req, res) {
  const config = readConfig();
  if (!config.siteToken) {
    return sendJson(res, 503, {
      error: "not_configured",
      message: "SITE_TOKEN is not set; set it in this deployment's environment",
    });
  }

  if (methodOf(req) === "GET") {
    const auth = authorised(req, config);
    if (!auth.valid) return sendJson(res, 401, { error: "unauthorized" });
    const headers = auth.fromQuery ? { "Set-Cookie": cookieHeader(config.siteToken, isSecureRequest(req)) } : {};
    return sendJson(res, 200, { ok: true }, headers);
  }

  if (methodOf(req) !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { error: "method_not_allowed" });
  }

  const body = await readJson(req);
  if (!body || typeof body !== "object") {
    return sendJson(res, 400, { error: "bad_request", message: "Send {\"token\": \"...\"} as JSON" });
  }

  if (!tokensMatch(body.token, config.siteToken)) {
    return sendJson(res, 401, { error: "unauthorized", message: "That token didn't match." });
  }

  return sendJson(
    res,
    200,
    { ok: true },
    { "Set-Cookie": cookieHeader(config.siteToken, isSecureRequest(req)) },
  );
}
