import { describe, expect, it } from 'vitest';
import * as m001 from '../../migrations/001-create-submissions.js';
import { submissionSchema } from '../../src/models/submission.js';
import { EMAIL_PATTERN, SUBMISSION_LIMITS } from '../../src/validation/submissionLimits.js';

// Migration 001 freezes its own copy of the limits. This guards against drift.
describe('migration 001 matches the current limits', () => {
  const p = m001.validator.$jsonSchema.properties;

  it('collection validator limits equal SUBMISSION_LIMITS', () => {
    expect(p.name).toMatchObject({ minLength: SUBMISSION_LIMITS.name.min, maxLength: SUBMISSION_LIMITS.name.max });
    expect(p.email).toMatchObject({ maxLength: SUBMISSION_LIMITS.email.max, pattern: EMAIL_PATTERN });
    expect(p.message).toMatchObject({
      minLength: SUBMISSION_LIMITS.message.min,
      maxLength: SUBMISSION_LIMITS.message.max,
    });
  });

  it('Mongoose schema indexes equal migration indexes', () => {
    const schemaIndexes = submissionSchema.indexes().map(([key, opts]) => ({ key, name: opts.name }));
    expect(schemaIndexes).toEqual(m001.indexes);
  });
});
