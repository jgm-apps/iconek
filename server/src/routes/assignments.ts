import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { config } from '../config.js';
import { logActivity, type DB } from '../db.js';
import { HttpError, parse } from '../http.js';
import { documentJson, type DocumentRow } from './documents.js';
import { loadClassFor } from './classes.js';
import { itemJson, openHelp, submissionSummary, type AssignmentRow, type SubmissionRow, type WorkItemRow } from '../work.js';

export interface WorkEvents {
  pushSummary(sub: SubmissionRow): void;
  notifyStudent(studentId: number, event: string, payload: unknown): void;
}

function assignmentJson(db: DB, a: AssignmentRow) {
  const doc = a.document_id ? (db.prepare('SELECT * FROM documents WHERE id = ?').get(a.document_id) as DocumentRow | undefined) : undefined;
  const cls = db.prepare('SELECT name FROM classes WHERE id = ?').get(a.class_id) as { name: string };
  return {
    id: a.id,
    classId: a.class_id,
    className: cls.name,
    title: a.title,
    instructions: a.instructions,
    document: doc && doc.status === 'ready' ? documentJson(doc) : null,
    blankPages: a.blank_pages,
    background: a.background,
    pageCount: a.page_count,
    status: a.status,
    dueAt: a.due_at,
    createdAt: a.created_at,
    updatedAt: a.updated_at,
  };
}

const body = z.object({
  classId: z.number().int(),
  title: z.string().trim().min(1, 'Give the activity a title.').max(160),
  instructions: z.string().trim().max(2000).default(''),
  documentId: z.number().int().nullable().default(null),
  blankPages: z.number().int().min(0).max(20).default(0),
  background: z.enum(['plain', 'lined', 'grid', 'graph', 'dots']).default('plain'),
  dueAt: z.string().datetime({ offset: true }).nullable().default(null),
});

const FILE_TYPES: [string, string, (b: Buffer) => boolean][] = [
  ['png', 'image/png', (b) => b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG'],
  ['jpg', 'image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['gif', 'image/gif', (b) => b.subarray(0, 4).toString('latin1') === 'GIF8'],
  ['webp', 'image/webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
  ['webm', 'audio/webm', (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))],
  ['ogg', 'audio/ogg', (b) => b.subarray(0, 4).toString('latin1') === 'OggS'],
  ['m4a', 'audio/mp4', (b) => b.subarray(4, 8).toString('latin1') === 'ftyp'],
  ['mp3', 'audio/mpeg', (b) => b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)],
  ['wav', 'audio/wav', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WAVE'],
];

export function assignmentRoutes(db: DB, events: WorkEvents) {
  const r = Router();
  r.use(requireAuth('teacher', 'admin'));

  const own = (req: AuthedRequest) => {
    const a = db.prepare('SELECT * FROM assignments WHERE id = ?').get(Number(req.params.id)) as AssignmentRow | undefined;
    if (!a) throw new HttpError(404, 'Activity not found.');
    loadClassFor(db, req.user!, a.class_id, { manage: true });
    return a;
  };

  r.get('/', (req: AuthedRequest, res) => {
    const u = req.user!;
    const classId = Number(req.query.classId) || null;
    const rows = db
      .prepare(
        `SELECT a.* FROM assignments a JOIN classes c ON c.id = a.class_id
         WHERE (c.teacher_id = ? OR ? = 'admin') AND (? IS NULL OR a.class_id = ?) ORDER BY a.created_at DESC, a.id DESC`,
      )
      .all(u.id, u.role, classId, classId) as AssignmentRow[];
    res.json({
      assignments: rows.map((a) => {
        const counts = db
          .prepare(
            `SELECT (SELECT COUNT(*) FROM class_students WHERE class_id = ?) AS students,
               SUM(status = 'in_progress') AS working, SUM(status = 'submitted') AS submitted, SUM(status = 'returned') AS returned
             FROM submissions WHERE assignment_id = ?`,
          )
          .get(a.class_id, a.id) as { students: number; working: number | null; submitted: number | null; returned: number | null };
        return {
          ...assignmentJson(db, a),
          students: counts.students,
          working: counts.working ?? 0,
          submitted: counts.submitted ?? 0,
          returned: counts.returned ?? 0,
          help: openHelp(db, { assignmentId: a.id }).length,
        };
      }),
    });
  });

  r.post('/', (req: AuthedRequest, res) => {
    const b = parse(body, req.body);
    const cls = loadClassFor(db, req.user!, b.classId, { manage: true });
    let pages = b.blankPages;
    if (b.documentId) {
      const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(b.documentId) as DocumentRow | undefined;
      if (!d || d.owner_id !== req.user!.id) throw new HttpError(404, 'That file was not found in your library.');
      if (d.status !== 'ready') throw new HttpError(409, 'That file is not ready yet.');
      pages = d.page_count;
    } else if (pages < 1) throw new HttpError(400, 'Choose a file from your library, or at least one blank page.');
    const id = Number(
      db
        .prepare(
          'INSERT INTO assignments (class_id, teacher_id, title, instructions, document_id, blank_pages, background, page_count, due_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(cls.id, req.user!.id, b.title, b.instructions, b.documentId, b.documentId ? 0 : pages, b.background, pages, b.dueAt).lastInsertRowid,
    );
    logActivity(db, req.user!.id, 'assignment_create', `${b.title} → ${cls.name}`);
    res.status(201).json({ assignment: assignmentJson(db, db.prepare('SELECT * FROM assignments WHERE id = ?').get(id) as AssignmentRow) });
  });

  r.patch('/:id', (req: AuthedRequest, res) => {
    const a = own(req);
    const b = parse(
      z.object({
        title: z.string().trim().min(1).max(160).optional(),
        instructions: z.string().trim().max(2000).optional(),
        status: z.enum(['open', 'closed']).optional(),
        dueAt: z.string().datetime({ offset: true }).nullable().optional(),
      }),
      req.body,
    );
    db.prepare("UPDATE assignments SET title = ?, instructions = ?, status = ?, due_at = ?, updated_at = datetime('now') WHERE id = ?").run(
      b.title ?? a.title,
      b.instructions ?? a.instructions,
      b.status ?? a.status,
      b.dueAt === undefined ? a.due_at : b.dueAt,
      a.id,
    );
    const fresh = db.prepare('SELECT * FROM assignments WHERE id = ?').get(a.id) as AssignmentRow;
    if (b.status && b.status !== a.status)
      for (const s of db.prepare('SELECT * FROM submissions WHERE assignment_id = ?').all(a.id) as SubmissionRow[])
        events.notifyStudent(s.student_id, 'work:assignment', { assignmentId: a.id, status: fresh.status });
    res.json({ assignment: assignmentJson(db, fresh) });
  });

  r.delete('/:id', (req: AuthedRequest, res) => {
    const a = own(req);
    db.prepare('UPDATE sessions SET active_assignment_id = NULL WHERE active_assignment_id = ?').run(a.id);
    db.prepare('DELETE FROM assignments WHERE id = ?').run(a.id);
    res.json({ ok: true });
  });

  /** Everything the teacher's live monitor needs: every student, their status and their work. */
  r.get('/:id/monitor', (req: AuthedRequest, res) => {
    const a = own(req);
    const students = db
      .prepare(
        `SELECT u.id, u.name FROM class_students cs JOIN users u ON u.id = cs.student_id
         WHERE cs.class_id = ? AND u.active = 1 ORDER BY u.name COLLATE NOCASE`,
      )
      .all(a.class_id) as { id: number; name: string }[];
    const subs = db.prepare('SELECT * FROM submissions WHERE assignment_id = ?').all(a.id) as SubmissionRow[];
    const bySt = new Map(subs.map((s) => [s.student_id, s]));
    res.json({
      assignment: assignmentJson(db, a),
      students: students.map((st) => {
        const sub = bySt.get(st.id);
        return {
          ...st,
          submission: sub ? submissionSummary(db, sub) : null,
          items: sub ? (db.prepare('SELECT * FROM work_items WHERE submission_id = ? ORDER BY page, seq').all(sub.id) as WorkItemRow[]).map(itemJson) : [],
        };
      }),
      help: openHelp(db, { assignmentId: a.id }),
    });
  });

  /** Save private feedback, and optionally hand the work back so the student can revise it. */
  r.post('/:id/submissions/:sid/feedback', (req: AuthedRequest, res) => {
    const a = own(req);
    const b = parse(z.object({ feedback: z.string().trim().max(4000), returnToStudent: z.boolean().default(false) }), req.body);
    const sub = db.prepare('SELECT * FROM submissions WHERE id = ? AND assignment_id = ?').get(Number(req.params.sid), a.id) as SubmissionRow | undefined;
    if (!sub) throw new HttpError(404, 'This student has not started yet.');
    if (b.returnToStudent)
      db.prepare("UPDATE submissions SET feedback = ?, status = 'returned', returned_at = datetime('now'), feedback_seen_at = NULL WHERE id = ?").run(b.feedback, sub.id);
    else db.prepare('UPDATE submissions SET feedback = ?, feedback_seen_at = NULL WHERE id = ?').run(b.feedback, sub.id);
    const fresh = db.prepare('SELECT * FROM submissions WHERE id = ?').get(sub.id) as SubmissionRow;
    events.pushSummary(fresh);
    events.notifyStudent(sub.student_id, 'work:status', { submissionId: sub.id, status: fresh.status, feedback: fresh.feedback });
    if (b.returnToStudent) logActivity(db, req.user!.id, 'work_return', `${a.title}`);
    res.json({ submission: submissionSummary(db, fresh) });
  });

  return r;
}

/** Student side: /api/my/... */
export function myWorkRoutes(db: DB, events: WorkEvents) {
  const r = Router();
  r.use(requireAuth('student'));

  const assignmentFor = (req: AuthedRequest) => {
    const a = db.prepare('SELECT * FROM assignments WHERE id = ?').get(Number(req.params.id)) as AssignmentRow | undefined;
    if (!a || !db.prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?').get(a.class_id, req.user!.id)) throw new HttpError(404, 'Activity not found.');
    return a;
  };

  r.get('/assignments', (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT a.* FROM assignments a JOIN class_students cs ON cs.class_id = a.class_id JOIN classes c ON c.id = a.class_id
         WHERE cs.student_id = ? AND c.archived = 0 ORDER BY a.created_at DESC`,
      )
      .all(req.user!.id) as AssignmentRow[];
    res.json({
      assignments: rows.map((a) => {
        const sub = db.prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?').get(a.id, req.user!.id) as SubmissionRow | undefined;
        return {
          ...assignmentJson(db, a),
          submission: sub
            ? {
                id: sub.id,
                status: sub.status,
                updatedAt: sub.updated_at,
                submittedAt: sub.submitted_at,
                returnedAt: sub.returned_at,
                hasFeedback: !!sub.feedback || !!(db.prepare("SELECT 1 FROM work_items WHERE submission_id = ? AND author = 'teacher' LIMIT 1").get(sub.id)),
                feedbackUnread: !!sub.returned_at && !sub.feedback_seen_at,
              }
            : null,
        };
      }),
    });
  });

  /** Opens an activity: starts the student's copy if needed and returns their work and any teacher marks. */
  r.post('/assignments/:id/open', (req: AuthedRequest, res) => {
    const a = assignmentFor(req);
    let sub = db.prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?').get(a.id, req.user!.id) as SubmissionRow | undefined;
    if (!sub) {
      if (a.status === 'closed') throw new HttpError(409, 'This activity is closed.');
      db.prepare('INSERT INTO submissions (assignment_id, student_id) VALUES (?, ?)').run(a.id, req.user!.id);
      sub = db.prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?').get(a.id, req.user!.id) as SubmissionRow;
      events.pushSummary(sub);
    }
    if (sub.returned_at && !sub.feedback_seen_at) db.prepare("UPDATE submissions SET feedback_seen_at = datetime('now') WHERE id = ?").run(sub.id);
    const items = (db.prepare('SELECT * FROM work_items WHERE submission_id = ? ORDER BY page, seq').all(sub.id) as WorkItemRow[]).map(itemJson);
    res.json({ assignment: assignmentJson(db, a), submission: submissionSummary(db, sub), items });
  });

  r.post('/assignments/:id/submit', (req: AuthedRequest, res) => {
    const a = assignmentFor(req);
    const sub = db.prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?').get(a.id, req.user!.id) as SubmissionRow | undefined;
    if (!sub) throw new HttpError(400, 'Open the activity first.');
    if (a.status === 'closed') throw new HttpError(409, 'This activity is closed.');
    db.prepare("UPDATE submissions SET status = 'submitted', submitted_at = datetime('now') WHERE id = ?").run(sub.id);
    // Handing in also lowers a raised hand.
    db.prepare("UPDATE help_requests SET resolved_at = datetime('now'), resolved_by = ? WHERE submission_id = ? AND resolved_at IS NULL").run(req.user!.id, sub.id);
    const fresh = db.prepare('SELECT * FROM submissions WHERE id = ?').get(sub.id) as SubmissionRow;
    events.pushSummary(fresh);
    logActivity(db, req.user!.id, 'work_submit', a.title);
    res.json({ submission: submissionSummary(db, fresh) });
  });

  /** Everything teachers have sent back: returned activities and feedback on answers in lessons. */
  r.get('/feedback', (req: AuthedRequest, res) => {
    const work = db
      .prepare(
        `SELECT s.*, a.title, c.name AS className,
           (SELECT COUNT(*) FROM work_items w WHERE w.submission_id = s.id AND w.author = 'teacher') AS marks
         FROM submissions s JOIN assignments a ON a.id = s.assignment_id JOIN classes c ON c.id = a.class_id
         WHERE s.student_id = ? AND (s.feedback <> '' OR s.status = 'returned' OR EXISTS (SELECT 1 FROM work_items w WHERE w.submission_id = s.id AND w.author = 'teacher'))
         ORDER BY COALESCE(s.returned_at, s.updated_at) DESC`,
      )
      .all(req.user!.id) as (SubmissionRow & { title: string; className: string; marks: number })[];
    const answers = db
      .prepare(
        `SELECT r.feedback, r.correct, r.score, q.snapshot, q.started_at, se.title AS sessionTitle
         FROM responses r JOIN question_runs q ON q.id = r.run_id JOIN sessions se ON se.id = q.session_id
         WHERE r.student_id = ? AND (r.feedback <> '' OR r.marked_by_teacher = 1) ORDER BY q.id DESC LIMIT 100`,
      )
      .all(req.user!.id) as { feedback: string; correct: number | null; score: number | null; snapshot: string; started_at: string; sessionTitle: string }[];
    res.json({
      work: work.map((w) => ({
        assignmentId: w.assignment_id,
        title: w.title,
        className: w.className,
        status: w.status,
        feedback: w.feedback,
        marks: w.marks,
        returnedAt: w.returned_at,
        unread: !!w.returned_at && !w.feedback_seen_at,
      })),
      answers: answers.map((x) => ({
        feedback: x.feedback,
        correct: x.correct === null ? null : !!x.correct,
        score: x.score,
        prompt: (JSON.parse(x.snapshot) as { prompt: string }).prompt,
        sessionTitle: x.sessionTitle,
        at: x.started_at,
      })),
    });
  });

  return r;
}

/** Pictures and voice recordings added to work: /api/work/files */
export function workFileRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth());
  const upload = multer({ dest: path.join(config.uploadDir, 'tmp'), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

  r.post('/', upload.single('file'), (req: AuthedRequest, res) => {
    const file = req.file;
    if (!file) throw new HttpError(400, 'Choose a file.');
    try {
      const b = parse(z.object({ submissionId: z.coerce.number().int().optional(), sessionId: z.coerce.number().int().optional() }), req.body ?? {});
      const head = Buffer.alloc(16);
      const fd = fs.openSync(file.path, 'r');
      fs.readSync(fd, head, 0, 16, 0);
      fs.closeSync(fd);
      const type = FILE_TYPES.find(([, , test]) => test(head));
      if (!type) throw new HttpError(415, 'Use a picture (PNG, JPG, GIF, WebP) or a sound recording (WebM, OGG, M4A, MP3, WAV).');
      if (b.submissionId) {
        const sub = db.prepare('SELECT s.*, a.class_id, c.teacher_id FROM submissions s JOIN assignments a ON a.id = s.assignment_id JOIN classes c ON c.id = a.class_id WHERE s.id = ?').get(b.submissionId) as
          | { student_id: number; teacher_id: number }
          | undefined;
        if (!sub || (sub.student_id !== req.user!.id && sub.teacher_id !== req.user!.id && req.user!.role !== 'admin')) throw new HttpError(403, 'Not allowed.');
      }
      if (b.sessionId) {
        const s = db.prepare('SELECT class_id, teacher_id FROM sessions WHERE id = ?').get(b.sessionId) as { class_id: number; teacher_id: number } | undefined;
        const ok = s && (s.teacher_id === req.user!.id || db.prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?').get(s.class_id, req.user!.id));
        if (!ok) throw new HttpError(403, 'Not allowed.');
      }
      const name = `${crypto.randomUUID()}.${type[0]}`;
      fs.renameSync(file.path, path.join(config.uploadDir, name));
      db.prepare('INSERT INTO work_files (owner_id, submission_id, session_id, stored_name, mime, size_bytes) VALUES (?, ?, ?, ?, ?, ?)').run(
        req.user!.id,
        b.submissionId ?? null,
        b.sessionId ?? null,
        name,
        type[1],
        file.size,
      );
      res.status(201).json({ file: name, url: `/api/work/files/${name}`, mime: type[1] });
    } finally {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    }
  });

  r.get('/:name', (req: AuthedRequest, res) => {
    const f = db.prepare('SELECT * FROM work_files WHERE stored_name = ?').get(req.params.name) as
      | { owner_id: number; submission_id: number | null; session_id: number | null; stored_name: string; mime: string }
      | undefined;
    if (!f) throw new HttpError(404, 'Not found.');
    const u = req.user!;
    let ok = u.role === 'admin' || f.owner_id === u.id;
    if (!ok && f.submission_id) {
      const s = db.prepare('SELECT s.student_id, c.teacher_id FROM submissions s JOIN assignments a ON a.id = s.assignment_id JOIN classes c ON c.id = a.class_id WHERE s.id = ?').get(f.submission_id) as
        | { student_id: number; teacher_id: number }
        | undefined;
      ok = !!s && (s.student_id === u.id || s.teacher_id === u.id);
    }
    if (!ok && f.session_id) {
      const s = db.prepare('SELECT teacher_id FROM sessions WHERE id = ?').get(f.session_id) as { teacher_id: number } | undefined;
      ok = !!s && s.teacher_id === u.id;
    }
    if (!ok) throw new HttpError(404, 'Not found.');
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(path.join(config.uploadDir, f.stored_name), { acceptRanges: true });
  });

  return r;
}
