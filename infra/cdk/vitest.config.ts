import { defineConfig } from 'vitest/config';
import { ciTimeouts } from '@pactlab/config/vitest';

// CDK synthesis is slow on shared CI runners: hooks get the same budget as tests.
export default defineConfig({
  test: { ...ciTimeouts, include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 60_000, hookTimeout: 60_000 },
});
