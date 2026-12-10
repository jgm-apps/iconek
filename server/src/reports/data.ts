/**
 * Reports: descriptive figures worked out from what happened in lessons, activities and quizzes.
 * Every number is a count or an average with a stated definition. Nothing is predicted or judged.
 */
import type { DB } from '../db.js';
import { gameItems, gameResults, gameSettings, type GameRow } from '../games/engine.js';
import { UNGRADED, type QuestionDef } from '../questions/types.js';
import { sessionResults } from '../questions/live.js';
import { fmtDate, type Column, type Report, type Row } from './export.js';

export const TYPE_LABEL: Record<string, string> = {
  mc: 'Multiple choice',
  ms: 'Multiple select',
  tf: 'True or false',
  short: 'Short answer',
  numeric: 'Numerical',
  fill: 'Fill in the blanks',
  matching: 'Matching',
  ordering: 'Ordering',
  categorize: 'Categorise',
  poll: 'Poll',
  wordcloud: 'Word cloud',
  ranking: 'Ranking',
  open: 'Open-ended',
  exit: 'Exit ticket',
  drawing: 'Drawing',
  math: 'Maths answer',
  photo: 'Photo',
};

/** An answer in words, for tables and exports. */
export function answerToText(def: { type: string; data: Record<string, any> }, a: Record<string, any> | null | undefined): string {
  if (!a) return '';
  const d = def.data;
  const L = 'ABCDEFGHIJ';
  const choice = (id: string) => {
    const i = (d.choices as { id: string; text: string }[] | undefined)?.findIndex((c) => c.id === id) ?? -1;
    return i >= 0 ? `${L[i]}${d.choices[i].text ? ` ${d.choices[i].text}` : ''}` : id;
  };
  switch (def.type) {
    case 'mc':
      return choice(a.choice);
    case 'ms':
    case 'poll':
      return (a.choices as string[]).map(choice).join(', ');
    case 'tf':
      return a.value ? 'True' : 'False';
    case 'short':
    case 'open':
      return String(a.text ?? '');
    case 'exit':
      return `${a.text ?? ''}${a.confidence ? ` (confidence ${a.confidence}/4)` : ''}`;
    case 'numeric':
      return `${a.value}${d.unit ? ` ${d.unit}` : ''}`;
    case 'fill':
      return (a.blanks as string[]).join(' · ');
    case 'wordcloud':
      return (a.words as string[]).join(', ');
    case 'drawing':
      return `Drawing (${(a.strokes as unknown[]).length} lines)`;
    case 'math':
      return String(a.latex ?? '');
    case 'photo':
      return 'Photo';
    case 'ordering':
    case 'ranking': {
      const items = d.items as { id: string; text: string }[];
      return (a.order as string[]).map((id) => items.find((i) => i.id === id)?.text ?? id).join(' → ');
    }
    case 'matching': {
      const left = (d.left ?? d.pairs?.map((p: any) => ({ id: p.id, text: p.left }))) as { id: string; text: string }[];
      const right = (d.right ?? d.pairs?.map((p: any) => ({ id: p.id, text: p.right }))) as { id: string; text: string }[];
      return Object.entries(a.pairs as Record<string, string>)
        .map(([l, r]) => `${left?.find((x) => x.id === l)?.text ?? l} = ${right?.find((x) => x.id === r)?.text ?? r}`)
        .join('; ');
    }
    case 'categorize': {
      const cats = d.categories as { id: string; name: string }[];
      const items = d.items as { id: string; text: string }[];
      return Object.entries(a.placement as Record<string, string>)
        .map(([i, c]) => `${items.find((x) => x.id === i)?.text ?? i} → ${cats.find((x) => x.id === c)?.name ?? c}`)
        .join('; ');
    }
    default:
      return '';
  }
}

/* ───────────── Dates ───────────── */

export interface Range {
  /** Inclusive local dates (YYYY-MM-DD) or null for no limit. */
  from: string | null;
  to: string | null;
  tz: string;
}

/** Start of a local calendar day in UTC, in SQLite's text format. */
function dayStartUtc(date: string, tz: string, addDays = 0) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d + addDays);
  // Find the time-zone offset at that moment, and correct for it.
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(guess))
      .map((p) => [p.type, p.value]),
  );
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  const utc = new Date(guess - (asLocal - guess));
  return utc.toISOString().slice(0, 19).replace('T', ' ');
}

export function bounds(r: Range) {
  return {
    from: r.from ? dayStartUtc(r.from, r.tz) : '0000-01-01 00:00:00',
    to: r.to ? dayStartUtc(r.to, r.tz, 1) : '9999-12-31 23:59:59',
  };
}

export function rangeText(r: Range) {
  if (!r.from && !r.to) return 'All time';
  if (r.from && r.to) return `${r.from} to ${r.to}`;
  return r.from ? `From ${r.from}` : `Up to ${r.to}`;
}

/* ───────────── Helpers ───────────── */

const pct = (n: number, d: number) => (d > 0 ? n / d : null);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pctText = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

interface RespRow {
  id: number;
  run_id: number;
  student_id: number;
  answer: string;
  correct: number | null;
  fraction: number | null;
  feedback: string;
  submitted_at: string;
}
interface RunRow {
  id: number;
  session_id: number;
  snapshot: string;
  started_at: string;
}
interface SessionRow {
  id: number;
  title: string;
  started_at: string;
  ended_at: string | null;
  class_id: number;
}

/** Accuracy of one answer: its share of the marks when marked, otherwise not counted. */
const answerScore = (r: { correct: number | null; fraction: number | null }) => (r.correct === null ? null : r.fraction ?? (r.correct ? 1 : 0));

function secondsBetween(a: string, b: string) {
  const x = Date.parse(a.replace(' ', 'T') + 'Z');
  const y = Date.parse(b.replace(' ', 'T') + 'Z');
  return Number.isFinite(x) && Number.isFinite(y) ? Math.max(0, (y - x) / 1000) : null;
}
function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/* ───────────── Class report ───────────── */

export function classReport(db: DB, classId: number, range: Range) {
  const { from, to } = bounds(range);
  const cls = db.prepare('SELECT c.*, u.name AS teacher FROM classes c JOIN users u ON u.id = c.teacher_id WHERE c.id = ?').get(classId) as {
    id: number;
    name: string;
    subject: string;
    grade: string;
    teacher: string;
  };
  const students = db
    .prepare('SELECT u.id, u.name, u.login FROM class_students cs JOIN users u ON u.id = cs.student_id WHERE cs.class_id = ? ORDER BY u.name COLLATE NOCASE')
    .all(classId) as { id: number; name: string; login: string }[];
  const sessions = db.prepare('SELECT * FROM sessions WHERE class_id = ? AND started_at >= ? AND started_at < ? ORDER BY started_at, id').all(classId, from, to) as SessionRow[];
  const sIds = sessions.map((s) => s.id);
  const inS = sIds.length ? sIds.join(',') : '0';
  const attendance = db.prepare(`SELECT session_id, student_id FROM session_participants WHERE session_id IN (${inS})`).all() as { session_id: number; student_id: number }[];
  const runs = db.prepare(`SELECT id, session_id, snapshot, started_at FROM question_runs WHERE session_id IN (${inS}) ORDER BY id`).all() as RunRow[];
  const inR = runs.length ? runs.map((r) => r.id).join(',') : '0';
  const resp = db.prepare(`SELECT * FROM responses WHERE run_id IN (${inR})`).all() as RespRow[];
  const present = new Set(attendance.map((a) => `${a.session_id}:${a.student_id}`));
  const runsBySession = new Map<number, RunRow[]>();
  for (const r of runs) runsBySession.set(r.session_id, [...(runsBySession.get(r.session_id) ?? []), r]);
  const runSession = new Map(runs.map((r) => [r.id, r.session_id]));

  const assignments = db.prepare('SELECT * FROM assignments WHERE class_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at').all(classId, from, to) as {
    id: number;
    title: string;
    due_at: string | null;
    created_at: string;
    status: string;
  }[];
  const inA = assignments.length ? assignments.map((a) => a.id).join(',') : '0';
  const subs = db.prepare(`SELECT * FROM submissions WHERE assignment_id IN (${inA})`).all() as {
    id: number;
    assignment_id: number;
    student_id: number;
    status: string;
    submitted_at: string | null;
  }[];
  const games = db.prepare("SELECT * FROM games WHERE class_id = ? AND created_at >= ? AND created_at < ? AND status = 'finished' ORDER BY created_at").all(classId, from, to) as GameRow[];
  const inG = games.length ? games.map((g) => g.id).join(',') : '0';
  const gp = db.prepare(`SELECT * FROM game_players WHERE game_id IN (${inG})`).all() as { game_id: number; student_id: number; score: number; correct: number }[];
  const gradedInGame = new Map(games.map((g) => [g.id, gameItems(g).filter((it) => !UNGRADED.has(it.def.type)).length]));
  const help = db
    .prepare(
      `SELECT student_id FROM help_requests WHERE created_at >= ? AND created_at < ? AND (session_id IN (${inS}) OR submission_id IN (SELECT id FROM submissions WHERE assignment_id IN (${inA})))`,
    )
    .all(from, to) as { student_id: number }[];

  const due = (a: { due_at: string | null }) => (a.due_at ? Date.parse(a.due_at) : null);
  const lateSub = (s: { submitted_at: string | null; assignment_id: number }) => {
    const a = assignments.find((x) => x.id === s.assignment_id)!;
    const d = due(a);
    return !!(d && s.submitted_at && Date.parse(s.submitted_at.replace(' ', 'T') + 'Z') > d);
  };

  const studentRows = students.map((st) => {
    const attended = sessions.filter((s) => present.has(`${s.id}:${st.id}`));
    const askedWhilePresent = attended.reduce((n, s) => n + (runsBySession.get(s.id)?.length ?? 0), 0);
    const mine = resp.filter((r) => r.student_id === st.id);
    const scores = mine.map(answerScore).filter((x): x is number => x !== null);
    const mySubs = subs.filter((s) => s.student_id === st.id);
    const handedIn = mySubs.filter((s) => s.submitted_at && s.status !== 'in_progress');
    const myGames = gp.filter((p) => p.student_id === st.id);
    const quizGraded = myGames.reduce((n, p) => n + (gradedInGame.get(p.game_id) ?? 0), 0);
    return {
      id: st.id,
      name: st.name,
      login: st.login,
      lessonsAttended: attended.length,
      lessons: sessions.length,
      attendance: pct(attended.length, sessions.length),
      answered: mine.length,
      askedWhilePresent,
      responseRate: pct(Math.min(mine.length, askedWhilePresent), askedWhilePresent),
      accuracy: avg(scores),
      markedAnswers: scores.length,
      activitiesHandedIn: handedIn.length,
      activities: assignments.length,
      activitiesLate: handedIn.filter(lateSub).length,
      quizzesPlayed: myGames.length,
      quizAccuracy: pct(
        myGames.reduce((n, p) => n + p.correct, 0),
        quizGraded,
      ),
      quizAverageScore: myGames.length ? Math.round(myGames.reduce((n, p) => n + p.score, 0) / myGames.length) : null,
      helpRequests: help.filter((h) => h.student_id === st.id).length,
    };
  });

  const lessonRows = sessions.map((s) => {
    const rs = runsBySession.get(s.id) ?? [];
    const came = attendance.filter((a) => a.session_id === s.id).length;
    const answers = resp.filter((r) => runSession.get(r.run_id) === s.id);
    const scores = answers.map(answerScore).filter((x): x is number => x !== null);
    return {
      id: s.id,
      date: s.started_at,
      title: s.title,
      attended: came,
      classSize: students.length,
      attendance: pct(came, students.length),
      questions: rs.length,
      answers: answers.length,
      responseRate: pct(answers.length, rs.length * came),
      accuracy: avg(scores),
    };
  });

  const questionRows = runs.map((run) => {
    const def = JSON.parse(run.snapshot) as QuestionDef;
    const rows = resp.filter((r) => r.run_id === run.id);
    const marked = rows.filter((r) => r.correct !== null);
    const wrong = new Map<string, number>();
    for (const r of marked) if (!r.correct) {
      const t = answerToText(def, JSON.parse(r.answer)).trim();
      if (t && t.length <= 120 && !['drawing', 'photo', 'open'].includes(def.type)) wrong.set(t, (wrong.get(t) ?? 0) + 1);
    }
    const common = [...wrong.entries()].sort((a, b) => b[1] - a[1])[0];
    const s = sessions.find((x) => x.id === run.session_id)!;
    const came = attendance.filter((a) => a.session_id === run.session_id).length;
    return {
      runId: run.id,
      sessionId: run.session_id,
      date: run.started_at,
      lesson: s.title,
      prompt: def.prompt,
      type: def.type,
      typeLabel: TYPE_LABEL[def.type] ?? def.type,
      graded: !UNGRADED.has(def.type),
      answered: rows.length,
      present: came,
      responseRate: pct(rows.length, came),
      accuracy: avg(marked.map(answerScore) as number[]),
      correctCount: marked.filter((r) => r.correct).length,
      marked: marked.length,
      commonWrong: common && common[1] >= 2 ? `${common[0]} (${common[1]})` : common ? common[0] : '',
      medianSeconds: median(rows.map((r) => secondsBetween(run.started_at, r.submitted_at)).filter((x): x is number => x !== null)),
    };
  });

  const activityRows = assignments.map((a) => {
    const ss = subs.filter((s) => s.assignment_id === a.id);
    const handed = ss.filter((s) => s.submitted_at && s.status !== 'in_progress');
    return {
      id: a.id,
      date: a.created_at,
      title: a.title,
      due: a.due_at,
      started: ss.length,
      handedIn: handed.length,
      late: handed.filter(lateSub).length,
      students: students.length,
      handInRate: pct(handed.length, students.length),
      status: a.status === 'open' ? 'Open' : 'Closed',
    };
  });

  const quizRows = games.map((g) => {
    const players = gp.filter((p) => p.game_id === g.id);
    const graded = gradedInGame.get(g.id) ?? 0;
    return {
      id: g.id,
      date: g.created_at,
      title: g.title,
      mode: g.mode === 'live' ? 'Live game' : 'Challenge',
      players: players.length,
      participation: pct(players.length, students.length),
      accuracy: pct(
        players.reduce((n, p) => n + p.correct, 0),
        graded * players.length,
      ),
      topScore: players.length ? Math.max(...players.map((p) => p.score)) : null,
    };
  });

  const allScores = resp.map(answerScore).filter((x): x is number => x !== null);
  const totalAsked = studentRows.reduce((n, s) => n + s.askedWhilePresent, 0);
  const totals = {
    students: students.length,
    lessons: sessions.length,
    attendance: avg(lessonRows.map((l) => l.attendance).filter((x): x is number => x !== null)),
    questions: runs.length,
    answers: resp.length,
    responseRate: pct(Math.min(resp.length, totalAsked), totalAsked),
    accuracy: avg(allScores),
    activities: assignments.length,
    handInRate: pct(
      activityRows.reduce((n, a) => n + a.handedIn, 0),
      assignments.length * students.length,
    ),
    quizzes: games.length,
    quizAccuracy: avg(quizRows.map((q) => q.accuracy).filter((x): x is number => x !== null)),
    helpRequests: help.length,
  };

  return { class: { id: cls.id, name: cls.name, subject: cls.subject, grade: cls.grade, teacher: cls.teacher }, range, totals, students: studentRows, lessons: lessonRows, questions: questionRows, activities: activityRows, quizzes: quizRows };
}

export const DEFINITIONS = [
  'Attendance: lessons a student joined, out of the class’s live lessons in the period.',
  'Answered: questions a student answered, out of the questions asked while they were in the lesson.',
  'Accuracy: the average mark on answers that were marked (automatically or by the teacher), counting partly right answers in part. Polls, word clouds and unmarked answers are not counted.',
  'Handed in: activities set in the period that the student handed in. Late means after the due date.',
  'Quiz accuracy: correct quiz answers out of the marked quiz questions in games the student played.',
];

export function classReportExport(r: ReturnType<typeof classReport>): Report {
  const t = r.totals;
  return {
    title: `Class report: ${r.class.name}`,
    subtitle: `${[r.class.subject, r.class.grade].filter(Boolean).join(' · ')}${r.class.subject || r.class.grade ? ' · ' : ''}Teacher: ${r.class.teacher} · ${rangeText(r.range)}`,
    timeZone: r.range.tz,
    summary: [
      { label: 'Students', value: String(t.students) },
      { label: 'Live lessons', value: String(t.lessons) },
      { label: 'Average attendance', value: pctText(t.attendance) },
      { label: 'Questions asked', value: String(t.questions) },
      { label: 'Answer rate', value: pctText(t.responseRate) },
      { label: 'Class accuracy', value: pctText(t.accuracy) },
      { label: 'Activities set', value: String(t.activities) },
      { label: 'Activities handed in', value: pctText(t.handInRate) },
      { label: 'Quiz games', value: String(t.quizzes) },
      { label: 'Quiz accuracy', value: pctText(t.quizAccuracy) },
      { label: 'Help requests', value: String(t.helpRequests) },
    ],
    chart: { title: 'Accuracy by lesson', unit: 'pct', points: r.lessons.map((l) => ({ label: fmtDate(l.date, r.range.tz).slice(5), value: l.accuracy })) },
    tables: [
      {
        name: 'Students',
        columns: STUDENT_COLUMNS,
        rows: r.students.map((s) => ({
          ...s,
          attendedText: `${s.lessonsAttended}/${s.lessons}`,
          answeredText: `${s.answered}/${s.askedWhilePresent}`,
          handedText: `${s.activitiesHandedIn}/${s.activities}`,
        })),
      },
      {
        name: 'Lessons',
        columns: [
          { key: 'date', label: 'Date', type: 'datetime', width: 12 },
          { key: 'title', label: 'Lesson', width: 26 },
          { key: 'attended', label: 'Students present', type: 'int' },
          { key: 'attendance', label: 'Attendance', type: 'pct' },
          { key: 'questions', label: 'Questions', type: 'int' },
          { key: 'answers', label: 'Answers', type: 'int' },
          { key: 'responseRate', label: 'Answer rate', type: 'pct' },
          { key: 'accuracy', label: 'Accuracy', type: 'pct' },
        ],
        rows: r.lessons,
      },
      {
        name: 'Questions',
        note: 'Every question asked in a live lesson. The most common wrong answer is shown with how many students gave it.',
        columns: [
          { key: 'date', label: 'Date', type: 'date', width: 9 },
          { key: 'lesson', label: 'Lesson', width: 16 },
          { key: 'prompt', label: 'Question', width: 30 },
          { key: 'typeLabel', label: 'Type', width: 11 },
          { key: 'answered', label: 'Answers', type: 'int', width: 7 },
          { key: 'accuracy', label: 'Accuracy', type: 'pct', width: 8 },
          { key: 'commonWrong', label: 'Most common wrong answer', width: 20 },
          { key: 'medianSeconds', label: 'Median time (s)', type: 'num', width: 8 },
        ],
        rows: r.questions,
      },
      {
        name: 'Activities',
        columns: [
          { key: 'date', label: 'Set on', type: 'date', width: 9 },
          { key: 'title', label: 'Activity', width: 26 },
          { key: 'due', label: 'Due', type: 'datetime', width: 12 },
          { key: 'started', label: 'Started', type: 'int' },
          { key: 'handedIn', label: 'Handed in', type: 'int' },
          { key: 'late', label: 'Late', type: 'int' },
          { key: 'handInRate', label: 'Hand-in rate', type: 'pct' },
          { key: 'status', label: 'Status', width: 8 },
        ],
        rows: r.activities,
      },
      {
        name: 'Quizzes',
        columns: [
          { key: 'date', label: 'Date', type: 'date', width: 9 },
          { key: 'title', label: 'Quiz', width: 26 },
          { key: 'mode', label: 'Type', width: 10 },
          { key: 'players', label: 'Players', type: 'int' },
          { key: 'participation', label: 'Participation', type: 'pct' },
          { key: 'accuracy', label: 'Accuracy', type: 'pct' },
          { key: 'topScore', label: 'Top score', type: 'int' },
        ],
        rows: r.quizzes,
      },
    ],
    notes: DEFINITIONS,
  };
}

const STUDENT_COLUMNS: Column[] = [
  { key: 'name', label: 'Student', width: 20 },
  { key: 'login', label: 'Username', width: 12 },
  { key: 'attendedText', label: 'Lessons', width: 7 },
  { key: 'attendance', label: 'Attendance', type: 'pct' },
  { key: 'answeredText', label: 'Answered', width: 8 },
  { key: 'responseRate', label: 'Answer rate', type: 'pct' },
  { key: 'accuracy', label: 'Accuracy', type: 'pct' },
  { key: 'handedText', label: 'Activities', width: 8 },
  { key: 'activitiesLate', label: 'Late', type: 'int', width: 5 },
  { key: 'quizzesPlayed', label: 'Quizzes', type: 'int', width: 7 },
  { key: 'quizAccuracy', label: 'Quiz accuracy', type: 'pct' },
  { key: 'helpRequests', label: 'Help requests', type: 'int', width: 8 },
];

/* ───────────── One student ───────────── */

/** A student's record. With a class, only that class; without, every class they belong to (their own view). */
export function studentReport(db: DB, studentId: number, classId: number | null, range: Range) {
  const { from, to } = bounds(range);
  const st = db.prepare('SELECT id, name, login FROM users WHERE id = ?').get(studentId) as { id: number; name: string; login: string };
  const classes = (
    classId
      ? db.prepare('SELECT id, name FROM classes WHERE id = ?').all(classId)
      : db.prepare('SELECT c.id, c.name FROM class_students cs JOIN classes c ON c.id = cs.class_id WHERE cs.student_id = ? ORDER BY c.name').all(studentId)
  ) as { id: number; name: string }[];
  const inC = classes.length ? classes.map((c) => c.id).join(',') : '0';
  const className = new Map(classes.map((c) => [c.id, c.name]));

  const sessions = db.prepare(`SELECT * FROM sessions WHERE class_id IN (${inC}) AND started_at >= ? AND started_at < ? ORDER BY started_at, id`).all(from, to) as SessionRow[];
  const inS = sessions.length ? sessions.map((s) => s.id).join(',') : '0';
  const attended = new Set((db.prepare(`SELECT session_id FROM session_participants WHERE student_id = ? AND session_id IN (${inS})`).all(studentId) as { session_id: number }[]).map((x) => x.session_id));
  const runs = db.prepare(`SELECT id, session_id, snapshot, started_at FROM question_runs WHERE session_id IN (${inS}) ORDER BY id`).all() as RunRow[];
  const inR = runs.length ? runs.map((r) => r.id).join(',') : '0';
  const resp = db.prepare(`SELECT * FROM responses WHERE student_id = ? AND run_id IN (${inR})`).all(studentId) as RespRow[];
  const byRun = new Map(resp.map((r) => [r.run_id, r]));

  const lessons = sessions.map((s) => {
    const rs = runs.filter((r) => r.session_id === s.id);
    const mine = rs.map((r) => byRun.get(r.id)).filter((x): x is RespRow => !!x);
    return {
      id: s.id,
      date: s.started_at,
      className: className.get(s.class_id) ?? '',
      title: s.title,
      attended: attended.has(s.id),
      attendedText: attended.has(s.id) ? 'Yes' : 'No',
      questions: rs.length,
      answered: mine.length,
      answeredText: `${mine.length}/${rs.length}`,
      accuracy: avg(mine.map(answerScore).filter((x): x is number => x !== null)),
    };
  });

  const answers = runs
    .filter((r) => attended.has(r.session_id) || byRun.has(r.id))
    .map((run) => {
      const def = JSON.parse(run.snapshot) as QuestionDef;
      const a = byRun.get(run.id);
      const s = sessions.find((x) => x.id === run.session_id)!;
      return {
        date: run.started_at,
        lesson: s.title,
        className: className.get(s.class_id) ?? '',
        prompt: def.prompt,
        typeLabel: TYPE_LABEL[def.type] ?? def.type,
        answer: a ? answerToText(def, JSON.parse(a.answer)) : '',
        result: !a ? 'No answer' : a.correct === null ? (UNGRADED.has(def.type) ? 'Not marked (no right answer)' : 'Waiting to be marked') : a.correct ? 'Correct' : (a.fraction ?? 0) > 0 ? `Partly right (${Math.round((a.fraction ?? 0) * 100)}%)` : 'Not correct',
        score: a ? answerScore(a) : null,
        feedback: a?.feedback ?? '',
      };
    });

  const activities = (
    db
      .prepare(
        `SELECT a.id, a.title, a.class_id, a.due_at, a.created_at, s.status, s.submitted_at, s.returned_at, s.feedback,
           (SELECT COUNT(*) FROM work_items w WHERE w.submission_id = s.id AND w.author = 'teacher') AS marks
         FROM assignments a LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = ?
         WHERE a.class_id IN (${inC}) AND a.created_at >= ? AND a.created_at < ? ORDER BY a.created_at`,
      )
      .all(studentId, from, to) as {
      id: number;
      title: string;
      class_id: number;
      due_at: string | null;
      created_at: string;
      status: string | null;
      submitted_at: string | null;
      returned_at: string | null;
      feedback: string | null;
      marks: number;
    }[]
  ).map((a) => {
    const handed = !!a.submitted_at && a.status !== 'in_progress';
    const late = handed && !!a.due_at && Date.parse(a.submitted_at!.replace(' ', 'T') + 'Z') > Date.parse(a.due_at);
    return {
      id: a.id,
      date: a.created_at,
      className: className.get(a.class_id) ?? '',
      title: a.title,
      due: a.due_at,
      status: !a.status ? 'Not started' : a.status === 'in_progress' ? 'Working' : a.status === 'submitted' ? 'Handed in' : 'Returned with feedback',
      handedIn: handed,
      submittedAt: a.submitted_at,
      late: late ? 'Late' : '',
      teacherMarks: a.marks ?? 0,
      feedback: a.feedback ?? '',
    };
  });

  const games = db
    .prepare(
      `SELECT g.*, p.score, p.correct, p.id AS player_id FROM games g JOIN game_players p ON p.game_id = g.id AND p.student_id = ?
       WHERE g.class_id IN (${inC}) AND g.created_at >= ? AND g.created_at < ? ORDER BY g.created_at`,
    )
    .all(studentId, from, to) as (GameRow & { score: number; correct: number; player_id: number })[];
  const quizzes = games.map((g) => {
    const others = db.prepare('SELECT score FROM game_players WHERE game_id = ?').all(g.id) as { score: number }[];
    const graded = gameItems(g).filter((it) => !UNGRADED.has(it.def.type)).length;
    return {
      id: g.id,
      date: g.created_at,
      className: className.get(g.class_id) ?? '',
      title: g.title,
      mode: g.mode === 'live' ? 'Live game' : 'Challenge',
      score: g.score,
      rank: 1 + others.filter((o) => o.score > g.score).length,
      players: others.length,
      rankText: `${1 + others.filter((o) => o.score > g.score).length} of ${others.length}`,
      correctText: `${g.correct}/${graded}`,
      accuracy: pct(g.correct, graded),
      finished: g.status === 'finished',
    };
  });

  const scores = resp.map(answerScore).filter((x): x is number => x !== null);
  return {
    student: st,
    classes,
    range,
    totals: {
      lessons: sessions.length,
      attended: attended.size,
      attendance: pct(attended.size, sessions.length),
      answered: resp.length,
      accuracy: avg(scores),
      activities: activities.length,
      handedIn: activities.filter((a) => a.handedIn).length,
      late: activities.filter((a) => a.late).length,
      quizzes: quizzes.length,
      quizAccuracy: avg(quizzes.map((q) => q.accuracy).filter((x): x is number => x !== null)),
    },
    lessons,
    answers,
    activities,
    quizzes,
  };
}

export function studentReportExport(r: ReturnType<typeof studentReport>): Report {
  const t = r.totals;
  const multi = r.classes.length > 1;
  const cls: Column[] = multi ? [{ key: 'className', label: 'Class', width: 12 }] : [];
  return {
    title: `Student report: ${r.student.name}`,
    subtitle: `${r.classes.map((c) => c.name).join(', ') || 'No classes'} · ${rangeText(r.range)}`,
    timeZone: r.range.tz,
    summary: [
      { label: 'Lessons attended', value: `${t.attended} of ${t.lessons}` },
      { label: 'Questions answered', value: String(t.answered) },
      { label: 'Accuracy', value: pctText(t.accuracy) },
      { label: 'Activities handed in', value: `${t.handedIn} of ${t.activities}` },
      { label: 'Quiz games', value: String(t.quizzes) },
      { label: 'Quiz accuracy', value: pctText(t.quizAccuracy) },
    ],
    chart: { title: 'Accuracy by lesson', unit: 'pct', points: r.lessons.filter((l) => l.attended).map((l) => ({ label: fmtDate(l.date, r.range.tz).slice(5), value: l.accuracy })) },
    tables: [
      {
        name: 'Lessons',
        columns: [{ key: 'date', label: 'Date', type: 'datetime', width: 12 }, ...cls, { key: 'title', label: 'Lesson', width: 26 }, { key: 'attendedText', label: 'Present', width: 7 }, { key: 'answeredText', label: 'Answered', width: 8 }, { key: 'accuracy', label: 'Accuracy', type: 'pct' }],
        rows: r.lessons,
      },
      {
        name: 'Answers',
        columns: [
          { key: 'date', label: 'Date', type: 'date', width: 9 },
          { key: 'lesson', label: 'Lesson', width: 14 },
          { key: 'prompt', label: 'Question', width: 26 },
          { key: 'answer', label: 'Answer', width: 20 },
          { key: 'result', label: 'Result', width: 13 },
          { key: 'feedback', label: 'Teacher feedback', width: 20 },
        ],
        rows: r.answers,
      },
      {
        name: 'Activities',
        columns: [
          { key: 'date', label: 'Set on', type: 'date', width: 9 },
          ...cls,
          { key: 'title', label: 'Activity', width: 20 },
          { key: 'status', label: 'Status', width: 14 },
          { key: 'submittedAt', label: 'Handed in', type: 'datetime', width: 12 },
          { key: 'late', label: 'Late', width: 5 },
          { key: 'teacherMarks', label: 'Teacher marks', type: 'int', width: 7 },
          { key: 'feedback', label: 'Feedback', width: 24 },
        ],
        rows: r.activities,
      },
      {
        name: 'Quizzes',
        columns: [
          { key: 'date', label: 'Date', type: 'date', width: 9 },
          ...cls,
          { key: 'title', label: 'Quiz', width: 24 },
          { key: 'mode', label: 'Type', width: 10 },
          { key: 'score', label: 'Score', type: 'int' },
          { key: 'rankText', label: 'Place', width: 8 },
          { key: 'correctText', label: 'Correct', width: 7 },
          { key: 'accuracy', label: 'Accuracy', type: 'pct' },
        ],
        rows: r.quizzes,
      },
    ],
    notes: DEFINITIONS,
  };
}

/* ───────────── One lesson, one activity, one game ───────────── */

export function sessionReportExport(db: DB, sessionId: number, tz: string): Report {
  const s = db.prepare('SELECT s.*, c.name AS className FROM sessions s JOIN classes c ON c.id = s.class_id WHERE s.id = ?').get(sessionId) as SessionRow & { className: string };
  const results = sessionResults(db, sessionId);
  const students = db
    .prepare(
      `SELECT u.id, u.name FROM class_students cs JOIN users u ON u.id = cs.student_id WHERE cs.class_id = ?
       UNION SELECT u.id, u.name FROM session_participants p JOIN users u ON u.id = p.student_id WHERE p.session_id = ? ORDER BY 2 COLLATE NOCASE`,
    )
    .all(s.class_id, sessionId) as { id: number; name: string }[];
  const present = new Set((db.prepare('SELECT student_id FROM session_participants WHERE session_id = ?').all(sessionId) as { student_id: number }[]).map((x) => x.student_id));
  const respByStudent = (rid: number, name: string) => results.find((q) => q.runId === rid)!.responses.find((r) => r.name === name);
  const qCols: Column[] = results.map((q, i) => ({ key: `q${i}`, label: `Q${i + 1}`, width: 12 }));
  const studentRows: Row[] = students.map((st) => {
    const row: Row = { name: st.name, present: present.has(st.id) ? 'Yes' : 'No' };
    const scores: number[] = [];
    results.forEach((q, i) => {
      const r = respByStudent(q.runId, st.name);
      row[`q${i}`] = r ? `${r.correct === null ? '' : r.correct ? '✓ ' : '✗ '}${answerToText(q.question, r.answer)}` : '';
      if (r && r.correct !== null) scores.push(r.correct ? 1 : 0);
    });
    row.accuracy = avg(scores);
    row.answered = results.filter((q) => respByStudent(q.runId, st.name)).length;
    return row;
  });
  const qRows: Row[] = results.map((q, i) => {
    const marked = q.responses.filter((r) => r.correct !== null);
    return {
      n: `Q${i + 1}`,
      prompt: q.question.prompt,
      typeLabel: TYPE_LABEL[q.question.type] ?? q.question.type,
      answered: q.responses.length,
      correct: marked.filter((r) => r.correct).length,
      accuracy: marked.length ? marked.filter((r) => r.correct).length / marked.length : null,
      key: q.key ? answerToText(q.question, q.key as Record<string, any>) || keyText(q.question, q.key as Record<string, any>) : '',
    };
  });
  return {
    title: `Lesson: ${s.title}`,
    subtitle: `${s.className} · ${fmtDate(s.started_at, tz, true)}${s.ended_at ? ` to ${fmtDate(s.ended_at, tz, true).slice(11)}` : ''}`,
    timeZone: tz,
    summary: [
      { label: 'Students present', value: `${present.size} of ${students.length}` },
      { label: 'Questions asked', value: String(results.length) },
      { label: 'Answers', value: String(results.reduce((n, q) => n + q.responses.length, 0)) },
      {
        label: 'Accuracy',
        value: pctText(avg(results.flatMap((q) => q.responses.filter((r) => r.correct !== null).map((r) => (r.correct ? 1 : 0))))),
      },
    ],
    chart: results.length > 1 ? { title: 'Accuracy by question', unit: 'pct', points: qRows.map((q) => ({ label: String(q.n), value: q.accuracy as number | null })) } : undefined,
    tables: [
      {
        name: 'Questions',
        columns: [
          { key: 'n', label: '#', width: 4 },
          { key: 'prompt', label: 'Question', width: 34 },
          { key: 'typeLabel', label: 'Type', width: 12 },
          { key: 'answered', label: 'Answers', type: 'int', width: 7 },
          { key: 'accuracy', label: 'Accuracy', type: 'pct', width: 8 },
          { key: 'key', label: 'Correct answer', width: 22 },
        ],
        rows: qRows,
      },
      {
        name: 'Students',
        columns: [{ key: 'name', label: 'Student', width: 18 }, { key: 'present', label: 'Present', width: 6 }, { key: 'answered', label: 'Answered', type: 'int', width: 7 }, { key: 'accuracy', label: 'Accuracy', type: 'pct', width: 8 }, ...qCols],
        rows: studentRows,
      },
    ],
    notes: ['✓ correct, ✗ not correct. Answers without a mark are polls, word clouds or answers waiting for the teacher to mark them.'],
  };
}

/** Correct answers for types where answerToText cannot read the key directly. */
function keyText(def: { type: string; data: Record<string, any> }, key: Record<string, any>): string {
  switch (def.type) {
    case 'short':
      return (key.accepted as string[]).join(' / ');
    case 'numeric':
      return `${key.value}${key.tolerance ? ` ± ${key.tolerance}` : ''}${key.unit ? ` ${key.unit}` : ''}`;
    case 'fill':
      return (key.blanks as string[][]).map((b) => b[0]).join(' · ');
    case 'math':
      return (key.accepted as string[]).join(' / ');
    default:
      return '';
  }
}

export function activityReportExport(db: DB, assignmentId: number, tz: string): Report {
  const a = db.prepare('SELECT a.*, c.name AS className FROM assignments a JOIN classes c ON c.id = a.class_id WHERE a.id = ?').get(assignmentId) as {
    id: number;
    title: string;
    class_id: number;
    className: string;
    due_at: string | null;
    created_at: string;
    page_count: number;
  };
  const rows = db
    .prepare(
      `SELECT u.name, s.status, s.started_at, s.updated_at, s.submitted_at, s.returned_at, s.feedback,
         (SELECT COUNT(*) FROM work_items w WHERE w.submission_id = s.id AND w.author = 'student') AS items,
         (SELECT COUNT(*) FROM work_items w WHERE w.submission_id = s.id AND w.author = 'teacher') AS marks,
         (SELECT COUNT(*) FROM help_requests h WHERE h.submission_id = s.id) AS help
       FROM class_students cs JOIN users u ON u.id = cs.student_id
       LEFT JOIN submissions s ON s.assignment_id = ? AND s.student_id = u.id
       WHERE cs.class_id = ? ORDER BY u.name COLLATE NOCASE`,
    )
    .all(a.id, a.class_id) as Record<string, any>[];
  const due = a.due_at ? Date.parse(a.due_at) : null;
  const table = rows.map((r) => ({
    name: r.name,
    status: !r.status ? 'Not started' : r.status === 'in_progress' ? 'Working' : r.status === 'submitted' ? 'Handed in' : 'Returned',
    started: r.started_at,
    lastChange: r.updated_at,
    submitted: r.submitted_at,
    late: due && r.submitted_at && Date.parse(r.submitted_at.replace(' ', 'T') + 'Z') > due ? 'Late' : '',
    items: r.status ? r.items : null,
    marks: r.status ? r.marks : null,
    help: r.status ? r.help : null,
    feedback: r.feedback ?? '',
  }));
  const handed = table.filter((r) => r.status === 'Handed in' || r.status === 'Returned').length;
  return {
    title: `Activity: ${a.title}`,
    subtitle: `${a.className} · set ${fmtDate(a.created_at, tz)}${a.due_at ? ` · due ${fmtDate(a.due_at, tz, true)}` : ''} · ${a.page_count} page${a.page_count === 1 ? '' : 's'}`,
    timeZone: tz,
    summary: [
      { label: 'Students', value: String(table.length) },
      { label: 'Started', value: String(table.filter((r) => r.status !== 'Not started').length) },
      { label: 'Handed in', value: `${handed} of ${table.length}` },
      { label: 'Late', value: String(table.filter((r) => r.late).length) },
      { label: 'Help requests', value: String(table.reduce((n, r) => n + (r.help ?? 0), 0)) },
    ],
    tables: [
      {
        name: 'Students',
        columns: [
          { key: 'name', label: 'Student', width: 18 },
          { key: 'status', label: 'Status', width: 10 },
          { key: 'started', label: 'Started', type: 'datetime', width: 12 },
          { key: 'lastChange', label: 'Last change', type: 'datetime', width: 12 },
          { key: 'submitted', label: 'Handed in', type: 'datetime', width: 12 },
          { key: 'late', label: 'Late', width: 5 },
          { key: 'items', label: 'Items on pages', type: 'int', width: 7 },
          { key: 'marks', label: 'Teacher marks', type: 'int', width: 7 },
          { key: 'help', label: 'Help requests', type: 'int', width: 7 },
          { key: 'feedback', label: 'Written feedback', width: 26 },
        ],
        rows: table,
      },
    ],
  };
}

export function gameReportExport(db: DB, g: GameRow, tz: string): Report {
  const r = gameResults(db, g);
  const s = gameSettings(g);
  const cls = db.prepare('SELECT name FROM classes WHERE id = ?').get(g.class_id) as { name: string };
  const qCols: Column[] = r.questions.map((q) => ({ key: `q${q.index}`, label: `Q${q.index + 1}`, type: 'int', width: 6 }));
  return {
    title: `Quiz: ${r.game.title}`,
    subtitle: `${cls.name} · ${g.mode === 'live' ? 'Live game' : 'Self-paced challenge'} · ${fmtDate(g.ended_at ?? g.created_at, tz, true)}`,
    timeZone: tz,
    summary: [
      { label: 'Players', value: String(r.players.length) },
      { label: 'Questions', value: String(r.questions.length) },
      { label: 'Top score', value: String(r.players[0]?.score ?? 0) },
      ...(r.teams.length ? [{ label: 'Winning team', value: r.teams.find((t) => t.rank === 1)?.name ?? '' }] : []),
    ],
    chart: { title: 'Correct answers by question', unit: 'pct', points: r.questions.map((q) => ({ label: `Q${q.index + 1}`, value: q.graded && r.players.length ? q.correct / r.players.length : null })) },
    tables: [
      {
        name: 'Players',
        note: 'Points per question include any streak bonus.',
        columns: [
          { key: 'rank', label: 'Place', type: 'int', width: 5 },
          { key: 'name', label: 'Student', width: 16 },
          ...(s.names === 'nicknames' ? [{ key: 'nickname', label: 'Nickname', width: 12 }] : []),
          ...(r.teams.length ? [{ key: 'teamName', label: 'Team', width: 10 }] : []),
          { key: 'score', label: 'Score', type: 'int', width: 7 },
          { key: 'correctText', label: 'Correct', width: 6 },
          { key: 'bestStreak', label: 'Best streak', type: 'int', width: 6 },
          { key: 'averageSeconds', label: 'Average time (s)', type: 'num', width: 7 },
          ...qCols,
        ] as Column[],
        rows: r.players.map((p) => ({
          ...p,
          teamName: p.team !== null ? r.teams.find((t) => t.team === p.team)?.name ?? '' : '',
          correctText: `${p.correct}/${p.graded}`,
          ...Object.fromEntries(p.answers.map((a, i) => [`q${i}`, a ? a.points : null])),
        })),
      },
      {
        name: 'Questions',
        columns: [
          { key: 'n', label: '#', width: 4 },
          { key: 'prompt', label: 'Question', width: 32 },
          { key: 'typeLabel', label: 'Type', width: 12 },
          { key: 'answered', label: 'Answered', type: 'int', width: 7 },
          { key: 'accuracy', label: 'Correct', type: 'pct', width: 7 },
          { key: 'averageSeconds', label: 'Average time (s)', type: 'num', width: 8 },
        ],
        rows: r.questions.map((q) => ({
          n: `Q${q.index + 1}`,
          prompt: q.prompt,
          typeLabel: TYPE_LABEL[q.type] ?? q.type,
          answered: q.answered,
          accuracy: q.graded && r.players.length ? q.correct / r.players.length : null,
          averageSeconds: q.averageSeconds,
        })),
      },
    ],
  };
}

/* ───────────── Whole school (administrators) ───────────── */

export function schoolReport(db: DB, range: Range) {
  const { from, to } = bounds(range);
  const teachers = db.prepare("SELECT id, name, login, last_login_at, active FROM users WHERE role = 'teacher' ORDER BY name COLLATE NOCASE").all() as {
    id: number;
    name: string;
    login: string;
    last_login_at: string | null;
    active: number;
  }[];
  const count = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...args) as { n: number }).n;
  const rows = teachers.map((t) => ({
    id: t.id,
    name: t.name,
    login: t.login,
    active: t.active ? 'Active' : 'Deactivated',
    classes: count('SELECT COUNT(*) n FROM classes WHERE teacher_id = ? AND archived = 0', t.id),
    students: count('SELECT COUNT(DISTINCT cs.student_id) n FROM class_students cs JOIN classes c ON c.id = cs.class_id WHERE c.teacher_id = ? AND c.archived = 0', t.id),
    lessons: count('SELECT COUNT(*) n FROM sessions WHERE teacher_id = ? AND started_at >= ? AND started_at < ?', t.id, from, to),
    questions: count(
      'SELECT COUNT(*) n FROM question_runs q JOIN sessions s ON s.id = q.session_id WHERE s.teacher_id = ? AND q.started_at >= ? AND q.started_at < ?',
      t.id,
      from,
      to,
    ),
    answers: count(
      'SELECT COUNT(*) n FROM responses r JOIN question_runs q ON q.id = r.run_id JOIN sessions s ON s.id = q.session_id WHERE s.teacher_id = ? AND r.submitted_at >= ? AND r.submitted_at < ?',
      t.id,
      from,
      to,
    ),
    activities: count('SELECT COUNT(*) n FROM assignments WHERE teacher_id = ? AND created_at >= ? AND created_at < ?', t.id, from, to),
    quizzes: count('SELECT COUNT(*) n FROM games WHERE teacher_id = ? AND created_at >= ? AND created_at < ?', t.id, from, to),
    files: count('SELECT COUNT(*) n FROM documents WHERE owner_id = ? AND created_at >= ? AND created_at < ?', t.id, from, to),
    lastLogin: t.last_login_at,
  }));
  // Lessons per week for the last 12 weeks of the range (or up to today).
  const end = range.to ? new Date(bounds(range).to.replace(' ', 'T') + 'Z') : new Date();
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const e = new Date(end.getTime() - (11 - i) * 7 * 86400e3);
    const st = new Date(e.getTime() - 7 * 86400e3);
    const iso = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
    return {
      label: fmtDate(iso(st), range.tz).slice(5),
      value: count('SELECT COUNT(*) n FROM sessions WHERE started_at >= ? AND started_at < ?', iso(st), iso(e)),
    };
  });
  const studentsActive = count(
    `SELECT COUNT(DISTINCT student_id) n FROM (
       SELECT p.student_id FROM session_participants p WHERE p.first_joined_at >= ? AND p.first_joined_at < ?
       UNION SELECT s.student_id FROM submissions s WHERE s.updated_at >= ? AND s.updated_at < ?
       UNION SELECT gp.student_id FROM game_players gp WHERE gp.joined_at >= ? AND gp.joined_at < ?)`,
    from,
    to,
    from,
    to,
    from,
    to,
  );
  return {
    range,
    totals: {
      teachers: teachers.filter((t) => t.active).length,
      students: count("SELECT COUNT(*) n FROM users WHERE role = 'student' AND active = 1"),
      studentsActive,
      classes: count('SELECT COUNT(*) n FROM classes WHERE archived = 0'),
      lessons: rows.reduce((n, r) => n + r.lessons, 0),
      questions: rows.reduce((n, r) => n + r.questions, 0),
      answers: rows.reduce((n, r) => n + r.answers, 0),
      activities: rows.reduce((n, r) => n + r.activities, 0),
      quizzes: rows.reduce((n, r) => n + r.quizzes, 0),
    },
    teachers: rows,
    weeks,
  };
}

export function schoolReportExport(r: ReturnType<typeof schoolReport>, school: string): Report {
  const t = r.totals;
  return {
    title: `Usage report: ${school}`,
    subtitle: rangeText(r.range),
    timeZone: r.range.tz,
    summary: [
      { label: 'Active teachers', value: String(t.teachers) },
      { label: 'Students', value: String(t.students) },
      { label: 'Students taking part', value: String(t.studentsActive) },
      { label: 'Classes', value: String(t.classes) },
      { label: 'Live lessons', value: String(t.lessons) },
      { label: 'Questions asked', value: String(t.questions) },
      { label: 'Answers', value: String(t.answers) },
      { label: 'Activities set', value: String(t.activities) },
      { label: 'Quiz games', value: String(t.quizzes) },
    ],
    chart: { title: 'Live lessons per week', unit: 'count', points: r.weeks },
    tables: [
      {
        name: 'Teachers',
        columns: [
          { key: 'name', label: 'Teacher', width: 18 },
          { key: 'login', label: 'Username', width: 12 },
          { key: 'active', label: 'Account', width: 9 },
          { key: 'classes', label: 'Classes', type: 'int', width: 6 },
          { key: 'students', label: 'Students', type: 'int', width: 7 },
          { key: 'lessons', label: 'Lessons', type: 'int', width: 7 },
          { key: 'questions', label: 'Questions', type: 'int', width: 7 },
          { key: 'answers', label: 'Answers', type: 'int', width: 7 },
          { key: 'activities', label: 'Activities', type: 'int', width: 7 },
          { key: 'quizzes', label: 'Quizzes', type: 'int', width: 7 },
          { key: 'files', label: 'Files uploaded', type: 'int', width: 7 },
          { key: 'lastLogin', label: 'Last sign-in', type: 'datetime', width: 12 },
        ],
        rows: r.teachers,
      },
    ],
    notes: [
      'Counts cover the chosen period. Classes and students are current totals. Students taking part joined a lesson, worked on an activity or played a quiz in the period.',
    ],
  };
}
