import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * Environment configuration, validated once at startup.
 *
 * Database connection: either MONGODB_URI (full URI, used by tests and local
 * development) or the component variables MONGO_HOST, MONGO_PORT, MONGO_DB,
 * MONGO_USER and MONGO_PASSWORD (or MONGO_PASSWORD_FILE for Docker secrets).
 * Credentials are URL encoded when the URI is built.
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

  MONGODB_URI: optionalString.pipe(
    z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//, 'must start with mongodb:// or mongodb+srv://')
      .optional(),
  ),
  MONGO_HOST: withDefault(z.string().trim().min(1), 'localhost'),
  MONGO_PORT: withDefault(intInRange(1, 65535), 27017),
  MONGO_DB: withDefault(z.string().trim().regex(/^[A-Za-z0-9_-]{1,63}$/, 'must be a valid database name'), 'formflow'),
  MONGO_USER: optionalString,
  MONGO_PASSWORD: optionalString,
  MONGO_PASSWORD_FILE: optionalString,
  MONGO_AUTH_SOURCE: optionalString,
  MONGO_SERVER_SELECTION_TIMEOUT_MS: withDefault(intInRange(100, 60000), 2000),

  APP_VERSION: withDefault(z.string().trim().max(64), '0.0.0-dev'),
  GIT_SHA: withDefault(z.string().trim().max(64), 'unknown'),
  BUILD_TIME: withDefault(z.string().trim().max(64), 'unknown'),

  RATE_LIMIT_WINDOW_MS: withDefault(intInRange(1000, 86_400_000), 60000),
  RATE_LIMIT_MAX: withDefault(intInRange(1, 100000), 10),
  CORS_ORIGINS: optionalString,
  SHUTDOWN_TIMEOUT_MS: withDefault(intInRange(0, 120000), 10000),
  // Number of reverse proxies in front of the API (Nginx = 1). Used for client IPs and rate limiting.
  TRUST_PROXY: withDefault(intInRange(0, 10), 1),
});

function readSecretFile(path, issues, name) {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    issues.push(`${name}: cannot read file (check the path and permissions)`);
    return undefined;
  }
}

function buildMongoUri(env, issues) {
  if (env.MONGODB_URI) return env.MONGODB_URI;

  let password = env.MONGO_PASSWORD;
  if (!password && env.MONGO_PASSWORD_FILE) {
    password = readSecretFile(env.MONGO_PASSWORD_FILE, issues, 'MONGO_PASSWORD_FILE');
  }

  const hostPart = `${env.MONGO_HOST}:${env.MONGO_PORT}`;
  if (!env.MONGO_USER) {
    if (password) issues.push('MONGO_PASSWORD is set but MONGO_USER is missing');
    if (env.NODE_ENV === 'production') {
      issues.push('MONGO_USER and MONGO_PASSWORD (or MONGODB_URI) are required in production');
    }
    return `mongodb://${hostPart}/${env.MONGO_DB}`;
  }
  if (!password) {
    issues.push('MONGO_PASSWORD or MONGO_PASSWORD_FILE is required when MONGO_USER is set');
    return undefined;
  }
  const user = encodeURIComponent(env.MONGO_USER);
  const pass = encodeURIComponent(password);
  const authSource = encodeURIComponent(env.MONGO_AUTH_SOURCE ?? env.MONGO_DB);
  return `mongodb://${user}:${pass}@${hostPart}/${env.MONGO_DB}?authSource=${authSource}`;
}

/**
 * Database name from a mongodb:// URI path, if any. Mongoose's `dbName` option
 * overrides the URI, so it must agree with the URI when one is given.
 */
export function dbNameFromUri(uri) {
  const match = /^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/.exec(uri);
  if (!match || !match[1]) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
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
  const mongoUri = buildMongoUri(env, issues);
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
    mongo: Object.freeze({
      uri: mongoUri,
      dbName: (env.MONGODB_URI && dbNameFromUri(env.MONGODB_URI)) || env.MONGO_DB,
      serverSelectionTimeoutMS: env.MONGO_SERVER_SELECTION_TIMEOUT_MS,
    }),
    release: Object.freeze({
      version: env.APP_VERSION,
      commit: env.GIT_SHA,
      buildTime: env.BUILD_TIME,
    }),
    rateLimit: Object.freeze({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX }),
    corsOrigins: Object.freeze(corsOrigins),
    shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    trustProxy: env.TRUST_PROXY,
  });
}
