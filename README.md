# Ajaia Docs

A lightweight collaborative document editor: rich-text editing with autosave, file import, and owner/editor/viewer sharing.

**Live demo:** `<LIVE_URL>` (free tier; the first request after idle can take ~30 s to wake up)

## Demo accounts

All demo accounts use the password **`password123`**. The login page also has one-click buttons for each.

| User | Email | What they see |
|---|---|---|
| Alice Johnson | `alice@ajaia.dev` | Owns **"Welcome to Ajaia Docs"**, which is shared with Bob and Carol |
| Bob Martinez | `bob@ajaia.dev` | **Editor** on Alice's doc; owns "Q3 planning notes" (not shared) |
| Carol Chen | `carol@ajaia.dev` | **Viewer** on Alice's doc (read-only) |

**To test sharing:** open the app in a normal window as Alice and in a private/incognito window as Bob or Carol. Edits by one user show up in the other's open document within about 5 seconds, and permission changes apply without a reload.

## Features

| Area | What works |
|---|---|
| **Documents** | Create, rename (inline title), edit, delete (owner only), and reopen. Dashboard tabs for *All / Owned by me / Shared with me*, with a text preview, a role badge and the time of the last edit. |
| **Editor** | Bold, italic, underline, strikethrough, Heading 1–3, bulleted and numbered lists, quote, code block, divider, links, undo/redo. Keyboard shortcuts, plus `⌘/Ctrl+S` to save immediately. |
| **Saving** | Autosaves 0.8 s after you stop typing. The status reads *Saving… / Saved / Offline, retrying / Edit conflict*. You get a warning if you try to close the tab with unsaved changes. |
| **Concurrent edits** | Every save includes the version it was based on. If someone else saved first, the server rejects the save (409) instead of overwriting their work, and you choose **Keep mine** or **Load their version**. |
| **File import** | **`.txt`, `.md`, `.docx`, up to 5 MB.** *Import file* on the dashboard creates a new document. *Insert file* in the editor inserts the file's content at the cursor. Headings, bold, italic, underline, lists and links are preserved. Images in `.docx` files are dropped, and the user is told. |
| **Sharing** | The owner shares by email as **Can edit** or **Can view**, can change the role, and can revoke access. Collaborators can *Leave* a document. Viewers get a read-only editor with no toolbar. |
| **Export** | Download as Markdown or HTML. |
| **Auth** | Email/password sign-in and registration, with server-side sessions in an httpOnly cookie. |

## Running locally

Requirements: **Node.js ≥ 22.13** (the app uses Node's built-in `node:sqlite`, so there are no native modules to compile).

```bash
npm install
npm run dev          # API on :4000, web on http://localhost:5173 (proxies /api)
```

The SQLite database is created at `server/data/ajaia-docs.db`, and the demo users are seeded on first boot. Delete that file to reset.

**Production build** (one process serves both the API and the static client):

```bash
npm run build
CLIENT_DIST=../client/dist COOKIE_SECURE=false npm start   # http://localhost:4000
```

**Docker (recommended):**

```bash
docker compose up --build        # http://localhost:8080  (data persists in the `ajaia-data` volume)
npm run test:e2e:docker          # run the browser E2E suite against the container
docker compose down              # stop (add -v to wipe data)
```

The image is a multi-stage Alpine build (187 MB, non-root, no npm, tini as PID 1). Compose runs it with a read-only root filesystem, dropped capabilities and memory/CPU limits. Plain `docker build -t ajaia-docs . && docker run -p 8080:8080 -e COOKIE_SECURE=false -v ajaia-data:/data ajaia-docs` works too.

### Configuration

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `4000` (`8080` in Docker) | |
| `DATABASE_PATH` | `./data/ajaia-docs.db` | Use `:memory:` for throwaway runs |
| `CLIENT_DIST` | unset | Path to the built client; when set, the server serves the SPA |
| `SEED_DEMO_DATA` | `true` | Seeds only an empty database |
| `COOKIE_SECURE` | `true` in production | Set `false` only for plain-HTTP local runs |
| `SESSION_TTL_DAYS` | `14` | |
| `LOG_LEVEL` | `info` | Structured JSON logs (pino) |

## Tests

```bash
npm test                 # server integration tests (41) + client unit tests (13)
npm run test:e2e         # Playwright: 5 browser flows against a fresh production build
npm run test:e2e:docker  # the same flows against the running Docker container
node scripts/bench.mjs http://localhost:8080   # API load benchmark (see PERFORMANCE.md)
```

- **Server** (`server/test`, Vitest + Supertest, in-memory SQLite): auth, CSRF, the full role matrix, 404-not-403 for unshared documents, optimistic-concurrency conflicts, HTML sanitization (XSS), `.txt`/`.md`/`.docx` import including malformed and oversized files, upgrading a v1 database with no data loss, and HTTP caching/compression behaviour (brotli assets, `304` on unchanged polls).
- **Client** (`client/src/**/*.test.ts`): the autosave engine (debouncing, merging edits, one request in flight at a time, retry with backoff, pausing on a conflict) and upload validation.
- **E2E** (`e2e/`): formatting survives a reload; view → edit permission upgrade across two live sessions; the conflict banner; import; route protection.

## Deployment

The repo includes a `Dockerfile` and a Render Blueprint (`render.yaml`). On Render: **New → Blueprint →** select the repo. Any Docker host (Fly.io, Railway, Cloud Run) works the same way: expose `PORT` and mount a volume at `/data` for persistence.

> On Render's free plan the disk is ephemeral, so documents reset on redeploy or spin-down and the demo data is re-seeded. That is acceptable for a review build. For durable data, attach a disk (see `render.yaml`) or move to Postgres (see ARCHITECTURE.md).

## Project layout

```
server/   Express 5 API (TypeScript): config, db/migrations, services (domain), http (routes/validation)
client/   React 19 + Vite + TipTap 3 + TanStack Query
e2e/      Playwright specs
docs/     Screenshots
scripts/  bench.mjs (API load benchmark)
```

More detail: [ARCHITECTURE.md](ARCHITECTURE.md) · [PERFORMANCE.md](PERFORMANCE.md) · [AI_WORKFLOW.md](AI_WORKFLOW.md) · [SUBMISSION.md](SUBMISSION.md)
