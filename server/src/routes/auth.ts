import os from 'node:os';
import { Router } from 'express';
import { DUMMY_HASH, hashPassword, needsRehash, verifyPassword } from '../passwords.js';
import { z } from 'zod';
import {
  AttemptLimiter,
  clearAuthCookie,
  COOKIE_NAME,
  requireAuth,
  revokeSessions,
  sessionIdFromToken,
  setAuthCookie,
  type AuthedRequest,
} from '../auth.js';
import { getSetting, logActivity, PREFERENCE_VALUES, publicUser, transaction, type DB, type UserRow } from '../db.js';
import { HttpError, parse } from '../http.js';

export const loginSchema = z.object({
  login: z.string().trim().min(1, 'Enter your email or username.').max(120),
  password: z.string().min(1, 'Enter your password.').max(200),
});

export const passwordRule = z.string().min(8, 'Use at least 8 characters.').max(200);
export const loginRule = z
  .string()
  .trim()
  .min(3, 'Use at least 3 characters.')
  .max(120)
  .regex(/^[A-Za-z0-9._@+-]+$/, 'Use letters, numbers and . _ @ + - only.');

export function authRoutes(db: DB, limiter = new AttemptLimiter(), ipLimiter = new AttemptLimiter(Number(process.env.LOGIN_IP_LIMIT ?? 300))) {
  const r = Router();

  r.get('/public-settings', (req, res) => {
    res.json({
      // Only for a browser on the server itself (a teacher using http://localhost on their laptop):
      // the address students on the same network should use. Never shown to other visitors.
      lanOrigin: isLoopback(req.socket.remoteAddress) ? lanOrigin(req) : null,
      schoolName: getSetting(db, 'school_name'),
      allowTeacherSignup: getSetting(db, 'allow_teacher_signup') === 'true',
      allowStudentSignup: getSetting(db, 'allow_student_signup') === 'true',
    });
  });

  r.post('/login', async (req, res) => {
    const { login, password } = parse(loginSchema, req.body);
    // Per account and address, plus a generous cap per address (a whole school can share one address).
    const key = `${req.ip}:${login.toLowerCase()}`;
    if (limiter.blocked(key) || ipLimiter.blocked(String(req.ip))) throw new HttpError(429, 'Too many sign-in attempts. Please wait 15 minutes and try again.');
    const user = db.prepare('SELECT * FROM users WHERE login = ?').get(login) as UserRow | undefined;
    const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      limiter.fail(key);
      ipLimiter.fail(String(req.ip));
      throw new HttpError(401, 'That email/username and password do not match.');
    }
    if (!user.active) throw new HttpError(403, 'This account has been deactivated. Please contact your school administrator.');
    limiter.reset(key);
    if (needsRehash(user.password_hash)) db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), user.id);
    db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
    logActivity(db, user.id, 'login');
    setAuthCookie(db, req, res, user.id);
    res.json({ user: publicUser({ ...user, last_login_at: new Date().toISOString() }) });
  });

  r.post('/logout', (req: AuthedRequest, res) => {
    const sid = sessionIdFromToken(req.cookies?.[COOKIE_NAME]);
    if (req.user) {
      if (sid) revokeSessions(db, req.user.id, { only: sid });
      logActivity(db, req.user.id, 'logout');
    }
    clearAuthCookie(res);
    res.json({ ok: true });
  });

  /** Where this account is signed in. */
  r.get('/sessions', requireAuth(), (req: AuthedRequest, res) => {
    const current = sessionIdFromToken(req.cookies?.[COOKIE_NAME]);
    const rows = db
      .prepare(
        "SELECT id, created_at, last_seen_at, user_agent FROM auth_sessions WHERE user_id = ? AND expires_at > datetime('now') ORDER BY last_seen_at DESC",
      )
      .all(req.user!.id) as { id: string; created_at: string; last_seen_at: string; user_agent: string }[];
    res.json({
      sessions: rows.map((s) => ({ device: describeDevice(s.user_agent), signedInAt: s.created_at, lastSeenAt: s.last_seen_at, current: s.id === current })),
    });
  });

  r.post('/sessions/sign-out-others', requireAuth(), (req: AuthedRequest, res) => {
    const n = revokeSessions(db, req.user!.id, { except: sessionIdFromToken(req.cookies?.[COOKIE_NAME]) });
    logActivity(db, req.user!.id, 'sign_out_others', `${n} device${n === 1 ? '' : 's'}`);
    res.json({ ended: n });
  });

  r.get('/me', requireAuth(), (req: AuthedRequest, res) => {
    res.json({ user: publicUser(req.user!) });
  });

  r.post('/register/teacher', async (req, res) => {
    if (getSetting(db, 'allow_teacher_signup') !== 'true') {
      throw new HttpError(403, 'Teacher sign-up is turned off. Ask your school administrator to create your account.');
    }
    const body = parse(
      z.object({ name: z.string().trim().min(1, 'Enter your name.').max(120), login: loginRule, password: passwordRule }),
      req.body,
    );
    const user = createUser(db, { name: body.name, login: body.login, passwordHash: await hashPassword(body.password), role: 'teacher' });
    logActivity(db, user.id, 'register', 'teacher self-registration');
    setAuthCookie(db, req, res, user.id);
    res.status(201).json({ user: publicUser(user) });
  });

  r.post('/register/student', async (req, res) => {
    if (getSetting(db, 'allow_student_signup') !== 'true') {
      throw new HttpError(403, 'Student sign-up is turned off. Ask your teacher for your login details.');
    }
    const body = parse(
      z.object({
        name: z.string().trim().min(1, 'Enter your name.').max(120),
        login: loginRule,
        password: passwordRule,
        classCode: z.string().trim().min(4, 'Enter the class code from your teacher.').max(12),
      }),
      req.body,
    );
    const cls = db
      .prepare('SELECT id, name FROM classes WHERE join_code = ? AND archived = 0')
      .get(body.classCode.toUpperCase()) as { id: number; name: string } | undefined;
    if (!cls) throw new HttpError(404, 'We could not find a class with that code. Check it with your teacher.');
    const passwordHash = await hashPassword(body.password);
    const user = transaction(db, () => {
      const u = createUser(db, { name: body.name, login: body.login, passwordHash, role: 'student' });
      db.prepare('INSERT INTO class_students (class_id, student_id) VALUES (?, ?)').run(cls.id, u.id);
      return u;
    });
    logActivity(db, user.id, 'register', `student self-registration into class "${cls.name}"`);
    setAuthCookie(db, req, res, user.id);
    res.status(201).json({ user: publicUser(user) });
  });

  r.post('/change-password', requireAuth(), async (req: AuthedRequest, res) => {
    const body = parse(z.object({ currentPassword: z.string().max(200), newPassword: passwordRule }), req.body);
    const user = req.user!;
    if (!(await verifyPassword(body.currentPassword, user.password_hash))) {
      throw new HttpError(400, 'Your current password is not correct.');
    }
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(
      await hashPassword(body.newPassword),
      user.id,
    );
    // Anyone else signed in with the old password is signed out.
    revokeSessions(db, user.id, { except: sessionIdFromToken(req.cookies?.[COOKIE_NAME]) });
    logActivity(db, user.id, 'password_change');
    res.json({ ok: true });
  });

  r.patch('/me', requireAuth(), (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(1).max(120).optional(),
        onboardingDismissed: z.boolean().optional(),
        /** Mark an interactive tutorial as finished. */
        tourDone: z
          .string()
          .regex(/^[a-z0-9-]{1,40}$/)
          .optional(),
        toursReset: z.boolean().optional(),
        preferences: z
          .object({
            textSize: z.enum(PREFERENCE_VALUES.textSize).optional(),
            contrast: z.enum(PREFERENCE_VALUES.contrast).optional(),
            motion: z.enum(PREFERENCE_VALUES.motion).optional(),
            spacing: z.enum(PREFERENCE_VALUES.spacing).optional(),
            links: z.enum(PREFERENCE_VALUES.links).optional(),
          })
          .strict()
          .optional(),
      }),
      req.body,
    );
    const me = db.prepare('SELECT tours_done, preferences FROM users WHERE id = ?').get(req.user!.id) as { tours_done: string; preferences: string };
    if (body.tourDone || body.toursReset) {
      const done = new Set<string>(body.toursReset ? [] : (JSON.parse(me.tours_done) as string[]));
      if (body.tourDone) done.add(body.tourDone);
      db.prepare('UPDATE users SET tours_done = ? WHERE id = ?').run(JSON.stringify([...done].slice(-50)), req.user!.id);
    }
    if (body.preferences) db.prepare('UPDATE users SET preferences = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(me.preferences), ...body.preferences }), req.user!.id);
    if (body.name !== undefined) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(body.name, req.user!.id);
    if (body.onboardingDismissed !== undefined)
      db.prepare('UPDATE users SET onboarding_dismissed = ? WHERE id = ?').run(body.onboardingDismissed ? 1 : 0, req.user!.id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as UserRow;
    res.json({ user: publicUser(user) });
  });

  return r;
}

function isLoopback(addr: string | undefined) {
  return !!addr && (addr === '::1' || addr.startsWith('127.') || addr === '::ffff:127.0.0.1');
}

function lanOrigin(req: { socket: { localPort?: number } }) {
  const ip = Object.values(os.networkInterfaces())
    .flat()
    .find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
  return ip ? `http://${ip}:${req.socket.localPort ?? 3001}` : null;
}

export function createUser(
  db: DB,
  u: { name: string; login: string; passwordHash: string; role: 'admin' | 'teacher' | 'student'; mustChange?: boolean },
): UserRow {
  const exists = db.prepare('SELECT id FROM users WHERE login = ?').get(u.login);
  if (exists) throw new HttpError(409, `The login "${u.login}" is already taken.`);
  const info = db
    .prepare('INSERT INTO users (login, name, password_hash, role, must_change_password) VALUES (?, ?, ?, ?, ?)')
    .run(u.login, u.name, u.passwordHash, u.role, u.mustChange ? 1 : 0);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as UserRow;
}

/** "Chrome on Windows", "Safari on iPhone"… from a browser's user-agent string, for the signed-in devices list. */
export function describeDevice(ua: string) {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /CrOS/.test(ua)
          ? 'Chromebook'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Mac OS X/.test(ua)
              ? 'Mac'
              : /Linux/.test(ua)
                ? 'Linux'
                : '';
  return os ? `${browser} on ${os}` : browser;
}
