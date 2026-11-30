import { defineConfig } from 'vitest/config';

/**
 * CI-only test timeouts, shared by every vitest config.
 *
 * `pnpm test` runs every package's suite at once on one CI runner, so a test that takes 1 s locally can
 * take 5–8 s there and miss vitest's 5 s default (or a hook its 10 s), failing a PR that changed
 * nothing near it (#433, #448, #456, #459, #461, 2026-11-29/30). Locally the defaults stay, so a
 * genuinely slow test is still noticed. A config's own explicit timeout wins over these.
 */
export const ciTimeouts = process.env['CI'] ? { testTimeout: 30_000, hookTimeout: 300_000 } : {};

/** Unit tests: hermetic, no network, no external services. */
export const unitConfig = defineConfig({
  test: {
    ...ciTimeouts,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'test/**/*.test.ts'],
    exclude: ['**/*.integration.test.ts', '**/node_modules/**'],
    environment: 'node',
  },
});
