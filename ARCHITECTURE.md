# Architecture note

## What I optimised for

The brief rewards depth in a few areas over shallow coverage. I picked the areas where a real document product earns or loses trust:

1. **Never lose or silently overwrite someone's writing.** That covers autosave, retries and conflict detection.
2. **Access control that is correct by construction.** One permission table, enforced on the server, with tests for every cell.
3. **Untrusted content stays safe.** Typed and imported content go through the same sanitizer before anything is stored.

Real-time co-editing (CRDT/OT) was deliberately cut. It is the single most expensive Google Docs feature and would have taken the whole timebox. Optimistic concurrency plus 5-second polling covers the realistic "two people in one doc" case, and nothing gets lost.

## Shape

```
Browser ──► Express (one process, one port) ──► SQLite (WAL; metadata + bodies in separate tables)
            ├── /api/*   JSON API
            └── /*       built React SPA (hashed assets cached 1y; index.html no-cache)
```

There is one deployable unit and no CORS: the cookie, the API and the SPA share an origin. That is the simplest thing that is also secure.

| Layer | Choice | Why |
|---|---|---|
| Editor | **TipTap 3** (ProseMirror) | A schema-based editor: output is structured, so what the toolbar can make is exactly what the server allows. |
| Client state | **TanStack Query** | Caching, refetch-on-focus and polling for free; query keys are centralised in `api/hooks.ts`. |
| API | **Express 5 + Zod** | Async errors propagate natively; every body and param is schema-validated. |
| DB | **SQLite via `node:sqlite`** | No native build step and no external service for reviewers to pay for or provision. Uses WAL, foreign keys and forward-only migrations via `user_version`. |
| Auth | Server-side sessions | Random 256-bit token in an httpOnly, SameSite=Lax cookie. Only the **SHA-256 of the token** is stored, so a leaked DB cannot be replayed. Passwords use scrypt. |

## Key decisions

**Storage format: sanitized HTML, not ProseMirror JSON.** Imports (`.md` and `.docx`) naturally produce HTML. The editor reads and writes HTML losslessly for its schema, and exporting is trivial. The sanitizer allowlist in `server/src/lib/html.ts` mirrors the editor schema exactly, so formatting round-trips and nothing else is ever stored. The trade-off: JSON would make server-side structural queries easier. That isn't needed at this scope.

**Concurrency: optimistic, version-checked writes.** `UPDATE … WHERE id = ? AND version = ?` is atomic. Zero rows changed means someone else saved first, so the server returns a `409` that includes who saved and when. The client keeps the user's edits, and the user picks **Keep mine** or **Load their version**. Two clients can never silently overwrite each other.

**Autosave engine is plain TypeScript** (`client/src/lib/saveQueue.ts`), not code inside a React effect. It debounces, merges title and content edits field by field, keeps at most one request in flight, retries network and 5xx errors with exponential backoff, and pauses on conflicts and 4xx errors. Keeping it out of React made it unit-testable with fake timers, and that testing caught real edge cases.

**Access control in one table** (`server/src/services/access.ts`). The role (owner/editor/viewer) is derived in SQL in the same query that fetches the document, and every mutation calls `authorize(doc, user, action)`. Documents you can't see return **404, not 403**, so their existence isn't leaked. Owners manage sharing; collaborators can only remove themselves.

**Import pipeline** (`server/src/services/importer.ts`). The converter is chosen by file extension, and the bytes are then validated, because browser MIME types are unreliable:

- `.txt` and `.md` must be valid UTF-8 (a strict decoder rejects binary files).
- `.docx` must start with the ZIP magic bytes before it reaches mammoth.

Everything ends up in the same sanitizer. Uploads are held in memory with a 5 MB cap and are never written to disk.

**Defence in depth.**

- **CSP:** `script-src 'self'`.
- **CSRF:** a custom `X-Requested-With` header is required on every mutation, on top of SameSite cookies.
- **Brute force:** login is rate-limited, counting only failed attempts.
- **Timing:** login takes the same time for unknown emails and wrong passwords.
- **Request limits:** JSON body and upload size are capped.

## Deliberately deprioritised

- **Real-time co-editing and cursors.** The upgrade path is Yjs plus TipTap's Collaboration extension over a WebSocket, with the CRDT document stored next to (or instead of) the HTML.
- **Version history.** The `version` column is already there. Next step: an append-only `document_revisions` table written in the same transaction as each save.
- **Images and attachments.** These need object storage, which is out of scope for a free deploy with no external dependencies.
- **Shared types package.** Client types are a hand-kept mirror of the server's (`client/src/api/types.ts`). At this size the duplication is cheaper than a build step. With more time I'd generate them from the Zod schemas.
- **Orgs, invites for unregistered emails, password reset, email notifications.**

## Performance

Measured and optimised; see [PERFORMANCE.md](PERFORMANCE.md). The headline: listing went from 393 to 956 req/s with p99 from 103 to 31 ms after moving bodies into their own table (SQLite overflow pages made every column after `content` expensive to read). Saves no longer echo the body, polls of unchanged docs are `304`s, and the Docker image went from 274 to 187 MB.

## Scaling path

SQLite on one node handles an internal tool comfortably. The data access sits behind service classes with plain SQL, so moving to Postgres is a driver swap plus minor syntax changes. Sessions already live in the database. Running more than one app instance needs two things: that Postgres move, and a shared store (e.g. Redis) for the login rate limiter, which is currently in-memory.
