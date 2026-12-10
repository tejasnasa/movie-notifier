import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@ui-sdk/core/web.css";
import "./styles.css";
import { unlock } from "./api.js";
import App from "./App.jsx";

const params = new URLSearchParams(window.location.search);
const bookmarkToken = params.get("k");
if (bookmarkToken) {
  params.delete("k");
  const query = params.toString();
  window.history.replaceState(
    {},
    "",
    `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
  );
  try {
    await unlock(bookmarkToken);
  } catch {
    // The gate shown by App handles an invalid bookmark token.
  }
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
