import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/build-for-tests.ts'],
    setupFiles: ['test/no-network.ts'],
  },
});
