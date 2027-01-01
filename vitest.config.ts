import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 20_000, // some tests start several programs, which is slow on a busy computer
    globalSetup: ['test/build-for-tests.ts'],
    setupFiles: ['test/no-network.ts'],
  },
});
