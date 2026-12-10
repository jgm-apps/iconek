/**
 * Quiz games: the rules. Points, streaks, nicknames, teams, rankings and the views each screen receives.
 * Everything is rule-based and visible to the teacher. There is no AI anywhere.
 */
import { z } from 'zod';
import type { DB } from '../db.js';
import { imageUrl } from '../questions/store.js';
import { answerKey, scoreAnswer, studentView, summarize, UNGRADED, type Answer, type QuestionDef, type QuestionType } from '../questions/types.js';

/** Question types that work as quick game rounds. */
export const GAME_TYPES: ReadonlySet<QuestionType> = new Set(['mc', 'ms', 'tf', 'short', 'numeric', 'fill', 'ordering', 'poll']);

export const settingsSchema = z.object({
  /** 0 = everyone for themselves; 2–6 = that many teams. */
  teams: z.number().int().min(0).max(6).refine((n) => n !== 1, 'Choose at least 2 teams.').default(0),
  /** Show real names, or friendly generated nicknames, on the big screen. */
  names: z.enum(['real', 'nicknames']).default('real'),
  /** Extra points for answering several in a row correctly. */
  streakBonus: z.boolean().default(true),
  /** Show the question and answers on students' devices (on), or only on the big screen (off). */
  questionOnDevices: z.boolean().default(true),
  /** Reveal the answer as soon as everyone connected has answered. */
  autoReveal: z.boolean().default(true),
  /** Shuffle the question order when the game starts. */
  shuffleQuestions: z.boolean().default(false),
  /** Music and sound effects on the host screen. */
  music: z.boolean().default(true),
});
export type GameSettings = z.infer<typeof settingsSchema>;

export interface GameItem {
  questionId: number;
  def: QuestionDef;
  timeLimit: number;
  pointsMode: 'standard' | 'double' | 'none';
}

export interface GameRow {
  id: number;
  quiz_id: number | null;
  class_id: number;
  teacher_id: number;
  title: string;
  pin: string;
  mode: 'live' | 'self';
  status: 'lobby' | 'running' | 'finished';
  phase: 'lobby' | 'question' | 'reveal' | 'leaderboard' | 'podium' | 'self';
  settings: string;
  items: string;
  current_index: number;
  question_started_at: number | null;
  question_ends_at: number | null;
  deadline: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
}

export interface PlayerRow {
  id: number;
  game_id: number;
  student_id: number;
  nickname: string;
  team: number | null;
  score: number;
  streak: number;
  best_streak: number;
  correct: number;
  progress: number;
  item_started_at: number | null;
  finished_at: string | null;
  joined_at: string;
  name?: string;
}

export interface AnswerRow {
  id: number;
  game_id: number;
  player_id: number;
  item_index: number;
  answer: string | null;
  correct: number | null;
  fraction: number | null;
  points: number;
  streak_bonus: number;
  ms: number;
}

/** Seconds students see the question before they can answer. */
export const GET_READY_MS = Number(process.env.GAME_READY_MS ?? 3000);
/** Allowance for network delay at the end of a timer. */
export const GRACE_MS = 1500;

export const TEAMS = [
  { name: 'Teal Tigers', color: '#2dd4bf' },
  { name: 'Coral Comets', color: '#fb7185' },
  { name: 'Lime Lynxes', color: '#a3e635' },
  { name: 'Sky Sharks', color: '#7dd3fc' },
  { name: 'Orchid Owls', color: '#f0abfc' },
  { name: 'Amber Arrows', color: '#fcd34d' },
];

const ADJ = ['Brave', 'Clever', 'Swift', 'Happy', 'Bright', 'Calm', 'Lucky', 'Mighty', 'Quiet', 'Bold', 'Jolly', 'Sunny', 'Witty', 'Eager', 'Gentle', 'Keen', 'Noble', 'Cosmic', 'Quick', 'Wise'];
const ANIMALS = ['Panda', 'Otter', 'Falcon', 'Koala', 'Tiger', 'Dolphin', 'Fox', 'Owl', 'Penguin', 'Lynx', 'Gecko', 'Whale', 'Rabbit', 'Badger', 'Heron', 'Moose', 'Turtle', 'Zebra', 'Yak', 'Bison'];

/** A friendly nickname not yet used in this game. Students cannot type their own, so nothing unkind appears on the board. */
export function pickNickname(taken: Set<string>) {
  for (let i = 0; i < 200; i++) {
    const n = `${ADJ[Math.floor(Math.random() * ADJ.length)]} ${ANIMALS[Math.floor(Math.random() * ANIMALS.length)]}`;
    if (!taken.has(n)) return n;
  }
  return `Player ${taken.size + 1}`;
}

/**
 * Points for one answer: up to 1000 (2000 for double points), scaled by how much of the answer is right
 * (partial credit) and by speed: answering at once keeps all the points, answering as time runs out keeps half.
 */
export function roundPoints(item: GameItem, fraction: number | null, ms: number) {
  const base = item.pointsMode === 'none' ? 0 : item.pointsMode === 'double' ? 2000 : 1000;
  if (!base || !fraction || fraction <= 0) return 0;
  const limit = item.timeLimit * 1000;
  const speed = 1 - Math.min(1, Math.max(0, ms) / limit) / 2;
  return Math.round(base * fraction * speed);
}

/** Streak bonus: +100 for 2 right in a row, +200 for 3 … up to +500. */
export function streakBonus(streak: number) {
  return streak >= 2 ? Math.min(streak - 1, 5) * 100 : 0;
}

/** Scores one answer and works out the player's new streak. `answer` is null when time ran out. */
export function scoreRound(item: GameItem, answer: Answer | null, ms: number, prevStreak: number, settings: GameSettings) {
  const gradable = !UNGRADED.has(item.def.type);
  const counts = gradable && item.pointsMode !== 'none';
  const scored = answer ? scoreAnswer(item.def, answer) : null;
  const fraction = scored ? scored.fraction : gradable ? 0 : null;
  const correct = scored ? scored.correct : gradable ? false : null;
  const streak = counts ? (correct ? prevStreak + 1 : 0) : prevStreak;
  const points = counts ? roundPoints(item, fraction, ms) : 0;
  const bonus = counts && correct && settings.streakBonus ? streakBonus(streak) : 0;
  return { correct, fraction, points, bonus, streak };
}

export const gameItems = (g: GameRow) => JSON.parse(g.items) as GameItem[];
export const gameSettings = (g: GameRow) => settingsSchema.parse(JSON.parse(g.settings));

function withImages<T extends { image?: string | null; data: Record<string, unknown> }>(v: T) {
  const data = { ...v.data } as Record<string, unknown>;
  if (Array.isArray(data.choices)) data.choices = (data.choices as { image?: string | null }[]).map((c) => ({ ...c, imageUrl: imageUrl(c.image) }));
  return { ...v, imageUrl: imageUrl(v.image), data };
}

export function players(db: DB, gameId: number) {
  return db
    .prepare('SELECT p.*, u.name FROM game_players p JOIN users u ON u.id = p.student_id WHERE p.game_id = ? ORDER BY p.joined_at, p.id')
    .all(gameId) as (PlayerRow & { name: string })[];
}

/** Display name on shared screens. */
export const shown = (p: PlayerRow & { name: string }, s: GameSettings) => (s.names === 'nicknames' ? p.nickname : p.name);

/** Rank 1 is the highest score; equal scores share a rank. */
export function ranked<T extends { score: number }>(list: T[]) {
  // Equal scores share a rank (1, 2, 2, 4). Linear after sorting, so large classes stay fast.
  const sorted = [...list].sort((a, b) => b.score - a.score);
  let rank = 0;
  return sorted.map((p, i) => {
    if (i === 0 || sorted[i - 1].score !== p.score) rank = i + 1;
    return { ...p, rank };
  });
}

export function teamStandings(list: (PlayerRow & { name: string })[], s: GameSettings) {
  if (!s.teams) return [];
  const out = TEAMS.slice(0, s.teams).map((t, i) => {
    const members = list.filter((p) => p.team === i);
    // Average, so a smaller team is not at a disadvantage.
    const score = members.length ? Math.round(members.reduce((n, p) => n + p.score, 0) / members.length) : 0;
    return { team: i, name: t.name, color: t.color, members: members.length, score };
  });
  return ranked(out);
}

/** The team with the fewest members (ties broken at random). */
export function smallestTeam(db: DB, gameId: number, teams: number) {
  const counts = Array.from({ length: teams }, (_, i) => ({
    i,
    n: (db.prepare('SELECT COUNT(*) n FROM game_players WHERE game_id = ? AND team = ?').get(gameId, i) as { n: number }).n,
    r: Math.random(),
  }));
  counts.sort((a, b) => a.n - b.n || a.r - b.r);
  return counts[0].i;
}

const answersFor = (db: DB, gameId: number, index: number) =>
  db.prepare('SELECT * FROM game_answers WHERE game_id = ? AND item_index = ?').all(gameId, index) as AnswerRow[];

/** Class answer distribution for one round, as used by the results charts. */
export function roundSummary(db: DB, g: GameRow, index: number) {
  const item = gameItems(g)[index];
  const rows = answersFor(db, g.id, index).filter((a) => a.answer);
  return summarize(
    item.def,
    rows.map((a) => ({ studentId: a.player_id, answer: JSON.parse(a.answer!), correct: a.correct === null ? null : !!a.correct, fraction: a.fraction })),
  );
}

function leaderboard(db: DB, g: GameRow, list: (PlayerRow & { name: string })[], s: GameSettings, upToIndex: number) {
  // Points from the latest round, to show who moved up.
  const last = new Map(answersFor(db, g.id, upToIndex).map((a) => [a.player_id, a.points + a.streak_bonus]));
  const before = ranked(list.map((p) => ({ id: p.id, score: p.score - (last.get(p.id) ?? 0) })));
  const prevRank = new Map(before.map((p) => [p.id, p.rank]));
  return ranked(list).map((p) => ({
    id: p.id,
    name: shown(p, s),
    score: p.score,
    rank: p.rank,
    gained: last.get(p.id) ?? 0,
    moved: (prevRank.get(p.id) ?? p.rank) - p.rank,
    streak: p.streak,
    team: p.team,
  }));
}

/* ───────────── What the big screen (host) receives ───────────── */

export function hostView(db: DB, g: GameRow, connected: Set<number>) {
  const s = gameSettings(g);
  const items = gameItems(g);
  const list = players(db, g.id);
  const idx = g.current_index;
  const item = idx >= 0 && idx < items.length ? items[idx] : null;
  const answers = idx >= 0 ? answersFor(db, g.id, idx) : [];
  const base = {
    id: g.id,
    title: g.title,
    pin: g.pin,
    mode: g.mode,
    status: g.status,
    phase: g.phase,
    classId: g.class_id,
    index: idx,
    total: items.length,
    settings: s,
    deadline: g.deadline,
    teams: teamStandings(list, s),
    players: list.map((p) => ({ id: p.id, name: shown(p, s), realName: p.name, team: p.team, connected: connected.has(p.student_id), progress: p.progress, score: p.score, finished: !!p.finished_at })),
    serverTime: Date.now(),
  };
  if (g.mode === 'self') {
    return { ...base, leaderboard: leaderboard(db, g, list, s, -1).slice(0, 10) };
  }
  const round = item
    ? {
        // The same student-safe view: no answers, and items shuffled where their order is the answer.
        question: { ...withImages(studentView(item.def, g.id)), explanation: undefined },
        timeLimit: item.timeLimit,
        pointsMode: item.pointsMode,
        startsAt: g.question_started_at,
        endsAt: g.question_ends_at,
        answered: answers.length,
        answeredIds: answers.map((a) => a.player_id),
      }
    : null;
  const reveal =
    item && (g.phase === 'reveal' || g.phase === 'leaderboard' || g.phase === 'podium')
      ? {
          key: answerKey(item.def),
          explanation: item.def.explanation,
          summary: roundSummary(db, g, idx),
          correctCount: answers.filter((a) => a.correct).length,
        }
      : null;
  const board = g.phase === 'leaderboard' || g.phase === 'podium' ? leaderboard(db, g, list, s, idx) : null;
  return { ...base, round, reveal, leaderboard: board ? board.slice(0, g.phase === 'podium' ? 10 : 5) : null };
}

/* ───────────── What one player receives ───────────── */

/** Shared by every player's view in one broadcast, so it is worked out once. */
export function playerViewContext(db: DB, g: GameRow) {
  const list = players(db, g.id);
  return { list, ranks: ranked(list) };
}

export function playerView(db: DB, g: GameRow, p: PlayerRow, ctx = playerViewContext(db, g)) {
  const s = gameSettings(g);
  const items = gameItems(g);
  const list = ctx.list;
  const me = ctx.ranks.find((x) => x.id === p.id)!;
  // The player just ahead: the lowest score above mine (ranks are sorted high to low).
  let ahead: (typeof ctx.ranks)[number] | undefined;
  for (const x of ctx.ranks) if (x.score > me.score) ahead = x;
  const base = {
    id: g.id,
    title: g.title,
    mode: g.mode,
    status: g.status,
    phase: g.phase,
    total: items.length,
    settings: { questionOnDevices: s.questionOnDevices, teams: s.teams },
    deadline: g.deadline,
    me: {
      nickname: p.nickname,
      showNickname: s.names === 'nicknames',
      team: p.team,
      teamName: p.team !== null ? TEAMS[p.team]?.name : null,
      teamColor: p.team !== null ? TEAMS[p.team]?.color : null,
      score: p.score,
      rank: me.rank,
      of: list.length,
      streak: p.streak,
      correct: p.correct,
      behind: ahead ? { name: shown(ahead, s), gap: ahead.score - p.score } : null,
    },
    serverTime: Date.now(),
  };
  const index = g.mode === 'self' ? p.progress : g.current_index;
  const item = index >= 0 && index < items.length ? items[index] : null;
  const mine = index >= 0 ? (db.prepare('SELECT * FROM game_answers WHERE game_id = ? AND player_id = ? AND item_index = ?').get(g.id, p.id, index) as AnswerRow | undefined) : undefined;

  // The question as students see it: no answers, choices in a per-student order where order would give it away.
  const question = item ? withImages(studentView(item.def, g.id * 1000 + p.id)) : null;
  let round: Record<string, unknown> | null = null;
  if (g.mode === 'live' && item && g.phase !== 'lobby') {
    round = {
      index,
      question,
      timeLimit: item.timeLimit,
      startsAt: g.question_started_at,
      endsAt: g.question_ends_at,
      answered: !!mine,
    };
    if (g.phase !== 'question' && g.phase !== 'self') {
      round.result = mine
        ? { correct: mine.correct === null ? null : !!mine.correct, fraction: mine.fraction, points: mine.points, bonus: mine.streak_bonus, timedOut: !mine.answer }
        : { correct: null, fraction: null, points: 0, bonus: 0, missed: true };
      round.key = answerKey(item.def);
      round.explanation = item.def.explanation;
    }
  }
  if (g.mode === 'self') {
    const last = p.progress > 0 ? (db.prepare('SELECT * FROM game_answers WHERE game_id = ? AND player_id = ? AND item_index = ?').get(g.id, p.id, p.progress - 1) as AnswerRow | undefined) : undefined;
    round = {
      index,
      question: item && p.item_started_at ? question : null,
      timeLimit: item?.timeLimit ?? 0,
      startsAt: p.item_started_at,
      endsAt: p.item_started_at && item ? p.item_started_at + item.timeLimit * 1000 : null,
      finished: !item || !!p.finished_at,
      last: last
        ? {
            index: p.progress - 1,
            correct: last.correct === null ? null : !!last.correct,
            fraction: last.fraction,
            points: last.points,
            bonus: last.streak_bonus,
            timedOut: !last.answer,
            key: answerKey(items[p.progress - 1].def),
            explanation: items[p.progress - 1].def.explanation,
            question: withImages(studentView(items[p.progress - 1].def, g.id * 1000 + p.id)),
            answer: last.answer ? JSON.parse(last.answer) : null,
          }
        : null,
    };
  }
  const podium = g.phase === 'podium' || (g.mode === 'self' && g.status === 'finished') ? ranked(list).slice(0, 3).map((x) => ({ name: shown(x, s), score: x.score, rank: x.rank })) : null;
  return { ...base, round, podium, teams: s.teams ? teamStandings(list, s) : [] };
}

/* ───────────── Results for the teacher ───────────── */

export function gameResults(db: DB, g: GameRow) {
  const s = gameSettings(g);
  const items = gameItems(g);
  const list = players(db, g.id);
  const all = db.prepare('SELECT * FROM game_answers WHERE game_id = ?').all(g.id) as AnswerRow[];
  const graded = items.map((it) => !UNGRADED.has(it.def.type));
  const gradedCount = graded.filter(Boolean).length;
  const rk = new Map(ranked(list).map((p) => [p.id, p.rank]));
  return {
    game: { id: g.id, title: g.title, mode: g.mode, status: g.status, createdAt: g.created_at, endedAt: g.ended_at, settings: s, total: items.length },
    teams: teamStandings(list, s),
    players: list
      .map((p) => {
        const mine = all.filter((a) => a.player_id === p.id);
        const answered = mine.filter((a) => a.answer);
        return {
          id: p.id,
          name: p.name,
          nickname: p.nickname,
          team: p.team,
          rank: rk.get(p.id)!,
          score: p.score,
          correct: p.correct,
          answered: answered.length,
          graded: gradedCount,
          bestStreak: p.best_streak,
          averageSeconds: answered.length ? Math.round(answered.reduce((n, a) => n + a.ms, 0) / answered.length / 100) / 10 : null,
          answers: items.map((_, i) => {
            const a = mine.find((x) => x.item_index === i);
            return a ? { correct: a.correct === null ? null : !!a.correct, fraction: a.fraction, points: a.points + a.streak_bonus, seconds: Math.round(a.ms / 100) / 10, answer: a.answer ? JSON.parse(a.answer) : null } : null;
          }),
        };
      })
      .sort((a, b) => a.rank - b.rank),
    questions: items.map((it, i) => {
      const rows = all.filter((a) => a.item_index === i);
      const withAnswer = rows.filter((a) => a.answer);
      return {
        index: i,
        questionId: it.questionId,
        type: it.def.type,
        prompt: it.def.prompt,
        data: it.def.data,
        timeLimit: it.timeLimit,
        pointsMode: it.pointsMode,
        graded: graded[i],
        answered: withAnswer.length,
        correct: rows.filter((a) => a.correct).length,
        averageSeconds: withAnswer.length ? Math.round(withAnswer.reduce((n, a) => n + a.ms, 0) / withAnswer.length / 100) / 10 : null,
        summary: roundSummary(db, g, i),
        key: answerKey(it.def),
      };
    }),
  };
}
