/**
 * Classroom points: teachers award (or take away) points to students in a class, with an optional
 * reason. Each award is stored, so totals can be explained; "Start again" clears a class's points.
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { logActivity, transaction, type DB } from '../db.js';
import { HttpError, parse } from '../http.js';
import { loadClassFor } from './classes.js';

export function pointRoutes(db: DB) {
  const r = Router({ mergeParams: true });

  const totals = (classId: number) =>
    db
      .prepare(
        `SELECT u.id, u.name, COALESCE(SUM(p.points), 0) AS points, MAX(p.created_at) AS lastAt
         FROM class_students cs JOIN users u ON u.id = cs.student_id
         LEFT JOIN class_points p ON p.class_id = cs.class_id AND p.student_id = u.id
         WHERE cs.class_id = ? AND u.active = 1
         GROUP BY u.id ORDER BY u.name COLLATE NOCASE`,
      )
      .all(classId) as { id: number; name: string; points: number; lastAt: string | null }[];

  /** Totals for every student (teachers); a student sees only their own total. */
  r.get('/', requireAuth(), (req: AuthedRequest, res) => {
    const cls = loadClassFor(db, req.user!, Number((req.params as { id: string }).id), { manage: false });
    const all = totals(cls.id);
    if (req.user!.role === 'student') {
      const me = all.find((s) => s.id === req.user!.id);
      return res.json({ me: { points: me?.points ?? 0 } });
    }
    const recent = db
      .prepare(
        `SELECT p.id, p.student_id AS studentId, u.name, p.points, p.reason, p.created_at AS at
         FROM class_points p JOIN users u ON u.id = p.student_id WHERE p.class_id = ? ORDER BY p.id DESC LIMIT 30`,
      )
      .all(cls.id);
    res.json({ students: all, recent });
  });

  r.post('/', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const cls = loadClassFor(db, req.user!, Number((req.params as { id: string }).id), { manage: true });
    const body = parse(
      z.object({
        studentIds: z.array(z.number().int()).min(1, 'Choose at least one student.').max(500),
        points: z.number().int().min(-10).max(10).refine((n) => n !== 0, 'Give or take away at least 1 point.'),
        reason: z.string().trim().max(80).default(''),
      }),
      req.body,
    );
    const enrolled = new Set((db.prepare('SELECT student_id FROM class_students WHERE class_id = ?').all(cls.id) as { student_id: number }[]).map((x) => x.student_id));
    if (body.studentIds.some((id) => !enrolled.has(id))) throw new HttpError(400, 'Every student must be in this class.');
    transaction(db, () => {
      const ins = db.prepare('INSERT INTO class_points (class_id, student_id, points, reason, teacher_id) VALUES (?, ?, ?, ?, ?)');
      for (const id of new Set(body.studentIds)) ins.run(cls.id, id, body.points, body.reason, req.user!.id);
    });
    res.status(201).json({ students: totals(cls.id) });
  });

  /** Undo one award (for a mis-tap). */
  r.delete('/:awardId', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const cls = loadClassFor(db, req.user!, Number((req.params as { id: string }).id), { manage: true });
    const n = db.prepare('DELETE FROM class_points WHERE id = ? AND class_id = ?').run(Number(req.params.awardId), cls.id).changes;
    if (!n) throw new HttpError(404, 'That award was not found.');
    res.json({ students: totals(cls.id) });
  });

  /** Start again: clears every point in the class. */
  r.post('/reset', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const cls = loadClassFor(db, req.user!, Number((req.params as { id: string }).id), { manage: true });
    db.prepare('DELETE FROM class_points WHERE class_id = ?').run(cls.id);
    logActivity(db, req.user!.id, 'points_reset', cls.name);
    res.json({ students: totals(cls.id) });
  });

  return r;
}
