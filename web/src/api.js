export class ApiError extends Error {
  constructor(message, status = 0, code = "") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      ...options,
      headers: { Accept: "application/json", ...(options.headers || {}) },
    });
  } catch {
    throw new ApiError("Couldn't reach the server. Check your connection and try again.");
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    // A proxy or hosting error may answer with something that is not JSON.
  }

  if (!response.ok) {
    const fallback =
      response.status === 401
        ? "That token didn't match."
        : response.status === 503
          ? "This deployment is missing its configuration."
          : "The request failed.";
    throw new ApiError(body?.message || fallback, response.status, body?.error || "");
  }

  return body;
}

export function getWatchlist() {
  return request("/api/watchlist");
}

export function getActivity() {
  return request("/api/activity");
}

export function getPosters() {
  return request("/api/posters");
}

export function saveWatchlist(doc) {
  return request("/api/watchlist", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ doc }),
  });
}

export function unlock(token) {
  return request("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
}
