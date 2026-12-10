import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { logActivity, type DB } from '../db.js';
import { HttpError, parse } from '../http.js';
import { loadClassFor } from './classes.js';
import type { DocumentRow } from './documents.js';
import { getSession, sessionAccess, sessionState, uniquePin, type SessionRow } from '../sessions.js';
import { sessionResults } from '../questions/live.js';

export interface SessionEvents {
  ended(sessionId: number): void;
}

export function sessionRoutes(db: DB, events: SessionEvents) {
  const r = Router();
  r.use(requireAuth());

  r.get('/', (req: AuthedRequest, res) => {
    const u = req.user!;
    let rows: (SessionRow & { class_name: string; participants: number })[];
    const base = `SELECT s.*, c.name AS class_name,
        (SELECT COUNT(*) FROM session_participants p WHERE p.session_id = s.id) AS participants
      FROM sessions s JOIN classes c ON c.id = s.class_id`;
    if (u.role === 'student') {
      rows = db
        .prepare(
          `${base} JOIN class_students cs ON cs.class_id = s.class_id
           WHERE cs.student_id = ? AND s.status = 'active' ORDER BY s.id DESC`,
        )
        .all(u.id) as typeof rows;
    } else if (u.role === 'teacher') {
      rows = db.prepare(`${base} WHERE s.teacher_id = ? ORDER BY s.status = 'active' DESC, s.id DESC LIMIT 50`).all(u.id) as typeof rows;
    } else {
      rows = db.prepare(`${base} ORDER BY s.status = 'active' DESC, s.id DESC LIMIT 100`).all() as typeof rows;
    }
    res.json({
      sessions: rows.map((s) => ({
        id: s.id,
        title: s.title,
        pin: u.role === 'student' ? undefined : s.pin,
        status: s.status,
        classId: s.class_id,
        className: s.class_name,
        participants: s.participants,
        questionCount: (db.prepare('SELECT COUNT(*) n FROM question_runs WHERE session_id = ?').get(s.id) as { n: number }).n,
        startedAt: s.started_at,
        endedAt: s.ended_at,
      })),
    });
  });

  r.post('/', requireAuth('teacher'), (req: AuthedRequest, res) => {
    const body = parse(
      z.object({
        classId: z.number().int(),
        documentId: z.number().int().nullable().optional(),
        title: z.string().trim().max(160).optional(),
      }),
      req.body,
    );
    const u = req.user!;
    const cls = loadClassFor(db, u, body.classId, { manage: true });
    if (cls.archived) throw new HttpError(400, 'This class is archived. Restore it before starting a session.');
    const existing = db
      .prepare("SELECT id FROM sessions WHERE class_id = ? AND status = 'active'")
      .get(cls.id) as { id: number } | undefined;
    if (existing) {
      return res.status(409).json({
        error: `${cls.name} already has a live session. Open it, or end it before starting a new one.`,
        sessionId: existing.id,
      });
    }
    let doc: DocumentRow | undefined;
    if (body.documentId) {
      doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(body.documentId) as DocumentRow | undefined;
      if (!doc || doc.owner_id !== u.id) throw new HttpError(404, 'That document was not found in your library.');
      if (doc.status === 'processing') throw new HttpError(409, 'That document is still being prepared. Try again in a moment.');
      if (doc.status === 'failed') throw new HttpError(409, 'That document could not be converted. Open Presentations to see why.');
    }
    const title = body.title || doc?.title || 'Whiteboard';
    const info = db
      .prepare(
        'INSERT INTO sessions (class_id, teacher_id, document_id, title, pin, page_count) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(cls.id, u.id, doc?.id ?? null, title, uniquePin(db), doc?.page_count ?? 1);
    logActivity(db, u.id, 'session_start', `${title} — ${cls.name}`);
    const s = getSession(db, Number(info.lastInsertRowid))!;
    res.status(201).json({ session: sessionState(db, s) });
  });

  r.post('/join', requireAuth('student'), (req: AuthedRequest, res) => {
    const { pin } = parse(z.object({ pin: z.string().trim().regex(/^\d{6}$/, 'The session PIN has 6 digits.') }), req.body);
    const s = db.prepare("SELECT * FROM sessions WHERE pin = ? AND status = 'active'").get(pin) as SessionRow | undefined;
    if (!s) {
      // The same PIN box also joins quiz games.
      const g = db.prepare("SELECT id, class_id FROM games WHERE pin = ? AND status <> 'finished'").get(pin) as { id: number; class_id: number } | undefined;
      if (g) {
        if (!db.prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?').get(g.class_id, req.user!.id)) throw new HttpError(403, 'This quiz is for another class.');
        return void res.json({ gameId: g.id });
      }
      throw new HttpError(404, 'No live session uses that PIN. Check the number on the board.');
    }
    sessionAccess(db, req.user!, s);
    res.json({ sessionId: s.id });
  });

  r.get('/:id', (req: AuthedRequest, res) => {
    const s = getSession(db, Number(req.params.id));
    if (!s) throw new HttpError(404, 'Session not found.');
    const role = sessionAccess(db, req.user!, s);
    res.json({ session: sessionState(db, s, { teacher: role === 'teacher' }), role });
  });

  r.get('/:id/results', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const s = getSession(db, Number(req.params.id));
    if (!s) throw new HttpError(404, 'Session not found.');
    if (sessionAccess(db, req.user!, s) !== 'teacher') throw new HttpError(403, 'Only the teacher can see results.');
    const cls = db.prepare('SELECT name FROM classes WHERE id = ?').get(s.class_id) as { name: string };
    res.json({ session: { id: s.id, title: s.title, className: cls.name, startedAt: s.started_at, endedAt: s.ended_at, status: s.status }, questions: sessionResults(db, s.id) });
  });

  /** Mark or give feedback on an answer after the lesson. */
  r.post('/:id/responses/:rid/mark', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const s = getSession(db, Number(req.params.id));
    if (!s || sessionAccess(db, req.user!, s) !== 'teacher') throw new HttpError(404, 'Session not found.');
    const body = parse(
      z.object({ correct: z.boolean().nullable(), score: z.number().min(0).max(100).optional(), feedback: z.string().max(1000).optional() }),
      req.body,
    );
    const row = db
      .prepare('SELECT r.id, r.feedback, q.snapshot FROM responses r JOIN question_runs q ON q.id = r.run_id WHERE r.id = ? AND q.session_id = ?')
      .get(Number(req.params.rid), s.id) as { id: number; feedback: string; snapshot: string } | undefined;
    if (!row) throw new HttpError(404, 'Answer not found.');
    const points = (JSON.parse(row.snapshot) as { points: number }).points;
    const score = body.score ?? (body.correct === null ? null : body.correct ? points : 0);
    db.prepare('UPDATE responses SET correct = ?, score = ?, fraction = ?, feedback = ?, marked_by_teacher = 1 WHERE id = ?').run(
      body.correct === null ? null : body.correct ? 1 : 0,
      score,
      body.correct === null ? null : points ? (score ?? 0) / points : body.correct ? 1 : 0,
      body.feedback ?? row.feedback,
      row.id,
    );
    res.json({ ok: true });
  });

  r.post('/:id/end', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const s = getSession(db, Number(req.params.id));
    if (!s) throw new HttpError(404, 'Session not found.');
    if (sessionAccess(db, req.user!, s) !== 'teacher') throw new HttpError(403, 'Only the teacher can end this session.');
    if (s.status === 'active') {
      db.prepare("UPDATE sessions SET status = 'ended', ended_at = datetime('now') WHERE id = ?").run(s.id);
      logActivity(db, req.user!.id, 'session_end', s.title);
      events.ended(s.id);
    }
    res.json({ ok: true });
  });

  return r;
}
