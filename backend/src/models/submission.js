import mongoose from 'mongoose';
import {
  EMAIL_PATTERN,
  SUBMISSION_LIMITS as L,
  SUBMISSION_SCHEMA_VERSION,
} from '../validation/submissionLimits.js';

export const SUBMISSIONS_COLLECTION = 'submissions';

/**
 * Mongoose schema: the application layer of defence in depth. The collection
 * also has a server side $jsonSchema validator (migration 001).
 * Index definitions mirror migration 001 (same keys and names) for
 * documentation and a parity test. They are never built by Mongoose
 * (autoIndex is off); migrations own all indexes.
 */
export const submissionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: L.name.min, maxlength: L.name.max },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: L.email.max,
      match: new RegExp(EMAIL_PATTERN),
    },
    message: { type: String, required: true, trim: true, minlength: L.message.min, maxlength: L.message.max },
    schemaVersion: { type: Number, required: true, default: SUBMISSION_SCHEMA_VERSION, immutable: true },
  },
  {
    collection: SUBMISSIONS_COLLECTION,
    timestamps: true, // createdAt and updatedAt, stored as UTC BSON dates
    versionKey: false, // no __v
    strict: 'throw', // unknown paths are an error, never silently stored
  },
);

submissionSchema.index({ createdAt: -1 }, { name: 'createdAt_desc' });
submissionSchema.index({ email: 1, createdAt: -1 }, { name: 'email_createdAt_desc' });

/** Public representation: string `id`, never `_id` or `__v`. */
export function toPublicSubmission(doc) {
  return {
    id: doc._id.toString(),
    name: doc.name,
    email: doc.email,
    message: doc.message,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function registerSubmissionModel(connection) {
  return connection.models.Submission ?? connection.model('Submission', submissionSchema);
}
