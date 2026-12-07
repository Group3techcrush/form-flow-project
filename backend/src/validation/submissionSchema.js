import { z } from 'zod';
import { SUBMISSION_LIMITS as L } from './submissionLimits.js';

// Missing fields and non string values (including objects such as { "$gt": "" })
// are rejected here, before anything reaches the database.
const requiredString = (label) =>
  z.string({
    error: (issue) => (issue.input === undefined ? `${label} is required` : `${label} must be a string`),
  });

const collapseWhitespace = (s) => s.trim().replace(/\s+/g, ' ');

export const submissionSchema = z.strictObject(
  {
    name: requiredString('Name')
      .transform(collapseWhitespace)
      .pipe(
        z
          .string()
          .min(1, 'Name is required')
          .min(L.name.min, `Name must be at least ${L.name.min} characters`)
          .max(L.name.max, `Name must be at most ${L.name.max} characters`),
      ),
    email: requiredString('Email')
      .trim()
      .toLowerCase()
      .min(1, 'Email is required')
      .max(L.email.max, `Email must be at most ${L.email.max} characters`)
      .pipe(z.email('Must be a valid email address')),
    message: requiredString('Message')
      .trim()
      .min(1, 'Message is required')
      .min(L.message.min, `Message must be at least ${L.message.min} characters`)
      .max(L.message.max, `Message must be at most ${L.message.max} characters`),
  },
  { error: (issue) => (issue.code === 'invalid_type' ? 'Request body must be a JSON object' : undefined) },
);
