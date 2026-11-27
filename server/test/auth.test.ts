import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { ALICE, loginAs, setupApp, type TestApp } from './helpers.js';

describe('auth', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await setupApp();
  });

  const csrf = { 'X-Requested-With': 'ajaia-docs' };

  it('rejects unauthenticated access to documents', async () => {
    const res = await request(t.app).get('/api/documents').expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('logs in a seeded user and returns their profile from /me', async () => {
    const agent = await loginAs(t.app, ALICE);
    const res = await agent.get('/api/auth/me').expect(200);
    expect(res.body.user).toMatchObject({ email: ALICE, name: 'Alice Johnson' });
    expect(res.body.user.password_hash).toBeUndefined();
  });

  it('sets an httpOnly, SameSite session cookie', async () => {
    const res = await request(t.app)
      .post('/api/auth/login')
      .set(csrf)
      .send({ email: ALICE, password: 'password123' })
      .expect(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('uses the same error for unknown email and wrong password', async () => {
    const a = await request(t.app)
      .post('/api/auth/login')
      .set(csrf)
      .send({ email: ALICE, password: 'wrong' })
      .expect(401);
    const b = await request(t.app)
      .post('/api/auth/login')
      .set(csrf)
      .send({ email: 'nobody@ajaia.dev', password: 'wrong' })
      .expect(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it('is case-insensitive on email', async () => {
    await request(t.app)
      .post('/api/auth/login')
      .set(csrf)
      .send({ email: '  ALICE@Ajaia.dev ', password: 'password123' })
      .expect(200);
  });

  it('validates registration input', async () => {
    const res = await request(t.app)
      .post('/api/auth/register')
      .set(csrf)
      .send({ email: 'not-an-email', name: 'X', password: 'short' })
      .expect(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('registers a new user and rejects duplicates', async () => {
    const body = { email: 'dave@ajaia.dev', name: 'Dave', password: 'longenough' };
    await request(t.app).post('/api/auth/register').set(csrf).send(body).expect(201);
    const dup = await request(t.app).post('/api/auth/register').set(csrf).send(body).expect(409);
    expect(dup.body.error.code).toBe('CONFLICT');
  });

  it('invalidates the session on logout', async () => {
    const agent = await loginAs(t.app, ALICE);
    await agent.post('/api/auth/logout').expect(204);
    expect((await agent.get('/api/auth/me').expect(200)).body.user).toBeNull();
    await agent.get('/api/documents').expect(401);
  });

  it('blocks state-changing requests without the CSRF header', async () => {
    const res = await request(t.app)
      .post('/api/auth/login')
      .send({ email: ALICE, password: 'password123' })
      .expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('returns a JSON 404 for unknown API routes', async () => {
    const res = await request(t.app).get('/api/nope').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
