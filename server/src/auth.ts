import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import type { DB, Role, UserRow } from './db.js';

export const COOKIE_NAME = 'ib_session';

export interface AuthedRequest extends Request {
  user?: UserRow;
}

interface SessionRow {
  id: string;
  user_id: number;
  last_seen_at: string;
  expires_at: string;
}

/** Called when sign-ins are ended, so live connections that used them can be closed. */
const revokeListeners = new Set<(userId: number, sessionIds: string[]) => void>();
export function onSessionsRevoked(fn: (userId: number, sessionIds: string[]) => void) {
  revokeListeners.add(fn);
  return () => revokeListeners.delete(fn);
}

/** Starts a stored sign-in and puts it in the session cookie. */
export function setAuthCookie(db: DB, req: Request, res: Response, userId: number) {
  const sid = crypto.randomBytes(24).toString('base64url');
  db.prepare("INSERT INTO auth_sessions (id, user_id, expires_at, user_agent, ip) VALUES (?, ?, datetime('now', ?), ?, ?)").run(
    sid,
    userId,
    `+${config.sessionTtlHours} hours`,
    String(req.headers['user-agent'] ?? '').slice(0, 300),
    String(req.ip ?? '').slice(0, 64),
  );
  const token = jwt.sign({ sub: String(userId), sid }, config.jwtSecret, { expiresIn: `${config.sessionTtlHours}h` });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    maxAge: config.sessionTtlHours * 3600 * 1000,
    path: '/',
  });
  return sid;
}

export function clearAuthCookie(res: Response) {
  res.clearCookie(COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.secureCookies });
}

/** The sign-in id inside a session cookie (only if the signature is valid). */
export function sessionIdFromToken(token: string | undefined): string | null {
  if (!token) return null;
  try {
    return (jwt.verify(token, config.jwtSecret) as { sid?: string }).sid ?? null;
  } catch {
    return null;
  }
}

export function userFromToken(db: DB, token: string | undefined): UserRow | null {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string; sid?: string };
    if (!payload.sid) return null;
    const s = db.prepare("SELECT id, user_id, last_seen_at, expires_at FROM auth_sessions WHERE id = ? AND expires_at > datetime('now')").get(payload.sid) as
      | SessionRow
      | undefined;
    if (!s || s.user_id !== Number(payload.sub)) return null;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id) as UserRow | undefined;
    if (!user || !user.active) return null;
    // Note activity at most once a minute, so busy pages do not write on every request.
    if (Date.parse(s.last_seen_at + 'Z') < Date.now() - 60_000) db.prepare("UPDATE auth_sessions SET last_seen_at = datetime('now') WHERE id = ?").run(s.id);
    return user;
  } catch {
    return null;
  }
}

/** Ends a user's sign-ins (all of them, or all but one). Returns how many were ended. */
export function revokeSessions(db: DB, userId: number, opts: { except?: string | null; only?: string } = {}) {
  const ids = (db.prepare('SELECT id FROM auth_sessions WHERE user_id = ?').all(userId) as { id: string }[])
    .map((r) => r.id)
    .filter((id) => (opts.only ? id === opts.only : id !== opts.except));
  if (!ids.length) return 0;
  const del = db.prepare('DELETE FROM auth_sessions WHERE id = ?');
  for (const id of ids) del.run(id);
  for (const fn of revokeListeners) fn(userId, ids);
  return ids.length;
}

export function purgeExpiredSessions(db: DB) {
  db.prepare("DELETE FROM auth_sessions WHERE expires_at <= datetime('now')").run();
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function authenticate(db: DB) {
  return (req: AuthedRequest, _res: Response, next: NextFunction) => {
    const user = userFromToken(db, req.cookies?.[COOKIE_NAME]);
    if (user) req.user = user;
    next();
  };
}

export function requireAuth(...roles: Role[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
    if (roles.length && !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to do that.' });
    }
    next();
  };
}

/** Very small in-memory limiter for login attempts: max N failures per key per window. */
export class AttemptLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  constructor(private max = 10, private windowMs = 15 * 60 * 1000) {}
  blocked(key: string) {
    const h = this.hits.get(key);
    if (!h) return false;
    if (Date.now() > h.resetAt) {
      this.hits.delete(key);
      return false;
    }
    return h.count >= this.max;
  }
  fail(key: string) {
    const h = this.hits.get(key);
    if (!h || Date.now() > h.resetAt) this.hits.set(key, { count: 1, resetAt: Date.now() + this.windowMs });
    else h.count++;
  }
  reset(key: string) {
    this.hits.delete(key);
  }
}
