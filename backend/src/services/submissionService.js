import { submissions } from '../db/schema.js';
import { toPublicSubmission } from '../models/submission.js';
import { SUBMISSION_SCHEMA_VERSION } from '../validation/submissionLimits.js';

export function createSubmissionService({ db }) {
  return {
    /**
     * Store a submission. `input` must already be validated and normalised by
     * the zod schema: only its three string fields are used, always as query
     * parameters. `userId` is the signed in sender, or null for anonymous messages.
     */
    async create(input, { userId = null } = {}) {
      const [row] = await db.db
        .insert(submissions)
        .values({
          name: input.name,
          email: input.email,
          message: input.message,
          schemaVersion: SUBMISSION_SCHEMA_VERSION,
          userId,
        })
        .returning();
      return toPublicSubmission(row);
    },
  };
}
