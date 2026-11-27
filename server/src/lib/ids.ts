import { randomBytes, randomUUID, createHash } from 'node:crypto';

export const newId = (): string => randomUUID();
export const newToken = (): string => randomBytes(32).toString('base64url');
/** Session tokens are stored hashed so a leaked DB file cannot be replayed. */
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
