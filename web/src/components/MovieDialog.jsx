import { useState } from "react";
import { Button } from "@ui-sdk/react/button";
import {
  Calendar,
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from "@ui-sdk/react/calendar";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Field, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { isBmsUrl, theaterLabel } from "../watchlist.js";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, XIcon } from "./icons.jsx";

export function MovieDialog({ editor, onClose, onCommit }) {
  const [draft, setDraft] = useState(editor.draft);
  const [errors, setErrors] = useState({});
  const [theaterText, setTheaterText] = useState("");
  const [formatText, setFormatText] = useState("");
  const isNew = editor.mode === "add";

  function setField(key, value) {
    setDraft((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  }

  function addTheater() {
    const label = theaterText.trim();
    if (!label) return;
    const match = label.toLowerCase();
    const format = formatText.trim().toLowerCase();
    const exists = draft.theaters.some(
      (entry) => entry.match === match && (entry.format || "") === format,
    );
    if (!exists) {
      setDraft((current) => ({
        ...current,
        theaters: [...current.theaters, { match, label, ...(format ? { format } : {}) }],
      }));
    }
    setTheaterText("");
    setFormatText("");
  }

  function removeTheater(entry) {
    setDraft((current) => ({
      ...current,
      theaters: current.theaters.filter(
        (item) => !(item.match === entry.match && (item.format || "") === (entry.format || "")),
      ),
    }));
  }

  function commit(event) {
    event.preventDefault();
    const next = {
      ...draft,
      name: draft.name.trim(),
      url: draft.url.trim(),
      dates: [...new Set(draft.dates)].sort(),
    };
    const problems = {};
    if (!next.name) problems.name = "Give the movie a name.";
    if (!next.url) problems.url = "Paste the BookMyShow link.";
    else if (!isBmsUrl(next.url)) problems.url = "That isn't a BookMyShow link.";
    if (next.dates.length === 0) problems.dates = "Pick at least one date to watch.";

    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      return;
    }
    onCommit(next);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogBackdrop />
      <DialogContent className="movie-dialog">
        <form className="movie-form" onSubmit={commit} noValidate autoComplete="off">
          <div className="dialog-stack">
            <DialogTitle>{isNew ? "Add movie" : "Edit movie"}</DialogTitle>
            <DialogDescription>
              The watcher checks these dates on BookMyShow every 10 minutes and emails you when
              tickets open.
            </DialogDescription>
          </div>

          <div className="form-grid">
            <Field name="name" invalid={errors.name ? true : undefined}>
              <FieldLabel>Movie name</FieldLabel>
              <Input
                value={draft.name}
                onValueChange={(value) => setField("name", value)}
                placeholder="Dune: Part Three"
              />
              <FieldError>{errors.name || "The name shown in alerts."}</FieldError>
            </Field>

            <Field name="url" invalid={errors.url ? true : undefined}>
              <FieldLabel>BookMyShow link</FieldLabel>
              <Input
                type="url"
                value={draft.url}
                onValueChange={(value) => setField("url", value)}
                placeholder="https://in.bookmyshow.com/movies/…"
                autoCapitalize="none"
                spellCheck={false}
              />
              <FieldError>{errors.url || "Copy the movie page URL."}</FieldError>
            </Field>
          </div>

          <div className="form-block">
            <span className="block-label">Release dates</span>
            <Calendar
              mode="multiple"
              value={draft.dates}
              onValueChange={(value) => {
                setField("dates", Array.isArray(value) ? value : []);
              }}
              aria-label="Release dates"
              aria-describedby={errors.dates ? "dates-error" : undefined}
              className="calendar"
            >
              <div className="calendar-head">
                <CalendarPrevious data-variant="ghost" aria-label="Previous month">
                  <ChevronLeftIcon />
                </CalendarPrevious>
                <CalendarHeading />
                <CalendarNext data-variant="ghost" aria-label="Next month">
                  <ChevronRightIcon />
                </CalendarNext>
              </div>
              <CalendarGrid>
                <CalendarWeekdays>
                  {(index) => <CalendarWeekday index={index} />}
                </CalendarWeekdays>
                <CalendarWeeks>
                  {(cell) => <CalendarDay value={cell.date} />}
                </CalendarWeeks>
              </CalendarGrid>
            </Calendar>
            {errors.dates ? (
              <p className="field-error-text" id="dates-error">
                {errors.dates}
              </p>
            ) : (
              <p className="field-hint">
                {draft.dates.length > 0
                  ? `${draft.dates.length} date${draft.dates.length === 1 ? "" : "s"} selected.`
                  : "Pick every date you'd go. Dates that have passed are skipped by the watcher."}
              </p>
            )}
          </div>

          <div className="form-block">
            <span className="block-label">Theaters</span>
            <div className="theater-add">
              <Field name="theater">
                <FieldLabel>Venue name or part of it</FieldLabel>
                <Input
                  value={theaterText}
                  onValueChange={setTheaterText}
                  placeholder="priya"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addTheater();
                    }
                  }}
                />
              </Field>
              <Field name="format">
                <FieldLabel>Screen format (optional)</FieldLabel>
                <Input
                  value={formatText}
                  onValueChange={setFormatText}
                  placeholder="pxl"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addTheater();
                    }
                  }}
                />
              </Field>
              <Button type="button" onClick={addTheater} className="theater-add-button" disabled={!theaterText.trim()}>
                <PlusIcon /> Add theater
              </Button>
            </div>
            <p className="field-hint">
              Leave this empty to watch every theater. Add a screen format only when a venue must
              show that format.
            </p>

            {draft.theaters.length > 0 ? (
              <ul className="theater-list" aria-label="Chosen theaters">
                {draft.theaters.map((entry) => (
                  <li key={`${entry.match}|${entry.format || ""}`} className="chip theater-chip">
                    <span>
                      {theaterLabel(entry)}
                      {entry.format ? <span className="chip-note"> · {entry.format}</span> : null}
                    </span>
                    <Button
                      type="button"
                      className="chip-remove"
                      aria-label={`Remove ${theaterLabel(entry)}${entry.format ? ` ${entry.format}` : ""}`}
                      onClick={() => removeTheater(entry)}
                    >
                      <XIcon size={13} />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="dialog-actions">
            <DialogClose type="button">Cancel</DialogClose>
            <Button type="submit" data-variant="solid">
              Save movie
            </Button>
          </div>
        </form>

        <DialogClose type="button" className="dialog-x icon-button" aria-label="Close dialog">
          <XIcon />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
