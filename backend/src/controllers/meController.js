import { AppError, ErrorCodes } from '../utils/errors.js';
import { zodIssuesToDetails } from '../validation/details.js';
import { ID_PATTERN } from '../validation/ids.js';
import { meActivityQuerySchema, meListQuerySchema, meStatsQuerySchema } from '../validation/meSchemas.js';

function parse(schema, value) {
  const parsed = schema.safeParse(value ?? {});
  if (!parsed.success) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Request validation failed', {
      details: zodIssuesToDetails(parsed.error.issues),
    });
  }
  return parsed.data;
}

const notFound = () => new AppError(404, ErrorCodes.NOT_FOUND, 'Message not found');

/**
 * The signed in user's own data (/api/me). The user id always comes from the
 * session (req.principal), never from the body, params or query.
 */
export function createMeController({ dashboard }) {
  return {
    async listSubmissions(req, res) {
      const query = parse(meListQuerySchema, req.query);
      res.json(await dashboard.list({ ...query, userId: req.principal.id }));
    },

    async getSubmission(req, res) {
      const { id } = req.params;
      // Someone else's message is "not found", exactly like one that never existed, so ids cannot be probed.
      if (!ID_PATTERN.test(id)) throw notFound();
      const item = await dashboard.get(req.principal.id, id.toLowerCase());
      if (!item) throw notFound();
      res.json({ item });
    },

    async stats(req, res) {
      const { tz, weeks } = parse(meStatsQuerySchema, req.query);
      res.json(await dashboard.stats({ userId: req.principal.id, timeZone: tz, weeks }));
    },

    async activity(req, res) {
      const { limit } = parse(meActivityQuerySchema, req.query);
      res.json(await dashboard.activity({ userId: req.principal.id, limit }));
    },
  };
}
