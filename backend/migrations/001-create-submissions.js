/**
 * Migration 001: create the `submissions` collection with a server side
 * $jsonSchema validator and its indexes.
 *
 * Values are frozen here on purpose (a migration is a historical record).
 * tests/unit/migrations.test.js asserts they match src/validation/submissionLimits.js.
 * Idempotent: safe to run any number of times.
 */
export const id = '001-create-submissions';
export const description = 'Create submissions collection with $jsonSchema validator and indexes';

export const COLLECTION = 'submissions';

export const validator = {
  $jsonSchema: {
    bsonType: 'object',
    title: 'FormFlow submission (schemaVersion 1)',
    required: ['_id', 'name', 'email', 'message', 'schemaVersion', 'createdAt', 'updatedAt'],
    additionalProperties: false,
    properties: {
      _id: { bsonType: 'objectId' },
      name: { bsonType: 'string', minLength: 2, maxLength: 100 },
      email: { bsonType: 'string', maxLength: 254, pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$' },
      message: { bsonType: 'string', minLength: 10, maxLength: 2000 },
      schemaVersion: { bsonType: 'int', minimum: 1 },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
};

export const VALIDATION_OPTIONS = { validationLevel: 'strict', validationAction: 'error' };

export const indexes = [
  { key: { createdAt: -1 }, name: 'createdAt_desc' },
  { key: { email: 1, createdAt: -1 }, name: 'email_createdAt_desc' },
];

/** @param {import('mongodb').Db} db */
export async function up(db) {
  let [existing] = await db.listCollections({ name: COLLECTION }).toArray();
  if (!existing) {
    try {
      await db.createCollection(COLLECTION, { validator, ...VALIDATION_OPTIONS });
    } catch (err) {
      if (err?.code !== 48) throw err; // NamespaceExists: created concurrently, apply validator below
      [existing] = await db.listCollections({ name: COLLECTION }).toArray();
    }
  }
  if (existing) {
    const opts = existing.options ?? {};
    const same =
      JSON.stringify(opts.validator) === JSON.stringify(validator) &&
      opts.validationLevel === VALIDATION_OPTIONS.validationLevel &&
      opts.validationAction === VALIDATION_OPTIONS.validationAction;
    if (!same) {
      await db.command({ collMod: COLLECTION, validator, ...VALIDATION_OPTIONS });
    }
  }
  const collection = db.collection(COLLECTION);
  for (const { key, name } of indexes) {
    await collection.createIndex(key, { name }); // no op when an identical index exists
  }
}
