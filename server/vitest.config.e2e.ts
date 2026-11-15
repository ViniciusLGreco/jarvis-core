import { defineConfig } from 'vitest/config';
import { requireE2eContextFromEnvironment } from './test/support/e2e-context.js';

// Closed before test collection; setup independently retains the same guard.
requireE2eContextFromEnvironment();

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    setupFiles: ['./test/setup-e2e.ts'],
    fileParallelism: false,
    sequence: { concurrent: false },
    allowOnly: false,
    passWithNoTests: false,
  },
});
