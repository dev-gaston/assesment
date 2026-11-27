# Performance & container optimisation

All numbers are measured, not estimated. Reproduce with:

```bash
docker run -d -p 8095:8080 -e COOKIE_SECURE=false ajaia-docs:latest
node scripts/bench.mjs http://localhost:8095 --seed 300
```

The benchmark seeds 300 documents of ~45 KB for one user, then runs autocannon (20 connections, 8 s) against each hot endpoint. Before and after were run with **identical flags, a fresh DB and no CPU limit**, on an Apple-silicon laptop under Docker Desktop.

## Results

| Endpoint | Before | After | Change |
|---|---|---|---|
| `GET /api/documents` (list of 300) | 393 req/s · p50 47 ms · p99 103 ms · 133 KB | **956 req/s · p50 19 ms · p99 31 ms · 11 KB** | **2.4× throughput, 3.3× lower p99, 12× less data** |
| `GET /api/documents/:id` (50 KB) | 3,601 req/s · p99 14 ms · 47 KB | 3,949 req/s · p99 9 ms · 2 KB¹ | +10%, much less data |
| `PATCH /api/documents/:id` (autosave) | 463 req/s · 47 KB response | **685 req/s · 1 KB response** | **+48%, 47× smaller response** |
| Unchanged 5 s poll of an open doc | 200 + full body | **304, no body** | Polling costs almost nothing |
| Initial JS on the wire | 310 KB (uncompressed) | **84 KB (brotli)** | −73% |
| Docker image | 274 MB | **187 MB** | −32% |
| Idle memory | 47 MB | 33 MB | −30% |
| Cold start (container → healthy) | 0.41 s | 0.45 s | Same |

¹ The benchmark body is repeated lorem ipsum, which compresses unusually well. Expect about 4× on real prose.

## What changed, and why

| # | Finding (how it was found) | Fix |
|---|---|---|
| 1 | **List was 10× slower than fetching a 50 KB doc.** Profiling showed reading the columns declared *after* `content` was 14× slower (2.26 ms vs 0.16 ms). SQLite stores large values in overflow pages and walks the chain to reach later columns. | Migration 2 moves bodies into `document_bodies`. Metadata rows are now tiny, and listing never touches bodies. Covered by a test that upgrades a real v1 database. |
| 2 | `EXPLAIN QUERY PLAN` showed `SCAN d` plus a temp B-tree sort: the `owner = ? OR shared` predicate defeated both indexes. | Two index-driven queries (owned / shared), which the response returns separately anyway. |
| 3 | Every request re-compiled its SQL, including the session lookup that runs on every API call. | Per-connection prepared-statement cache (`stmt()`). |
| 4 | `synchronous=FULL` (the default) fsyncs every commit. | `synchronous=NORMAL`, which is safe with WAL: an app crash can't lose data, only a power cut can lose the last few commits. |
| 5 | Autosave echoed the whole 50 KB body back on every save. | Saves return metadata only; the client merges in the content it just sent. |
| 6 | HTML sanitising ran *inside* the write transaction, holding SQLite's write lock during CPU work. | Sanitise first, then `BEGIN`. |
| 7 | No HTTP compression. | Brotli/gzip for the JSON API (quality 4: brotli q11 measured **180 ms** on the list payload versus 0.25 ms at q4). Static assets are **precompressed at build time** at maximum quality and served as-is, with no per-request CPU. |
| 8 | Polling re-downloaded unchanged documents. | `Cache-Control: private, no-cache` plus Express's ETag. The browser revalidates and gets `304`, verified in a real browser. |
| 9 | 3.7 MB of source maps shipped to production (and exposed the source). | Off by default; `SOURCEMAP=true` to opt in. |
| 10 | Image: Debian base, npm in the runtime, a Node process spawned for every healthcheck. | Alpine runtime, separate prod-deps stage, npm/yarn/corepack removed, busybox `wget` healthcheck, `tini` as PID 1, BuildKit npm cache. |

**Runtime hardening** (`docker-compose.yml`): read-only root filesystem, `cap_drop: ALL`, `no-new-privileges`, non-root user, 256 MB / 1 CPU limits, named volume for `/data`.

**Verified:** graceful shutdown in 0.25 s with exit code 0, and data (including sessions) survives a container restart.

## Further opportunities (not done, by expected value)

1. **Paginate the dashboard list.** It is still the most expensive endpoint because it serialises every document. Cursor pagination on `(updated_at, id)` makes it O(page). This matters beyond a few hundred docs per user.
2. **Replace polling with server-sent events.** One long-lived connection per open doc, pushing `{version}` on save, instead of a request every 5 s. This is the natural step before real-time collaboration (Yjs over WebSocket).
3. **Bundle the server with esbuild.** `node_modules` in the image is 30 MB (zod 8 MB, mammoth's dependency tree about 6 MB). A tree-shaken single-file bundle would take the image to about 160 MB. Deferred because of the bundling risk with pino and mammoth.
4. **Lazy-load the importer client-side and split a vendor chunk.** React/TanStack change less often than app code, so a separate chunk would survive deploys in the browser cache.
5. **Distroless base** (`gcr.io/distroless/nodejs24`): about 30 MB smaller still and no shell. That trades away `docker exec` debugging, so I kept Alpine.
6. **Move to Postgres** for multi-instance horizontal scaling (see ARCHITECTURE.md).
