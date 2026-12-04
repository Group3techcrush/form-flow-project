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
    expect(c.mongo.uri).toBe('mongodb://localhost:27017/formflow');
    expect(c.release).toEqual({ version: '0.0.0-dev', commit: 'unknown', buildTime: 'unknown' });
    expect(c.rateLimit).toEqual({ windowMs: 60000, max: 10 });
    expect(c.logLevel).toBe('info');
    expect(c.trustProxy).toBe(1);
  });

  it('treats empty strings (as passed by Compose) as unset', () => {
    const c = loadConfig({ PORT: '', APP_VERSION: '', MONGO_USER: '', LOG_LEVEL: '' });
    expect(c.port).toBe(3000);
    expect(c.release.version).toBe('0.0.0-dev');
  });

  it('builds a URI from components and URL encodes credentials', () => {
    const c = loadConfig({
      MONGO_HOST: 'mongo',
      MONGO_USER: 'formflow_app',
      MONGO_PASSWORD: 'p@ss:w/rd?#%',
      MONGO_DB: 'formflow',
    });
    expect(c.mongo.uri).toBe(
      'mongodb://formflow_app:p%40ss%3Aw%2Frd%3F%23%25@mongo:27017/formflow?authSource=formflow',
    );
  });

  it('reads the password from MONGO_PASSWORD_FILE', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ff-'));
    const file = join(dir, 'pw');
    writeFileSync(file, 'from-file\n');
    const c = loadConfig({ MONGO_USER: 'u', MONGO_PASSWORD_FILE: file });
    expect(c.mongo.uri).toContain('u:from-file@');
  });

  it('prefers MONGODB_URI over components', () => {
    const c = loadConfig({ MONGODB_URI: 'mongodb://h:1/x', MONGO_HOST: 'ignored' });
    expect(c.mongo.uri).toBe('mongodb://h:1/x');
  });

  it.each([
    ['mongodb://u:p@h:27017/fromuri?authSource=admin', 'fromuri'],
    ['mongodb://h1:1,h2:2/multi?replicaSet=rs0', 'multi'],
    ['mongodb+srv://cluster.example.net/srvdb', 'srvdb'],
    ['mongodb://h:1/', 'formflow'],
    ['mongodb://h:1', 'formflow'],
    ['mongodb://h:1/?authSource=x', 'formflow'],
  ])('takes the database name from MONGODB_URI %s', (uri, expected) => {
    expect(loadConfig({ MONGODB_URI: uri }).mongo.dbName).toBe(expected);
  });

  it.each([
    [{ PORT: 'abc' }, 'PORT'],
    [{ PORT: '70000' }, 'PORT'],
    [{ NODE_ENV: 'staging' }, 'NODE_ENV'],
    [{ LOG_LEVEL: 'loud' }, 'LOG_LEVEL'],
    [{ MONGODB_URI: 'postgres://x' }, 'MONGODB_URI'],
    [{ MONGO_USER: 'u' }, 'MONGO_PASSWORD'],
    [{ MONGO_PASSWORD: 'secret' }, 'MONGO_USER'],
    [{ NODE_ENV: 'production' }, 'required in production'],
    [{ MONGO_USER: 'u', MONGO_PASSWORD_FILE: '/nonexistent/file' }, 'MONGO_PASSWORD_FILE'],
    [{ CORS_ORIGINS: 'not a url' }, 'CORS_ORIGINS'],
    [{ RATE_LIMIT_MAX: '0' }, 'RATE_LIMIT_MAX'],
    [{ TRUST_PROXY: 'true' }, 'TRUST_PROXY'],
  ])('rejects invalid config %j', (env, mention) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(mention);
  });

  it('never echoes secret values in error messages', () => {
    try {
      loadConfig({ MONGO_PASSWORD: 'SuperSecret123' });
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
