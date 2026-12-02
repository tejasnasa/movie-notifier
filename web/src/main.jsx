import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@ui-sdk/core/web.css";
import "./styles.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
