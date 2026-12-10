import { useState } from "react";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@ui-sdk/react/alert-dialog";
import { Button } from "@ui-sdk/react/button";
import {
  ExternalIcon,
  PencilIcon,
  TrashIcon,
} from "./icons.jsx";
import { formatDate, initials, theaterLabel, theatersOf, todayIso } from "../watchlist.js";

export function MovieCard({ movie, onEdit, onRemove, poster }) {
  const theaters = theatersOf(movie);
  const today = todayIso();
  const nextDate = movie.dates.find((date) => date >= today);
  const [failedPoster, setFailedPoster] = useState("");
  const showPoster = Boolean(poster) && poster !== failedPoster;

  return (
    <article className="movie-card">
      <div className={showPoster ? "ticket-stub has-poster" : "ticket-stub"} aria-hidden="true">
        {showPoster ? (
          <>
            <div className="stub-poster-frame">
              <img
                className="stub-poster"
                src={poster}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setFailedPoster(poster)}
              />
            </div>
            <span className="stub-count stub-count-badge">
              {movie.dates.length} {movie.dates.length === 1 ? "date" : "dates"}
            </span>
          </>
        ) : (
          <>
            <span className="stub-initials">{initials(movie.name) || "?"}</span>
            <span className="stub-count">
              {movie.dates.length} {movie.dates.length === 1 ? "date" : "dates"}
            </span>
          </>
        )}
      </div>

      <div className="movie-body">
        <div className="movie-heading">
          <h3>{movie.name}</h3>
          <a className="bms-link" href={movie.url} target="_blank" rel="noreferrer noopener">
            BookMyShow <ExternalIcon size={13} />
          </a>
        </div>

        <div className="movie-meta">
          <span className="meta-label">Dates</span>
          <div className="chips">
            {movie.dates.map((date) => (
              <span
                className={
                  date === nextDate
                    ? "chip chip-date chip-next"
                    : date < today
                      ? "chip chip-date chip-past"
                      : "chip chip-date"
                }
                key={date}
              >
                {formatDate(date)}
              </span>
            ))}
          </div>
        </div>

        <div className="movie-meta">
          <span className="meta-label">Theaters</span>
          <div className="chips">
            {theaters.length === 0 ? (
              <span className="chip chip-muted">Any theater</span>
            ) : (
              theaters.map((theater) => (
                <span className="chip" key={`${theater.match}|${theater.format || ""}`}>
                  {theaterLabel(theater)}
                  {theater.format ? <span className="chip-note"> · {theater.format}</span> : null}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="card-actions">
          <Button
            className="icon-button"
            aria-label={`Edit ${movie.name}`}
            onClick={() => onEdit(movie)}
          >
            <PencilIcon />
          </Button>

          <AlertDialog
            onOpenChange={(open, details) => {
              if (!open && details?.returnValue === "confirm") onRemove(movie.id);
            }}
          >
            <AlertDialogTrigger
              className="icon-button destructive-icon"
              aria-label={`Remove ${movie.name}`}
            >
              <TrashIcon />
            </AlertDialogTrigger>
            <AlertDialogBackdrop />
            <AlertDialogContent className="confirm-dialog">
              <div className="dialog-stack">
                <AlertDialogTitle>Remove {movie.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  The watcher will stop checking BookMyShow for this movie. You can add it again
                  later.
                </AlertDialogDescription>
              </div>
              <div className="dialog-actions">
                <AlertDialogClose>Keep it</AlertDialogClose>
                <AlertDialogClose
                  data-variant="destructive"
                  value="confirm"
                  data-agent-confirm={`Removes ${movie.name} from the watchlist`}
                >
                  Remove movie
                </AlertDialogClose>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
    </article>
  );
}
