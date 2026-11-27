# AI workflow note

## Tools used

- **Claude Code** (Anthropic, in VS Code) as an agentic pair programmer: scaffolding, implementation, running tests and driving a headless browser.
- **Playwright**, driven through the same agent, for E2E tests and screenshot-based visual review.

## Where AI materially sped things up

- **Boilerplate across many surfaces.** Express wiring, Zod schemas, CSS, and the test fixtures, including a hand-built minimal `.docx` (a ZIP holding WordprocessingML) so the importer is tested without binary fixtures in the repo.
- **Test breadth.** Once the role matrix and the conflict semantics were decided, generating the 35 server cases and the E2E flows was fast. Writing them by hand is usually what gets cut under time pressure.
- **API lookups.** Checking TipTap v3 and Zod v4 API changes by reading the installed `.d.ts` files, rather than relying on memory of older versions.

## What I changed or rejected

Each of these was caught by a test or by review, not assumed correct:

| AI-generated output | Problem | What I did |
|---|---|---|
| `z.email().trim().toLowerCase()` | In Zod v4, validation runs **before** the trim, so `" ALICE@x.dev "` was rejected | A server test caught it. Changed to normalise first, then `.pipe(z.email())`. |
| `queryClient.clear()` on login | Detached the auth provider's own `me` observer, so login returned 200 but the UI stayed on the sign-in page | **All 5 E2E tests failed.** Traced it with a browser network probe and replaced it with `removeQueries` that excludes `me`. |
| Disposing the save queue in an effect cleanup | React StrictMode runs cleanups on mount, which would kill autosave immediately in dev | Rejected in review. The queue now only flushes on unmount, so in-flight retries survive navigation. |
| Word count from `editor.storage.characterCount` | `undefined` on first render in TipTap 3, which crashed the editor page | Found by a browser smoke test. The count is now derived from the document text, and the extension dependency is gone. |
| `GET /auth/me` returning 401 when signed out | A red console error on every visit, and the client had to treat a normal state as an error | Changed the contract to `200 { user: null }`. |
| Vite 7 + latest React plugin | Peer-dependency conflict | Moved to Vite 8 rather than forcing `--legacy-peer-deps`. |
| Login rate limit (20/15 min) | Reviewers switching between demo accounts could lock themselves out | Now counts only failed attempts. |
| Benchmark script using autocannon's `path` option | autocannon has no top-level `path`, so every "API" benchmark silently hit `index.html` and reported 8,500 req/s | Spotted because 2 KB per response was impossible for a 300-doc list. Verified with curl, then fixed. |
| First Docker benchmark comparison | Compared a 1-CPU-capped container with an uncapped baseline, which made compression look like a regression | Re-ran both with identical flags before drawing conclusions. |
| HSTS + `upgrade-insecure-requests` always on | Breaks plain-HTTP local Docker runs | Tied to the `COOKIE_SECURE` setting. |

Things I decided myself rather than accepting a default: HTML over JSON storage, optimistic concurrency over CRDTs, 404 over 403 for unshared documents, and the import validation rules.

## How I verified correctness, UX and reliability

1. **Layered automated tests.** 41 API integration tests, 13 unit tests on the autosave engine (fake timers, controllable promises), and 5 Playwright flows. The Playwright flows use **two isolated browser contexts** to prove sharing, live permission changes and conflicts between real sessions.
2. **E2E runs the production build** (`npm run build && npm start`), the same artefact that ships, against a fresh database per run, and also against the Docker container (`npm run test:e2e:docker`).
3. **Visual review.** Captured screenshots of every screen, including a 390 px mobile viewport, and inspected them (`docs/screenshots/`).
4. **Typechecking** with `strict` and `noUncheckedIndexedAccess` on both packages.
5. **Manual probes.** curl for headers and cookies; a headless-browser script logging console errors and network activity when something failed without an error message.
