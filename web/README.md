# Movie Notifier watchlist

A token-protected React app that edits the `watchlist.json` the hourly watcher
reads — the movies to track and the email addresses that get the alerts. Built
with [ui-sdk](https://ui-sdk.dev) components, Vite and React 19.

```
src/                       the page (Watchlist and Activity tabs)
api/session.js             POST the access token, receive the HttpOnly cookie
api/watchlist.js           GET / PUT the watchlist
api/activity.js            GET the alert and check log from state.json
api/posters.js             GET the cached BMS poster URL per movie
lib/auth.js                constant-time token check + cookie
lib/store.js               GitHub Contents API (Vercel) or local repository files
lib/watchlist.js           normalization and validation shared by every write
lib/activity.js            turns state.json into the Activity tab's data
scripts/dev.js             runs Vite and the API together
scripts/api-server.js      mounts api/*.js on plain http for local development
```

## Environment

| Variable | Required | What it is |
| --- | --- | --- |
| `SITE_TOKEN` | yes | The page's only password. Missing means every request is a `503`. |
| `GITHUB_TOKEN` | on Vercel | Fine-grained PAT with **Contents: Read and write** on the repository. |
| `GITHUB_REPO` | on Vercel | `owner/name`, e.g. `tejasnasa/movie-notifier`. |
| `GITHUB_BRANCH` | no | Defaults to `main`. |
| `WATCHLIST_FILE` | no | Local development only. Defaults to `../watchlist.json`. |

`web/.env.local` is gitignored. Vercel reads the same variables from the
project's environment settings.

## Auth

Three sources, checked in constant time against `SITE_TOKEN`:

1. `?k=TOKEN` once, which sets an `HttpOnly; SameSite=Strict` cookie and is
   then stripped from the address bar.
2. The cookie on later requests.
3. `Authorization: Bearer TOKEN` for scripts.

A missing `SITE_TOKEN` fails closed with `503`; a wrong token is `401`.

## Local development

No Docker and no GitHub setup needed — Node only:

```sh
npm install
cp .env.example .env.local     # set SITE_TOKEN
npm run dev                    # Vite :5173, API :8787
```

`npm run dev` prints a one-click URL (`http://127.0.0.1:5173/?k=<SITE_TOKEN>`)
that unlocks the page and sets the login cookie. Without it, open
`http://127.0.0.1:5173` and paste the token on the unlock screen.

With no `GITHUB_TOKEN` + `GITHUB_REPO`, the API writes the repository's
`watchlist.json` directly, so a local edit shows up in the next
`python main.py` run.

## Deploy

1. Vercel project from this repository, **Root Directory** `web`.
2. Set `SITE_TOKEN`, `GITHUB_TOKEN`, `GITHUB_REPO` in the project environment.
3. Open `https://<project>.vercel.app/?k=<SITE_TOKEN>` once and bookmark it.

The API commits `watchlist.json` with the GitHub Contents API. A save rewrites
the whole document, so it is a full-file commit rather than a partial patch.

## Alert emails

The **Alert emails** panel on the Watchlist tab edits the `recipients` list in
`watchlist.json`. Add as many addresses as you like; the watcher emails every
one of them on each alert. Recipients save with the rest of the watchlist, so
the usual **Save changes** button commits them. If the list is empty, the
watcher refuses to run rather than silently sending nothing.

## Activity tab

The Activity tab reads `state.json`, the file the watcher commits after each
run, through `GET /api/activity`. It shows the alert and heads-up emails the
watcher has recorded (one row per movie and date, with IST timestamps) and the
current status of every tracked date, including the last check error. It is a
view of what the watcher knows now, not a full mail archive, so an email sent
before the state file existed will not appear.

## Posters

The watcher caches each movie's BookMyShow poster URL in `state.json`
(`posters`, keyed by movie URL). `GET /api/posters` serves that map, and the
ticket stub on each card uses it. A movie with no cached poster — including one
added since the last watcher run — shows its initials; so does a CDN image that
fails to load.

## Tests

```sh
npm test
```

The suite covers the token gate, adding and saving a movie, adding and removing
alert emails, the agent bridge (every control has a name and an agent can fill
the form), the delete confirmation marked `data-agent-confirm`, both Activity
states (records and an empty log), and poster/initials fallback.
`lib/activity.test.js` covers the state-to-activity mapping.
