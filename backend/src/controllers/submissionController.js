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
      const submission = await service.create(parsed.data);
      req.log?.info({ submissionId: submission.id }, 'submission stored');
      res.status(201).location(`/api/submissions/${submission.id}`).json(submission);
    },
  };
}
