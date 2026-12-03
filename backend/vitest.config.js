import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // Integration test files each start their own in-memory MongoDB.
    testTimeout: 20000,
    hookTimeout: 120000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js', 'migrations/**/*.js'],
      exclude: ['src/server.js'],
      reporter: ['text', 'html', 'json-summary'],
    },
  },
});
