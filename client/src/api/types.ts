/**
 * Mirrors the server's response shapes (server/src/services/*). Duplicated
 * intentionally to avoid a shared build step at this scope; see ARCHITECTURE.md.
 */
export type Role = 'owner' | 'editor' | 'viewer';
export type ShareRole = Exclude<Role, 'owner'>;

export interface User {
  id: string;
  email: string;
  name: string;
}

export type PersonRef = User;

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

/** What a save returns: everything except the body, which the client already has. */
export interface DocumentMeta extends DocumentSummary {
  updatedBy: PersonRef | null;
  capabilities: { read: boolean; edit: boolean; share: boolean; delete: boolean };
}

export interface DocumentDetail extends DocumentMeta {
  content: string;
}

export interface Collaborator extends PersonRef {
  role: Role;
}

export interface DocumentList {
  owned: DocumentSummary[];
  shared: DocumentSummary[];
}

export interface ConflictDetails {
  currentVersion: number;
  updatedAt: string;
  updatedBy: PersonRef | null;
}

export interface ImportResult {
  title: string;
  html: string;
  warnings: string[];
}
