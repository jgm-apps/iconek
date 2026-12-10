import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import type { DB, UserRow } from '../db.js';
import { HttpError } from '../http.js';
import type { SessionRow } from '../sessions.js';
import { imageUrl, saveQuestion, toDef, type PlacementRow, type QuestionRow } from './store.js';
import {
  answerKey,
  isManual,
  questionInputSchema,
  scoreAnswer,
  studentView,
  summarize,
  UNGRADED,
  validateAnswer,
  type QuestionDef,
  type ResponseRow,
} from './types.js';

export interface RunRow {
  id: number;
  session_id: number;
  question_id: number | null;
  placement_id: number | null;
  snapshot: string;
  status: 'open' | 'closed';
  revealed: number;
  seed: number;
  page: number | null;
  started_at: string;
  ends_at: number | null;
  closed_at: string | null;
}

interface ResponseDbRow {
  id: number;
  run_id: number;
  student_id: number;
  answer: string;
  correct: number | null;
  fraction: number | null;
  score: number | null;
  marked_by_teacher: number;
  feedback: string;
  attempts: number;
  submitted_at: string;
  source: 'device' | 'card';
  card_id: number | null;
}

type Ack = (res: { ok: true; [k: string]: unknown }) => void;
type On = (event: string, handler: (payload: unknown, ack: Ack) => void) => void;

const room = (id: number) => `s:${id}`;
const teacherRoom = (id: number) => `s:${id}:teachers`;

/** Image URLs for the prompt and choices, so clients never build paths themselves. */
function withImages<T extends { image?: string | null; data: Record<string, unknown> }>(v: T) {
  const data = { ...v.data } as Record<string, unknown>;
  if (Array.isArray(data.choices)) data.choices = (data.choices as { image?: string | null }[]).map((c) => ({ ...c, imageUrl: imageUrl(c.image) }));
  return { ...v, imageUrl: imageUrl(v.image), data };
}

export function createQuestionLive(db: DB, io: Server) {
  const getRun = (id: number) => db.prepare('SELECT * FROM question_runs WHERE id = ?').get(id) as RunRow | undefined;
  const defOf = (r: RunRow) => JSON.parse(r.snapshot) as QuestionDef & { placement?: { required: boolean; autoResume: boolean; mediaId: number | null; atSeconds: number | null } };
  const responsesOf = (runId: number) =>
    db
      .prepare(
        `SELECT r.*, u.name FROM responses r JOIN users u ON u.id = r.student_id WHERE r.run_id = ? ORDER BY r.submitted_at, r.id`,
      )
      .all(runId) as (ResponseDbRow & { name: string })[];

  function teacherProgress(run: RunRow) {
    const def = defOf(run);
    const rows = responsesOf(run.id);
    const session = db.prepare('SELECT class_id FROM sessions WHERE id = ?').get(run.session_id) as { class_id: number };
    const enrolled = db
      .prepare(
        `SELECT u.id, u.name FROM class_students cs JOIN users u ON u.id = cs.student_id WHERE cs.class_id = ? AND u.active = 1 ORDER BY u.name COLLATE NOCASE`,
      )
      .all(session.class_id) as { id: number; name: string }[];
    const answered = new Set(rows.map((r) => r.student_id));
    const resp: ResponseRow[] = rows.map((r) => ({ studentId: r.student_id, answer: JSON.parse(r.answer), correct: r.correct === null ? null : !!r.correct, fraction: r.fraction }));
    return {
      runId: run.id,
      status: run.status,
      revealed: !!run.revealed,
      endsAt: run.ends_at,
      summary: summarize(def, resp),
      notAnswered: enrolled.filter((s) => !answered.has(s.id)),
      responses: rows.map((r) => ({
        id: r.id,
        studentId: r.student_id,
        name: r.name,
        answer: JSON.parse(r.answer),
        correct: r.correct === null ? null : !!r.correct,
        fraction: r.fraction,
        score: r.score,
        markedByTeacher: !!r.marked_by_teacher,
        feedback: r.feedback,
        attempts: r.attempts,
        submittedAt: r.submitted_at,
        source: r.source,
      })),
      cardAnswers: rows.filter((r) => r.source === 'card').length,
    };
  }

  function teacherRun(run: RunRow) {
    const def = defOf(run);
    return {
      questionId: run.question_id,
      placementId: run.placement_id,
      page: run.page,
      question: withImages(def),
      key: answerKey(def),
      required: !!def.placement?.required,
      autoResume: !!def.placement?.autoResume,
      mediaId: def.placement?.mediaId ?? null,
      graded: !UNGRADED.has(def.type) && !isManual(def),
      manual: isManual(def),
      ...teacherProgress(run),
      serverTime: Date.now(),
    };
  }

  function studentRun(run: RunRow, studentId: number) {
    const def = defOf(run);
    const mine = db.prepare('SELECT * FROM responses WHERE run_id = ? AND student_id = ?').get(run.id, studentId) as ResponseDbRow | undefined;
    const out: Record<string, unknown> = {
      runId: run.id,
      page: run.page,
      status: run.status,
      revealed: !!run.revealed,
      endsAt: run.ends_at,
      serverTime: Date.now(),
      required: !!def.placement?.required,
      question: withImages(studentView(def, run.seed)),
      myAnswer: mine ? JSON.parse(mine.answer) : null,
    };
    if (run.revealed) Object.assign(out, revealFor(run, def, mine));
    return out;
  }

  function revealFor(run: RunRow, def: QuestionDef, mine: ResponseDbRow | undefined) {
    const rows = def.settings.showResults === 'on_reveal' ? responsesOf(run.id) : [];
    return {
      key: answerKey(def),
      explanation: def.explanation,
      fullQuestion: withImages(def),
      myResult: mine
        ? { correct: mine.correct === null ? null : !!mine.correct, fraction: mine.fraction, score: mine.score, feedback: mine.feedback, points: def.points }
        : null,
      classSummary:
        def.settings.showResults === 'on_reveal'
          ? summarize(
              def,
              rows.map((r) => ({ studentId: r.student_id, answer: JSON.parse(r.answer), correct: r.correct === null ? null : !!r.correct, fraction: r.fraction })),
            )
          : null,
    };
  }

  /** Sends each student in the session their own view of the run (answers and results differ per student). */
  async function pushStudents(run: RunRow, event: string) {
    const sockets = await io.in(room(run.session_id)).fetchSockets();
    for (const s of sockets) {
      const data = s.data as { user?: UserRow; role?: string };
      if (data.role === 'student' && data.user) s.emit(event, studentRun(run, data.user.id));
    }
  }

  const progressTimers = new Map<number, NodeJS.Timeout>();
  function pushTeacher(runId: number, immediate = false) {
    const send = () => {
      progressTimers.delete(runId);
      const run = getRun(runId);
      if (run) io.to(teacherRoom(run.session_id)).emit('question:progress', teacherProgress(run));
    };
    if (immediate) {
      clearTimeout(progressTimers.get(runId));
      return send();
    }
    if (!progressTimers.has(runId)) progressTimers.set(runId, setTimeout(send, 250));
  }

  function close(run: RunRow) {
    if (run.status === 'closed') return run;
    db.prepare("UPDATE question_runs SET status = 'closed', closed_at = datetime('now') WHERE id = ?").run(run.id);
    const updated = getRun(run.id)!;
    io.to(room(run.session_id)).emit('question:closed', { runId: run.id });
    pushTeacher(run.id, true);
    return updated;
  }

  // Close questions whose timer has run out.
  const sweep = setInterval(() => {
    const due = db.prepare("SELECT * FROM question_runs WHERE status = 'open' AND ends_at IS NOT NULL AND ends_at <= ?").all(Date.now()) as RunRow[];
    for (const r of due) close(r);
  }, 500);
  sweep.unref();

  function activeRun(sessionId: number) {
    const s = db.prepare('SELECT active_run_id FROM sessions WHERE id = ?').get(sessionId) as { active_run_id: number | null } | undefined;
    return s?.active_run_id ? getRun(s.active_run_id) ?? null : null;
  }

  /** Per-page summary of placed questions for students: only which pages require an answer (no question content). */
  function stateFor(s: SessionRow, role: 'teacher' | 'student', userId: number) {
    const run = activeRun(s.id);
    if (role === 'teacher') {
      const placements = s.document_id
        ? (db.prepare('SELECT * FROM placements WHERE document_id = ? ORDER BY page, at_seconds, id').all(s.document_id) as PlacementRow[]).map((p) => {
            const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(p.question_id) as QuestionRow | undefined;
            const launched = db.prepare('SELECT id FROM question_runs WHERE session_id = ? AND placement_id = ? ORDER BY id DESC LIMIT 1').get(s.id, p.id) as
              | { id: number }
              | undefined;
            return {
              id: p.id,
              page: p.page,
              mediaId: p.media_id,
              atSeconds: p.at_seconds,
              autoLaunch: !!p.auto_launch,
              required: !!p.required,
              autoResume: !!p.auto_resume,
              type: q?.type,
              prompt: q?.prompt ?? '',
              lastRunId: launched?.id ?? null,
            };
          })
        : [];
      return { activeRun: run ? teacherRun(run) : null, placements };
    }
    return { activeRun: run ? studentRun(run, userId) : null, placements: [] };
  }

  function register(socket: Socket, on: On, requireTeacher: () => SessionRow) {
    const user = () => (socket.data as { user: UserRow }).user;
    const sessionId = () => (socket.data as { sessionId?: number }).sessionId;

    on('question:launch', (payload, ack) => {
      const s = requireTeacher();
      const p = z
        .object({ questionId: z.number().int().optional(), placementId: z.number().int().optional(), inline: z.unknown().optional() })
        .parse(payload);
      let def: QuestionDef;
      let questionId: number | null = null;
      let placementId: number | null = null;
      let page: number | null = s.current_page;
      let placementInfo: { required: boolean; autoResume: boolean; mediaId: number | null; atSeconds: number | null } | undefined;
      if (p.placementId) {
        const pl = db.prepare('SELECT * FROM placements WHERE id = ? AND document_id = ?').get(p.placementId, s.document_id ?? -1) as PlacementRow | undefined;
        if (!pl) throw new HttpError(404, 'That question is not part of this presentation.');
        const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(pl.question_id) as QuestionRow;
        def = toDef(q);
        questionId = q.id;
        placementId = pl.id;
        page = pl.page;
        placementInfo = { required: !!pl.required, autoResume: !!pl.auto_resume, mediaId: pl.media_id, atSeconds: pl.at_seconds };
      } else if (p.questionId) {
        const q = db.prepare('SELECT * FROM questions WHERE id = ? AND owner_id = ?').get(p.questionId, user().id) as QuestionRow | undefined;
        if (!q) throw new HttpError(404, 'Question not found.');
        def = toDef(q);
        questionId = q.id;
      } else if (p.inline) {
        // A quick question written during the lesson. It is kept (outside the bank) so results make sense later.
        const r = questionInputSchema.safeParse(p.inline);
        if (!r.success) throw new HttpError(400, r.error.issues[0]?.message ?? 'Check the question.');
        questionId = saveQuestion(db, user().id, { ...r.data, inBank: false });
        def = { ...r.data, image: r.data.image ?? null };
      } else throw new HttpError(400, 'Choose a question.');

      // Only one question is on screen at a time.
      const current = activeRun(s.id);
      if (current && current.status === 'open') close(current);

      const snapshot = JSON.stringify({ ...def, placement: placementInfo });
      const endsAt = def.timeLimit > 0 ? Date.now() + def.timeLimit * 1000 : null;
      const info = db
        .prepare('INSERT INTO question_runs (session_id, question_id, placement_id, snapshot, seed, page, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(s.id, questionId, placementId, snapshot, crypto.randomInt(1, 2 ** 31 - 1), page, endsAt);
      const runId = Number(info.lastInsertRowid);
      db.prepare('UPDATE sessions SET active_run_id = ? WHERE id = ?').run(runId, s.id);
      const run = getRun(runId)!;
      void pushStudents(run, 'question:open');
      const tr = teacherRun(run);
      socket.to(teacherRoom(s.id)).emit('question:teacher', tr);
      ack({ ok: true, run: tr });
    });

    on('question:answer', (payload, ack) => {
      const sid = sessionId();
      const p = z.object({ runId: z.number().int(), answer: z.unknown() }).parse(payload);
      if (!sid || (socket.data as { role?: string }).role !== 'student') throw new HttpError(403, 'Only students answer questions.');
      const run = getRun(p.runId);
      if (!run || run.session_id !== sid) throw new HttpError(404, 'That question is no longer available.');
      if (run.status !== 'open' || (run.ends_at && run.ends_at <= Date.now())) throw new HttpError(409, 'This question is closed. Your teacher is no longer accepting answers.');
      const def = defOf(run);
      const existing = db.prepare('SELECT * FROM responses WHERE run_id = ? AND student_id = ?').get(run.id, user().id) as ResponseDbRow | undefined;
      if (existing && !def.settings.allowRevise) throw new HttpError(409, 'You have already answered this question.');
      const v = validateAnswer(def, p.answer);
      if ('error' in v) throw new HttpError(400, v.error);
      // A photo answer must be a picture this student uploaded in this lesson.
      if (def.type === 'photo' && !db.prepare('SELECT 1 FROM work_files WHERE stored_name = ? AND owner_id = ? AND session_id = ?').get(v.answer.file, user().id, sid))
        throw new HttpError(400, 'Add a photo first.');
      const scored = scoreAnswer(def, v.answer);
      const correct = scored ? (scored.correct ? 1 : 0) : null;
      if (existing) {
        db.prepare(
          `UPDATE responses SET answer = ?, correct = ?, fraction = ?, score = ?, marked_by_teacher = 0, attempts = attempts + 1, submitted_at = datetime('now') WHERE id = ?`,
        ).run(JSON.stringify(v.answer), correct, scored?.fraction ?? null, scored?.score ?? null, existing.id);
      } else {
        db.prepare('INSERT INTO responses (run_id, student_id, answer, correct, fraction, score) VALUES (?, ?, ?, ?, ?, ?)').run(
          run.id,
          user().id,
          JSON.stringify(v.answer),
          correct,
          scored?.fraction ?? null,
          scored?.score ?? null,
        );
      }
      pushTeacher(run.id);
      // Correctness is not shown until the teacher reveals the answer.
      ack({ ok: true, myAnswer: v.answer, canRevise: def.settings.allowRevise });
    });

    /** The class's response cards, so the scanner can label cards as soon as it sees them. */
    on('cards:roster', (_payload, ack) => {
      const s = requireTeacher();
      const cards = db
        .prepare(
          `SELECT c.code, c.number, u.name AS studentName FROM response_cards c LEFT JOIN users u ON u.id = c.student_id
           WHERE c.class_id = ? AND c.status = 'active' ORDER BY c.number`,
        )
        .all(s.class_id);
      ack({ ok: true, cards });
    });

    /**
     * Answers read from QR response cards by the teacher's camera. Each scan is a card code and the
     * letter at the top of the card. The latest reading of a card wins while the question is open.
     */
    on('cards:scan', (payload, ack) => {
      const s = requireTeacher();
      const p = z
        .object({ runId: z.number().int(), scans: z.array(z.object({ code: z.string().regex(/^[0-9A-Z]{6}$/), letter: z.enum(['A', 'B', 'C', 'D']) })).max(200) })
        .parse(payload);
      const run = getRun(p.runId);
      if (!run || run.session_id !== s.id) throw new HttpError(404, 'That question is no longer on screen.');
      if (run.status !== 'open' || (run.ends_at && run.ends_at <= Date.now())) throw new HttpError(409, 'This question is closed. Reopen it to scan more answers.');
      const def = defOf(run);
      const d = def.data as { choices?: { id: string }[]; multiple?: boolean };
      const usable = def.type === 'tf' || ((def.type === 'mc' || (def.type === 'poll' && !d.multiple)) && (d.choices?.length ?? 0) <= 4);
      if (!usable) throw new HttpError(400, 'Response cards work with multiple choice (up to 4 choices), true/false and single-choice polls.');
      const results = p.scans.map((scan) => {
        const card = db
          .prepare(
            `SELECT c.id, c.number, c.student_id, u.name FROM response_cards c LEFT JOIN users u ON u.id = c.student_id
             WHERE c.code = ? AND c.class_id = ? AND c.status = 'active'`,
          )
          .get(scan.code, s.class_id) as { id: number; number: number; student_id: number | null; name: string | null } | undefined;
        if (!card) return { ...scan, status: 'unknown' as const };
        const base = { ...scan, number: card.number, student: card.name };
        if (!card.student_id) return { ...base, status: 'unassigned' as const };
        const i = 'ABCD'.indexOf(scan.letter);
        let answer: Record<string, unknown>;
        if (def.type === 'tf') {
          if (i > 1) return { ...base, status: 'invalid' as const };
          answer = { value: i === 0 };
        } else {
          const choice = d.choices![i];
          if (!choice) return { ...base, status: 'invalid' as const };
          answer = def.type === 'mc' ? { choice: choice.id } : { choices: [choice.id] };
        }
        const scored = scoreAnswer(def, answer);
        const existing = db.prepare('SELECT * FROM responses WHERE run_id = ? AND student_id = ?').get(run.id, card.student_id) as ResponseDbRow | undefined;
        const json = JSON.stringify(answer);
        if (existing && existing.answer === json) return { ...base, status: 'same' as const };
        if (existing)
          db.prepare(
            `UPDATE responses SET answer = ?, correct = ?, fraction = ?, score = ?, source = 'card', card_id = ?, marked_by_teacher = 0,
             attempts = attempts + 1, submitted_at = datetime('now') WHERE id = ?`,
          ).run(json, scored ? (scored.correct ? 1 : 0) : null, scored?.fraction ?? null, scored?.score ?? null, card.id, existing.id);
        else
          db.prepare('INSERT INTO responses (run_id, student_id, answer, correct, fraction, score, source, card_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
            run.id,
            card.student_id,
            json,
            scored ? (scored.correct ? 1 : 0) : null,
            scored?.fraction ?? null,
            scored?.score ?? null,
            'card',
            card.id,
          );
        return { ...base, status: existing ? ('changed' as const) : ('new' as const) };
      });
      if (results.some((r) => r.status === 'new' || r.status === 'changed')) pushTeacher(run.id);
      const progress = teacherProgress(run);
      ack({ ok: true, results, answered: progress.summary.answered, notAnswered: progress.notAnswered });
    });

    const teacherRunAction = (name: string, fn: (run: RunRow, s: SessionRow, payload: unknown) => RunRow | void) =>
      on(name, (payload, ack) => {
        const s = requireTeacher();
        const { runId } = z.object({ runId: z.number().int() }).passthrough().parse(payload);
        const run = getRun(runId);
        if (!run || run.session_id !== s.id) throw new HttpError(404, 'Question not found.');
        const updated = fn(run, s, payload) ?? getRun(run.id)!;
        ack({ ok: true, run: teacherRun(updated) });
      });

    teacherRunAction('question:close', (run) => close(run));

    teacherRunAction('question:reopen', (run) => {
      db.prepare("UPDATE question_runs SET status = 'open', closed_at = NULL, ends_at = NULL, revealed = 0 WHERE id = ?").run(run.id);
      db.prepare('UPDATE sessions SET active_run_id = ? WHERE id = ?').run(run.id, run.session_id);
      const updated = getRun(run.id)!;
      void pushStudents(updated, 'question:open');
      pushTeacher(run.id, true);
      return updated;
    });

    teacherRunAction('question:reveal', (run) => {
      const closed = close(run);
      db.prepare('UPDATE question_runs SET revealed = 1 WHERE id = ?').run(run.id);
      const updated = { ...closed, revealed: 1 };
      void pushStudents(updated, 'question:reveal');
      pushTeacher(run.id, true);
      return updated;
    });

    teacherRunAction('question:dismiss', (run, s) => {
      db.prepare('UPDATE sessions SET active_run_id = NULL WHERE id = ? AND active_run_id = ?').run(s.id, run.id);
      const closed = close(run);
      io.to(room(s.id)).emit('question:dismiss', { runId: run.id });
      return closed;
    });

    teacherRunAction('question:mark', (run, _s, payload) => {
      const p = z
        .object({ responseId: z.number().int(), correct: z.boolean().nullable(), score: z.number().min(0).max(100).optional(), feedback: z.string().max(1000).optional() })
        .parse(payload);
      const def = defOf(run);
      const r = db.prepare('SELECT * FROM responses WHERE id = ? AND run_id = ?').get(p.responseId, run.id) as ResponseDbRow | undefined;
      if (!r) throw new HttpError(404, 'Answer not found.');
      const score = p.score ?? (p.correct === null ? null : p.correct ? def.points : 0);
      const fraction = p.correct === null ? null : def.points ? (score ?? 0) / def.points : p.correct ? 1 : 0;
      db.prepare('UPDATE responses SET correct = ?, score = ?, fraction = ?, feedback = ?, marked_by_teacher = 1 WHERE id = ?').run(
        p.correct === null ? null : p.correct ? 1 : 0,
        score,
        fraction,
        p.feedback ?? r.feedback,
        r.id,
      );
      pushTeacher(run.id, true);
      if (run.revealed) void pushStudents(run, 'question:reveal');
    });
  }

  return { register, stateFor, activeRun, stop: () => clearInterval(sweep) };
}

/** All questions asked in a session with every student's answers, for the teacher's results view. */
export function sessionResults(db: DB, sessionId: number) {
  const runs = db.prepare('SELECT * FROM question_runs WHERE session_id = ? ORDER BY id').all(sessionId) as RunRow[];
  return runs.map((run) => {
    const def = JSON.parse(run.snapshot) as QuestionDef;
    const rows = db
      .prepare('SELECT r.*, u.name FROM responses r JOIN users u ON u.id = r.student_id WHERE r.run_id = ? ORDER BY u.name COLLATE NOCASE')
      .all(run.id) as (ResponseDbRow & { name: string })[];
    return {
      runId: run.id,
      page: run.page,
      startedAt: run.started_at,
      question: withImages(def),
      key: answerKey(def),
      summary: summarize(
        def,
        rows.map((r) => ({ studentId: r.student_id, answer: JSON.parse(r.answer), correct: r.correct === null ? null : !!r.correct, fraction: r.fraction })),
      ),
      responses: rows.map((r) => ({
        id: r.id,
        name: r.name,
        answer: JSON.parse(r.answer),
        correct: r.correct === null ? null : !!r.correct,
        score: r.score,
        markedByTeacher: !!r.marked_by_teacher,
        feedback: r.feedback,
      })),
    };
  });
}
