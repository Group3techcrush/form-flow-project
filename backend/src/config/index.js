import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * Environment configuration, validated once at startup.
 *
 * Database connection: either DATABASE_URL (full postgres:// URL, used by
 * tests and local development) or the component variables DB_HOST, DB_PORT,
 * DB_NAME, DB_USER and DB_PASSWORD (or DB_PASSWORD_FILE for Docker secrets).
 * Components are passed to the driver as separate fields, so passwords need
 * no URL encoding.
 */

export class ConfigError extends Error {
  constructor(issues) {
    super(`Invalid configuration:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

// Docker Compose passes unset variables as empty strings; treat them as unset.
const optionalString = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().optional(),
);

const withDefault = (schema, fallback) =>
  z.preprocess((v) => (v === undefined || (typeof v === 'string' && v.trim() === '') ? fallback : v), schema);

const intInRange = (min, max) => z.coerce.number().int().min(min).max(max);

const envSchema = z.object({
  NODE_ENV: withDefault(z.enum(['development', 'test', 'production']), 'development'),
  PORT: withDefault(intInRange(1, 65535), 3000),
  HOST: withDefault(z.string().trim().min(1), '0.0.0.0'),
  LOG_LEVEL: optionalString.pipe(
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  ),

  DATABASE_URL: optionalString.pipe(
    z
      .string()
      .regex(/^postgres(ql)?:\/\//, 'must start with postgres:// or postgresql://')
      .optional(),
  ),
  DB_HOST: withDefault(z.string().trim().min(1), 'localhost'),
  DB_PORT: withDefault(intInRange(1, 65535), 5432),
  DB_NAME: withDefault(z.string().trim().regex(/^[A-Za-z0-9_-]{1,63}$/, 'must be a valid database name'), 'formflow'),
  DB_USER: optionalString,
  DB_PASSWORD: optionalString,
  DB_PASSWORD_FILE: optionalString,
  // TLS to the database: off inside the private Docker network, on (with certificate checks) for managed databases.
  DB_SSL: withDefault(z.enum(['false', 'true']), 'false'),
  // How long a query waits for a connection to the server before failing with 503.
  DB_CONNECT_TIMEOUT_MS: withDefault(intInRange(100, 60000), 2000),
  DB_STATEMENT_TIMEOUT_MS: withDefault(intInRange(100, 600000), 10000),
  DB_POOL_MAX: withDefault(intInRange(1, 100), 10),

  APP_VERSION: withDefault(z.string().trim().max(64), '0.0.0-dev'),
  GIT_SHA: withDefault(z.string().trim().max(64), 'unknown'),
  BUILD_TIME: withDefault(z.string().trim().max(64), 'unknown'),

  RATE_LIMIT_WINDOW_MS: withDefault(intInRange(1000, 86_400_000), 60000),
  RATE_LIMIT_MAX: withDefault(intInRange(1, 100000), 10),
  CORS_ORIGINS: optionalString,
  SHUTDOWN_TIMEOUT_MS: withDefault(intInRange(0, 120000), 10000),
  // Number of reverse proxies in front of the API (Nginx = 1). Used for client IPs and rate limiting.
  TRUST_PROXY: withDefault(intInRange(0, 10), 1),

  // Admin console (DECISIONS D-22 to D-26).
  SESSION_TTL_HOURS: withDefault(intInRange(1, 168), 8),
  // auto: Secure cookie only when the request arrived over HTTPS (X-Forwarded-Proto via trust proxy).
  SESSION_COOKIE_SECURE: withDefault(z.enum(['auto', 'true', 'false']), 'auto'),
  LOGIN_RATE_LIMIT_WINDOW_MS: withDefault(intInRange(1000, 86_400_000), 900_000),
  LOGIN_RATE_LIMIT_MAX: withDefault(intInRange(1, 100000), 10),

  // End user accounts and sessions.
  USER_SESSION_TTL_HOURS: withDefault(intInRange(1, 720), 24),
  USER_LOGIN_RATE_LIMIT_WINDOW_MS: withDefault(intInRange(1000, 86_400_000), 900_000),
  USER_LOGIN_RATE_LIMIT_MAX: withDefault(intInRange(1, 100000), 5),
  REGISTER_RATE_LIMIT_WINDOW_MS: withDefault(intInRange(1000, 86_400_000), 900_000),
  REGISTER_RATE_LIMIT_MAX: withDefault(intInRange(1, 100000), 5),
  PASSWORD_CHANGE_RATE_LIMIT_WINDOW_MS: withDefault(intInRange(1000, 86_400_000), 900_000),
  PASSWORD_CHANGE_RATE_LIMIT_MAX: withDefault(intInRange(1, 100000), 5),
  EMAIL_VERIFICATION_ENABLED: withDefault(z.enum(['true', 'false']), 'false'),
});

function readSecretFile(path, issues, name) {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    issues.push(`${name}: cannot read file (check the path and permissions)`);
    return undefined;
  }
}

/** Database name from a postgres:// URL path, if any. */
export function dbNameFromUrl(url) {
  try {
    const name = decodeURIComponent(new URL(url).pathname.slice(1));
    return name || undefined;
  } catch {
    return undefined;
  }
}

function buildDatabaseConfig(env, issues) {
  const common = {
    ssl: env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false,
    connectionTimeoutMillis: env.DB_CONNECT_TIMEOUT_MS,
    statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
    max: env.DB_POOL_MAX,
  };
  if (env.DATABASE_URL) {
    return { ...common, connectionString: env.DATABASE_URL, database: dbNameFromUrl(env.DATABASE_URL) ?? env.DB_NAME };
  }

  let password = env.DB_PASSWORD;
  if (!password && env.DB_PASSWORD_FILE) {
    password = readSecretFile(env.DB_PASSWORD_FILE, issues, 'DB_PASSWORD_FILE');
  }
  if (!env.DB_USER) {
    if (password) issues.push('DB_PASSWORD is set but DB_USER is missing');
    if (env.NODE_ENV === 'production') issues.push('DB_USER and DB_PASSWORD (or DATABASE_URL) are required in production');
  } else if (!password) {
    issues.push('DB_PASSWORD or DB_PASSWORD_FILE is required when DB_USER is set');
  }
  return {
    ...common,
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_NAME,
    user: env.DB_USER,
    password,
  };
}

function parseOrigins(raw) {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Load and validate configuration. Throws ConfigError listing every problem.
 * Error messages name the variable only and never echo its value.
 */
export function loadConfig(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  const env = parsed.data;
  const issues = [];
  const database = buildDatabaseConfig(env, issues);
  const corsOrigins = parseOrigins(env.CORS_ORIGINS);
  for (const origin of corsOrigins) {
    if (!/^https?:\/\/[^/\s]+$/.test(origin)) issues.push(`CORS_ORIGINS: "${origin}" is not an origin like http://host:port`);
  }
  if (issues.length) throw new ConfigError(issues);

  const defaultLevel = env.NODE_ENV === 'test' ? 'silent' : 'info';

  return Object.freeze({
    env: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    isDevelopment: env.NODE_ENV === 'development',
    port: env.PORT,
    host: env.HOST,
    logLevel: env.LOG_LEVEL ?? defaultLevel,
    database: Object.freeze(database),
    release: Object.freeze({
      version: env.APP_VERSION,
      commit: env.GIT_SHA,
      buildTime: env.BUILD_TIME,
    }),
    rateLimit: Object.freeze({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX }),
    corsOrigins: Object.freeze(corsOrigins),
    shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    trustProxy: env.TRUST_PROXY,
    admin: Object.freeze({
      sessionTtlMs: env.SESSION_TTL_HOURS * 3_600_000,
      cookieSecure: env.SESSION_COOKIE_SECURE,
      loginRateLimit: Object.freeze({ windowMs: env.LOGIN_RATE_LIMIT_WINDOW_MS, max: env.LOGIN_RATE_LIMIT_MAX }),
    }),
    auth: Object.freeze({
      sessionTtlMs: env.USER_SESSION_TTL_HOURS * 3_600_000,
      cookieSecure: env.SESSION_COOKIE_SECURE,
      emailVerificationEnabled: env.EMAIL_VERIFICATION_ENABLED === 'true',
      loginRateLimit: Object.freeze({
        windowMs: env.USER_LOGIN_RATE_LIMIT_WINDOW_MS,
        max: env.USER_LOGIN_RATE_LIMIT_MAX,
      }),
      registerRateLimit: Object.freeze({
        windowMs: env.REGISTER_RATE_LIMIT_WINDOW_MS,
        max: env.REGISTER_RATE_LIMIT_MAX,
      }),
      passwordChangeRateLimit: Object.freeze({
        windowMs: env.PASSWORD_CHANGE_RATE_LIMIT_WINDOW_MS,
        max: env.PASSWORD_CHANGE_RATE_LIMIT_MAX,
      }),
    }),
  });
}
