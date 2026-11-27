# Submission

## Included

| Item | Location |
|---|---|
| Source code | `server/` (API), `client/` (web app), `e2e/` (browser tests) |
| Setup and run instructions | [`README.md`](README.md) |
| Architecture note | [`ARCHITECTURE.md`](ARCHITECTURE.md) |
| AI workflow note | [`AI_WORKFLOW.md`](AI_WORKFLOW.md) |
| This file | `SUBMISSION.md` |
| Walkthrough video URL | [`VIDEO_URL.txt`](VIDEO_URL.txt) |
| Screenshots | [`docs/screenshots/`](docs/screenshots) |
| Deployment config | `Dockerfile`, `docker-compose.yml`, `render.yaml` |
| Performance report | [`PERFORMANCE.md`](PERFORMANCE.md) (measured before/after) |
| Automated tests | `server/test/` (41), `client/src/**/*.test.ts` (13), `e2e/` (5 flows) |

## Status

**Working end to end:**

- Creating, renaming, editing, autosaving, reopening and deleting documents.
- Rich text: bold, italic, underline, strikethrough, H1–H3, bulleted and numbered lists, quote, code, links.
- Import of `.txt`, `.md` and `.docx`, either as a new document or inserted into the open one.
- Sharing with **Can edit** and **Can view** roles: change, revoke, leave. Owned and shared documents are listed separately.
- Edit-conflict detection and resolution.
- Other people's edits and permission changes reach an open document within about 5 seconds.
- Markdown and HTML export.
- Persistence in SQLite.

**Stretch work done:** role-based permissions beyond basic access (editor/viewer), and export to Markdown.

**Incomplete or deliberately cut:**

- True real-time co-editing (simultaneous typing in one document) and live cursors.
- Version history UI.
- Images and attachments in documents.
- PDF export.