import { describe, expect, it, vi } from 'vitest';
import {
  Capabilities,
  Realms,
  capabilitiesFor,
  knownRoles,
  makePrincipal,
  requireCapability,
} from '../../src/auth/permissions.js';
import { ADMIN_ROLES } from '../../src/models/admin.js';
import { USER_ROLES } from '../../src/models/user.js';
import { previousWeeks, weekStart } from '../../src/services/userDashboardService.js';
import { encodeCursor } from '../../src/utils/cursor.js';
import { activityQuerySchema, bulkReadSchema, usersListQuerySchema } from '../../src/validation/adminSchemas.js';
import * as meSchemas from '../../src/validation/meSchemas.js';
import { updateProfileSchema } from '../../src/validation/userAuthSchemas.js';

const { meListQuerySchema, meStatsQuerySchema } = meSchemas;

const ID = '019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d05';

describe('permissions module', () => {
  it('maps every role the database allows, and nothing else', () => {
    expect(knownRoles(Realms.USER).sort()).toEqual([...USER_ROLES].sort());
    expect(knownRoles(Realms.STAFF).sort()).toEqual([...ADMIN_ROLES].sort());
    for (const role of USER_ROLES) expect(capabilitiesFor(Realms.USER, role).size).toBeGreaterThan(0);
    for (const role of ADMIN_ROLES) expect(capabilitiesFor(Realms.STAFF, role).size).toBeGreaterThan(0);
  });

  it('gives end users only ":own" capabilities and staff none of them', () => {
    for (const role of USER_ROLES) {
      for (const cap of capabilitiesFor(Realms.USER, role)) expect(cap).toMatch(/:own$/);
    }
    for (const role of ADMIN_ROLES) {
      for (const cap of capabilitiesFor(Realms.STAFF, role)) expect(cap).not.toMatch(/:own$/);
    }
  });

  it('gives nothing to a role used in the wrong realm, or to unknown realms and roles', () => {
    expect(capabilitiesFor(Realms.USER, 'admin').size).toBe(0);
    expect(capabilitiesFor(Realms.STAFF, 'user').size).toBe(0);
    expect(capabilitiesFor('root', 'admin').size).toBe(0);
    expect(capabilitiesFor(Realms.STAFF, '__proto__').size).toBe(0);
    expect(capabilitiesFor(Realms.USER, 'constructor').size).toBe(0);
  });

  it('checks capabilities in middleware: 401 without a principal, 403 without the capability', () => {
    expect(() => requireCapability('users:everything')).toThrow('Unknown capability');
    const check = requireCapability(Capabilities.USERS_MANAGE);
    const run = (req) => {
      const next = vi.fn();
      check({ log: { warn: vi.fn() }, ...req }, {}, next);
      return next.mock.calls[0][0];
    };
    expect(run({}).status).toBe(401);
    expect(run({ principal: makePrincipal(Realms.USER, { id: ID, role: 'user' }) }).status).toBe(403);
    expect(run({ principal: makePrincipal(Realms.STAFF, { id: ID, role: 'admin' }) })).toBeUndefined();
  });
});

describe('dashboard query schemas', () => {
  it('round trips a keyset cursor and rejects tampered ones', () => {
    const cursor = encodeCursor({ createdAt: new Date('2026-12-07T10:00:00.123Z'), id: ID });
    const ok = meListQuerySchema.parse({ cursor });
    expect(ok.cursor).toEqual({ createdAt: new Date('2026-12-07T10:00:00.123Z'), id: ID });
    expect(ok).toMatchObject({ status: 'all', limit: 20 });
    const bad = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const cursor of [bad({ t: '2026-12-07', i: ID }), bad({ t: '2026-12-07T10:00:00.123Z', i: 'x' }), bad([1]), 'bm90IGpzb24', '***']) {
      expect(meListQuerySchema.safeParse({ cursor }).success, cursor).toBe(false);
    }
  });

  it('bounds limits and weeks, and refuses unknown parameters', () => {
    expect(meListQuerySchema.safeParse({ limit: '50' }).success).toBe(true);
    expect(meListQuerySchema.safeParse({ limit: '1.5' }).success).toBe(false);
    expect(meStatsQuerySchema.parse({})).toEqual({ tz: 'UTC', weeks: 12 });
    expect(meStatsQuerySchema.safeParse({ weeks: '0' }).success).toBe(false);
    expect(meSchemas).not.toHaveProperty('meActivityQuerySchema'); // the feed moved to staff (D-72)
    expect(activityQuerySchema.parse({})).toEqual({ limit: 25 });
    expect(activityQuerySchema.parse({ type: 'signed_in', userId: ID.toUpperCase() })).toEqual({ type: 'signed_in', userId: ID, limit: 25 });
    expect(activityQuerySchema.safeParse({ type: 'deleted_everything' }).success).toBe(false);
    expect(activityQuerySchema.safeParse({ userId: 'not-an-id' }).success).toBe(false);
    expect(activityQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(activityQuerySchema.safeParse({ q: 'anything' }).success).toBe(false);
    expect(usersListQuerySchema.parse({})).toEqual({ status: 'all', limit: 25 });
    expect(usersListQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
  });
});

describe('week helpers', () => {
  it('starts weeks on Monday and lists them oldest first', () => {
    expect(weekStart('2026-12-07')).toBe('2026-12-07'); // a Monday
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // a Sunday
    expect(weekStart('2026-01-01')).toBe('2025-12-29'); // across a year
    expect(previousWeeks('2026-12-09', 3)).toEqual(['2026-11-23', '2026-11-30', '2026-12-07']);
  });
});

describe('profile and bulk schemas', () => {
  it('accepts any subset of the preferences, trims, and refuses everything else', () => {
    expect(updateProfileSchema.parse({ displayName: '  Ada   King ' })).toEqual({ displayName: 'Ada King' });
    expect(updateProfileSchema.parse({ theme: 'dark', timeZone: ' Europe/London ' })).toEqual({ theme: 'dark', timeZone: 'Europe/London' });
    for (const bad of [{}, { theme: 'blue' }, { timeZone: 'Etc/Nowhere' }, { timeZone: 7 }, { email: 'a@b.co' }, null, []]) {
      expect(updateProfileSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('lowercases and removes duplicate ids in a bulk request', () => {
    expect(bulkReadSchema.parse({ ids: [ID.toUpperCase(), ID] })).toEqual({ ids: [ID] });
    expect(bulkReadSchema.safeParse({ ids: Array(101).fill(ID) }).success).toBe(false);
  });
});
