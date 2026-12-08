import { createHash, randomBytes } from 'node:crypto';
import { USER_LIMITS } from '../validation/userLimits.js';

export const SESSION_COOKIE = 'ff_admin_session';
export const SESSION_COOKIE_PATH = '/api/admin';

export const USER_SESSION_COOKIE = 'ff_user_session';
export const USER_SESSION_COOKIE_PATH = '/api';

/** 256 bit random token. Only its SHA-256 hash is ever stored. */
export function newSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Read a named session token from the Cookie header. Express 5 has no cookie parser built in. */
export function readCookieToken(req, cookieName) {
  const header = req.headers.cookie;
  if (typeof header !== 'string' || header.length > 8192) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== cookieName) continue;
    const value = part.slice(eq + 1).trim();
    return TOKEN_PATTERN.test(value) ? value : null;
  }
  return null;
}

export function readSessionToken(req) {
  return readCookieToken(req, SESSION_COOKIE);
}

export function readUserSessionToken(req) {
  return readCookieToken(req, USER_SESSION_COOKIE);
}

function isSecure(req, setting) {
  if (setting === 'true') return true;
  if (setting === 'false') return false;
  return req.secure; // auto: HTTPS as reported by the trusted proxy (X-Forwarded-Proto)
}

export function setSessionCookie(req, res, token, { ttlMs, cookieSecure }) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: isSecure(req, cookieSecure),
    path: SESSION_COOKIE_PATH,
    maxAge: ttlMs,
  });
}

export function clearSessionCookie(req, res, { cookieSecure }) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'strict',
    secure: isSecure(req, cookieSecure),
    path: SESSION_COOKIE_PATH,
  });
}

export function setUserSessionCookie(req, res, token, { ttlMs, cookieSecure }) {
  res.cookie(USER_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: isSecure(req, cookieSecure),
    path: USER_SESSION_COOKIE_PATH,
    maxAge: ttlMs,
  });
}

export function clearUserSessionCookie(req, res, { cookieSecure }) {
  res.clearCookie(USER_SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'strict',
    secure: isSecure(req, cookieSecure),
    path: USER_SESSION_COOKIE_PATH,
  });
}

/**
 * Coarse browser and OS family label for the user's sessions list.
 * Never stores the raw User-Agent header or any version numbers / device identifiers.
 */
export function parseUserAgentLabel(header) {
  if (typeof header !== 'string' || header.trim() === '') return 'Unknown browser';
  const ua = header.slice(0, 512);

  let browser = 'Other browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Firefox\/|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Chrome\/|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  else if (/curl\//i.test(ua)) browser = 'curl';

  let os = '';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  const label = os ? `${browser} on ${os}` : browser;
  return label.slice(0, USER_LIMITS.userAgentLabel.max);
}
