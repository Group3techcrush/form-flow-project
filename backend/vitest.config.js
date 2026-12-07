import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // Each integration test file starts its own real PostgreSQL (embedded-postgres, about 40 MB and 1.5 s).
    // Capping parallel files keeps memory use predictable on small machines (DECISIONS D-28).
    maxWorkers: 3,
    testTimeout: 20000,
    hookTimeout: 120000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      // Process entry points are tested by spawning them (server, migrateCli and adminCli tests).
      exclude: ['src/server.js', 'src/migrate.js', 'src/admin.js'],
      reporter: ['text', 'html', 'json-summary'],
    },
  },
});
