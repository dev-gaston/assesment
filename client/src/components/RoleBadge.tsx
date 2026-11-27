import type { Role } from '../api/types';

const LABEL: Record<Role, string> = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' };

export function RoleBadge({ role }: { role: Role }) {
  return <span className={`badge badge-${role}`}>{LABEL[role]}</span>;
}
