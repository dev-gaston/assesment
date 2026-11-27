/**
 * Access model. Kept in one module so every permission decision in the app
 * is made from the same table and can be read in one place.
 *
 *  owner  - created the document; can edit, rename, share, delete
 *  editor - granted by owner; can edit and rename
 *  viewer - granted by owner; read-only
 */
export type Role = 'owner' | 'editor' | 'viewer';
export type ShareRole = Exclude<Role, 'owner'>;

export type Action = 'read' | 'edit' | 'share' | 'delete';

const MATRIX: Record<Role, ReadonlySet<Action>> = {
  owner: new Set(['read', 'edit', 'share', 'delete']),
  editor: new Set(['read', 'edit']),
  viewer: new Set(['read']),
};

export function can(role: Role | undefined, action: Action): boolean {
  return role !== undefined && MATRIX[role].has(action);
}

export function capabilities(role: Role): Record<Action, boolean> {
  return {
    read: can(role, 'read'),
    edit: can(role, 'edit'),
    share: can(role, 'share'),
    delete: can(role, 'delete'),
  };
}
