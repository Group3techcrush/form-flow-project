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
      // The route requires a user session, so the account comes only from it. The strict
      // schema already refuses a user_id (or any other extra field) in the body with 400.
      const userId = req.principal.id;
      const submission = await service.create(parsed.data, { userId });
      req.log?.info({ submissionId: submission.id, userId }, 'submission stored');
      res.status(201).location(`/api/submissions/${submission.id}`).json(submission);
    },
  };
}
