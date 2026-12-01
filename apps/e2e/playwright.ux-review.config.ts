import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * The UX review's screenshot run (T-213): every screen, as every role we can reach on synthetic data,
 * in light and dark at desktop and phone width, written to docs/ux/2026-12-review/. Not part of
 * `pnpm test:e2e` (it asserts nothing beyond reaching each screen); run it with
 * `pnpm --filter @pactlab/e2e ux:review` before and after a UX slice to compare.
 */
export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: ['ux-review/*.capture.ts'],
  globalTeardown: undefined,
  retries: 0,
  // The whole walk is one long, serial run.
  timeout: 60 * 60_000,
  reporter: [['list']],
  use: { ...base.use, ...devices['Desktop Chrome'], trace: 'off', video: 'off', screenshot: 'off' },
  projects: [{ name: 'ux-review' }],
});
