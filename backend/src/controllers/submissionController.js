import { AppError, ErrorCodes } from '../utils/errors.js';
import { submissionSchema } from '../validation/submissionSchema.js';
import { zodIssuesToDetails } from '../validation/details.js';

export function createSubmissionController({ service }) {
  return {
    async create(req, res) {
      const parsed = submissionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Request validation failed', {
          details: zodIssuesToDetails(parsed.error.issues),
        });
      }
      // The account comes only from a valid session. The strict schema already refuses a
      // user_id (or any other extra field) in the body with 400.
      const userId = req.principal?.realm === 'user' ? req.principal.id : null;
      const submission = await service.create(parsed.data, { userId });
      req.log?.info({ submissionId: submission.id, linked: userId !== null }, 'submission stored');
      res.status(201).location(`/api/submissions/${submission.id}`).json(submission);
    },
  };
}
