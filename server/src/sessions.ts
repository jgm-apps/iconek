import { randomCode, type DB, type UserRow } from './db.js';
import { HttpError } from './http.js';
import type { DocumentRow } from './routes/documents.js';
import { documentJson, documentMedia, documentNotes } from './routes/documents.js';

export interface SessionRow {
  id: number;
  class_id: number;
  teacher_id: number;
  document_id: number | null;
  title: string;
  pin: string;
  status: 'active' | 'ended';
  view_mode: 'follow' | 'independent';
  display_mode: 'document' | 'presentation';
  active_run_id: number | null;
  active_assignment_id: number | null;
  current_page: number;
  zoom: number;
  page_count: number;
  started_at: string;
  ended_at: string | null;
}

export interface Stroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  /** Points normalised to 0..1 of the page width/height. */
  points: [number, number][];
}

export function uniquePin(db: DB) {
  for (;;) {
    const pin = randomCode(6, '0123456789');
    if (pin.startsWith('0')) continue;
    // Live lessons and quiz games share the same PIN space, so a PIN always leads to one place.
    if (!db.prepare("SELECT 1 FROM sessions WHERE pin = ? AND status = 'active'").get(pin) && !db.prepare("SELECT 1 FROM games WHERE pin = ? AND status <> 'finished'").get(pin))
      return pin;
  }
}

export function getSession(db: DB, id: number) {
  return db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
}

export type SessionAccess = 'teacher' | 'student';

/** Returns how the user may take part in the session, or throws. */
export function sessionAccess(db: DB, user: UserRow, s: SessionRow): SessionAccess {
  if (user.role === 'admin') return 'teacher';
  if (user.role === 'teacher') {
    if (s.teacher_id === user.id) return 'teacher';
    throw new HttpError(403, 'This session belongs to another teacher.');
  }
  const enrolled = db
    .prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?')
    .get(s.class_id, user.id);
  if (!enrolled) throw new HttpError(403, 'You are not in the class for this session. Ask your teacher to add you.');
  return 'student';
}

export function strokesFor(db: DB, sessionId: number): Record<number, Stroke[]> {
  const rows = db
    .prepare('SELECT page, data FROM strokes WHERE session_id = ? ORDER BY page, seq')
    .all(sessionId) as { page: number; data: string }[];
  const out: Record<number, Stroke[]> = {};
  for (const r of rows) (out[r.page] ??= []).push(JSON.parse(r.data));
  return out;
}

/** Full shared state of a session. Speaker notes are included only for the teacher. */
/** The activity students are working on during the lesson, if the teacher has opened one. */
export function activeWorkspace(db: DB, s: SessionRow) {
  if (!s.active_assignment_id) return null;
  const a = db.prepare("SELECT id, title, page_count FROM assignments WHERE id = ? AND status = 'open'").get(s.active_assignment_id) as
    | { id: number; title: string; page_count: number }
    | undefined;
  return a ? { assignmentId: a.id, title: a.title, pageCount: a.page_count } : null;
}

export function sessionState(db: DB, s: SessionRow, opts: { teacher: boolean } = { teacher: true }) {
  const cls = db.prepare('SELECT id, name FROM classes WHERE id = ?').get(s.class_id) as { id: number; name: string };
  const teacher = db.prepare('SELECT name FROM users WHERE id = ?').get(s.teacher_id) as { name: string } | undefined;
  const doc = s.document_id
    ? (db.prepare('SELECT * FROM documents WHERE id = ?').get(s.document_id) as DocumentRow | undefined)
    : undefined;
  return {
    id: s.id,
    title: s.title,
    status: s.status,
    viewMode: s.view_mode,
    displayMode: s.display_mode,
    currentPage: s.current_page,
    zoom: s.zoom,
    pageCount: s.page_count,
    startedAt: s.started_at,
    endedAt: s.ended_at,
    class: cls,
    teacherName: teacher?.name ?? '',
    document: doc ? documentJson(doc) : null,
    media: doc ? documentMedia(db, doc.id) : [],
    notes: doc && opts.teacher ? documentNotes(doc) : [],
    pin: opts.teacher ? s.pin : undefined,
    strokes: strokesFor(db, s.id),
    workspace: activeWorkspace(db, s),
  };
}

export type SessionState = ReturnType<typeof sessionState>;
