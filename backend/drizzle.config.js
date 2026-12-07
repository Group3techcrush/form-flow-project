import { defineConfig } from 'drizzle-kit';

/**
 * drizzle-kit settings. Only used at development time to write migrations:
 *   npm run db:generate -- --name <what_changed>
 * Review the generated SQL before committing it. Never edit an applied migration.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.js',
  out: './migrations',
  strict: true,
  verbose: true,
});
