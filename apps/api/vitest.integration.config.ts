import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@spacefit/core': fileURLToPath(new URL('../../packages/core/src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['integration/**/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
