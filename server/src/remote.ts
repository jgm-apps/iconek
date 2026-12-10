/**
 * Wireless presentation controller: a teacher's phone or tablet is paired with one live session
 * by scanning a QR code or typing a short code. The phone then gets a cookie that lets it control
 * that session only — it is not a full sign-in, and it stops working when the session ends or the
 * teacher disconnects the device.
 */
import crypto from 'node:crypto';
import { Router, type NextFunction, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { AttemptLimiter, requireAuth, type AuthedRequest } from './auth.js';
import { config } from './config.js';
import { logActivity, randomCode, type DB, type UserRow } from './db.js';
import { HttpError, parse } from './http.js';
import { getSession, sessionAccess, type SessionRow } from './sessions.js';

export const REMOTE_COOKIE = 'ib_remote';
const CODE_TTL_MS = 5 * 60 * 1000;

export interface RemoteDeviceRow {
  id: number;
  session_id: number;
  teacher_id: number;
  pair_code_hash: string | null;
  pair_token_hash: string | null;
  code_expires_at: number | null;
  label: string;
  created_at: string;
  paired_at: string | null;
  last_seen_at: string | null;
  revoked_at: string | null;
}

export interface RemoteContext {
  deviceId: number;
  sessionId: number;
}

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/** Normalises what a person types: upper case, no spaces or dashes. */
const normCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

function deviceLabel(ua: string | undefined) {
  const u = ua ?? '';
  if (/iPad/.test(u)) return 'iPad';
  if (/iPhone/.test(u)) return 'iPhone';
  if (/Android/.test(u)) return /Mobile/.test(u) ? 'Android phone' : 'Android tablet';
  if (/Macintosh/.test(u) && /Mobile/.test(u)) return 'iPad';
  return 'Phone or tablet';
}

/** Checks a remote cookie and returns the teacher it acts for, or null. */
export function remoteFromToken(db: DB, token: string | undefined): { user: UserRow; remote: RemoteContext; session: SessionRow } | null {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { rid?: number; kind?: string };
    if (payload.kind !== 'remote' || !payload.rid) return null;
    const d = db.prepare('SELECT * FROM remote_devices WHERE id = ?').get(payload.rid) as RemoteDeviceRow | undefined;
    if (!d || d.revoked_at || !d.paired_at) return null;
    const session = getSession(db, d.session_id);
    if (!session || session.status !== 'active' || session.teacher_id !== d.teacher_id) return null;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(d.teacher_id) as UserRow | undefined;
    if (!user || !user.active) return null;
    return { user, remote: { deviceId: d.id, sessionId: d.session_id }, session };
  } catch {
    return null;
  }
}

export interface RemoteRequest extends AuthedRequest {
  remote?: RemoteContext;
}

/** If there is no normal sign-in, accept a paired phone's cookie (scoped to its session). */
export function authenticateRemote(db: DB) {
  return (req: RemoteRequest, _res: Response, next: NextFunction) => {
    if (!req.user) {
      const r = remoteFromToken(db, req.cookies?.[REMOTE_COOKIE]);
      if (r) {
        req.user = r.user;
        req.remote = r.remote;
      }
    }
    next();
  };
}

/** A paired phone may only reach what controlling its own session needs. */
export function remoteScope(db: DB) {
  return (req: RemoteRequest, res: Response, next: NextFunction) => {
    // Only API calls are limited; the app's pages and script files load normally.
    if (!req.remote || !req.path.startsWith('/api/')) return next();
    const { sessionId } = req.remote;
    const s = getSession(db, sessionId)!;
    const path = req.path;
    const m = (re: RegExp) => path.match(re);
    let ok = false;
    if (req.method === 'GET') {
      if (path === '/api/auth/public-settings' || path === '/api/remote/me') ok = true;
      else if (m(/^\/api\/question-images\/[^/]+$/)) ok = true;
      else if (m(/^\/api\/sessions\/(\d+)$/)?.[1] === String(sessionId)) ok = true;
      else if (m(/^\/api\/documents\/(\d+)\/file$/)?.[1] === String(s.document_id)) ok = true;
      else {
        const media = m(/^\/api\/media\/(\d+)\/(file|poster)$/);
        if (media && s.document_id) ok = !!db.prepare('SELECT 1 FROM document_media WHERE id = ? AND document_id = ?').get(Number(media[1]), s.document_id);
      }
    } else if (req.method === 'POST') {
      if (path === '/api/remote/unpair') ok = true;
      else if (m(/^\/api\/sessions\/(\d+)\/end$/)?.[1] === String(sessionId)) ok = true;
    }
    if (ok) return next();
    res.status(403).json({ error: 'This phone can only control the presentation it is paired with.' });
  };
}

export interface RemoteEvents {
  devicesChanged(sessionId: number): void;
  disconnectDevice(deviceId: number): void;
  connectedDevices(sessionId: number): number[];
}

export function devicesFor(db: DB, sessionId: number, connected: number[]) {
  return (
    db
      .prepare('SELECT * FROM remote_devices WHERE session_id = ? AND paired_at IS NOT NULL AND revoked_at IS NULL ORDER BY id')
      .all(sessionId) as RemoteDeviceRow[]
  ).map((d) => ({ id: d.id, label: d.label, pairedAt: d.paired_at, lastSeenAt: d.last_seen_at, connected: connected.includes(d.id) }));
}

export function revokeSessionDevices(db: DB, sessionId: number) {
  db.prepare("UPDATE remote_devices SET revoked_at = datetime('now') WHERE session_id = ? AND revoked_at IS NULL").run(sessionId);
}

export function remoteRoutes(db: DB, events: RemoteEvents, limiter = new AttemptLimiter(12, 10 * 60 * 1000)) {
  /* Teacher side: /api/sessions/:id/remote */
  const teacher = Router({ mergeParams: true });
  teacher.use(requireAuth('teacher', 'admin'));
  const ownActive = (req: RemoteRequest) => {
    if (req.remote) throw new HttpError(403, 'Pair new devices from the computer.');
    const s = getSession(db, Number((req.params as { id: string }).id));
    if (!s || sessionAccess(db, req.user!, s) !== 'teacher') throw new HttpError(404, 'Session not found.');
    return s;
  };

  teacher.get('/', (req: RemoteRequest, res) => {
    const s = ownActive(req);
    res.json({ devices: devicesFor(db, s.id, events.connectedDevices(s.id)) });
  });

  /** A fresh pairing code and QR token. Older unused codes for this session stop working. */
  teacher.post('/pair-code', (req: RemoteRequest, res) => {
    const s = ownActive(req);
    if (s.status !== 'active') throw new HttpError(409, 'This session has ended.');
    db.prepare('UPDATE remote_devices SET pair_code_hash = NULL, pair_token_hash = NULL WHERE session_id = ? AND paired_at IS NULL').run(s.id);
    let code = '';
    do code = randomCode(6);
    while (db.prepare('SELECT 1 FROM remote_devices WHERE pair_code_hash = ? AND code_expires_at > ?').get(sha(code), Date.now()));
    const token = crypto.randomBytes(24).toString('base64url');
    const expiresAt = Date.now() + CODE_TTL_MS;
    db.prepare('INSERT INTO remote_devices (session_id, teacher_id, pair_code_hash, pair_token_hash, code_expires_at) VALUES (?, ?, ?, ?, ?)').run(
      s.id,
      s.teacher_id,
      sha(code),
      sha(token),
      expiresAt,
    );
    res.status(201).json({ code, token, expiresAt, serverTime: Date.now() });
  });

  teacher.delete('/:deviceId', (req: RemoteRequest, res) => {
    const s = ownActive(req);
    const id = Number(req.params.deviceId);
    const r = db.prepare("UPDATE remote_devices SET revoked_at = datetime('now') WHERE id = ? AND session_id = ? AND revoked_at IS NULL").run(id, s.id);
    if (!Number(r.changes)) throw new HttpError(404, 'Device not found.');
    events.disconnectDevice(id);
    events.devicesChanged(s.id);
    logActivity(db, req.user!.id, 'remote_revoke', `session #${s.id}`);
    res.json({ ok: true });
  });

  /* Phone side: /api/remote */
  const phone = Router();

  phone.post('/pair', (req: RemoteRequest, res) => {
    const body = parse(z.object({ code: z.string().max(20).optional(), token: z.string().max(100).optional() }), req.body);
    const key = req.ip ?? 'unknown';
    if (limiter.blocked(key)) throw new HttpError(429, 'Too many attempts. Wait a few minutes, then scan the QR code again.');
    let row: RemoteDeviceRow | undefined;
    if (body.token) row = db.prepare('SELECT * FROM remote_devices WHERE pair_token_hash = ?').get(sha(body.token)) as RemoteDeviceRow | undefined;
    else if (body.code && normCode(body.code).length === 6)
      row = db.prepare('SELECT * FROM remote_devices WHERE pair_code_hash = ?').get(sha(normCode(body.code))) as RemoteDeviceRow | undefined;
    const s = row && getSession(db, row.session_id);
    if (!row || row.paired_at || row.revoked_at || !row.code_expires_at || row.code_expires_at < Date.now() || !s || s.status !== 'active') {
      limiter.fail(key);
      throw new HttpError(
        400,
        body.token
          ? 'This QR code has expired or was already used. On the computer, click “Pair phone” to show a new one.'
          : 'That code is not valid. Check the code on the computer screen; codes expire after 5 minutes.',
      );
    }
    db.prepare(
      "UPDATE remote_devices SET paired_at = datetime('now'), last_seen_at = datetime('now'), pair_code_hash = NULL, pair_token_hash = NULL, label = ? WHERE id = ?",
    ).run(deviceLabel(req.headers['user-agent']), row.id);
    const token = jwt.sign({ rid: row.id, kind: 'remote' }, config.jwtSecret, { expiresIn: `${config.sessionTtlHours}h` });
    res.cookie(REMOTE_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: config.sessionTtlHours * 3600 * 1000, path: '/' });
    logActivity(db, row.teacher_id, 'remote_pair', `${deviceLabel(req.headers['user-agent'])} → session #${row.session_id}`);
    events.devicesChanged(row.session_id);
    res.json({ ok: true, sessionId: row.session_id });
  });

  phone.get('/me', (req: RemoteRequest, res) => {
    const r = remoteFromToken(db, req.cookies?.[REMOTE_COOKIE]);
    if (!r) throw new HttpError(401, 'This phone is not paired with a live session.');
    const cls = db.prepare('SELECT name FROM classes WHERE id = ?').get(r.session.class_id) as { name: string };
    res.json({ deviceId: r.remote.deviceId, sessionId: r.session.id, title: r.session.title, className: cls.name, teacherName: r.user.name });
  });

  phone.post('/unpair', (req: RemoteRequest, res) => {
    const r = remoteFromToken(db, req.cookies?.[REMOTE_COOKIE]);
    if (r) {
      db.prepare("UPDATE remote_devices SET revoked_at = datetime('now') WHERE id = ?").run(r.remote.deviceId);
      events.devicesChanged(r.session.id);
    }
    res.clearCookie(REMOTE_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  return { teacher, phone };
}
