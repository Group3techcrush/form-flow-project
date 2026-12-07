import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../src/config/index.js';

describe('loadConfig', () => {
  it('applies safe defaults in development', () => {
    const c = loadConfig({});
    expect(c.env).toBe('development');
    expect(c.port).toBe(3000);
    expect(c.host).toBe('0.0.0.0');
    expect(c.database).toMatchObject({ host: 'localhost', port: 5432, database: 'formflow', ssl: false });
    expect(c.database).toMatchObject({ connectionTimeoutMillis: 2000, statementTimeoutMs: 10000, max: 10 });
    expect(c.release).toEqual({ version: '0.0.0-dev', commit: 'unknown', buildTime: 'unknown' });
    expect(c.rateLimit).toEqual({ windowMs: 60000, max: 10 });
    expect(c.logLevel).toBe('info');
    expect(c.trustProxy).toBe(1);
  });

  it('treats empty strings (as passed by Compose) as unset', () => {
    const c = loadConfig({ PORT: '', APP_VERSION: '', DB_USER: '', LOG_LEVEL: '' });
    expect(c.port).toBe(3000);
    expect(c.release.version).toBe('0.0.0-dev');
  });

  it('passes components to the driver as separate fields, so passwords need no encoding', () => {
    const c = loadConfig({
      DB_HOST: 'postgres',
      DB_PORT: '5433',
      DB_USER: 'formflow_app',
      DB_PASSWORD: 'p@ss:w/rd?#%',
      DB_NAME: 'formflow',
    });
    expect(c.database).toMatchObject({ host: 'postgres', port: 5433, user: 'formflow_app', password: 'p@ss:w/rd?#%', database: 'formflow' });
    expect(c.database).not.toHaveProperty('connectionString');
  });

  it('reads the password from DB_PASSWORD_FILE', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ff-'));
    const file = join(dir, 'pw');
    writeFileSync(file, 'from-file\n');
    const c = loadConfig({ DB_USER: 'u', DB_PASSWORD_FILE: file });
    expect(c.database.password).toBe('from-file');
  });

  it('prefers DATABASE_URL over components and takes the database name from it', () => {
    const c = loadConfig({ DATABASE_URL: 'postgres://u:p@h:1/fromurl?sslmode=require', DB_HOST: 'ignored' });
    expect(c.database.connectionString).toBe('postgres://u:p@h:1/fromurl?sslmode=require');
    expect(c.database).not.toHaveProperty('host');
    expect(c.database.database).toBe('fromurl');
    expect(loadConfig({ DATABASE_URL: 'postgresql://h:1' }).database.database).toBe('formflow');
  });

  it('turns on TLS with certificate checks when DB_SSL is true', () => {
    expect(loadConfig({ DB_SSL: 'true' }).database.ssl).toEqual({ rejectUnauthorized: true });
  });

  it.each([
    [{ PORT: 'abc' }, 'PORT'],
    [{ PORT: '70000' }, 'PORT'],
    [{ NODE_ENV: 'staging' }, 'NODE_ENV'],
    [{ LOG_LEVEL: 'loud' }, 'LOG_LEVEL'],
    [{ DATABASE_URL: 'mongodb://x' }, 'DATABASE_URL'],
    [{ DB_USER: 'u' }, 'DB_PASSWORD'],
    [{ DB_PASSWORD: 'secret' }, 'DB_USER'],
    [{ NODE_ENV: 'production' }, 'required in production'],
    [{ DB_USER: 'u', DB_PASSWORD_FILE: '/nonexistent/file' }, 'DB_PASSWORD_FILE'],
    [{ DB_SSL: 'maybe' }, 'DB_SSL'],
    [{ DB_POOL_MAX: '0' }, 'DB_POOL_MAX'],
    [{ CORS_ORIGINS: 'not a url' }, 'CORS_ORIGINS'],
    [{ RATE_LIMIT_MAX: '0' }, 'RATE_LIMIT_MAX'],
    [{ TRUST_PROXY: 'true' }, 'TRUST_PROXY'],
  ])('rejects invalid config %j', (env, mention) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(mention);
  });

  it('never echoes secret values in error messages', () => {
    try {
      loadConfig({ DB_PASSWORD: 'SuperSecret123' });
      expect.unreachable();
    } catch (err) {
      expect(err.message).not.toContain('SuperSecret123');
    }
  });

  it('parses CORS_ORIGINS and defaults log level to silent in test', () => {
    const c = loadConfig({ NODE_ENV: 'test', CORS_ORIGINS: 'http://localhost:5173, http://127.0.0.1:5173' });
    expect(c.corsOrigins).toEqual(['http://localhost:5173', 'http://127.0.0.1:5173']);
    expect(c.logLevel).toBe('silent');
  });
});
