import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const SERVER = fileURLToPath(new URL('../../src/server.js', import.meta.url));
const children = [];
afterAll(() => children.forEach((c) => c.exitCode === null && c.kill('SIGKILL')));

function startServer(env) {
  const child = spawn(process.execPath, [SERVER], {
    env: { PATH: process.env.PATH, NODE_ENV: 'production', LOG_LEVEL: 'info', DATABASE_URL: 'postgres://formflow_app:HiddenDbPw@127.0.0.1:1/formflow', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  return { child, output: () => out };
}

async function waitForOutput(output, text, timeoutMs = 10000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (output().includes(text)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for "${text}". Output:\n${output()}`);
}

async function freePort() {
  return new Promise((resolve) => {
    const srv = createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

describe('server process', () => {
  it('exits 1 with a clear message on invalid configuration', async () => {
    const { child, output } = startServer({ PORT: 'not-a-port', DB_PASSWORD: 'HiddenValue' });
    const [code] = await once(child, 'exit');
    expect(code).toBe(1);
    expect(output()).toContain('Invalid configuration');
    expect(output()).toContain('PORT');
    expect(output()).not.toContain('HiddenValue');
  });

  it.each(['SIGTERM', 'SIGINT'])('shuts down gracefully on %s with exit code 0', async (signal) => {
    const { child, output } = startServer({ PORT: String(await freePort()), HOST: '127.0.0.1' });
    await waitForOutput(output, 'FormFlow API listening');
    child.kill(signal);
    const [code] = await once(child, 'exit');
    expect(code).toBe(0);
    expect(output()).toContain('shutdown complete');
    expect(output()).not.toContain('postgres://');
    expect(output()).not.toContain('HiddenDbPw');
  });
});
