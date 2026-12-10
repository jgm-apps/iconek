import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(process.cwd(), 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

function loadSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const file = path.join(DATA_DIR, '.jwt-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

export const config = {
  port: Number(process.env.PORT ?? 3001),
  dataDir: DATA_DIR,
  uploadDir: path.join(DATA_DIR, 'uploads'),
  dbFile: process.env.DB_FILE ?? path.join(DATA_DIR, 'interactive-board.db'),
  jwtSecret: loadSecret(),
  sessionTtlHours: 12,
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 200) * 1024 * 1024,
  /** Seconds allowed for converting one Office file. */
  conversionTimeoutSec: Number(process.env.CONVERSION_TIMEOUT_SEC ?? 180),
  isProd: process.env.NODE_ENV === 'production',
  /** Only send cookies over HTTPS. On by default in production; set SECURE_COOKIES=false for a plain-HTTP school network. */
  secureCookies: process.env.SECURE_COOKIES ? process.env.SECURE_COOKIES === 'true' : process.env.NODE_ENV === 'production',
  /**
   * Which proxies to trust for the visitor's address (used by sign-in limits and the activity log).
   * Default: only a proxy on the same machine. Examples: TRUST_PROXY=1 (one proxy in front),
   * TRUST_PROXY=10.0.0.0/8. See https://expressjs.com/en/guide/behind-proxies.html
   */
  trustProxy: (() => {
    const v = process.env.TRUST_PROXY;
    if (!v) return 'loopback';
    if (/^\d+$/.test(v)) return Number(v);
    if (v === 'true') return true;
    return v.split(',').map((x) => x.trim());
  })() as boolean | number | string | string[],
  /** Extra web addresses allowed to send requests (e.g. https://board.school.edu when the Host header differs behind a proxy). */
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean),
  clientDist: path.resolve(process.env.CLIENT_DIST ?? path.join(process.cwd(), '..', 'client', 'dist')),
};

/** The server's version, from its package.json. */
export function appVersion() {
  for (const p of [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), path.join(process.cwd(), 'package.json')]) {
    try {
      return (JSON.parse(fs.readFileSync(p, 'utf8')) as { version: string }).version;
    } catch {
      /* try the next */
    }
  }
  return '0.0.0';
}
