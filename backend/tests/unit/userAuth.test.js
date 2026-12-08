import { describe, expect, it } from 'vitest';
import { COMMON_PASSWORDS, isCommonPassword } from '../../src/auth/commonPasswords.js';
import { checkUserPasswordPolicy } from '../../src/auth/password.js';
import { parseUserAgentLabel, readUserSessionToken } from '../../src/auth/session.js';
import { loadConfig } from '../../src/config/index.js';
import {
  changePasswordSchema,
  deleteAccountSchema,
  registerSchema,
  userLoginSchema,
} from '../../src/validation/userAuthSchemas.js';

describe('common passwords list', () => {
  it('bundles 1,000 common passwords and matches case insensitively', () => {
    expect(COMMON_PASSWORDS.size).toBe(1000);
    expect(isCommonPassword('password1234')).toBe(true);
    expect(isCommonPassword('PASSWORD1234')).toBe(true);
    expect(isCommonPassword('123456789012')).toBe(true);
    expect(isCommonPassword('correct horse battery staple')).toBe(false);
    expect(isCommonPassword(null)).toBe(false);
  });
});

describe('user password policy', () => {
  it('enforces 12 to 128 code points, no outer spaces, no composition rules, and rejects common passwords', () => {
    expect(checkUserPasswordPolicy(12345)).toMatch(/string/);
    expect(checkUserPasswordPolicy('short')).toMatch(/at least 12/);
    expect(checkUserPasswordPolicy(' leading space pw')).toMatch(/spaces/);
    expect(checkUserPasswordPolicy('trailing space pw ')).toMatch(/spaces/);
    expect(checkUserPasswordPolicy('x'.repeat(129))).toMatch(/at most 128/);
    expect(checkUserPasswordPolicy('password1234')).toMatch(/common/);
    // 128 emoji is 128 Unicode code points (allowed) even though UTF-16 length is 256.
    expect(checkUserPasswordPolicy('😀'.repeat(128))).toBeNull();
    // All lowercase passphrase with spaces inside is allowed (no composition rules).
    expect(checkUserPasswordPolicy('correct horse battery staple')).toBeNull();
  });
});

describe('user session helpers', () => {
  it('reads only well formed ff_user_session cookies', () => {
    const token = 'B'.repeat(43);
    const req = (cookie) => ({ headers: { cookie } });
    expect(readUserSessionToken(req(`ff_admin_session=${'A'.repeat(43)}; ff_user_session=${token}`))).toBe(token);
    expect(readUserSessionToken(req(`ff_admin_session=${token}`))).toBeNull();
    expect(readUserSessionToken(req('ff_user_session=bad'))).toBeNull();
    expect(readUserSessionToken(req(undefined))).toBeNull();
  });

  it('derives coarse browser and OS labels without storing raw headers', () => {
    expect(parseUserAgentLabel(undefined)).toBe('Unknown browser');
    expect(parseUserAgentLabel('')).toBe('Unknown browser');
    expect(
      parseUserAgentLabel('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'),
    ).toBe('Chrome on Linux');
    expect(
      parseUserAgentLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Edg/131.0'),
    ).toBe('Edge on Windows');
    expect(parseUserAgentLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile Safari/604.1')).toBe(
      'Safari on iOS',
    );
    expect(parseUserAgentLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Gecko/20100101 Firefox/132.0')).toBe(
      'Firefox on macOS',
    );
    expect(parseUserAgentLabel('Mozilla/5.0 (Linux; Android 15) OPR/85.0.0.0')).toBe('Opera on Android');
    expect(parseUserAgentLabel('Mozilla/5.0 (X11; CrOS x86_64) SamsungBrowser/25.0')).toBe(
      'Samsung Internet on ChromeOS',
    );
    expect(parseUserAgentLabel('curl/8.5.0')).toBe('curl');
    expect(parseUserAgentLabel('CustomClient/1.0')).toBe('Other browser');
  });
});

describe('user auth validation schemas', () => {
  it('normalises and validates registration payloads strictly', () => {
    const ok = registerSchema.parse({
      email: '  Ada@Example.COM ',
      displayName: '  Ada   Lovelace  ',
      password: 'correct horse battery staple',
    });
    expect(ok).toEqual({
      email: 'ada@example.com',
      displayName: 'Ada Lovelace',
      password: 'correct horse battery staple',
    });

    expect(registerSchema.safeParse({ email: 'ada@example.com', displayName: 'Ada', password: 'password1234' }).success).toBe(
      false,
    );
    expect(
      registerSchema.safeParse({
        email: 'ada@example.com',
        displayName: 'Ada',
        password: 'correct horse battery staple',
        role: 'admin',
      }).success,
    ).toBe(false);
    expect(registerSchema.safeParse('not-an-object').success).toBe(false);
  });

  it('validates login, password change, and delete account schemas', () => {
    expect(userLoginSchema.parse({ email: ' Ada@Example.com ', password: 'x' })).toEqual({
      email: 'ada@example.com',
      password: 'x',
    });
    expect(
      changePasswordSchema.safeParse({
        currentPassword: 'old-password-1',
        newPassword: 'password1234',
      }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({
        currentPassword: 'old-password-1',
        newPassword: 'another long safe passphrase',
      }).success,
    ).toBe(true);
    expect(deleteAccountSchema.safeParse({ password: '' }).success).toBe(false);
    expect(deleteAccountSchema.safeParse({ password: 'secret' }).success).toBe(true);
  });
});

describe('auth configuration defaults', () => {
  it('loads default user auth limits and disables email verification by default', () => {
    const cfg = loadConfig({ NODE_ENV: 'test' });
    expect(cfg.auth).toEqual({
      sessionTtlMs: 24 * 3_600_000,
      cookieSecure: 'auto',
      emailVerificationEnabled: false,
      loginRateLimit: { windowMs: 900_000, max: 5 },
      registerRateLimit: { windowMs: 900_000, max: 5 },
      passwordChangeRateLimit: { windowMs: 900_000, max: 5 },
    });
  });
});
