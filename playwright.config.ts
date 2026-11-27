import { defineConfig, devices } from '@playwright/test';

const PORT = 4100;
/**
 * Point the suite at any running instance (a Docker container, staging, the
 * live URL) with E2E_BASE_URL. Without it, a fresh production build is started.
 */
const EXTERNAL = process.env.E2E_BASE_URL;
// Fresh database per run so tests never depend on leftover state.
const DB = `./.e2e/e2e-${Date.now()}.db`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: EXTERNAL ?? `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Runs the *production* build: the same artefact that ships.
  webServer: EXTERNAL
    ? undefined
    : {
        command: 'npm run build && npm start',
        url: `http://localhost:${PORT}/api/health`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          NODE_ENV: 'production',
          PORT: String(PORT),
          DATABASE_PATH: DB,
          CLIENT_DIST: '../client/dist',
          LOG_LEVEL: 'warn',
          // Plain-HTTP localhost: allow the session cookie without `Secure`.
          COOKIE_SECURE: 'false',
        },
      },
});
