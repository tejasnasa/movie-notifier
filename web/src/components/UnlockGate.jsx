import { useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { Field, FieldError, FieldLabel } from "@ui-sdk/react/field";
import {
  PasswordInput,
  PasswordInputControl,
  PasswordInputToggle,
} from "@ui-sdk/react/password-input";
import { unlock } from "../api.js";
import { EyeIcon, EyeOffIcon, LockIcon } from "./icons.jsx";

export function UnlockGate({ onUnlocked }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!token.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await unlock(token.trim());
      await onUnlocked();
    } catch (err) {
      setError(err?.status === 401 ? "That token didn't match. Try again." : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="gate">
      <section className="gate-card">
        <div className="gate-mark" aria-hidden="true">
          <LockIcon size={22} />
        </div>
        <p className="eyebrow">Private watchlist</p>
        <h1>Unlock the tracker</h1>
        <p className="gate-copy">
          This page edits the movie list your BookMyShow watcher reads. Enter the access token to
          continue.
        </p>

        <form className="gate-form" onSubmit={submit} noValidate>
          <Field name="token" invalid={error ? true : undefined}>
            <FieldLabel>Access token</FieldLabel>
            <PasswordInput
              name="token"
              value={token}
              onValueChange={(value) => {
                setToken(value);
                if (error) setError("");
              }}
              autoComplete="current-password"
              required
            >
              <PasswordInputControl placeholder="Paste your token" />
              <PasswordInputToggle aria-label="Show token">
                {(state) => (state.visible ? <EyeOffIcon /> : <EyeIcon />)}
              </PasswordInputToggle>
            </PasswordInput>
            <FieldError>{error || "Enter the token from the deployment's environment."}</FieldError>
          </Field>

          <Button type="submit" data-variant="solid" className="gate-submit" disabled={busy || !token.trim()}>
            {busy ? "Unlocking…" : "Unlock"}
          </Button>
        </form>

        <p className="gate-hint">
          Tip: open the site once with <code>?k=YOUR_TOKEN</code> and the browser keeps a cookie
          instead.
        </p>
      </section>
    </main>
  );
}
