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
      // Process entry points are tested by spawning them (server.test.js, migrateCli.test.js).
      exclude: ['src/server.js', 'src/migrate.js'],
      reporter: ['text', 'html', 'json-summary'],
    },
  },
});
