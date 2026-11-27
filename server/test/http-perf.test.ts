import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { seedDemoData } from '../src/seed.js';
import { ALICE, loginAs } from './helpers.js';

function fakeClientDist(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ajaia-dist-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
  const js = Buffer.from('console.log("hello");'.repeat(200));
  writeFileSync(join(dir, 'assets', 'app-abc123.js'), js);
  writeFileSync(join(dir, 'assets', 'app-abc123.js.br'), brotliCompressSync(js));
  writeFileSync(join(dir, 'assets', 'app-abc123.js.gz'), gzipSync(js));
  return dir;
}

async function setup() {
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', CLIENT_DIST: fakeClientDist() });
  const db = openDatabase(':memory:');
  const logger = pino({ level: 'silent' });
  const ctx = createApp(config, db, logger);
  await seedDemoData(db, ctx.services.users, ctx.services.documents, logger);
  return ctx.app;
}

describe('HTTP performance behaviour', () => {
  it('serves precompressed brotli assets with immutable caching', async () => {
    const app = await setup();
    const res = await request(app)
      .get('/assets/app-abc123.js')
      .set('Accept-Encoding', 'gzip, br')
      .expect(200);
    expect(res.headers['content-encoding']).toBe('br');
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.headers['cache-control']).toMatch(/immutable/);
    expect(res.headers.vary).toMatch(/Accept-Encoding/);
  });

  it('falls back to gzip, then identity', async () => {
    const app = await setup();
    const gz = await request(app).get('/assets/app-abc123.js').set('Accept-Encoding', 'gzip').expect(200);
    expect(gz.headers['content-encoding']).toBe('gzip');
    const plain = await request(app)
      .get('/assets/app-abc123.js')
      .set('Accept-Encoding', 'identity')
      .expect(200);
    expect(plain.headers['content-encoding']).toBeUndefined();
  });

  it('returns 404 (not 500) for missing assets and serves index.html with no-cache', async () => {
    const app = await setup();
    await request(app).get('/assets/nope.js').expect(404);
    const html = await request(app).get('/d/some-doc').expect(200);
    expect(html.headers['cache-control']).toBe('no-cache');
    expect(html.text).toContain('id="root"');
  });

  it('compresses API JSON and answers unchanged polls with 304', async () => {
    const app = await setup();
    const alice = await loginAs(app, ALICE);
    const first = await alice.get('/api/documents').set('Accept-Encoding', 'br').expect(200);
    expect(first.headers['cache-control']).toBe('private, no-cache');
    const etag = first.headers.etag as string;
    expect(etag).toBeTruthy();

    await alice.get('/api/documents').set('If-None-Match', etag).expect(304);

    // A change invalidates the ETag.
    await alice.post('/api/documents').send({ title: 'new' }).expect(201);
    await alice.get('/api/documents').set('If-None-Match', etag).expect(200);
  });
});
