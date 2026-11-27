import { beforeEach, describe, expect, it } from 'vitest';
import { ALICE, BOB, CAROL, loginAs, setupApp, type TestApp } from './helpers.js';

type Agent = Awaited<ReturnType<typeof loginAs>>;

describe('documents', () => {
  let t: TestApp;
  let alice: Agent;
  let bob: Agent;
  let carol: Agent;

  beforeEach(async () => {
    t = await setupApp();
    [alice, bob, carol] = await Promise.all([
      loginAs(t.app, ALICE),
      loginAs(t.app, BOB),
      loginAs(t.app, CAROL),
    ]);
  });

  const create = async (agent: Agent, body: object = {}) =>
    (await agent.post('/api/documents').send(body).expect(201)).body.document;

  describe('create / read / update', () => {
    it('creates a document with defaults and returns owner capabilities', async () => {
      const doc = await create(alice);
      expect(doc).toMatchObject({
        title: 'Untitled document',
        version: 1,
        role: 'owner',
        capabilities: { read: true, edit: true, share: true, delete: true },
      });
    });

    it('persists rich-text formatting through save and reopen', async () => {
      const doc = await create(alice, { title: 'Spec' });
      const html =
        '<h1>Title</h1><p><strong>b</strong> <em>i</em> <u>u</u></p><ul><li><p>one</p></li></ul><ol><li><p>two</p></li></ol>';
      const saved = await alice
        .patch(`/api/documents/${doc.id}`)
        .send({ content: html, baseVersion: 1 })
        .expect(200);
      // Saves return metadata only: the client already has the body it sent.
      expect(saved.body.document.content).toBeUndefined();
      expect(saved.body.document.version).toBe(2);

      const reopened = (await alice.get(`/api/documents/${doc.id}`).expect(200)).body.document;
      expect(reopened.content).toBe(html);
      expect(reopened.version).toBe(2);
      expect(reopened.snippet).toBe('Title b i u one two');
    });

    it('renames a document and normalises whitespace', async () => {
      const doc = await create(alice);
      const res = await alice
        .patch(`/api/documents/${doc.id}`)
        .send({ title: '   Roadmap \n 2027  ', baseVersion: 1 })
        .expect(200);
      expect(res.body.document.title).toBe('Roadmap 2027');
    });

    it('falls back to the default title when renamed to blank', async () => {
      const doc = await create(alice, { title: 'x' });
      const res = await alice
        .patch(`/api/documents/${doc.id}`)
        .send({ title: '   ', baseVersion: 1 })
        .expect(200);
      expect(res.body.document.title).toBe('Untitled document');
    });

    it('rejects an empty patch', async () => {
      const doc = await create(alice);
      await alice.patch(`/api/documents/${doc.id}`).send({ baseVersion: 1 }).expect(400);
    });

    it('rejects malformed ids with 400 rather than 500', async () => {
      await alice.get('/api/documents/not-a-uuid').expect(400);
    });
  });

  describe('sanitisation', () => {
    it('strips scripts, event handlers and javascript: links', async () => {
      const doc = await create(alice, {
        content:
          '<p onclick="x()">hi<script>alert(1)</script></p><a href="javascript:alert(1)">bad</a><img src=x onerror=alert(1)>',
      });
      expect(doc.content).not.toMatch(/script|onclick|onerror|javascript:|<img/i);
      expect(doc.content).toContain('hi');
    });

    it('hardens links that are kept', async () => {
      const doc = await create(alice, { content: '<p><a href="https://ajaia.dev">x</a></p>' });
      expect(doc.content).toContain('rel="noopener noreferrer nofollow"');
    });
  });

  describe('optimistic concurrency', () => {
    it('returns 409 with the current version when saving over a newer edit', async () => {
      const doc = await create(alice);
      await alice.post(`/api/documents/${doc.id}/collaborators`).send({ email: BOB, role: 'editor' });

      // Bob saves first, from version 1.
      await bob.patch(`/api/documents/${doc.id}`).send({ content: '<p>bob</p>', baseVersion: 1 }).expect(200);
      // Alice still thinks she is on version 1.
      const res = await alice
        .patch(`/api/documents/${doc.id}`)
        .send({ content: '<p>alice</p>', baseVersion: 1 })
        .expect(409);

      expect(res.body.error.code).toBe('CONFLICT');
      expect(res.body.error.details).toMatchObject({
        currentVersion: 2,
        updatedBy: { email: BOB },
      });
      // Bob's write was not clobbered.
      const current = (await alice.get(`/api/documents/${doc.id}`)).body.document;
      expect(current.content).toBe('<p>bob</p>');
    });
  });

  describe('sharing and access control', () => {
    it('separates owned and shared documents in the listing', async () => {
      const aliceList = (await alice.get('/api/documents').expect(200)).body;
      const bobList = (await bob.get('/api/documents').expect(200)).body;

      expect(aliceList.owned.map((d: { title: string }) => d.title)).toContain('Welcome to Ajaia Docs');
      expect(aliceList.shared).toHaveLength(0);
      expect(bobList.shared).toEqual([
        expect.objectContaining({
          title: 'Welcome to Ajaia Docs',
          role: 'editor',
          owner: expect.objectContaining({ email: ALICE }),
        }),
      ]);
      expect(bobList.owned.map((d: { title: string }) => d.title)).toEqual(['Q3 planning notes']);
      // Listing never ships full bodies.
      expect(bobList.shared[0].content).toBeUndefined();
    });

    it('hides unshared documents behind a 404, not a 403', async () => {
      const doc = await create(alice, { title: 'private' });
      const res = await carol.get(`/api/documents/${doc.id}`).expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
      await carol.patch(`/api/documents/${doc.id}`).send({ title: 'x', baseVersion: 1 }).expect(404);
    });

    it('enforces the role matrix: viewer reads, editor edits, only owner shares/deletes', async () => {
      const doc = await create(alice, { title: 'Matrix' });
      await alice
        .post(`/api/documents/${doc.id}/collaborators`)
        .send({ email: BOB, role: 'editor' })
        .expect(201);
      await alice
        .post(`/api/documents/${doc.id}/collaborators`)
        .send({ email: CAROL, role: 'viewer' })
        .expect(201);

      // Viewer
      const asCarol = (await carol.get(`/api/documents/${doc.id}`).expect(200)).body.document;
      expect(asCarol.capabilities).toEqual({ read: true, edit: false, share: false, delete: false });
      await carol.patch(`/api/documents/${doc.id}`).send({ content: '<p>x</p>', baseVersion: 1 }).expect(403);

      // Editor
      await bob
        .patch(`/api/documents/${doc.id}`)
        .send({ title: 'Edited by Bob', baseVersion: 1 })
        .expect(200);
      await bob
        .post(`/api/documents/${doc.id}/collaborators`)
        .send({ email: CAROL, role: 'editor' })
        .expect(403);
      await bob.delete(`/api/documents/${doc.id}`).expect(403);

      // Owner
      await alice.delete(`/api/documents/${doc.id}`).expect(204);
      await bob.get(`/api/documents/${doc.id}`).expect(404);
    });

    it('updates the role when sharing with the same user twice', async () => {
      const doc = await create(alice);
      await alice
        .post(`/api/documents/${doc.id}/collaborators`)
        .send({ email: BOB, role: 'viewer' })
        .expect(201);
      await alice
        .post(`/api/documents/${doc.id}/collaborators`)
        .send({ email: BOB, role: 'editor' })
        .expect(201);
      const { collaborators } = (await alice.get(`/api/documents/${doc.id}/collaborators`)).body;
      expect(collaborators).toEqual([
        expect.objectContaining({ email: ALICE, role: 'owner' }),
        expect.objectContaining({ email: BOB, role: 'editor' }),
      ]);
    });

    it('rejects sharing with unknown users or yourself', async () => {
      const doc = await create(alice);
      await alice
        .post(`/api/documents/${doc.id}/collaborators`)
        .send({ email: 'ghost@ajaia.dev', role: 'viewer' })
        .expect(404);
      await alice
        .post(`/api/documents/${doc.id}/collaborators`)
        .send({ email: ALICE, role: 'viewer' })
        .expect(400);
      await alice
        .post(`/api/documents/${doc.id}/collaborators`)
        .send({ email: BOB, role: 'owner' })
        .expect(400);
    });

    it('revokes access and lets collaborators leave on their own', async () => {
      const doc = await create(alice);
      const bobShare = (
        await alice.post(`/api/documents/${doc.id}/collaborators`).send({ email: BOB, role: 'editor' })
      ).body.collaborator;
      const carolShare = (
        await alice.post(`/api/documents/${doc.id}/collaborators`).send({ email: CAROL, role: 'viewer' })
      ).body.collaborator;

      // Bob cannot remove Carol...
      await bob.delete(`/api/documents/${doc.id}/collaborators/${carolShare.id}`).expect(403);
      // ...but can remove himself.
      await bob.delete(`/api/documents/${doc.id}/collaborators/${bobShare.id}`).expect(204);
      await bob.get(`/api/documents/${doc.id}`).expect(404);

      // Owner revokes Carol.
      await alice.delete(`/api/documents/${doc.id}/collaborators/${carolShare.id}`).expect(204);
      await carol.get(`/api/documents/${doc.id}`).expect(404);
    });
  });
});
