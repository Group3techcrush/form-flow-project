const HEALTH_PING_TIMEOUT_MS = 1000;

export function createHealthController({ db }) {
  return {
    /** Liveness: the process is up and serving HTTP. Never touches the database. */
    live(req, res) {
      res.set('Cache-Control', 'no-store');
      res.json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
    },

    /** Readiness: API plus a real database ping. 503 whenever the database is down. */
    async health(req, res) {
      const dbUp = await db.ping(HEALTH_PING_TIMEOUT_MS);
      res.set('Cache-Control', 'no-store');
      res.status(dbUp ? 200 : 503).json({
        status: dbUp ? 'ok' : 'degraded',
        checks: { database: dbUp ? 'up' : 'down' },
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
      });
    },
  };
}
