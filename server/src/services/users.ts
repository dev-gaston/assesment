import { stmt, type Db } from '../db/database.js';

export interface User {
  id: string;
  email: string;
  name: string;
}

interface UserCredentialsRow extends User {
  password_hash: string;
}

export class UserRepository {
  constructor(private readonly db: Db) {}

  findById(id: string): User | undefined {
    return stmt(this.db, 'SELECT id, email, name FROM users WHERE id = ?').get(id) as User | undefined;
  }

  findByEmail(email: string): User | undefined {
    return stmt(this.db, 'SELECT id, email, name FROM users WHERE email = ?').get(email) as User | undefined;
  }

  findCredentialsByEmail(email: string): UserCredentialsRow | undefined {
    return stmt(this.db, 'SELECT id, email, name, password_hash FROM users WHERE email = ?').get(email) as
      UserCredentialsRow | undefined;
  }

  create(user: User & { passwordHash: string }): User {
    const email = user.email.trim().toLowerCase();
    stmt(this.db, 'INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)').run(
      user.id,
      email,
      user.name,
      user.passwordHash,
    );
    return { id: user.id, email, name: user.name };
  }

  /**
   * Directory used for share suggestions. Fine for an internal tool with a
   * small, trusted user base; a real deployment would scope this to an org.
   */
  listOthers(excludeId: string): User[] {
    return stmt(this.db, 'SELECT id, email, name FROM users WHERE id != ? ORDER BY name LIMIT 200').all(
      excludeId,
    ) as unknown as User[];
  }

  count(): number {
    return (stmt(this.db, 'SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  }
}
