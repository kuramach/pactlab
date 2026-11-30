import { defineConfig } from 'vitest/config';
import { ciTimeouts } from '@pactlab/config/vitest';

/** Integration tests run against real PostgreSQL (`pnpm local:up`, or CI services). */
export default defineConfig({
  test: { ...ciTimeouts,
    include: ['test/**/*.integration.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
  },
});
