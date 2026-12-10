/**
 * Password hashing with scrypt, which Node runs on its worker threads, so a whole class signing in
 * at once does not hold up live lessons. Hashes from earlier versions (bcrypt) still work and are
 * replaced with scrypt hashes the next time that person signs in.
 *
 * Format: scrypt$<N>$<r>$<p>$<salt, base64>$<hash, base64>
 */
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import bcrypt from 'bcryptjs';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number, opts: crypto.ScryptOptions) => Promise<Buffer>;
const N = 16384,
  R = 8,
  P = 1,
  LEN = 32;
const opts = (n: number, r: number, p: number) => ({ N: n, r, p, maxmem: 256 * n * r });

export async function hashPassword(password: string) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password.normalize('NFKC'), salt, LEN, opts(N, R, P));
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

/** For start-up and seeding only (blocks while it works). */
export function hashPasswordSync(password: string) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password.normalize('NFKC'), salt, LEN, opts(N, R, P));
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string) {
  if (stored.startsWith('$2')) return bcrypt.compare(password, stored);
  const [kind, n, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length, opts(Number(n), Number(r), Number(p)));
  return crypto.timingSafeEqual(actual, expected);
}

/** True for hashes made with older or weaker settings. */
export function needsRehash(stored: string) {
  return !stored.startsWith(`scrypt$${N}$${R}$${P}$`);
}

/** Compared against when a login does not exist, so a wrong login takes as long as a wrong password. */
export const DUMMY_HASH = hashPasswordSync('not-a-real-password');
