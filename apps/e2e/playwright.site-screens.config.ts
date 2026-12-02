import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * The site's product-screen run (T-214h): real app screens on synthetic data, cropped to one thing each,
 * in every app language, written as raw PNGs to .data/site-screens/ for the site's encoder
 * (`pnpm --filter @pactlab/site site:screens` runs both). Not part of `pnpm test:e2e`: it asserts nothing
 * beyond reaching each screen. `SCREENS_REUSE=1` reuses an API and web app already running on the e2e ports.
 */
const reuse = process.env['SCREENS_REUSE'] === '1';

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: ['site-screens/*.capture.ts'],
  globalTeardown: undefined,
  retries: 0,
  timeout: 60 * 60_000,
  reporter: [['list']],
  use: { ...base.use, ...devices['Desktop Chrome'], trace: 'off', video: 'off', screenshot: 'off' },
  projects: [{ name: 'site-screens' }],
  webServer: (Array.isArray(base.webServer) ? base.webServer : []).map((server) => ({ ...server, reuseExistingServer: reuse })),
});
