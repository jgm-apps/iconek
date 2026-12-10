import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, revokeSessions, type AuthedRequest } from '../auth.js';
import { DEFAULT_SETTINGS, getSetting, logActivity, publicUser, type DB, type UserRow } from '../db.js';
import { HttpError, parse } from '../http.js';
import { hashPassword } from '../passwords.js';
import { backupName, listBackups, writeBackup } from '../backup.js';
import { appVersion } from '../config.js';
import { createUser, loginRule } from './auth.js';
import { suggestLogin, tempPassword } from './classes.js';

export function adminRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth('admin'));

  r.get('/overview', (_req, res) => {
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    res.json({
      stats: {
        teachers: count("SELECT COUNT(*) n FROM users WHERE role = 'teacher' AND active = 1"),
        students: count("SELECT COUNT(*) n FROM users WHERE role = 'student' AND active = 1"),
        classes: count('SELECT COUNT(*) n FROM classes WHERE archived = 0'),
        activeSessions: count("SELECT COUNT(*) n FROM sessions WHERE status = 'active'"),
        sessionsLast7Days: count("SELECT COUNT(*) n FROM sessions WHERE started_at >= datetime('now', '-7 days')"),
        documents: count('SELECT COUNT(*) n FROM documents'),
        activeUsersLast7Days: count("SELECT COUNT(*) n FROM users WHERE last_login_at >= datetime('now', '-7 days')"),
      },
    });
  });

  r.get('/users', (req, res) => {
    const role = typeof req.query.role === 'string' ? req.query.role : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const where: string[] = [];
    const params: unknown[] = [];
    if (['admin', 'teacher', 'student'].includes(role)) {
      where.push('role = ?');
      params.push(role);
    }
    if (q) {
      where.push('(name LIKE ? OR login LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
    const rows = db
      .prepare(`SELECT * FROM users ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY role, name COLLATE NOCASE LIMIT 500`)
      .all(...params) as UserRow[];
    const classCount = db.prepare(
      `SELECT CASE WHEN u.role = 'teacher' THEN (SELECT COUNT(*) FROM classes c WHERE c.teacher_id = u.id AND c.archived = 0)
              ELSE (SELECT COUNT(*) FROM class_students cs WHERE cs.student_id = u.id) END AS n
       FROM users u WHERE u.id = ?`,
    );
    res.json({
      users: rows.map((u) => ({ ...publicUser(u), classCount: (classCount.get(u.id) as { n: number }).n })),
    });
  });

  r.post('/users', async (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(1, 'Enter a name.').max(120),
        login: loginRule.optional(),
        role: z.enum(['admin', 'teacher', 'student']),
      }),
      req.body,
    );
    const password = tempPassword();
    const user = createUser(db, {
      name: body.name,
      login: body.login ?? suggestLogin(db, body.name),
      passwordHash: await hashPassword(password),
      role: body.role,
      mustChange: true,
    });
    logActivity(db, req.user!.id, 'user_create', `${body.role} ${user.login}`);
    res.status(201).json({ user: publicUser(user), tempPassword: password });
  });

  r.patch('/users/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    if (!target) throw new HttpError(404, 'User not found.');
    const body = parse(
      z.object({
        name: z.string().trim().min(1).max(120).optional(),
        role: z.enum(['admin', 'teacher', 'student']).optional(),
        active: z.boolean().optional(),
      }),
      req.body,
    );
    const losingAdmin =
      target.role === 'admin' && ((body.role && body.role !== 'admin') || body.active === false);
    if (losingAdmin) {
      if (target.id === req.user!.id) throw new HttpError(400, 'You cannot remove your own administrator access.');
      const admins = db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'admin' AND active = 1").get() as { n: number };
      if (admins.n <= 1) throw new HttpError(400, 'The school needs at least one active administrator.');
    }
    if (body.role && body.role !== target.role) {
      if (target.role === 'teacher') {
        const owns = db.prepare('SELECT COUNT(*) n FROM classes WHERE teacher_id = ? AND archived = 0').get(id) as { n: number };
        if (owns.n) throw new HttpError(400, 'Move or archive this teacher’s classes before changing their role.');
      }
      if (target.role === 'student') db.prepare('DELETE FROM class_students WHERE student_id = ?').run(id);
    }
    db.prepare('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?').run(
      body.name ?? target.name,
      body.role ?? target.role,
      body.active === undefined ? target.active : body.active ? 1 : 0,
      id,
    );
    if (body.active === false) revokeSessions(db, id);
    logActivity(db, req.user!.id, 'user_update', `${target.login}: ${JSON.stringify(body)}`);
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow) });
  });

  r.post('/users/:id/reset-password', async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const target = db.prepare('SELECT login FROM users WHERE id = ?').get(id) as { login: string } | undefined;
    if (!target) throw new HttpError(404, 'User not found.');
    const password = tempPassword();
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(await hashPassword(password), id);
    revokeSessions(db, id);
    logActivity(db, req.user!.id, 'password_reset', target.login);
    res.json({ tempPassword: password });
  });

  /** Downloads a complete backup (database and uploaded files) as one .tar file. */
  r.get('/backup', async (req: AuthedRequest, res) => {
    logActivity(db, req.user!.id, 'backup_download');
    res.setHeader('Content-Type', 'application/x-tar');
    res.setHeader('Content-Disposition', `attachment; filename="${backupName()}"`);
    res.setHeader('Cache-Control', 'no-store');
    try {
      await writeBackup(db, res, appVersion());
      res.end();
    } catch (e) {
      console.error('Backup download failed:', e);
      res.destroy(e as Error); // the browser shows the download as failed rather than saving a broken file
    }
  });

  /** Nightly backups, if the server is set up for them. */
  r.get('/backups', (_req, res) => {
    const dir = process.env.BACKUP_DIR;
    res.json({
      automatic: dir ? { keep: Number(process.env.BACKUP_KEEP ?? 7), hour: Number(process.env.BACKUP_HOUR ?? 2), files: listBackups(dir).slice(0, 10) } : null,
    });
  });

  r.get('/activity', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const rows = db
      .prepare(
        `SELECT a.id, a.action, a.detail, a.created_at AS createdAt, u.name AS userName, u.login AS userLogin, u.role AS userRole
         FROM activity_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?`,
      )
      .all(limit);
    res.json({ activity: rows });
  });

  r.get('/settings', (_req, res) => {
    const out: Record<string, string> = {};
    for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = getSetting(db, k);
    res.json({ settings: out });
  });

  r.put('/settings', (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        school_name: z.string().trim().min(1).max(120).optional(),
        allow_teacher_signup: z.enum(['true', 'false']).optional(),
        allow_student_signup: z.enum(['true', 'false']).optional(),
      }),
      req.body,
    );
    const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [k, v] of Object.entries(body)) if (v !== undefined) stmt.run(k, v);
    logActivity(db, req.user!.id, 'settings_update', JSON.stringify(body));
    const out: Record<string, string> = {};
    for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = getSetting(db, k);
    res.json({ settings: out });
  });

  return r;
}
