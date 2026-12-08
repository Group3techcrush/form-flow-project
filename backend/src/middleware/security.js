import cors from 'cors';
import helmet from 'helmet';

/**
 * Security headers for a JSON only API. HSTS is left to the TLS terminating
 * proxy (the deployment edge), because this service only speaks plain HTTP
 * on the internal Docker network.
 */
export function securityHeaders() {
  return helmet({
    // JSON only: nothing may be loaded or framed. useDefaults off so no HTML oriented directives are added.
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    strictTransportSecurity: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });
}

/**
 * CORS is only needed in development, when the browser talks to the API on a
 * different origin. In production Nginx serves both tiers on one origin, so
 * no CORS headers are sent at all.
 */
export function devCors(config) {
  if (!config.isDevelopment || config.corsOrigins.length === 0) return null;
  const allowed = new Set(config.corsOrigins);
  return cors({
    origin: (origin, cb) => cb(null, origin !== undefined && allowed.has(origin)),
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Location', 'Retry-After'],
    maxAge: 600,
  });
}
