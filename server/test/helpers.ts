import JSZip from 'jszip';
import { pino } from 'pino';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { DEMO_PASSWORD, DEMO_USERS, seedDemoData } from '../src/seed.js';

/** Fresh in-memory app per test file: fast, isolated, no cleanup needed. */
export async function setupApp() {
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:' });
  const db = openDatabase(':memory:');
  const logger = pino({ level: 'silent' });
  const ctx = createApp(config, db, logger);
  await seedDemoData(db, ctx.services.users, ctx.services.documents, logger);
  return { ...ctx, db };
}

export type TestApp = Awaited<ReturnType<typeof setupApp>>;

/** A supertest agent that keeps cookies and sends the CSRF header. */
export async function loginAs(app: TestApp['app'], who: (typeof DEMO_USERS)[number]['email']) {
  const agent = request.agent(app);
  agent.set('X-Requested-With', 'ajaia-docs');
  await agent.post('/api/auth/login').send({ email: who, password: DEMO_PASSWORD }).expect(200);
  return agent;
}

export const ALICE = 'alice@ajaia.dev';
export const BOB = 'bob@ajaia.dev';
export const CAROL = 'carol@ajaia.dev';

/** Builds a minimal but valid .docx in memory. */
export async function makeDocx(bodyXml: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyXml}</w:body>
</w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}
