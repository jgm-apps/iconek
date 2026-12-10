/**
 * Student workspace: the shape of the things students and teachers put on worksheet pages,
 * who may change what, and live sync of work and help requests over Socket.IO.
 */
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import type { DB, UserRow } from './db.js';
import { HttpError } from './http.js';

/* ───────────── Item kinds ───────────── */
const n = z.number().min(-0.2).max(1.2);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const file = z.string().regex(/^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/);

export const itemSchemas = {
  stroke: z.object({
    tool: z.enum(['pen', 'highlighter']),
    color,
    width: z.number().min(0.5).max(60),
    points: z.array(z.tuple([n, n])).min(1).max(4000),
  }),
  text: z.object({ x: n, y: n, w: z.number().min(0.03).max(1.2), text: z.string().max(5000), size: z.number().min(8).max(96), color }),
  shape: z.object({
    shape: z.enum(['rect', 'ellipse', 'line', 'arrow', 'triangle']),
    x1: n,
    y1: n,
    x2: n,
    y2: n,
    color,
    width: z.number().min(0.5).max(30),
    fill: color.nullable().default(null),
  }),
  math: z.object({ x: n, y: n, latex: z.string().max(2000), size: z.number().min(10).max(96), color }),
  graph: z.object({
    x: n,
    y: n,
    w: z.number().min(0.1).max(1.2),
    h: z.number().min(0.1).max(1.2),
    xmin: z.number().min(-1000).max(1000),
    xmax: z.number().min(-1000).max(1000),
    ymin: z.number().min(-1000).max(1000),
    ymax: z.number().min(-1000).max(1000),
    fns: z.array(z.object({ expr: z.string().max(120), color })).max(6),
    points: z.array(z.tuple([z.number(), z.number()])).max(60),
  }),
  image: z.object({ x: n, y: n, w: z.number().min(0.02).max(1.2), h: z.number().min(0.02).max(1.2), file }),
  audio: z.object({ x: n, y: n, file, duration: z.number().min(0).max(600) }),
  stamp: z.object({ x: n, y: n, stamp: z.enum(['check', 'cross', 'star', 'question', 'smile']), color }),
  comment: z.object({ x: n, y: n, text: z.string().min(1).max(2000) }),
} as const;
export type ItemKind = keyof typeof itemSchemas;
const TEACHER_ONLY = new Set<ItemKind>(['stamp', 'comment']);

export const itemInput = z.object({
  id: z.string().min(6).max(64).regex(/^[A-Za-z0-9_-]+$/),
  page: z.number().int().min(1),
  kind: z.enum(Object.keys(itemSchemas) as [ItemKind, ...ItemKind[]]),
  data: z.unknown(),
});

export interface WorkItemRow {
  id: string;
  submission_id: number;
  page: number;
  author: 'student' | 'teacher';
  kind: ItemKind;
  data: string;
  seq: number;
  updated_at: string;
}
export const itemJson = (r: WorkItemRow) => ({ id: r.id, page: r.page, author: r.author, kind: r.kind, data: JSON.parse(r.data), seq: r.seq });

export interface SubmissionRow {
  id: number;
  assignment_id: number;
  student_id: number;
  status: 'in_progress' | 'submitted' | 'returned';
  feedback: string;
  started_at: string;
  updated_at: string;
  submitted_at: string | null;
  returned_at: string | null;
  feedback_seen_at: string | null;
}

export interface AssignmentRow {
  id: number;
  class_id: number;
  teacher_id: number;
  title: string;
  instructions: string;
  document_id: number | null;
  blank_pages: number;
  background: 'plain' | 'lined' | 'grid' | 'graph' | 'dots';
  page_count: number;
  status: 'open' | 'closed';
  due_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Who may see and edit a submission: its student, or the class's teacher (or an admin). */
export function submissionAccess(db: DB, user: UserRow, submissionId: number) {
  const sub = db.prepare('SELECT * FROM submissions WHERE id = ?').get(submissionId) as SubmissionRow | undefined;
  if (!sub) throw new HttpError(404, 'Work not found.');
  const a = db.prepare('SELECT * FROM assignments WHERE id = ?').get(sub.assignment_id) as AssignmentRow;
  const teacherId = (db.prepare('SELECT teacher_id FROM classes WHERE id = ?').get(a.class_id) as { teacher_id: number }).teacher_id;
  if (user.role === 'admin' || (user.role === 'teacher' && teacherId === user.id)) return { sub, a, role: 'teacher' as const };
  if (user.role === 'student' && sub.student_id === user.id) return { sub, a, role: 'student' as const };
  throw new HttpError(403, 'You cannot open this work.');
}

export function submissionSummary(db: DB, sub: SubmissionRow) {
  const stats = db
    .prepare(
      `SELECT COUNT(*) AS items, COUNT(DISTINCT page) AS pages, MAX(updated_at) AS last,
         SUM(author = 'teacher') AS teacherItems
       FROM work_items WHERE submission_id = ?`,
    )
    .get(sub.id) as { items: number; pages: number; last: string | null; teacherItems: number | null };
  const lastPage = db.prepare("SELECT page FROM work_items WHERE submission_id = ? AND author = 'student' ORDER BY updated_at DESC, seq DESC LIMIT 1").get(sub.id) as
    | { page: number }
    | undefined;
  const help = db.prepare('SELECT id, note, created_at FROM help_requests WHERE submission_id = ? AND resolved_at IS NULL ORDER BY id DESC LIMIT 1').get(sub.id) as
    | { id: number; note: string; created_at: string }
    | undefined;
  return {
    submissionId: sub.id,
    studentId: sub.student_id,
    status: sub.status,
    feedback: sub.feedback,
    startedAt: sub.started_at,
    updatedAt: sub.updated_at,
    submittedAt: sub.submitted_at,
    returnedAt: sub.returned_at,
    itemCount: stats.items,
    teacherItems: stats.teacherItems ?? 0,
    pagesTouched: stats.pages,
    lastPage: lastPage?.page ?? 1,
    help: help ? { id: help.id, note: help.note, createdAt: help.created_at } : null,
  };
}

/* ───────────── Help requests ───────────── */
export function openHelp(db: DB, where: { sessionId?: number; assignmentId?: number }) {
  const rows = where.sessionId
    ? db
        .prepare(
          `SELECT h.*, u.name FROM help_requests h JOIN users u ON u.id = h.student_id
           WHERE h.resolved_at IS NULL AND (h.session_id = ? OR h.submission_id IN (
             SELECT s.id FROM submissions s JOIN sessions se ON se.active_assignment_id = s.assignment_id WHERE se.id = ?))
           ORDER BY h.id`,
        )
        .all(where.sessionId, where.sessionId)
    : db
        .prepare(
          `SELECT h.*, u.name FROM help_requests h JOIN users u ON u.id = h.student_id
           WHERE h.resolved_at IS NULL AND h.submission_id IN (SELECT id FROM submissions WHERE assignment_id = ?) ORDER BY h.id`,
        )
        .all(where.assignmentId);
  return (rows as { id: number; student_id: number; name: string; note: string; created_at: string; submission_id: number | null; session_id: number | null }[]).map(
    (h) => ({ id: h.id, studentId: h.student_id, name: h.name, note: h.note, createdAt: h.created_at, submissionId: h.submission_id, sessionId: h.session_id }),
  );
}

type Ack = (res: { ok: true; [k: string]: unknown }) => void;
type On = (event: string, handler: (payload: unknown, ack: Ack) => void) => void;

const subRoom = (id: number) => `sub:${id}`;
const asgRoom = (id: number) => `asg:${id}`;

export function createWorkLive(db: DB, io: Server) {
  /** Tell everyone watching about help requests: the assignment's monitor, and any live session showing it. */
  function pushHelp(assignmentId: number | null, sessionId: number | null) {
    if (assignmentId) io.to(asgRoom(assignmentId)).emit('help:list', openHelp(db, { assignmentId }));
    const sessions = new Set<number>();
    if (sessionId) sessions.add(sessionId);
    if (assignmentId)
      for (const s of db.prepare("SELECT id FROM sessions WHERE active_assignment_id = ? AND status = 'active'").all(assignmentId) as { id: number }[]) sessions.add(s.id);
    for (const sid of sessions) io.to(`s:${sid}:teachers`).emit('help:list', openHelp(db, { sessionId: sid }));
  }

  function pushSummary(sub: SubmissionRow) {
    const fresh = db.prepare('SELECT * FROM submissions WHERE id = ?').get(sub.id) as SubmissionRow;
    io.to(asgRoom(sub.assignment_id)).to(subRoom(sub.id)).emit('work:summary', submissionSummary(db, fresh));
  }

  function register(socket: Socket, on: On) {
    const user = () => {
      const d = socket.data as { user: UserRow; remote?: unknown };
      // A paired phone acts for the teacher in one lesson only; it does not open students' work.
      if (d.remote) throw new HttpError(403, 'This phone can only control the presentation it is paired with.');
      return d.user;
    };

    on('work:join', (payload, ack) => {
      const { submissionId } = z.object({ submissionId: z.number().int() }).parse(payload);
      const { sub, role } = submissionAccess(db, user(), submissionId);
      socket.join(subRoom(sub.id));
      const items = (db.prepare('SELECT * FROM work_items WHERE submission_id = ? ORDER BY page, seq').all(sub.id) as WorkItemRow[]).map(itemJson);
      ack({ ok: true, role, items, summary: submissionSummary(db, sub) });
    });

    on('work:leave', (payload, ack) => {
      const { submissionId } = z.object({ submissionId: z.number().int() }).parse(payload);
      socket.leave(subRoom(submissionId));
      ack({ ok: true });
    });

    on('work:monitor', (payload, ack) => {
      const { assignmentId } = z.object({ assignmentId: z.number().int() }).parse(payload);
      const a = db.prepare('SELECT a.*, c.teacher_id AS owner FROM assignments a JOIN classes c ON c.id = a.class_id WHERE a.id = ?').get(assignmentId) as
        | (AssignmentRow & { owner: number })
        | undefined;
      const u = user();
      if (!a || !(u.role === 'admin' || (u.role === 'teacher' && a.owner === u.id))) throw new HttpError(404, 'Assignment not found.');
      socket.join(asgRoom(a.id));
      ack({ ok: true, help: openHelp(db, { assignmentId: a.id }) });
    });

    on('work:put', (payload, ack) => {
      const p = z.object({ submissionId: z.number().int(), item: itemInput }).parse(payload);
      const { sub, a, role } = submissionAccess(db, user(), p.submissionId);
      const it = p.item;
      if (it.page > a.page_count) throw new HttpError(400, 'That page does not exist.');
      if (role === 'student') {
        if (a.status === 'closed') throw new HttpError(409, 'Your teacher has closed this activity.');
        if (sub.status === 'submitted') throw new HttpError(409, 'You have handed this in. Ask your teacher to return it if you want to change it.');
      }
      if (TEACHER_ONLY.has(it.kind) && role !== 'teacher') throw new HttpError(403, 'Only teachers can add that.');
      const data = itemSchemas[it.kind].parse(it.data);
      const existing = db.prepare('SELECT author, submission_id FROM work_items WHERE id = ?').get(it.id) as { author: string; submission_id: number } | undefined;
      if (existing && (existing.author !== role || existing.submission_id !== sub.id)) throw new HttpError(403, 'You can only change your own marks.');
      const count = (db.prepare('SELECT COUNT(*) n FROM work_items WHERE submission_id = ?').get(sub.id) as { n: number }).n;
      if (!existing && count >= 3000) throw new HttpError(413, 'This work has too many items. Clear some before adding more.');
      const seq = (db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM work_items WHERE submission_id = ?').get(sub.id) as { n: number }).n;
      db.prepare(
        `INSERT INTO work_items (id, submission_id, page, author, kind, data, seq) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET page = excluded.page, data = excluded.data, updated_at = datetime('now')`,
      ).run(it.id, sub.id, it.page, role, it.kind, JSON.stringify(data), seq);
      if (role === 'student') db.prepare("UPDATE submissions SET updated_at = datetime('now') WHERE id = ?").run(sub.id);
      const item = itemJson(db.prepare('SELECT * FROM work_items WHERE id = ?').get(it.id) as WorkItemRow);
      socket.to(subRoom(sub.id)).to(asgRoom(a.id)).emit('work:put', { submissionId: sub.id, item });
      pushSummary(sub);
      ack({ ok: true, item });
    });

    on('work:del', (payload, ack) => {
      const p = z.object({ submissionId: z.number().int(), id: z.string().max(64) }).parse(payload);
      const { sub, a, role } = submissionAccess(db, user(), p.submissionId);
      if (role === 'student' && (a.status === 'closed' || sub.status === 'submitted')) throw new HttpError(409, 'This work can no longer be changed.');
      const r = db.prepare('DELETE FROM work_items WHERE id = ? AND submission_id = ? AND author = ?').run(p.id, sub.id, role);
      if (Number(r.changes)) {
        socket.to(subRoom(sub.id)).to(asgRoom(a.id)).emit('work:del', { submissionId: sub.id, id: p.id });
        pushSummary(sub);
      }
      ack({ ok: true });
    });

    /** A student asks for help, from a worksheet or from a live lesson. */
    on('help:raise', (payload, ack) => {
      const p = z.object({ submissionId: z.number().int().optional(), sessionId: z.number().int().optional(), note: z.string().trim().max(300).default('') }).parse(payload);
      const u = user();
      if (u.role !== 'student') throw new HttpError(403, 'Only students raise their hand.');
      let assignmentId: number | null = null;
      if (p.submissionId) {
        const { a } = submissionAccess(db, u, p.submissionId);
        assignmentId = a.id;
      } else if (p.sessionId) {
        const s = db.prepare("SELECT class_id FROM sessions WHERE id = ? AND status = 'active'").get(p.sessionId) as { class_id: number } | undefined;
        if (!s || !db.prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?').get(s.class_id, u.id)) throw new HttpError(404, 'Session not found.');
      } else throw new HttpError(400, 'Nothing to ask about.');
      const open = db
        .prepare('SELECT id FROM help_requests WHERE student_id = ? AND resolved_at IS NULL AND (submission_id IS ? AND session_id IS ?)')
        .get(u.id, p.submissionId ?? null, p.submissionId ? null : p.sessionId ?? null) as { id: number } | undefined;
      let id: number;
      if (open) {
        db.prepare('UPDATE help_requests SET note = ? WHERE id = ?').run(p.note, open.id);
        id = open.id;
      } else
        id = Number(
          db.prepare('INSERT INTO help_requests (student_id, session_id, submission_id, note) VALUES (?, ?, ?, ?)').run(u.id, p.submissionId ? null : p.sessionId ?? null, p.submissionId ?? null, p.note)
            .lastInsertRowid,
        );
      pushHelp(assignmentId, p.submissionId ? null : p.sessionId ?? null);
      if (p.submissionId) pushSummary(db.prepare('SELECT * FROM submissions WHERE id = ?').get(p.submissionId) as SubmissionRow);
      ack({ ok: true, id });
    });

    /** Student lowers their hand, or the teacher marks the request as dealt with. */
    on('help:resolve', (payload, ack) => {
      const d = socket.data as { user: UserRow; remote?: { sessionId: number } };
      const { id } = z.object({ id: z.number().int() }).parse(payload);
      const h = db.prepare('SELECT * FROM help_requests WHERE id = ?').get(id) as
        | { id: number; student_id: number; session_id: number | null; submission_id: number | null; resolved_at: string | null }
        | undefined;
      if (!h) throw new HttpError(404, 'Request not found.');
      const u = d.remote ? d.user : user();
      if (d.remote && h.session_id !== d.remote.sessionId && !(h.submission_id && db.prepare('SELECT 1 FROM submissions s JOIN sessions se ON se.active_assignment_id = s.assignment_id WHERE s.id = ? AND se.id = ?').get(h.submission_id, d.remote.sessionId)))
        throw new HttpError(403, 'Not allowed.');
      let assignmentId: number | null = null;
      let sessionId = h.session_id;
      if (h.submission_id) assignmentId = submissionAccess(db, u, h.submission_id).a.id;
      else if (h.session_id) {
        const s = db.prepare('SELECT teacher_id FROM sessions WHERE id = ?').get(h.session_id) as { teacher_id: number };
        if (!(u.id === h.student_id || u.role === 'admin' || s.teacher_id === u.id)) throw new HttpError(403, 'Not allowed.');
      }
      if (u.role === 'student' && u.id !== h.student_id) throw new HttpError(403, 'Not allowed.');
      if (!h.resolved_at) db.prepare("UPDATE help_requests SET resolved_at = datetime('now'), resolved_by = ? WHERE id = ?").run(u.id, id);
      if (u.role !== 'student') io.to(`user:${h.student_id}`).emit('help:answered', { id });
      pushHelp(assignmentId, sessionId);
      if (h.submission_id) pushSummary(db.prepare('SELECT * FROM submissions WHERE id = ?').get(h.submission_id) as SubmissionRow);
      sessionId = null;
      ack({ ok: true });
    });

    socket.join(`user:${(socket.data as { user: UserRow }).user.id}`);
  }

  return { register, pushHelp, pushSummary, notifyStudent: (studentId: number, event: string, payload: unknown) => io.to(`user:${studentId}`).emit(event, payload) };
}
