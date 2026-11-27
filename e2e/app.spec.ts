import { expect, test } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDocument, editorBody, expectSaved, signIn, USERS } from './fixtures';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
/** Unique per test run so repeated runs against one DB never collide. */
const uniq = (title: string) => `${title} ${Math.random().toString(36).slice(2, 7)}`;

test('create, format, rename, and reopen a document with formatting intact', async ({ browser }) => {
  const page = await signIn(browser, 'alice');
  const renamed = uniq('E2E formatting (renamed)');
  await createDocument(page, uniq('E2E formatting'));

  const body = editorBody(page);
  await body.click();
  await page.getByLabel('Text style').selectOption('h1');
  await page.keyboard.type('Big heading');
  await page.keyboard.press('Enter');
  await page.keyboard.press(`${mod}+b`);
  await page.keyboard.type('bold');
  await page.keyboard.press(`${mod}+b`);
  await page.keyboard.type(' ');
  await page.getByRole('button', { name: 'Italic' }).click();
  await page.keyboard.type('italic');
  await page.getByRole('button', { name: 'Italic' }).click();
  await page.keyboard.type(' ');
  await page.getByRole('button', { name: 'Underline' }).click();
  await page.keyboard.type('under');
  await page.getByRole('button', { name: 'Underline' }).click();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Bulleted list' }).click();
  await page.keyboard.type('first bullet');
  await page.keyboard.press('Enter');
  await page.keyboard.type('second bullet');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // leave the list
  await page.getByRole('button', { name: 'Numbered list' }).click();
  await page.keyboard.type('numbered');
  await expectSaved(page);

  // Rename after content exists.
  await page.getByLabel('Document title').fill(renamed);
  await page.getByLabel('Document title').blur();
  await expectSaved(page);

  await page.reload();
  await expect(page.getByLabel('Document title')).toHaveValue(renamed);
  await expect(body.locator('h1')).toHaveText('Big heading');
  await expect(body.locator('strong')).toHaveText('bold');
  await expect(body.locator('em')).toHaveText('italic');
  await expect(body.locator('u')).toHaveText('under');
  await expect(body.locator('ul > li')).toHaveCount(2);
  await expect(body.locator('ol > li')).toHaveText('numbered');

  // Dashboard reflects the rename and a content preview.
  await page.getByRole('link', { name: 'Ajaia Docs home' }).click();
  const card = page.getByTestId('doc-card').filter({ hasText: renamed });
  await expect(card).toContainText('Big heading');
  await expect(card).toContainText('Owner');
});

test('sharing: owner grants view, then edit; recipients see the right access', async ({ browser }) => {
  const alice = await signIn(browser, 'alice');
  const title = uniq('Shared plan');
  const docId = await createDocument(alice, title);
  await editorBody(alice).click();
  await alice.keyboard.type('Written by Alice.');
  await expectSaved(alice);

  // Share with Bob as viewer.
  await alice.getByRole('button', { name: 'Share' }).click();
  const dialog = alice.getByRole('dialog');
  await dialog.getByPlaceholder('Add people by email').fill(USERS.bob.email);
  await dialog.getByLabel('Permission', { exact: true }).selectOption('viewer');
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(dialog.getByText(USERS.bob.name)).toBeVisible();

  // Unknown users get a clear error.
  await dialog.getByPlaceholder('Add people by email').fill('nobody@ajaia.dev');
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('No user found');

  // Bob sees it under "Shared with me" as view-only.
  const bob = await signIn(browser, 'bob');
  const shared = bob.getByRole('region', { name: 'Shared with me' });
  await expect(shared.getByText(title)).toBeVisible();
  await expect(shared.getByTestId('doc-card').filter({ hasText: title })).toContainText('Can view');
  await shared.getByText(title).click();
  await expect(bob.getByText('You have view-only access')).toBeVisible();
  await expect(bob.getByRole('toolbar', { name: 'Formatting' })).toHaveCount(0);
  await expect(editorBody(bob)).toHaveAttribute('contenteditable', 'false');
  await expect(editorBody(bob)).toContainText('Written by Alice.');

  // Alice upgrades Bob to editor.
  await dialog.getByLabel(`Permission for ${USERS.bob.name}`).selectOption('editor');
  await expect(dialog.getByLabel(`Permission for ${USERS.bob.name}`)).toHaveValue('editor');

  // Bob's open editor picks up the new permission on its next poll. Polling
  // pauses in background tabs (by design), so model Bob looking at his tab.
  await bob.bringToFront();
  await expect(editorBody(bob)).toHaveAttribute('contenteditable', 'true', { timeout: 15_000 });
  await editorBody(bob).click();
  await bob.keyboard.press('End');
  await bob.keyboard.type(' Bob was here.');
  await expectSaved(bob);

  // Alice's open document receives Bob's edit without a reload.
  await alice.bringToFront();
  await alice.keyboard.press('Escape');
  await expect(editorBody(alice)).toContainText('Bob was here.', { timeout: 15_000 });

  // Carol has no access at all.
  const carol = await signIn(browser, 'carol');
  await carol.goto(`/d/${docId}`);
  await expect(carol.getByRole('heading', { name: 'Document not found' })).toBeVisible();
});

test('concurrent edit produces a conflict banner and "Keep mine" resolves it', async ({ browser }) => {
  const alice = await signIn(browser, 'alice');
  const docId = await createDocument(alice, uniq('Conflict doc'));
  await alice.getByRole('button', { name: 'Share' }).click();
  await alice.getByPlaceholder('Add people by email').fill(USERS.bob.email);
  await alice.getByRole('dialog').getByRole('button', { name: 'Share', exact: true }).click();
  await expect(alice.getByRole('dialog').getByText(USERS.bob.name)).toBeVisible();
  await alice.keyboard.press('Escape');

  // Bob saves through the API using the version Alice also has open.
  const bob = await signIn(browser, 'bob');
  const current = await bob.request.get(`/api/documents/${docId}`);
  const { document } = await current.json();
  const res = await bob.request.patch(`/api/documents/${docId}`, {
    headers: { 'X-Requested-With': 'ajaia-docs' },
    data: { content: '<p>Bob got there first</p>', baseVersion: document.version },
  });
  expect(res.status()).toBe(200);

  // Alice types before her poll notices; her save must not clobber Bob's.
  await editorBody(alice).click();
  await alice.keyboard.type('Alice version');
  const banner = alice.getByRole('alert').filter({ hasText: 'saved a newer version' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(USERS.bob.name);

  await banner.getByRole('button', { name: 'Keep mine' }).click();
  await expectSaved(alice);
  await alice.reload();
  await expect(editorBody(alice)).toContainText('Alice version');
});

test('import .md and .txt files as new documents; reject unsupported types', async ({ browser }) => {
  const page = await signIn(browser, 'alice');
  const dir = mkdtempSync(join(tmpdir(), 'ajaia-e2e-'));
  const md = join(dir, 'Release notes.md');
  writeFileSync(md, '# Release 1.0\n\n- **Sharing** shipped\n- Import shipped\n');
  const txt = join(dir, 'plain.txt');
  writeFileSync(txt, 'Hello from a text file');
  const png = join(dir, 'image.png');
  writeFileSync(png, 'not really');

  await page.getByTestId('file-input').setInputFiles(md);
  await page.waitForURL(/\/d\//);
  await expect(page.getByLabel('Document title')).toHaveValue('Release notes');
  await expect(editorBody(page).locator('h1')).toHaveText('Release 1.0');
  await expect(editorBody(page).locator('li strong')).toHaveText('Sharing');

  // "Insert file" appends into the open document.
  await editorBody(page).click();
  await page.keyboard.press(`${mod}+End`);
  await page.getByTestId('file-input').setInputFiles(txt);
  await expect(editorBody(page)).toContainText('Hello from a text file');
  await expectSaved(page);

  await page.getByRole('link', { name: 'Ajaia Docs home' }).click();
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible();
  await page.getByTestId('file-input').setInputFiles(png);
  await expect(page.getByRole('alert').filter({ hasText: 'Unsupported file type' })).toBeVisible();
});

test('protects routes and supports sign-out', async ({ browser }) => {
  const anon = await (await browser.newContext()).newPage();
  await anon.goto('/');
  await expect(anon).toHaveURL(/\/login$/);

  const page = await signIn(browser, 'carol');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
});
