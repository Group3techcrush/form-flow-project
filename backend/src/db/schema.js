/**
 * Every table, in one place. drizzle-kit reads this file to write the SQL
 * migrations (drizzle.config.js), and the app passes it to Drizzle.
 */
export { submissions } from '../models/submission.js';
export { adminSessions, adminUsers } from '../models/admin.js';
export { userEvents, userSessions, users } from '../models/user.js';
