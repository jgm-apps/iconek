import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, revokeSessions, type AuthedRequest } from '../auth.js';
import { logActivity, randomCode, transaction, type DB, type UserRow } from '../db.js';
import { HttpError, parse } from '../http.js';
import { hashPassword } from '../passwords.js';
import { createUser, loginRule } from './auth.js';

export interface ClassRow {
  id: number;
  name: string;
  subject: string;
  grade: string;
  teacher_id: number;
  join_code: string;
  archived: number;
  created_at: string;
}

export function uniqueJoinCode(db: DB) {
  for (;;) {
    const code = randomCode(6);
    if (!db.prepare('SELECT 1 FROM classes WHERE join_code = ?').get(code)) return code;
  }
}

export function tempPassword() {
  return `${randomCode(4)}-${randomCode(4)}`.toLowerCase();
}

/** Builds a readable, unique login like "maria.lopez", "maria.lopez2". */
export function suggestLogin(db: DB, name: string) {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 40) || 'student';
  let candidate = base.length >= 3 ? base : `${base}.student`;
  let n = 1;
  while (db.prepare('SELECT 1 FROM users WHERE login = ?').get(candidate)) {
    n++;
    candidate = `${base}${n}`;
  }
  return candidate;
}

export function loadClassFor(db: DB, user: UserRow, classId: number, opts: { manage: boolean }): ClassRow {
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId) as ClassRow | undefined;
  if (!cls) throw new HttpError(404, 'Class not found.');
  if (user.role === 'admin') return cls;
  if (user.role === 'teacher' && cls.teacher_id === user.id) return cls;
  if (!opts.manage && user.role === 'student') {
    const enrolled = db
      .prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?')
      .get(classId, user.id);
    if (enrolled) return cls;
  }
  throw new HttpError(403, 'You do not have access to this class.');
}

function classSummary(db: DB, c: ClassRow) {
  const count = db.prepare('SELECT COUNT(*) n FROM class_students WHERE class_id = ?').get(c.id) as { n: number };
  const teacher = db.prepare('SELECT name FROM users WHERE id = ?').get(c.teacher_id) as { name: string } | undefined;
  const active = db
    .prepare("SELECT id, title, pin FROM sessions WHERE class_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1")
    .get(c.id) as { id: number; title: string; pin: string } | undefined;
  return {
    id: c.id,
    name: c.name,
    subject: c.subject,
    grade: c.grade,
    teacherId: c.teacher_id,
    teacherName: teacher?.name ?? '',
    joinCode: c.join_code,
    archived: !!c.archived,
    createdAt: c.created_at,
    studentCount: count.n,
    activeSession: active ?? null,
  };
}

const classBody = z.object({
  name: z.string().trim().min(1, 'Give the class a name.').max(120),
  subject: z.string().trim().max(80).default(''),
  grade: z.string().trim().max(40).default(''),
  teacherId: z.number().int().optional(),
});

export function classRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth());

  r.get('/', (req: AuthedRequest, res) => {
    const u = req.user!;
    const includeArchived = req.query.archived === '1';
    let rows: ClassRow[];
    if (u.role === 'admin') rows = db.prepare('SELECT * FROM classes ORDER BY archived, name').all() as ClassRow[];
    else if (u.role === 'teacher')
      rows = db.prepare('SELECT * FROM classes WHERE teacher_id = ? ORDER BY archived, name').all(u.id) as ClassRow[];
    else
      rows = db
        .prepare(
          'SELECT c.* FROM classes c JOIN class_students cs ON cs.class_id = c.id WHERE cs.student_id = ? AND c.archived = 0 ORDER BY c.name',
        )
        .all(u.id) as ClassRow[];
    if (!includeArchived) rows = rows.filter((c) => !c.archived);
    res.json({ classes: rows.map((c) => classSummary(db, c)) });
  });

  r.post('/', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const body = parse(classBody, req.body);
    const u = req.user!;
    let teacherId = u.id;
    if (u.role === 'admin') {
      if (!body.teacherId) throw new HttpError(400, 'Choose the teacher for this class.');
      const t = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'teacher'").get(body.teacherId);
      if (!t) throw new HttpError(400, 'That teacher was not found.');
      teacherId = body.teacherId;
    }
    const info = db
      .prepare('INSERT INTO classes (name, subject, grade, teacher_id, join_code) VALUES (?, ?, ?, ?, ?)')
      .run(body.name, body.subject, body.grade, teacherId, uniqueJoinCode(db));
    logActivity(db, u.id, 'class_create', body.name);
    const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(info.lastInsertRowid) as ClassRow;
    res.status(201).json({ class: classSummary(db, cls) });
  });

  r.post('/join', requireAuth('student'), (req: AuthedRequest, res) => {
    const { code } = parse(z.object({ code: z.string().trim().min(4).max(12) }), req.body);
    const cls = db
      .prepare('SELECT * FROM classes WHERE join_code = ? AND archived = 0')
      .get(code.toUpperCase()) as ClassRow | undefined;
    if (!cls) throw new HttpError(404, 'We could not find a class with that code. Check it with your teacher.');
    db.prepare('INSERT OR IGNORE INTO class_students (class_id, student_id) VALUES (?, ?)').run(cls.id, req.user!.id);
    logActivity(db, req.user!.id, 'class_join', cls.name);
    res.json({ class: classSummary(db, cls) });
  });

  r.get('/:id', (req: AuthedRequest, res) => {
    const u = req.user!;
    const cls = loadClassFor(db, u, Number(req.params.id), { manage: false });
    const summary = classSummary(db, cls);
    if (u.role === 'student') {
      const { joinCode: _hidden, ...rest } = summary;
      return res.json({ class: rest });
    }
    const students = db
      .prepare(
        `SELECT u.id, u.name, u.login, u.active, u.last_login_at, cs.added_at
         FROM class_students cs JOIN users u ON u.id = cs.student_id
         WHERE cs.class_id = ? ORDER BY u.name COLLATE NOCASE`,
      )
      .all(cls.id) as { id: number; name: string; login: string; active: number; last_login_at: string | null; added_at: string }[];
    const sessions = db
      .prepare(
        `SELECT s.id, s.title, s.status, s.started_at, s.ended_at,
           (SELECT COUNT(*) FROM session_participants p WHERE p.session_id = s.id) AS participants
         FROM sessions s WHERE s.class_id = ? ORDER BY s.id DESC LIMIT 20`,
      )
      .all(cls.id);
    res.json({
      class: summary,
      students: students.map((s) => ({
        id: s.id,
        name: s.name,
        login: s.login,
        active: !!s.active,
        lastLoginAt: s.last_login_at,
        addedAt: s.added_at,
      })),
      sessions,
    });
  });

  r.patch('/:id', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const cls = loadClassFor(db, req.user!, Number(req.params.id), { manage: true });
    const body = parse(classBody.partial().extend({ archived: z.boolean().optional() }), req.body);
    const next = {
      name: body.name ?? cls.name,
      subject: body.subject ?? cls.subject,
      grade: body.grade ?? cls.grade,
      archived: body.archived === undefined ? cls.archived : body.archived ? 1 : 0,
      teacher_id: cls.teacher_id,
    };
    if (body.teacherId !== undefined && req.user!.role === 'admin') {
      const t = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'teacher'").get(body.teacherId);
      if (!t) throw new HttpError(400, 'That teacher was not found.');
      next.teacher_id = body.teacherId;
    }
    db.prepare('UPDATE classes SET name = ?, subject = ?, grade = ?, archived = ?, teacher_id = ? WHERE id = ?').run(
      next.name,
      next.subject,
      next.grade,
      next.archived,
      next.teacher_id,
      cls.id,
    );
    logActivity(db, req.user!.id, 'class_update', next.name);
    res.json({ class: classSummary(db, db.prepare('SELECT * FROM classes WHERE id = ?').get(cls.id) as ClassRow) });
  });

  r.post('/:id/regenerate-code', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const cls = loadClassFor(db, req.user!, Number(req.params.id), { manage: true });
    const code = uniqueJoinCode(db);
    db.prepare('UPDATE classes SET join_code = ? WHERE id = ?').run(code, cls.id);
    res.json({ joinCode: code });
  });

  /**
   * Adds students to a class. Each entry either names an existing student account (login)
   * or creates a new one (name, optional login). New accounts get a temporary password that is
   * returned exactly once so the teacher can hand it out.
   */
  r.post('/:id/students', requireAuth('teacher', 'admin'), async (req: AuthedRequest, res) => {
    const cls = loadClassFor(db, req.user!, Number(req.params.id), { manage: true });
    const body = parse(
      z.object({
        students: z
          .array(
            z.object({
              name: z.string().trim().max(120).optional(),
              login: loginRule.optional(),
              existing: z.boolean().default(false),
            }),
          )
          .min(1, 'Add at least one student.')
          .max(200),
      }),
      req.body,
    );
    // Passwords are hashed first, in parallel on worker threads, so adding a whole class is quick.
    const temps = await Promise.all(
      body.students.map(async (s) => {
        if (s.existing) return null;
        const password = tempPassword();
        return { password, hash: await hashPassword(password) };
      }),
    );
    const results = transaction(db, () =>
      body.students.map((s, i) => {
        if (s.existing) {
          if (!s.login) throw new HttpError(400, 'Enter the login of the existing student.');
          const found = db
            .prepare("SELECT * FROM users WHERE login = ? AND role = 'student'")
            .get(s.login) as UserRow | undefined;
          if (!found) throw new HttpError(404, `No student account uses the login "${s.login}".`);
          db.prepare('INSERT OR IGNORE INTO class_students (class_id, student_id) VALUES (?, ?)').run(cls.id, found.id);
          return { id: found.id, name: found.name, login: found.login, tempPassword: null as string | null };
        }
        if (!s.name) throw new HttpError(400, 'Each new student needs a name.');
        const login = s.login ?? suggestLogin(db, s.name);
        const { password, hash } = temps[i]!;
        const user = createUser(db, { name: s.name, login, passwordHash: hash, role: 'student', mustChange: true });
        db.prepare('INSERT INTO class_students (class_id, student_id) VALUES (?, ?)').run(cls.id, user.id);
        return { id: user.id, name: user.name, login: user.login, tempPassword: password };
      }),
    );
    logActivity(db, req.user!.id, 'students_add', `${results.length} student(s) to "${cls.name}"`);
    res.status(201).json({ added: results });
  });

  r.delete('/:id/students/:studentId', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const cls = loadClassFor(db, req.user!, Number(req.params.id), { manage: true });
    db.prepare('DELETE FROM class_students WHERE class_id = ? AND student_id = ?').run(cls.id, Number(req.params.studentId));
    logActivity(db, req.user!.id, 'student_remove', `student #${req.params.studentId} from "${cls.name}"`);
    res.json({ ok: true });
  });

  r.post('/:id/students/:studentId/reset-password', requireAuth('teacher', 'admin'), async (req: AuthedRequest, res) => {
    const cls = loadClassFor(db, req.user!, Number(req.params.id), { manage: true });
    const studentId = Number(req.params.studentId);
    const enrolled = db
      .prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?')
      .get(cls.id, studentId);
    if (!enrolled) throw new HttpError(404, 'That student is not in this class.');
    const password = tempPassword();
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(
      await hashPassword(password),
      studentId,
    );
    revokeSessions(db, studentId);
    logActivity(db, req.user!.id, 'password_reset', `student #${studentId}`);
    res.json({ tempPassword: password });
  });

  return r;
}
