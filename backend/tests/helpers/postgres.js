import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

// Superuser of a throwaway test cluster that only listens on 127.0.0.1 and is deleted afterwards.
const SUPERUSER = 'postgres';
const SUPERUSER_PASSWORD = 'test-only-superuser';

export async function freePort() {
  return new Promise((resolve) => {
    const srv = createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/**
 * Start a real PostgreSQL server for one test file: the same 18.7 release as
 * the Docker image (package embedded-postgres, pinned in package.json).
 * About 1.5 s to start. Never mocked.
 */
export async function startPostgres({ port } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'formflow-pg-'));
  const listenPort = port ?? (await freePort());
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    port: listenPort,
    user: SUPERUSER,
    password: SUPERUSER_PASSWORD,
    authMethod: 'scram-sha-256',
    persistent: true, // keep the data across stop() and start(), as when a container restarts
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: [
      '-c', 'listen_addresses=127.0.0.1',
      '-c', 'unix_socket_directories=',
      // Durability is irrelevant for a throwaway test cluster; these make it faster.
      '-c', 'fsync=off',
      '-c', 'synchronous_commit=off',
      '-c', 'full_page_writes=off',
    ],
    onLog: () => {},
    onError: () => {},
  });
  await server.initialise();
  await server.start();

  const url = (database) => `postgres://${SUPERUSER}:${SUPERUSER_PASSWORD}@127.0.0.1:${listenPort}/${database}`;
  let running = true;

  return {
    port: listenPort,
    url,
    /** Create an empty database and return its URL. */
    async createDatabase(name) {
      await server.createDatabase(name);
      return url(name);
    },
    async stop() {
      if (running) await server.stop();
      running = false;
    },
    async start() {
      if (!running) await server.start();
      running = true;
    },
    /** Stop the server and delete its data directory. */
    async destroy() {
      await this.stop().catch(() => {});
      await rm(dir, { recursive: true, force: true });
    },
  };
}
