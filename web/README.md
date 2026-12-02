# Movie Notifier watchlist

A token-protected React app that edits the `watchlist.json` the hourly watcher
reads. Built with [ui-sdk](https://ui-sdk.dev) components, Vite and React 19.

```
src/                       the page
api/session.js             POST the access token, receive the HttpOnly cookie
api/watchlist.js           GET / PUT the watchlist
lib/auth.js                constant-time token check + cookie
lib/store.js               GitHub Contents API (Vercel) or watchlist.json (local)
lib/watchlist.js           normalization and validation shared by every write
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

```sh
npm install
cp .env.example .env.local     # set SITE_TOKEN
npm run dev                    # Vite :5173, API :8787
```

With no `GITHUB_TOKEN`, the API writes the repository's `watchlist.json`
directly, so a local edit shows up in the next `python main.py` run.

## Deploy

1. Vercel project from this repository, **Root Directory** `web`.
2. Set `SITE_TOKEN`, `GITHUB_TOKEN`, `GITHUB_REPO` in the project environment.
3. Open `https://<project>.vercel.app/?k=<SITE_TOKEN>` once and bookmark it.

The API commits `watchlist.json` with the GitHub Contents API. A save rewrites
the whole document, so it is a full-file commit rather than a partial patch.

## Tests

```sh
npm test
```

The suite covers the token gate, adding and saving a movie, the agent bridge
(every control has a name and an agent can fill the form), and the delete
confirmation marked `data-agent-confirm`.
