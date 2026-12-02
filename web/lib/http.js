const MAX_BODY_BYTES = 512 * 1024;

export function sendJson(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.end(JSON.stringify(body));
}

export function methodOf(req) {
  return String(req?.method || "GET").toUpperCase();
}

export async function readJson(req) {
  if (req?.body !== undefined) {
    if (req.body === null || req.body === "") return null;
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
    return parse(String(req.body));
  }
  if (typeof req?.on !== "function") return null;

  const raw = await new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on("data", (chunk) => {
      if (tooBig) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooBig = true;
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!tooBig) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", () => resolve(null));
  });
  return raw === null ? null : parse(raw);
}

function parse(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}
