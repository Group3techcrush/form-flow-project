import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as m001 from '../../migrations/001-create-submissions.js';
import { runMigrations } from '../../src/db/migrate.js';
import { startMongo } from '../helpers/realApp.js';

let mongo;
let conn;
let db;

beforeAll(async () => {
  mongo = await startMongo();
  conn = await mongoose.createConnection(mongo.getUri(), { dbName: 'formflow_migrations' }).asPromise();
  db = conn.db;
});
afterAll(async () => {
  await conn?.close();
  await mongo?.stop();
});

async function collectionInfo() {
  const [info] = await db.listCollections({ name: 'submissions' }).toArray();
  return info;
}

describe('migrations', () => {
  it('first run applies 001 and creates the validator and indexes', async () => {
    const result = await runMigrations(db);
    expect(result.applied).toEqual(['001-create-submissions']);

    const info = await collectionInfo();
    expect(info.options.validationLevel).toBe('strict');
    expect(info.options.validationAction).toBe('error');
    expect(info.options.validator).toEqual(m001.validator);

    const indexes = await db.collection('submissions').indexes();
    expect(indexes.map((i) => i.name).sort()).toEqual(['_id_', 'createdAt_desc', 'email_createdAt_desc']);
    expect(indexes.find((i) => i.name === 'email_createdAt_desc').key).toEqual({ email: 1, createdAt: -1 });
  });

  it('second run is a no op', async () => {
    const result = await runMigrations(db);
    expect(result).toEqual({ applied: [], skipped: ['001-create-submissions'] });

    const records = await db.collection('migrations').find({}).toArray();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ id: '001-create-submissions' });
    expect(records[0].appliedAt).toBeInstanceOf(Date);

    const indexes = await db.collection('submissions').indexes();
    expect(indexes).toHaveLength(3);
    const collections = await db.listCollections({ name: 'submissions' }).toArray();
    expect(collections).toHaveLength(1);
  });

  it('migration 001 itself is idempotent even without its record (crash recovery)', async () => {
    await db.collection('migrations').deleteMany({});
    const result = await runMigrations(db);
    expect(result.applied).toEqual(['001-create-submissions']);
    expect(await db.collection('submissions').indexes()).toHaveLength(3);
  });

  it('repairs a collection created without a validator (for example by autoCreate)', async () => {
    await db.collection('submissions').drop();
    await db.createCollection('submissions');
    await m001.up(db);
    const info = await collectionInfo();
    expect(info.options.validator).toEqual(m001.validator);
  });

  it('rejects duplicate migration ids and malformed modules', async () => {
    await expect(runMigrations(db, { migrations: [m001, m001] })).rejects.toThrow('Duplicate migration id');
    await expect(runMigrations(db, { migrations: [{ id: 'x' }] })).rejects.toThrow('Invalid migration module');
  });
});
