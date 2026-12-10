#!/usr/bin/env node
/**
 * Load test: one teacher and many students in a live lesson and a live quiz.
 *
 *   TEACHER=teacher:teacher123 STUDENTS=150 BASE_URL=http://localhost:3001 node scripts/load-test.mjs
 *
 * It creates a class "Load test <time>" with STUDENTS new student accounts (archive it afterwards),
 * then measures sign-in, joining, page changes, drawing, a question and a quiz game.
 * Run it against a test server, not the school's live one.
 */
import { io } from 'socket.io-client';

const BASE = process.env.BASE_URL ?? 'http://localhost:3001';
const [tLogin, tPass] = (process.env.TEACHER ?? 'teacher:teacher123').split(':');
const N = Number(process.env.STUDENTS ?? 150);
const ROUNDS = Number(process.env.ROUNDS ?? 10);

const ms = (t0) => Number((performance.now() - t0).toFixed(1));
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const summary = (xs) => `median ${pct(xs, 50).toFixed(0)} ms · p95 ${pct(xs, 95).toFixed(0)} ms · max ${Math.max(...xs).toFixed(0)} ms`;
const results = [];
const report = (what, value) => {
  results.push([what, value]);
  console.log(`  ${what}: ${value}`);
};

async function call(cookie, method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data.error ?? ''}`);
  const set = res.headers.getSetCookie?.() ?? [];
  return { data, cookie: set.map((c) => c.split(';')[0]).join('; ') };
}
const connect = (cookie) =>
  new Promise((resolve, reject) => {
    const s = io(BASE, { extraHeaders: { cookie }, transports: ['websocket'], reconnection: false });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
const emit = (s, ev, p = {}) => new Promise((r) => s.timeout(30_000).emit(ev, p, (err, res) => r(err ? { ok: false, error: 'timeout' } : res)));
const next = (s, ev, pred = () => true) =>
  new Promise((r) => {
    const h = (x) => {
      if (pred(x)) {
        s.off(ev, h);
        r(x);
      }
    };
    s.on(ev, h);
  });

console.log(`Load test: 1 teacher + ${N} students against ${BASE}\n`);

// ── Setup ─────────────────────────────────────────────
const teacher = (await call(null, 'POST', '/api/auth/login', { login: tLogin, password: tPass })).cookie;
const cls = (await call(teacher, 'POST', '/api/classes', { name: `Load test ${new Date().toISOString().slice(0, 16)}` })).data.class;
const added = [];
let tAdd = performance.now();
for (let i = 0; i < N; i += 200) {
  const batch = Array.from({ length: Math.min(200, N - i) }, (_, j) => ({ name: `Load Student ${i + j + 1}` }));
  added.push(...(await call(teacher, 'POST', `/api/classes/${cls.id}/students`, { students: batch })).data.added);
}
console.log(`Class #${cls.id} with ${added.length} students.\n`);
report(`Teacher adds ${N} new students (accounts and passwords)`, `${ms(tAdd)} ms`);

// ── 1. Everyone signs in at once ─────────────────────
console.log('1. Sign-in');
let t0 = performance.now();
const loginTimes = [];
const cookies = await Promise.all(
  added.map(async (a) => {
    const t = performance.now();
    const c = (await call(null, 'POST', '/api/auth/login', { login: a.login, password: a.tempPassword })).cookie;
    loginTimes.push(ms(t));
    return c;
  }),
);
report(`${N} students sign in at the same moment`, `all done in ${ms(t0)} ms (${summary(loginTimes)})`);

// ── 2. Live lesson ───────────────────────────────────
console.log('2. Live lesson');
const session = (await call(teacher, 'POST', '/api/sessions', { classId: cls.id, title: 'Load test lesson' })).data.session;
const host = await connect(teacher);
await emit(host, 'session:join', { sessionId: session.id });
t0 = performance.now();
const socks = await Promise.all(cookies.map((c) => connect(c)));
report('Open live connections', `${N} in ${ms(t0)} ms`);
t0 = performance.now();
const joins = await Promise.all(socks.map((s) => emit(s, 'session:join', { sessionId: session.id })));
report('Join the lesson', `${joins.filter((j) => j.ok).length}/${N} in ${ms(t0)} ms`);

const fanout = async (label, send, ev) => {
  const times = [];
  for (let r = 0; r < ROUNDS; r++) {
    const t = performance.now();
    const all = Promise.all(socks.map((s) => next(s, ev)));
    await send(r);
    await all;
    times.push(ms(t));
  }
  report(label, summary(times));
};
await fanout('Page change reaches every student', (r) => emit(host, 'page:set', { page: (r % 2) + 1 }), 'page');
await fanout(
  'Pen stroke reaches every student',
  (r) => emit(host, 'stroke:add', { page: 1, stroke: { id: `stroke_load${r}${Date.now()}`, tool: 'pen', color: '#2563eb', width: 4, points: Array.from({ length: 60 }, (_, i) => [i / 60, 0.5 + Math.sin(i / 6) / 5]) } }),
  'stroke:add',
);

// A question: everyone answers within the same second.
t0 = performance.now();
const opened = Promise.all(socks.map((s) => next(s, 'question:open')));
const launch = await emit(host, 'question:launch', { inline: { type: 'mc', prompt: 'Load test: pick one', data: { choices: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }], correct: ['a'] } } });
if (!launch.ok) throw new Error(`question:launch: ${launch.error}`);
const views = await opened;
report('Question appears on every device', `${ms(t0)} ms`);
const runId = views[0].runId;
t0 = performance.now();
const answerTimes = [];
const answers = await Promise.all(
  socks.map(async (s, i) => {
    const t = performance.now();
    const r = await emit(s, 'question:answer', { runId, answer: { choice: 'abc'[i % 3] } });
    answerTimes.push(ms(t));
    return r;
  }),
);
if (answers.some((a) => !a.ok)) console.log('   refused:', answers.find((a) => !a.ok));
report(`${N} answers sent at once`, `${answers.filter((a) => a.ok).length} saved, all in ${ms(t0)} ms (${summary(answerTimes)})`);
await emit(host, 'question:close', { runId });
t0 = performance.now();
const revealed = Promise.all(socks.map((s) => next(s, 'question:reveal')));
await emit(host, 'question:reveal', { runId });
await revealed;
report('Results reach every student', `${ms(t0)} ms`);
await emit(host, 'question:dismiss', { runId });
for (const s of socks) s.close();
host.close();
await call(teacher, 'POST', `/api/sessions/${session.id}/end`, {});

// ── 3. Live quiz ─────────────────────────────────────
console.log('3. Live quiz');
const qids = [];
for (let i = 0; i < 3; i++)
  qids.push(
    (await call(teacher, 'POST', '/api/questions', { type: 'mc', prompt: `Load quiz ${i + 1}`, data: { choices: [{ id: 'a', text: 'Yes' }, { id: 'b', text: 'No' }], correct: ['a'] } })).data
      .question.id,
  );
const quiz = (await call(teacher, 'POST', '/api/quizzes', { title: 'Load test quiz', items: qids.map((questionId) => ({ questionId, timeLimit: 30 })) })).data.quiz;
const game = (await call(teacher, 'POST', `/api/quizzes/${quiz.id}/games`, { classId: cls.id, mode: 'live', settings: { names: 'nicknames' } })).data.game;
const gh = await connect(teacher);
await emit(gh, 'game:join', { gameId: game.id });
const players = await Promise.all(cookies.map((c) => connect(c)));
t0 = performance.now();
const pj = await Promise.all(players.map((s) => emit(s, 'game:join', { gameId: game.id })));
report('Players join the lobby', `${pj.filter((j) => j.ok).length}/${N} in ${ms(t0)} ms`);
const qTimes = [],
  aTimes = [],
  rTimes = [];
for (let round = 0; round < 3; round++) {
  let t = performance.now();
  const shown = Promise.all(players.map((s) => next(s, 'game:player', (x) => x.phase === 'question' && x.round?.index === round)));
  await emit(gh, 'game:next');
  await shown;
  qTimes.push(ms(t));
  await new Promise((r) => setTimeout(r, Number(process.env.GAME_READY_MS ?? 3000) + 100)); // the "get ready" countdown
  t = performance.now();
  const revealedAll = Promise.all(players.map((s) => next(s, 'game:player', (x) => x.phase === 'reveal' && x.round?.index === round)));
  const res = await Promise.all(players.map((s, i) => emit(s, 'game:answer', { index: round, answer: { choice: i % 4 ? 'a' : 'b' } })));
  aTimes.push(ms(t));
  if (res.some((r) => !r.ok)) console.log('   some answers refused:', res.find((r) => !r.ok));
  await revealedAll; // the last answer reveals automatically
  rTimes.push(ms(t));
  await emit(gh, 'game:next'); // leaderboard
}
report('Question appears on every player', summary(qTimes));
report(`${N} answers sent at once`, summary(aTimes));
report('From first answer to everyone seeing the reveal', summary(rTimes));
await emit(gh, 'game:end');
for (const s of players) s.close();
gh.close();

console.log(`\nDone. Archive class "${cls.name}" (#${cls.id}) when you no longer need it.`);
console.log('\n| Measurement | Result |\n|---|---|');
for (const [a, b] of results) console.log(`| ${a} | ${b} |`);
process.exit(0);
