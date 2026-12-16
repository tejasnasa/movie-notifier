import { useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { isEmail } from "../watchlist.js";
import { PlusIcon, XIcon } from "./icons.jsx";

const MAX_RECIPIENTS = 20;

export function RecipientsPanel({ recipients, onChange }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");

  function add() {
    const address = email.trim();
    if (!address) return;
    if (!isEmail(address)) {
      setError("That isn't an email address.");
      return;
    }
    if (recipients.some((entry) => entry.toLowerCase() === address.toLowerCase())) {
      setError("That address is already on the list.");
      return;
    }
    if (recipients.length >= MAX_RECIPIENTS) {
      setError(`Add at most ${MAX_RECIPIENTS} addresses.`);
      return;
    }
    onChange([...recipients, address]);
    setEmail("");
    setError("");
  }

  function remove(address) {
    onChange(recipients.filter((entry) => entry !== address));
  }

  return (
    <section className="recipients" aria-labelledby="recipients-heading">
      <div className="recipients-head">
        <h3 id="recipients-heading">Alert emails</h3>
        <span className="recipients-count">
          {recipients.length} address{recipients.length === 1 ? "" : "es"}
        </span>
      </div>
      <p className="recipients-sub">
        Every alert goes to all of these addresses, so add as many people as you like.
      </p>

      <form
        className="recipient-add"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
        noValidate
        autoComplete="off"
      >
        <Field name="recipient" invalid={error ? true : undefined}>
          <FieldLabel>Email address</FieldLabel>
          <Input
            type="email"
            value={email}
            onValueChange={(value) => {
              setEmail(value);
              if (error) setError("");
            }}
            placeholder="you@example.com"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <FieldDescription>Saved with your watchlist and read by the watcher.</FieldDescription>
          {error ? <FieldError match>{error}</FieldError> : null}
        </Field>
        <Button type="submit" className="recipient-add-button" disabled={!email.trim()}>
          <PlusIcon /> Add email
        </Button>
      </form>

      {recipients.length > 0 ? (
        <ul className="recipient-list" aria-label="Alert recipients">
          {recipients.map((address) => (
            <li key={address} className="chip recipient-chip">
              <span>{address}</span>
              <Button
                type="button"
                className="chip-remove"
                aria-label={`Remove ${address}`}
                onClick={() => remove(address)}
              >
                <XIcon size={13} />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="field-hint">
          No recipients yet. Add at least one address or the watcher cannot send alerts.
        </p>
      )}
    </section>
  );
}
