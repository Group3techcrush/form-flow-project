import { DatabaseUnavailableError } from '../db/errors.js';
import { toPublicSubmission } from '../models/submission.js';
import { SUBMISSION_SCHEMA_VERSION } from '../validation/submissionLimits.js';

export function createSubmissionService({ db }) {
  return {
    /**
     * Store a submission. `input` must already be validated and normalised by
     * the zod schema: only its three string fields are used.
     */
    async create(input) {
      if (!db.isConnected()) throw new DatabaseUnavailableError();
      const doc = await db.models.Submission.create({
        name: input.name,
        email: input.email,
        message: input.message,
        schemaVersion: SUBMISSION_SCHEMA_VERSION,
      });
      return toPublicSubmission(doc);
    },
  };
}
