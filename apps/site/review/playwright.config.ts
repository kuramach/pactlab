import { defineConfig, devices } from '@playwright/test';

/**
 * The site review's screenshot and inventory run (T-214): every page the build writes, in every
 * language, at desktop and phone width, photographed into docs/site/2026-12-review/ with an
 * index.json of each page's title, description, headings, word count, calls to action and links.
 * Built the way pactlab.ai is (the app's address and the pilot email set, every translation
 * previewed, not indexed) and served through the same CloudFront Function code the stack deploys.
 * Not part of `test:e2e`: it asserts nothing beyond reaching each page.
 *
 *   pnpm --filter @pactlab/site site:review
 *   SITE_REVIEW_LOCALES=en SITE_REVIEW_PAGES=/,/pricing/ pnpm --filter @pactlab/site site:review
 */
const PORT = 3120;

export default defineConfig({
  testDir: '.',
  testMatch: ['*.capture.ts'],
  retries: 0,
  // One long, serial walk.
  timeout: 60 * 60_000,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PORT}`,
    timezoneId: 'UTC',
    locale: 'en-US',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  projects: [{ name: 'site-review' }],
  webServer: {
    command: `sh -c "next build && node e2e/edge-server.ts ${PORT}"`,
    cwd: '..',
    url: `http://localhost:${PORT}/locales.json`,
    env: {
      NEXT_PUBLIC_LOCALE_PREVIEW: 'true',
      NEXT_PUBLIC_APP_URL: 'https://app.pactlab.ai',
      NEXT_PUBLIC_CONTACT_EMAIL: 'pilots@pactlab.ai',
      NEXT_PUBLIC_SITE_INDEXING: 'none',
    },
    timeout: 600_000,
    reuseExistingServer: false,
  },
});
