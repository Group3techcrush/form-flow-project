import { createHash, randomBytes } from 'node:crypto';

export const SESSION_COOKIE = 'ff_admin_session';
export const SESSION_COOKIE_PATH = '/api/admin';

/** 256 bit random token. Only its SHA-256 hash is ever stored. */
export function newSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Read the session token from the Cookie header. Express 5 has no cookie parser built in. */
export function readSessionToken(req) {
  const header = req.headers.cookie;
  if (typeof header !== 'string' || header.length > 8192) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== SESSION_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    return TOKEN_PATTERN.test(value) ? value : null;
  }
  return null;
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
