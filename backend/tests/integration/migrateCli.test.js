import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startMongo } from '../helpers/realApp.js';

const CLI = fileURLToPath(new URL('../../src/migrate.js', import.meta.url));
let mongo;

beforeAll(async () => {
  mongo = await startMongo();
});
afterAll(async () => {
  await mongo?.stop();
});

async function runCli(env) {
  const child = spawn(process.execPath, [CLI], {
    env: { PATH: process.env.PATH, NODE_ENV: 'production', LOG_LEVEL: 'info', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const [code] = await once(child, 'exit');
  return { code, out };
}

describe('npm run migrate (CLI)', () => {
  it('applies migrations, then is a no op on the second run (exit 0 both times)', async () => {
    const env = { MONGODB_URI: mongo.getUri('formflow_cli') };
    const first = await runCli(env);
    expect(first.code).toBe(0);
    expect(first.out).toContain('"applied":["001-create-submissions"]');

    const second = await runCli(env);
    expect(second.code).toBe(0);
    expect(second.out).toContain('"applied":[]');

    const conn = await mongoose.createConnection(mongo.getUri('formflow_cli')).asPromise();
    try {
      expect(await conn.db.collection('migrations').countDocuments()).toBe(1);
    } finally {
      await conn.close();
    }
  });

  it('exits 1 without leaking the URI when the database is unreachable', async () => {
    const { code, out } = await runCli({
      MONGODB_URI: 'mongodb://formflow_app:HiddenPw@127.0.0.1:1/formflow?authSource=formflow',
      MONGO_SERVER_SELECTION_TIMEOUT_MS: '200',
    });
    expect(code).toBe(1);
    expect(out).toContain('migration failed');
    expect(out).not.toContain('HiddenPw');
  }, 60000);
});
