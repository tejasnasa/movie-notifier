import { useCallback, useEffect, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import {
  Toast,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  createToaster,
} from "@ui-sdk/react/toast";
import { getPosters, getWatchlist, saveWatchlist } from "./api.js";
import { ActivityPanel } from "./components/ActivityPanel.jsx";
import { MovieCard } from "./components/MovieCard.jsx";
import { MovieDialog } from "./components/MovieDialog.jsx";
import { RecipientsPanel } from "./components/RecipientsPanel.jsx";
import { UnlockGate } from "./components/UnlockGate.jsx";
import { AlertIcon, ExternalIcon, FilmIcon, GitHubIcon, PlusIcon } from "./components/icons.jsx";
import { blankMovie } from "./watchlist.js";

const REPO_URL = "https://github.com/tejasnasa/movie-notifier";

export default function App() {
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [doc, setDoc] = useState(null);
  const [posters, setPosters] = useState({});
  const [savedJson, setSavedJson] = useState("");
  const [storage, setStorage] = useState("");
  const [editor, setEditor] = useState(null);
  const [toaster] = useState(() => createToaster());

  const handleLocked = useCallback(() => setStatus("locked"), []);

  useEffect(() => () => toaster.dismiss(), [toaster]);

  async function load() {
    try {
      // Posters are cosmetic: a missing cache must never block the watchlist.
      const [data, posterData] = await Promise.all([
        getWatchlist(),
        getPosters().catch(() => null),
      ]);
      setError("");
      const nextDoc = { ...data.doc, recipients: data.doc.recipients || [] };
      setDoc(nextDoc);
      setPosters(posterData?.posters || {});
      setSavedJson(JSON.stringify(nextDoc));
      setStorage(data.storage || "");
      setStatus("ready");
    } catch (err) {
      if (err?.status === 401) {
        setStatus("locked");
        return;
      }
      setError(err?.message || "The watchlist could not be loaded.");
      setStatus("error");
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function start() {
      if (!cancelled) await load();
    }
    void start();
    return () => {
      cancelled = true;
    };
    // Run once; load reads no props or state it needs to react to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dirty = status === "ready" && doc !== null && JSON.stringify(doc) !== savedJson;

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    try {
      const data = await saveWatchlist(doc);
      setDoc(data.doc);
      setSavedJson(JSON.stringify(data.doc));
      setStorage(data.storage || "");
      const count = data.doc.movies.length;
      toaster.success("Watchlist saved", {
        description: `${count} movie${count === 1 ? "" : "s"} checked every 10 minutes.`,
      });
    } catch (err) {
      if (err?.status === 401) {
        setStatus("locked");
        return;
      }
      toaster.error("Couldn't save the watchlist", { description: err?.message || "Try again." });
    }
  }

  function discard() {
    if (!savedJson) return;
    setDoc(JSON.parse(savedJson));
  }

  function openAdd() {
    setEditor({ mode: "add", draft: blankMovie() });
  }

  function openEdit(movie) {
    setEditor({ mode: "edit", draft: structuredClone(movie) });
  }

  function commitMovie(movie) {
    setDoc((current) => {
      if (!current) return current;
      const exists = current.movies.some((item) => item.id === movie.id);
      return {
        ...current,
        movies: exists
          ? current.movies.map((item) => (item.id === movie.id ? movie : item))
          : [...current.movies, movie],
      };
    });
    setEditor(null);
  }

  function removeMovie(id) {
    setDoc((current) =>
      current ? { ...current, movies: current.movies.filter((movie) => movie.id !== id) } : current,
    );
  }

  if (status === "loading") {
    return (
      <main className="boot" aria-busy="true">
        <span className="boot-mark">
          <FilmIcon size={22} />
        </span>
        <p>Loading the watchlist…</p>
      </main>
    );
  }

  if (status === "locked") {
    return <UnlockGate onUnlocked={load} />;
  }

  if (status === "error") {
    return (
      <main className="gate">
        <section className="gate-card">
          <div className="gate-mark is-error" aria-hidden="true">
            <AlertIcon size={22} />
          </div>
          <p className="eyebrow">Something went wrong</p>
          <h1>Can't load the watchlist</h1>
          <p className="gate-copy">{error}</p>
          <Button data-variant="solid" onClick={load} className="gate-submit">
            Try again
          </Button>
        </section>
      </main>
    );
  }

  const movies = doc?.movies || [];
  const countLabel = `${movies.length} movie${movies.length === 1 ? "" : "s"}`;

  return (
    <div className="app">
      <header className="masthead">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <FilmIcon size={20} />
          </span>
          <div>
            <p className="eyebrow">BookMyShow watcher</p>
            <h1>Movie Notifier</h1>
          </div>
        </div>
        <div className="masthead-actions">
          <span className="status-pill">
            <span className="pulse" aria-hidden="true" />
            Checked every 10 minutes
          </span>
          <Button data-variant="solid" onClick={openAdd} className="add-button">
            <PlusIcon /> Add a movie
          </Button>
        </div>
      </header>

      <Tabs defaultValue="watchlist" className="views">
        <div className="views-nav">
          <TabsList aria-label="Views">
            <TabsTab value="watchlist">Watchlist</TabsTab>
            <TabsTab value="activity">Activity</TabsTab>
          </TabsList>
          <a
            className="repo-link"
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            title="Open the repository on GitHub"
          >
            <GitHubIcon size={14} />
            Repo
            <ExternalIcon size={11} className="repo-arrow" />
          </a>
        </div>

        <TabsPanel value="watchlist">
          <section className="intro" aria-labelledby="watchlist-heading">
            <div className="intro-copy">
              <h2 id="watchlist-heading">Your watchlist</h2>
              <p>
                {countLabel} tracked. We email you the moment BookMyShow opens tickets
                {doc?.city ? ` in ${doc.city}` : ""}.
              </p>
            </div>
            <div className="intro-controls">
              <Field className="city-field">
                <FieldLabel>City</FieldLabel>
                <Input
                  value={doc?.city || ""}
                  onValueChange={(value) => setDoc((current) => ({ ...current, city: value }))}
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </Field>
              <span className={dirty ? "save-state is-dirty" : "save-state"}>
                <span className="dot" aria-hidden="true" />
                {dirty ? "Unsaved changes" : "All changes saved"}
              </span>
            </div>
          </section>

          <RecipientsPanel
            recipients={doc?.recipients || []}
            onChange={(recipients) =>
              setDoc((current) => (current ? { ...current, recipients } : current))
            }
          />

          {movies.length === 0 ? (
            <section className="empty">
              <span className="empty-icon" aria-hidden="true">
                <FilmIcon size={26} />
              </span>
              <h3>No movies yet</h3>
              <p>Add a movie, pick the dates you'd go, and the watcher does the refreshing for you.</p>
              <Button data-variant="solid" onClick={openAdd}>
                <PlusIcon /> Add your first movie
              </Button>
            </section>
          ) : (
            <section className="movie-list" aria-label="Tracked movies">
              {movies.map((movie) => (
                <MovieCard
                  key={movie.id}
                  movie={movie}
                  poster={posters[movie.url]}
                  onEdit={openEdit}
                  onRemove={removeMovie}
                />
              ))}
            </section>
          )}
        </TabsPanel>

        <TabsPanel value="activity">
          <ActivityPanel onLocked={handleLocked} />
        </TabsPanel>
      </Tabs>

      <footer className="foot">
        <span>The watcher checks BookMyShow every 10 minutes and emails you when tickets open.</span>
        <span>
          {storage === "github"
            ? "Saved to watchlist.json in the repository."
            : storage === "file"
              ? "Saved to watchlist.json on this machine."
              : ""}
        </span>
      </footer>

      {dirty ? (
        <div className="save-bar" role="region" aria-label="Unsaved changes">
          <div className="save-bar-text">
            <span className="dot" aria-hidden="true" />
            Unsaved changes to your watchlist
          </div>
          <div className="save-bar-actions">
            <Button onClick={discard}>Discard</Button>
            <Button data-variant="solid" onClick={save} pendingAnnouncement="Saving watchlist">
              Save changes
            </Button>
          </div>
        </div>
      ) : null}

      {editor ? (
        <MovieDialog editor={editor} onClose={() => setEditor(null)} onCommit={commitMovie} />
      ) : null}

      <ToastRegion toaster={toaster} aria-label="Notifications" className="toast-region">
        {() => (
          <Toast>
            <div className="toast-copy">
              <ToastTitle />
              <ToastDescription />
            </div>
          </Toast>
        )}
      </ToastRegion>
    </div>
  );
}
