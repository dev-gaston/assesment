import { LIMITS } from '../config.js';
import { stmt, transaction, type Db } from '../db/database.js';
import { badRequest, conflict, forbidden, notFound, payloadTooLarge } from '../lib/errors.js';
import { htmlToSnippet, sanitizeDocumentHtml } from '../lib/html.js';
import { newId } from '../lib/ids.js';
import { can, capabilities, type Action, type Role, type ShareRole } from './access.js';
import type { User, UserRepository } from './users.js';

export interface PersonRef {
  id: string;
  name: string;
  email: string;
}

export interface DocumentSummary {
  id: string;
  title: string;
  snippet: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  owner: PersonRef;
  role: Role;
}

/** Everything about a document except its body: what a save returns. */
export interface DocumentMeta extends DocumentSummary {
  updatedBy: PersonRef | null;
  capabilities: Record<Action, boolean>;
}

export interface DocumentDetail extends DocumentMeta {
  content: string;
}

export interface Collaborator extends PersonRef {
  role: Role;
}

interface DocRow {
  id: string;
  title: string;
  snippet: string;
  version: number;
  created_at: string;
  updated_at: string;
  owner_id: string;
  owner_name: string;
  owner_email: string;
  role: Role;
}

interface DocDetailRow extends DocRow {
  content?: string;
  updated_by_id: string | null;
  updated_by_name: string | null;
  updated_by_email: string | null;
}

const SUMMARY_COLS = `
  d.id, d.title, d.snippet, d.version, d.created_at, d.updated_at,
  o.id AS owner_id, o.name AS owner_name, o.email AS owner_email`;

/**
 * Two index-driven queries instead of one `owner = ? OR shared` query: the OR
 * defeats both indexes and forces a full scan plus a temp sort. Owned rows come
 * pre-sorted from idx_documents_owner(owner_id, updated_at DESC).
 */
const OWNED_SQL = `
  SELECT ${SUMMARY_COLS}, 'owner' AS role
    FROM documents d JOIN users o ON o.id = d.owner_id
   WHERE d.owner_id = $userId
   ORDER BY d.updated_at DESC`;

const SHARED_SQL = `
  SELECT ${SUMMARY_COLS}, s.role AS role
    FROM document_shares s
    JOIN documents d ON d.id = s.document_id
    JOIN users o ON o.id = d.owner_id
   WHERE s.user_id = $userId
   ORDER BY d.updated_at DESC`;

/**
 * Single document plus the caller's role, derived in SQL so access is never
 * decided from a row the caller should not have seen.
 */
const detailSql = (withBody: boolean) => `
  SELECT ${SUMMARY_COLS}${withBody ? ', b.content' : ''},
         CASE WHEN d.owner_id = $userId THEN 'owner' ELSE s.role END AS role,
         ub.id AS updated_by_id, ub.name AS updated_by_name, ub.email AS updated_by_email
    FROM documents d
    JOIN users o ON o.id = d.owner_id
    ${withBody ? 'JOIN document_bodies b ON b.document_id = d.id' : ''}
    LEFT JOIN document_shares s ON s.document_id = d.id AND s.user_id = $userId
    LEFT JOIN users ub ON ub.id = d.updated_by
   WHERE d.id = $docId AND (d.owner_id = $userId OR s.user_id IS NOT NULL)`;
const DETAIL_SQL = detailSql(true);
const META_SQL = detailSql(false);

const toSummary = (r: DocRow): DocumentSummary => ({
  id: r.id,
  title: r.title,
  snippet: r.snippet,
  version: r.version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  owner: { id: r.owner_id, name: r.owner_name, email: r.owner_email },
  role: r.role,
});

export const UNTITLED = 'Untitled document';

export class DocumentService {
  constructor(
    private readonly db: Db,
    private readonly users: UserRepository,
  ) {}

  // ---------------------------------------------------------------- queries

  listForUser(userId: string): { owned: DocumentSummary[]; shared: DocumentSummary[] } {
    const params = { $userId: userId };
    const owned = stmt(this.db, OWNED_SQL).all(params) as unknown as DocRow[];
    const shared = stmt(this.db, SHARED_SQL).all(params) as unknown as DocRow[];
    return { owned: owned.map(toSummary), shared: shared.map(toSummary) };
  }

  get(docId: string, userId: string): DocumentDetail {
    return this.load(docId, userId, true) as DocumentDetail;
  }

  /** Metadata only: no body read, no body on the wire. */
  getMeta(docId: string, userId: string): DocumentMeta {
    return this.load(docId, userId, false);
  }

  private load(docId: string, userId: string, withBody: boolean): DocumentMeta | DocumentDetail {
    const row = stmt(this.db, withBody ? DETAIL_SQL : META_SQL).get({
      $userId: userId,
      $docId: docId,
    }) as DocDetailRow | undefined;
    // Same response for "doesn't exist" and "not yours": never leak existence.
    if (!row) throw notFound('Document not found');
    const meta: DocumentMeta = {
      ...toSummary(row),
      updatedBy: row.updated_by_id
        ? { id: row.updated_by_id, name: row.updated_by_name!, email: row.updated_by_email! }
        : null,
      capabilities: capabilities(row.role),
    };
    return withBody ? { ...meta, content: row.content ?? '' } : meta;
  }

  /** Resolves the caller's role and asserts they may perform `action`. */
  authorize(docId: string, userId: string, action: Action): Role {
    const row = stmt(
      this.db,
      `SELECT CASE WHEN d.owner_id = $userId THEN 'owner' ELSE s.role END AS role
         FROM documents d
         LEFT JOIN document_shares s ON s.document_id = d.id AND s.user_id = $userId
        WHERE d.id = $docId`,
    ).get({ $userId: userId, $docId: docId }) as { role: Role | null } | undefined;
    const role = row?.role ?? undefined;
    if (!role) throw notFound('Document not found');
    if (!can(role, action)) {
      throw forbidden(
        action === 'edit'
          ? 'You have view-only access to this document'
          : 'Only the document owner can do that',
      );
    }
    return role;
  }

  // -------------------------------------------------------------- mutations

  create(userId: string, input: { title?: string; content?: string }): DocumentDetail {
    const id = newId();
    const content = this.prepareContent(input.content ?? '');
    const title = normaliseTitle(input.title);
    const now = new Date().toISOString();
    transaction(this.db, () => {
      stmt(
        this.db,
        `INSERT INTO documents (id, owner_id, title, snippet, created_at, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, userId, title, htmlToSnippet(content), now, now, userId);
      stmt(this.db, 'INSERT INTO document_bodies (document_id, content) VALUES (?, ?)').run(id, content);
    });
    return this.get(id, userId);
  }

  /**
   * Optimistic concurrency: the caller sends the version it last saw. The write
   * only lands if nobody else saved in between, so concurrent editors get a
   * 409 instead of silently overwriting each other.
   */
  update(
    docId: string,
    userId: string,
    patch: { title?: string; content?: string; baseVersion: number },
  ): DocumentMeta {
    if (patch.title === undefined && patch.content === undefined) {
      throw badRequest('Nothing to update');
    }
    // CPU-heavy sanitising happens *before* taking SQLite's write lock.
    const content = patch.content !== undefined ? this.prepareContent(patch.content) : undefined;
    const title = patch.title !== undefined ? normaliseTitle(patch.title) : undefined;

    return transaction(this.db, () => {
      this.authorize(docId, userId, 'edit');

      const sets: string[] = ['version = version + 1', 'updated_at = $now', 'updated_by = $userId'];
      const params: Record<string, string | number> = {
        $docId: docId,
        $userId: userId,
        $baseVersion: patch.baseVersion,
        $now: new Date().toISOString(),
      };
      if (title !== undefined) {
        sets.push('title = $title');
        params.$title = title;
      }
      if (content !== undefined) {
        sets.push('snippet = $snippet');
        params.$snippet = htmlToSnippet(content);
      }

      // The version check is the concurrency guard; the body write only runs if it passed.
      const res = stmt(
        this.db,
        `UPDATE documents SET ${sets.join(', ')} WHERE id = $docId AND version = $baseVersion`,
      ).run(params);

      if (Number(res.changes) === 0) {
        const current = this.getMeta(docId, userId);
        throw conflict('This document was changed by someone else since you opened it', {
          currentVersion: current.version,
          updatedAt: current.updatedAt,
          updatedBy: current.updatedBy,
        });
      }
      if (content !== undefined) {
        stmt(this.db, 'UPDATE document_bodies SET content = ? WHERE document_id = ?').run(content, docId);
      }
      return this.getMeta(docId, userId);
    });
  }

  delete(docId: string, userId: string): void {
    transaction(this.db, () => {
      this.authorize(docId, userId, 'delete');
      stmt(this.db, 'DELETE FROM documents WHERE id = ?').run(docId);
    });
  }

  // ---------------------------------------------------------------- sharing

  listCollaborators(docId: string, userId: string): Collaborator[] {
    this.authorize(docId, userId, 'read');
    return stmt(
      this.db,
      `SELECT u.id, u.name, u.email, 'owner' AS role, 0 AS ord
           FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.id = $docId
         UNION ALL
         SELECT u.id, u.name, u.email, s.role, 1 AS ord
           FROM document_shares s JOIN users u ON u.id = s.user_id WHERE s.document_id = $docId
         ORDER BY ord, name`,
    )
      .all({ $docId: docId })
      .map((r) => {
        const { ord: _ord, ...rest } = r as unknown as Collaborator & { ord: number };
        return rest;
      });
  }

  /** Grants or changes access. Idempotent: sharing twice updates the role. */
  share(docId: string, actorId: string, email: string, role: ShareRole): Collaborator {
    return transaction(this.db, () => {
      this.authorize(docId, actorId, 'share');
      const target: User | undefined = this.users.findByEmail(email.trim());
      if (!target) throw notFound(`No user found with email ${email}`);
      if (target.id === actorId) throw badRequest('You already own this document');

      stmt(
        this.db,
        `INSERT INTO document_shares (document_id, user_id, role) VALUES (?, ?, ?)
           ON CONFLICT (document_id, user_id) DO UPDATE SET role = excluded.role`,
      ).run(docId, target.id, role);
      return { ...target, role };
    });
  }

  /** Owners can revoke anyone; collaborators can remove themselves ("leave"). */
  unshare(docId: string, actorId: string, targetUserId: string): void {
    transaction(this.db, () => {
      if (targetUserId !== actorId) this.authorize(docId, actorId, 'share');
      else this.authorize(docId, actorId, 'read');

      const res = stmt(this.db, 'DELETE FROM document_shares WHERE document_id = ? AND user_id = ?').run(
        docId,
        targetUserId,
      );
      if (Number(res.changes) === 0) throw notFound('That user does not have access');
    });
  }

  // ---------------------------------------------------------------- helpers

  private prepareContent(raw: string): string {
    if (Buffer.byteLength(raw, 'utf8') > LIMITS.contentMaxBytes) {
      throw payloadTooLarge(
        `Document is too large (max ${Math.round(LIMITS.contentMaxBytes / 1024 / 1024)} MB)`,
      );
    }
    return sanitizeDocumentHtml(raw);
  }
}

export function normaliseTitle(title: string | undefined): string {
  const t = (title ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.titleMaxLength);
  return t || UNTITLED;
}
