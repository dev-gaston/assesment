import { expect, type Browser, type Page } from '@playwright/test';

export const PASSWORD = 'password123';
export const USERS = {
  alice: { email: 'alice@ajaia.dev', name: 'Alice Johnson' },
  bob: { email: 'bob@ajaia.dev', name: 'Bob Martinez' },
  carol: { email: 'carol@ajaia.dev', name: 'Carol Chen' },
} as const;

/** Each user gets an isolated browser context, like separate people on separate machines. */
export async function signIn(browser: Browser, who: keyof typeof USERS): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(USERS[who].email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible();
  return page;
}

export const editorBody = (page: Page) => page.locator('.ProseMirror');

export async function expectSaved(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveText(/Saved|All changes saved/, { timeout: 10_000 });
}

export async function createDocument(page: Page, title: string): Promise<string> {
  await page.getByRole('button', { name: '+ New document' }).click();
  await page.waitForURL(/\/d\/[0-9a-f-]{36}$/);
  const titleInput = page.getByLabel('Document title');
  await titleInput.fill(title);
  await titleInput.press('Enter');
  await expectSaved(page);
  return page.url().split('/d/')[1]!;
}
