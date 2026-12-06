import { defineConfig } from '@playwright/test';

/**
 * Standing browser suite. Run it through `e2e/run.ps1` (throw-away app instance + the official Playwright image)
 * or `npm run test:e2e` once the environment variables below point at a running, freshly started instance.
 *
 *   E2E_BASE_URL            address of the app as the browser sees it
 *   E2E_SETUP_CODE          one-time code of the first setup (setup-code.txt of the fresh config folder)
 *   E2E_PLEX_URL            address of the fake Plex server as the APP sees it
 *   E2E_FAKE_PLEX_CONTROL   address of the fake Plex server as the TESTS see it (control endpoints)
 *
 * One worker on purpose: all specs share one instance, and the sign-in limit (10 steps per minute and IP) is a
 * real server rule that the suite paces itself against (see helpers/budget.ts).
 */
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  outputDir: '.results/output',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  // A test may wait for rate-limit room (helpers/budget.ts, up to a minute per sign-in burst) before it starts working;
  // the time the test itself needs is a few seconds, and expect() keeps its short timeout below.
  timeout: 150_000,
  expect: { timeout: 8_000 },
  reporter: [['list'], ['html', { outputFolder: '.results/report', open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5282',
    browserName: 'chromium',
    viewport: { width: 1280, height: 800 },
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
  },
});
