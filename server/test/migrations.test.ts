import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { migrations } from '../src/db/migrations.js';
import { DocumentService } from '../src/services/documents.js';
import { UserRepository } from '../src/services/users.js';

describe('migrations', () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

  it('upgrades a v1 database (inline content) to split bodies without data loss', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ajaia-mig-'));
    dirs.push(dir);
    const file = join(dir, 'v1.db');

    // Build a database exactly as release 1 left it.
    const v1 = new DatabaseSync(file);
    v1.exec(migrations[0]!);
    v1.exec('PRAGMA user_version = 1');
    v1.prepare("INSERT INTO users (id, email, name, password_hash) VALUES ('u1','a@x.dev','A','x')").run();
    v1.prepare(
      "INSERT INTO documents (id, owner_id, title, content, snippet) VALUES ('d1','u1','Old','<p>kept</p>','kept')",
    ).run();
    v1.close();

    const db = openDatabase(file);
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(
      migrations.length,
    );
    const cols = (db.prepare('PRAGMA table_info(documents)').all() as Array<{ name: string }>).map(
      (c) => c.name,
    );
    expect(cols).not.toContain('content');

    const doc = new DocumentService(db, new UserRepository(db)).get('d1', 'u1');
    expect(doc).toMatchObject({ title: 'Old', content: '<p>kept</p>', role: 'owner' });
    db.close();
  });

  it('cascades body deletion with the document', () => {
    const db = openDatabase(':memory:');
    db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES ('u1','a@x.dev','A','x')").run();
    const svc = new DocumentService(db, new UserRepository(db));
    const { id } = svc.create('u1', { content: '<p>x</p>' });
    svc.delete(id, 'u1');
    expect((db.prepare('SELECT COUNT(*) AS n FROM document_bodies').get() as { n: number }).n).toBe(0);
  });
});
