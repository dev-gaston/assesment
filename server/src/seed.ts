import type { Logger } from 'pino';
import { transaction, type Db } from './db/database.js';
import { newId } from './lib/ids.js';
import { hashPassword } from './lib/password.js';
import type { DocumentService } from './services/documents.js';
import type { UserRepository } from './services/users.js';

export const DEMO_PASSWORD = 'password123';

export const DEMO_USERS = [
  { email: 'alice@ajaia.dev', name: 'Alice Johnson' },
  { email: 'bob@ajaia.dev', name: 'Bob Martinez' },
  { email: 'carol@ajaia.dev', name: 'Carol Chen' },
] as const;

const WELCOME_HTML = `
<h1>Welcome to Ajaia Docs</h1>
<p>This document is owned by <strong>Alice</strong> and shared with <strong>Bob</strong> as an <em>editor</em> and <strong>Carol</strong> as a <em>viewer</em>.</p>
<h2>Things to try</h2>
<ol>
  <li>Format text with <strong>bold</strong>, <em>italic</em>, <u>underline</u> and headings.</li>
  <li>Open the <strong>Share</strong> dialog to grant or revoke access.</li>
  <li>Import a <code>.txt</code>, <code>.md</code> or <code>.docx</code> file from the dashboard.</li>
</ol>
<blockquote><p>Changes save automatically. If two people edit at once, the second save is stopped and both versions are kept for you to choose from.</p></blockquote>
`;

/** Idempotent: only seeds an empty database. */
export async function seedDemoData(
  db: Db,
  users: UserRepository,
  docs: DocumentService,
  log: Logger,
): Promise<void> {
  if (users.count() > 0) return;

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  transaction(db, () => {
    const [alice, bob, carol] = DEMO_USERS.map((u) => users.create({ id: newId(), ...u, passwordHash }));
    const welcome = docs.create(alice!.id, { title: 'Welcome to Ajaia Docs', content: WELCOME_HTML });
    docs.share(welcome.id, alice!.id, bob!.email, 'editor');
    docs.share(welcome.id, alice!.id, carol!.email, 'viewer');

    docs.create(bob!.id, {
      title: 'Q3 planning notes',
      content:
        '<h2>Goals</h2><ul><li>Ship sharing v1</li><li>Improve import fidelity</li></ul><p>Owned by Bob and not shared yet.</p>',
    });
  });
  log.info({ users: DEMO_USERS.map((u) => u.email) }, 'Seeded demo data');
}
