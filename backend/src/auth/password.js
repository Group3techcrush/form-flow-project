import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);

/**
 * Password hashing with scrypt (node:crypto, no native dependency).
 * Parameters follow the OWASP Password Storage Cheat Sheet option
 * N=2^16 (64 MiB), r=8, p=2. They are stored with every hash, so they can be
 * raised later without breaking existing accounts.
 *
 * Stored format: scrypt$<N>$<r>$<p>$<salt base64url>$<hash base64url>
 */
export const DEFAULT_PARAMS = Object.freeze({ N: 2 ** 16, r: 8, p: 2 });
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;

export const PASSWORD_POLICY = Object.freeze({ min: 12, max: 256 });

/** Returns an error message, or null when the password is acceptable. */
export function checkPasswordPolicy(password) {
  if (typeof password !== 'string') return 'Password must be a string';
  if (password.length < PASSWORD_POLICY.min) return `Password must be at least ${PASSWORD_POLICY.min} characters`;
  if (password.length > PASSWORD_POLICY.max) return `Password must be at most ${PASSWORD_POLICY.max} characters`;
  if (password.trim() !== password) return 'Password must not start or end with spaces';
  return null;
}

function maxmem({ N, r, p }) {
  return 128 * N * r * p + 1024 * 1024 * 16; // scrypt needs about 128*N*r bytes; leave headroom
}

export async function hashPassword(password, params = DEFAULT_PARAMS) {
  const salt = randomBytes(SALT_LENGTH);
  const hash = await scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { ...params, maxmem: maxmem(params) });
  return ['scrypt', params.N, params.r, params.p, salt.toString('base64url'), hash.toString('base64url')].join('$');
}

function parse(stored) {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (![N, r, p].every(Number.isSafeInteger) || N < 2 || N > 2 ** 20 || r < 1 || r > 32 || p < 1 || p > 16) return null;
  const salt = Buffer.from(parts[4], 'base64url');
  const hash = Buffer.from(parts[5], 'base64url');
  if (salt.length < 8 || hash.length < 16) return null;
  return { params: { N, r, p }, salt, hash };
}

/** Constant time comparison. Never throws; malformed hashes simply do not match. */
export async function verifyPassword(password, stored) {
  const parsed = parse(stored);
  if (!parsed || typeof password !== 'string') return false;
  try {
    const candidate = await scrypt(password.normalize('NFKC'), parsed.salt, parsed.hash.length, {
      ...parsed.params,
      maxmem: maxmem(parsed.params),
    });
    return timingSafeEqual(candidate, parsed.hash);
  } catch {
    return false;
  }
}

let dummyHash;
/**
 * Hash used when the username does not exist, so a failed sign in takes the
 * same time whether or not the account exists (no username enumeration).
 */
export async function getDummyHash() {
  dummyHash ??= hashPassword(randomBytes(24).toString('base64url'));
  return dummyHash;
}
