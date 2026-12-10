import { Router, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { getSetting, type DB } from '../db.js';
import { HttpError, parse } from '../http.js';
import type { GameRow } from '../games/engine.js';
import { getSession, sessionAccess } from '../sessions.js';
import {
  activityReportExport,
  classReport,
  classReportExport,
  gameReportExport,
  schoolReport,
  schoolReportExport,
  sessionReportExport,
  studentReport,
  studentReportExport,
  type Range,
} from '../reports/data.js';
import { safeTimeZone, sendReport, type Format, type Report } from '../reports/export.js';
import { loadClassFor } from './classes.js';

const query = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  tz: z.string().max(64).optional(),
  format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
  table: z.string().max(40).optional(),
});

function readQuery(req: AuthedRequest) {
  const q = parse(query, req.query);
  if (q.from && q.to && q.from > q.to) throw new HttpError(400, 'The start date must be before the end date.');
  const range: Range = { from: q.from ?? null, to: q.to ?? null, tz: safeTimeZone(q.tz) };
  return { ...q, range };
}

async function reply(res: Response, q: ReturnType<typeof readQuery>, json: () => unknown, report: () => Report) {
  if (q.format === 'json') return void res.json(json());
  await sendReport(res, report(), q.format as Format, q.table);
}

/** /api/reports — descriptive reports and exports (CSV, Excel, PDF). */
export function reportRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth());

  r.get('/classes/:id', requireAuth('teacher', 'admin'), async (req: AuthedRequest, res) => {
    const q = readQuery(req);
    const cls = loadClassFor(db, req.user!, Number(req.params.id), { manage: true });
    const data = classReport(db, cls.id, q.range);
    await reply(res, q, () => data, () => classReportExport(data));
  });

  r.get('/classes/:id/students/:sid', requireAuth('teacher', 'admin'), async (req: AuthedRequest, res) => {
    const q = readQuery(req);
    const cls = loadClassFor(db, req.user!, Number(req.params.id), { manage: true });
    const sid = Number(req.params.sid);
    if (!db.prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?').get(cls.id, sid)) throw new HttpError(404, 'This student is not in the class.');
    const data = studentReport(db, sid, cls.id, q.range);
    await reply(res, q, () => data, () => studentReportExport(data));
  });

  /** A student's own progress across their classes. */
  r.get('/me', requireAuth('student'), async (req: AuthedRequest, res) => {
    const q = readQuery(req);
    const data = studentReport(db, req.user!.id, null, q.range);
    await reply(res, q, () => data, () => studentReportExport(data));
  });

  r.get('/sessions/:id', requireAuth('teacher', 'admin'), async (req: AuthedRequest, res) => {
    const q = readQuery(req);
    const s = getSession(db, Number(req.params.id));
    if (!s || sessionAccess(db, req.user!, s) !== 'teacher') throw new HttpError(404, 'Lesson not found.');
    if (q.format === 'json') throw new HttpError(400, 'Choose csv, xlsx or pdf.');
    await sendReport(res, sessionReportExport(db, s.id, q.range.tz), q.format as Format, q.table);
  });

  r.get('/assignments/:id', requireAuth('teacher', 'admin'), async (req: AuthedRequest, res) => {
    const q = readQuery(req);
    const a = db.prepare('SELECT class_id FROM assignments WHERE id = ?').get(Number(req.params.id)) as { class_id: number } | undefined;
    if (!a) throw new HttpError(404, 'Activity not found.');
    loadClassFor(db, req.user!, a.class_id, { manage: true });
    if (q.format === 'json') throw new HttpError(400, 'Choose csv, xlsx or pdf.');
    await sendReport(res, activityReportExport(db, Number(req.params.id), q.range.tz), q.format as Format, q.table);
  });

  r.get('/games/:id', requireAuth('teacher', 'admin'), async (req: AuthedRequest, res) => {
    const q = readQuery(req);
    const g = db.prepare('SELECT * FROM games WHERE id = ?').get(Number(req.params.id)) as GameRow | undefined;
    if (!g || (req.user!.role !== 'admin' && g.teacher_id !== req.user!.id)) throw new HttpError(404, 'Game not found.');
    if (q.format === 'json') throw new HttpError(400, 'Choose csv, xlsx or pdf.');
    await sendReport(res, gameReportExport(db, g, q.range.tz), q.format as Format, q.table);
  });

  r.get('/school', requireAuth('admin'), async (req: AuthedRequest, res) => {
    const q = readQuery(req);
    const data = schoolReport(db, q.range);
    const school = getSetting(db, 'school_name') || 'School';
    await reply(res, q, () => data, () => schoolReportExport(data, school));
  });

  return r;
}
