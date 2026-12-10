import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { logActivity, transaction, type DB } from '../db.js';
import { HttpError, parse } from '../http.js';
import { questionJson, toDef, type QuestionRow } from '../questions/store.js';
import { uniquePin } from '../sessions.js';
import { GAME_TYPES, gameItems, gameResults, settingsSchema, type GameItem, type GameRow, type PlayerRow } from '../games/engine.js';
import { loadClassFor } from './classes.js';

interface QuizRow {
  id: number;
  owner_id: number;
  title: string;
  description: string;
  created_at: string;
  updated_at: string;
}
interface ItemRow {
  id: number;
  quiz_id: number;
  question_id: number;
  position: number;
  time_limit: number;
  points_mode: 'standard' | 'double' | 'none';
}

const TIME_LIMITS = [5, 10, 20, 30, 45, 60, 90, 120, 180, 240];

export interface GameEvents {
  changed(id: number): void;
}

function quizJson(db: DB, q: QuizRow, withItems: boolean) {
  const items = db.prepare('SELECT * FROM quiz_items WHERE quiz_id = ? ORDER BY position, id').all(q.id) as ItemRow[];
  const games = db.prepare('SELECT COUNT(*) n FROM games WHERE quiz_id = ?').get(q.id) as { n: number };
  return {
    id: q.id,
    title: q.title,
    description: q.description,
    createdAt: q.created_at,
    updatedAt: q.updated_at,
    questionCount: items.length,
    gamesPlayed: games.n,
    items: withItems
      ? items.map((it) => ({
          id: it.id,
          timeLimit: it.time_limit,
          pointsMode: it.points_mode,
          question: questionJson(db, db.prepare('SELECT * FROM questions WHERE id = ?').get(it.question_id) as QuestionRow),
        }))
      : undefined,
  };
}

function gameSummary(db: DB, g: GameRow) {
  const count = (db.prepare('SELECT COUNT(*) n FROM game_players WHERE game_id = ?').get(g.id) as { n: number }).n;
  const cls = db.prepare('SELECT name FROM classes WHERE id = ?').get(g.class_id) as { name: string } | undefined;
  return {
    id: g.id,
    quizId: g.quiz_id,
    title: g.title,
    mode: g.mode,
    status: g.status,
    pin: g.pin,
    classId: g.class_id,
    className: cls?.name ?? '',
    players: count,
    questions: gameItems(g).length,
    deadline: g.deadline,
    createdAt: g.created_at,
    endedAt: g.ended_at,
  };
}

/** Teacher: /api/quizzes */
export function quizRoutes(db: DB, events: GameEvents) {
  const r = Router();
  r.use(requireAuth('teacher', 'admin'));

  const own = (req: AuthedRequest) => {
    const q = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(Number(req.params.id)) as QuizRow | undefined;
    if (!q || (q.owner_id !== req.user!.id && req.user!.role !== 'admin')) throw new HttpError(404, 'Quiz not found.');
    return q;
  };

  r.get('/', (req: AuthedRequest, res) => {
    const rows = db.prepare('SELECT * FROM quizzes WHERE owner_id = ? ORDER BY updated_at DESC, id DESC').all(req.user!.id) as QuizRow[];
    res.json({ quizzes: rows.map((q) => quizJson(db, q, false)) });
  });

  const itemSchema = z.object({
    questionId: z.number().int(),
    timeLimit: z.number().int().refine((n) => TIME_LIMITS.includes(n), 'Choose a time limit from the list.'),
    pointsMode: z.enum(['standard', 'double', 'none']).default('standard'),
  });
  const body = z.object({
    title: z.string().trim().min(1, 'Give the quiz a title.').max(160),
    description: z.string().trim().max(1000).default(''),
    items: z.array(itemSchema).max(100, 'A quiz can have up to 100 questions.').default([]),
  });

  const saveItems = (quizId: number, ownerId: number, items: z.infer<typeof itemSchema>[]) => {
    for (const it of items) {
      const q = db.prepare('SELECT owner_id, type FROM questions WHERE id = ?').get(it.questionId) as { owner_id: number; type: string } | undefined;
      if (!q || q.owner_id !== ownerId) throw new HttpError(404, 'One of the questions was not found in your bank.');
      if (!GAME_TYPES.has(q.type as never)) throw new HttpError(400, 'Quizzes use multiple choice, multiple select, true/false, short answer, numerical, fill in the blanks, ordering and poll questions.');
    }
    db.prepare('DELETE FROM quiz_items WHERE quiz_id = ?').run(quizId);
    items.forEach((it, i) =>
      db.prepare('INSERT INTO quiz_items (quiz_id, question_id, position, time_limit, points_mode) VALUES (?, ?, ?, ?, ?)').run(quizId, it.questionId, i, it.timeLimit, it.pointsMode),
    );
  };

  r.post('/', (req: AuthedRequest, res) => {
    const b = parse(body, req.body);
    const id = transaction(db, () => {
      const id = Number(db.prepare('INSERT INTO quizzes (owner_id, title, description) VALUES (?, ?, ?)').run(req.user!.id, b.title, b.description).lastInsertRowid);
      saveItems(id, req.user!.id, b.items);
      return id;
    });
    logActivity(db, req.user!.id, 'quiz_create', b.title);
    res.status(201).json({ quiz: quizJson(db, db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as QuizRow, true) });
  });

  r.get('/:id', (req: AuthedRequest, res) => {
    const q = own(req);
    res.json({ quiz: quizJson(db, q, true) });
  });

  r.put('/:id', (req: AuthedRequest, res) => {
    const q = own(req);
    const b = parse(body, req.body);
    transaction(db, () => {
      db.prepare("UPDATE quizzes SET title = ?, description = ?, updated_at = datetime('now') WHERE id = ?").run(b.title, b.description, q.id);
      saveItems(q.id, q.owner_id, b.items);
    });
    res.json({ quiz: quizJson(db, db.prepare('SELECT * FROM quizzes WHERE id = ?').get(q.id) as QuizRow, true) });
  });

  r.post('/:id/duplicate', (req: AuthedRequest, res) => {
    const q = own(req);
    const id = transaction(db, () => {
      const id = Number(db.prepare('INSERT INTO quizzes (owner_id, title, description) VALUES (?, ?, ?)').run(req.user!.id, `${q.title} (copy)`.slice(0, 160), q.description).lastInsertRowid);
      db.prepare('INSERT INTO quiz_items (quiz_id, question_id, position, time_limit, points_mode) SELECT ?, question_id, position, time_limit, points_mode FROM quiz_items WHERE quiz_id = ?').run(id, q.id);
      return id;
    });
    res.status(201).json({ quiz: quizJson(db, db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as QuizRow, false) });
  });

  r.delete('/:id', (req: AuthedRequest, res) => {
    const q = own(req);
    // Past games keep their own copy of the questions, so results stay available.
    db.prepare('DELETE FROM quizzes WHERE id = ?').run(q.id);
    res.json({ ok: true });
  });

  /** Start a game from a quiz: a live game the teacher runs, or a self-paced challenge with a deadline. */
  r.post('/:id/games', (req: AuthedRequest, res) => {
    const q = own(req);
    const b = parse(
      z.object({
        classId: z.number().int(),
        mode: z.enum(['live', 'self']),
        settings: settingsSchema.default({} as never),
        deadline: z.string().datetime({ offset: true }).nullable().default(null),
      }),
      req.body,
    );
    const cls = loadClassFor(db, req.user!, b.classId, { manage: true });
    if (cls.archived) throw new HttpError(400, 'This class is archived.');
    if (b.mode === 'self') {
      if (!b.deadline) throw new HttpError(400, 'Set a deadline for the challenge.');
      if (Date.parse(b.deadline) <= Date.now()) throw new HttpError(400, 'The deadline must be in the future.');
    }
    const rows = db.prepare('SELECT * FROM quiz_items WHERE quiz_id = ? ORDER BY position, id').all(q.id) as ItemRow[];
    if (!rows.length) throw new HttpError(400, 'Add at least one question to the quiz first.');
    if (b.mode === 'live') {
      const existing = db.prepare("SELECT id FROM games WHERE class_id = ? AND mode = 'live' AND status <> 'finished'").get(cls.id) as { id: number } | undefined;
      if (existing) return void res.status(409).json({ error: `${cls.name} already has a live quiz. Open it, or end it first.`, gameId: existing.id });
    }
    // The game keeps its own copy of the questions, so editing the quiz later does not change it or its results.
    let items: GameItem[] = rows.map((it) => ({
      questionId: it.question_id,
      def: toDef(db.prepare('SELECT * FROM questions WHERE id = ?').get(it.question_id) as QuestionRow),
      timeLimit: it.time_limit,
      pointsMode: it.points_mode,
    }));
    if (b.mode === 'self' && b.settings.shuffleQuestions) items = items.sort(() => Math.random() - 0.5);
    const id = Number(
      db
        .prepare('INSERT INTO games (quiz_id, class_id, teacher_id, title, pin, mode, status, phase, settings, items, deadline) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(q.id, cls.id, req.user!.id, q.title, uniquePin(db), b.mode, b.mode === 'self' ? 'running' : 'lobby', b.mode === 'self' ? 'self' : 'lobby', JSON.stringify(b.settings), JSON.stringify(items), b.deadline)
        .lastInsertRowid,
    );
    if (b.mode === 'self') db.prepare("UPDATE games SET started_at = datetime('now') WHERE id = ?").run(id);
    logActivity(db, req.user!.id, b.mode === 'live' ? 'game_create' : 'challenge_create', `${q.title} → ${cls.name}`);
    res.status(201).json({ game: gameSummary(db, db.prepare('SELECT * FROM games WHERE id = ?').get(id) as GameRow) });
  });

  return r;
}

/** /api/games: lists, results, and what students can join. */
export function gameRoutes(db: DB, events: GameEvents) {
  const r = Router();
  r.use(requireAuth());

  const ownGame = (req: AuthedRequest) => {
    const g = db.prepare('SELECT * FROM games WHERE id = ?').get(Number(req.params.id)) as GameRow | undefined;
    if (!g || !(req.user!.role === 'admin' || g.teacher_id === req.user!.id)) throw new HttpError(404, 'Game not found.');
    return g;
  };

  r.get('/', (req: AuthedRequest, res) => {
    const u = req.user!;
    if (u.role === 'student') {
      // Live quizzes and open challenges for the student's classes, and challenges they finished.
      const rows = db
        .prepare(
          `SELECT g.* FROM games g JOIN class_students cs ON cs.class_id = g.class_id JOIN classes c ON c.id = g.class_id
           WHERE cs.student_id = ? AND c.archived = 0 AND (g.status <> 'finished' OR (g.mode = 'self' AND g.ended_at > datetime('now', '-14 days')))
           ORDER BY g.id DESC LIMIT 50`,
        )
        .all(u.id) as GameRow[];
      return res.json({
        games: rows.map((g) => {
            const p = db.prepare('SELECT * FROM game_players WHERE game_id = ? AND student_id = ?').get(g.id, u.id) as PlayerRow | undefined;
            const expired = g.mode === 'self' && !!g.deadline && Date.parse(g.deadline) <= Date.now();
            return {
              ...gameSummary(db, g),
              pin: undefined,
              status: expired ? 'finished' : g.status,
              me: p ? { score: p.score, progress: p.progress, finished: !!p.finished_at } : null,
            };
          }),
      });
    }
    const quizId = Number(req.query.quizId) || null;
    const rows = db
      .prepare(`SELECT * FROM games WHERE (teacher_id = ? OR ? = 'admin') AND (? IS NULL OR quiz_id = ?) ORDER BY id DESC LIMIT 200`)
      .all(u.id, u.role, quizId, quizId) as GameRow[];
    res.json({ games: rows.map((g) => gameSummary(db, g)) });
  });

  r.post('/join', requireAuth('student'), (req: AuthedRequest, res) => {
    const { pin } = parse(z.object({ pin: z.string().trim().regex(/^\d{6}$/, 'The PIN has 6 digits.') }), req.body);
    const g = db.prepare("SELECT * FROM games WHERE pin = ? AND status <> 'finished'").get(pin) as GameRow | undefined;
    if (!g) throw new HttpError(404, 'No quiz uses that PIN.');
    if (!db.prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?').get(g.class_id, req.user!.id)) throw new HttpError(403, 'This quiz is for another class.');
    res.json({ gameId: g.id });
  });

  r.get('/:id/results', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    res.json(gameResults(db, ownGame(req)));
  });

  /** Spreadsheet of the results (opens in Excel, Numbers or Google Sheets). */
  r.get('/:id/results.csv', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const g = ownGame(req);
    const out = gameResults(db, g);
    const cell = (v: unknown) => {
      const t = v === null || v === undefined ? '' : String(v);
      // Keep spreadsheets from treating names as formulas.
      const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const header = ['Rank', 'Student', 'Nickname', 'Team', 'Score', 'Correct', 'Answered', 'Best streak', 'Average seconds', ...out.questions.map((q) => `Q${q.index + 1} points`)];
    const lines = out.players.map((p) => [
      p.rank,
      p.name,
      p.nickname,
      p.team !== null ? out.teams.find((t) => t.team === p.team)?.name ?? '' : '',
      p.score,
      `${p.correct}/${p.graded}`,
      p.answered,
      p.bestStreak,
      p.averageSeconds,
      ...p.answers.map((a) => (a ? a.points : '')),
    ]);
    const csv = '﻿' + [header, ...lines].map((l) => l.map(cell).join(',')).join('\r\n');
    const name = g.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'quiz';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(name)}-results.csv"; filename*=UTF-8''${encodeURIComponent(name)}-results.csv`);
    res.send(csv);
  });

  r.patch('/:id', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const g = ownGame(req);
    const b = parse(z.object({ deadline: z.string().datetime({ offset: true }).optional(), status: z.enum(['finished']).optional() }), req.body);
    if (b.deadline) {
      if (g.mode !== 'self') throw new HttpError(400, 'Only challenges have a deadline.');
      if (Date.parse(b.deadline) <= Date.now()) throw new HttpError(400, 'The deadline must be in the future.');
      // A new deadline reopens a challenge that had ended.
      db.prepare("UPDATE games SET deadline = ?, status = 'running', phase = 'self', ended_at = NULL WHERE id = ?").run(b.deadline, g.id);
    }
    if (b.status === 'finished') db.prepare("UPDATE games SET status = 'finished', phase = 'podium', ended_at = COALESCE(ended_at, datetime('now')) WHERE id = ?").run(g.id);
    events.changed(g.id);
    res.json({ game: gameSummary(db, db.prepare('SELECT * FROM games WHERE id = ?').get(g.id) as GameRow) });
  });

  r.delete('/:id', requireAuth('teacher', 'admin'), (req: AuthedRequest, res) => {
    const g = ownGame(req);
    db.prepare('DELETE FROM games WHERE id = ?').run(g.id);
    res.json({ ok: true });
  });

  return r;
}

