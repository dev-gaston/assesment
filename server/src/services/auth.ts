import { stmt, type Db } from '../db/database.js';
import { conflict, unauthorized } from '../lib/errors.js';
import { hashToken, newId, newToken } from '../lib/ids.js';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from '../lib/password.js';
import type { User, UserRepository } from './users.js';

export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly users: UserRepository,
    private readonly sessionTtlMs: number,
  ) {}

  async register(input: { email: string; name: string; password: string }): Promise<User> {
    if (this.users.findByEmail(input.email)) {
      throw conflict('An account with that email already exists');
    }
    const passwordHash = await hashPassword(input.password);
    return this.users.create({ id: newId(), email: input.email, name: input.name, passwordHash });
  }

  async login(email: string, password: string): Promise<User> {
    const row = this.users.findCredentialsByEmail(email);
    const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!row || !ok) throw unauthorized('Invalid email or password');
    return { id: row.id, email: row.email, name: row.name };
  }

  createSession(userId: string): { token: string; expiresAt: Date } {
    const token = newToken();
    const expiresAt = new Date(Date.now() + this.sessionTtlMs);
    stmt(this.db, 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
      hashToken(token),
      userId,
      expiresAt.toISOString(),
    );
    return { token, expiresAt };
  }

  resolveSession(token: string): User | undefined {
    const row = stmt(
      this.db,
      `SELECT u.id, u.email, u.name, s.expires_at
           FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ?`,
    ).get(hashToken(token)) as (User & { expires_at: string }) | undefined;
    if (!row) return undefined;
    if (Date.parse(row.expires_at) <= Date.now()) {
      this.destroySession(token);
      return undefined;
    }
    return { id: row.id, email: row.email, name: row.name };
  }

  destroySession(token: string): void {
    stmt(this.db, 'DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  purgeExpiredSessions(): number {
    const res = stmt(this.db, 'DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
    return Number(res.changes);
  }
}
