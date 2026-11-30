import { defineConfig } from 'vitest/config';
import { ciTimeouts } from '@pactlab/config/vitest';

export default defineConfig({
  test: { ...ciTimeouts, include: ['lib/**/*.test.ts'], environment: 'node' },
});
