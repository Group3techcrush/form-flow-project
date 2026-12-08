import { clearSessionCookie, readSessionToken, setSessionCookie } from '../auth/session.js';
import { AppError, ErrorCodes } from '../utils/errors.js';
import { CSV_BOM, csvRow } from '../utils/csv.js';
import {
  ID_PATTERN,
  bulkReadSchema,
  emptyBodySchema,
  exportQuerySchema,
  listQuerySchema,
  loginSchema,
  statsQuerySchema,
  usersListQuerySchema,
} from '../validation/adminSchemas.js';
import { zodIssuesToDetails } from '../validation/details.js';

function parse(schema, value) {
  const parsed = schema.safeParse(value ?? {});
  if (!parsed.success) {
    throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Request validation failed', {
      details: zodIssuesToDetails(parsed.error.issues),
    });
  }
  return parsed.data;
}

function submissionId(req) {
  const { id } = req.params;
  if (!ID_PATTERN.test(id)) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Message not found');
  return id;
}

const EXPORT_COLUMNS = ['Reference', 'Received (UTC)', 'Name', 'Email', 'Message', 'Delivery', 'Opened (UTC)', 'Opened by'];

function userId(req) {
  const { id } = req.params;
  if (!ID_PATTERN.test(id)) throw new AppError(404, ErrorCodes.NOT_FOUND, 'User not found');
  return id.toLowerCase();
}

export function createAdminController({ auth, submissions, users, cookie }) {
  /** Change a user's active flag. Logged with the action and the two ids only, never names or emails. */
  async function setActive(req, res, active) {
    const id = userId(req);
    parse(emptyBodySchema, req.body);
    const item = await users.setActive(id, active);
    if (!item) throw new AppError(404, ErrorCodes.NOT_FOUND, 'User not found');
    req.log?.info(
      { action: active ? 'user.reactivate' : 'user.deactivate', adminId: req.principal.id, targetUserId: id },
      'admin changed a user account',
    );
    res.json({ item });
  }

  return {
    async login(req, res) {
      const { username, password } = parse(loginSchema, req.body);
      const result = await auth.signIn(username, password);
      if (!result) {
        req.log?.warn({ adminUser: username.toLowerCase() }, 'admin sign in failed');
        throw new AppError(401, ErrorCodes.INVALID_CREDENTIALS, 'Incorrect username or password');
      }
      setSessionCookie(req, res, result.token, cookie);
      req.log?.info({ adminUser: result.user.username }, 'admin signed in');
      res.json({ user: result.user, expiresAt: result.expiresAt.toISOString() });
    },

    async logout(req, res) {
      await auth.signOut(readSessionToken(req));
      clearSessionCookie(req, res, cookie);
      req.log?.info('admin signed out');
      res.status(204).end();
    },

    me(req, res) {
      res.json({ user: req.admin.user, expiresAt: req.admin.expiresAt.toISOString() });
    },

    async stats(req, res) {
      const { tz } = parse(statsQuerySchema, req.query);
      res.json(await submissions.stats({ timeZone: tz }));
    },

    async list(req, res) {
      res.json(await submissions.list(parse(listQuerySchema, req.query)));
    },

    async get(req, res) {
      const item = await submissions.get(submissionId(req));
      if (!item) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Message not found');
      req.log?.info({ adminUser: req.admin.user.username, submissionId: item.id }, 'admin viewed submission');
      res.json({ item });
    },

    async markRead(req, res) {
      const id = submissionId(req);
      parse(emptyBodySchema, req.body);
      const item = await submissions.markRead(id, req.admin.user.username);
      if (!item) throw new AppError(404, ErrorCodes.NOT_FOUND, 'Message not found');
      res.json({ item });
    },

    async markManyRead(req, res) {
      const { ids } = parse(bulkReadSchema, req.body);
      const result = await submissions.markManyRead(ids, req.admin.user.username);
      req.log?.info({ adminUser: req.admin.user.username, requested: ids.length, updated: result.updated }, 'admin marked messages as opened');
      res.json(result);
    },

    async listUsers(req, res) {
      res.json(await users.list(parse(usersListQuerySchema, req.query)));
    },

    async getUser(req, res) {
      const item = await users.get(userId(req));
      if (!item) throw new AppError(404, ErrorCodes.NOT_FOUND, 'User not found');
      res.json({ item });
    },

    deactivateUser: (req, res) => setActive(req, res, false),
    reactivateUser: (req, res) => setActive(req, res, true),

    async exportCsv(req, res) {
      const criteria = parse(exportQuerySchema, req.query);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="formflow-messages-${stamp}.csv"`);
      res.write(CSV_BOM + csvRow(EXPORT_COLUMNS));
      let rows = 0;
      for await (const row of submissions.exportRows(criteria)) {
        res.write(
          csvRow([
            row.id,
            row.createdAt.toISOString(),
            row.name,
            row.email,
            row.message,
            'Delivered',
            row.readAt ? row.readAt.toISOString() : '',
            row.readBy ?? '',
          ]),
        );
        rows += 1;
      }
      req.log?.info({ adminUser: req.admin.user.username, rows }, 'admin exported submissions');
      res.end();
    },
  };
}
