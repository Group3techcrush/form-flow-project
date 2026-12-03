/**
 * Placeholder database adapter for the HTTP skeleton (phase 2).
 * Reports the database as down until the MongoDB adapter replaces it.
 */
export function createDatabase() {
  return {
    async connectWithRetry() {},
    async ping() {
      return false;
    },
    async disconnect() {},
  };
}
