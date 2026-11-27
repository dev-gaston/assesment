/**
 * Append-only list. Never edit a shipped migration; add a new one instead.
 */
export const migrations: string[] = [
  `
  CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE sessions (
    token_hash  TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at  TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);

  CREATE TABLE documents (
    id          TEXT PRIMARY KEY,
    owner_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    content     TEXT NOT NULL DEFAULT '',
    -- Denormalised plain-text preview so listing never loads full bodies.
    snippet     TEXT NOT NULL DEFAULT '',
    version     INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX idx_documents_owner ON documents(owner_id, updated_at DESC);

  CREATE TABLE document_shares (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role        TEXT NOT NULL CHECK (role IN ('editor','viewer')),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (document_id, user_id)
  );
  CREATE INDEX idx_shares_user ON document_shares(user_id);
  `,
  // 2: Move bodies out of the documents table. SQLite stores large values in
  //    overflow pages, and any column declared after "content" (snippet,
  //    version, updated_at) could only be read by walking that chain. Listing
  //    300 docs of 50 KB measured 14x slower than reading columns before it.
  //    Metadata rows are now tiny and listing never touches bodies.
  `
  CREATE TABLE document_bodies (
    document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    content     TEXT NOT NULL DEFAULT ''
  );
  INSERT INTO document_bodies (document_id, content) SELECT id, content FROM documents;
  ALTER TABLE documents DROP COLUMN content;
  `,
];
