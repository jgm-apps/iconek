/** Phase 7: quizzes, live games, scoring, teams, self-paced challenges and results. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test7-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';
process.env.GAME_READY_MS = '60';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { roundPoints, scoreRound, streakBonus, pickNickname } = await import('../src/games/engine.js');

const db = openDb(':memory:');
ensureAdmin(db);
const { app, server, realtime } = createApp(db);
let base = '';
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
const sockets: Socket[] = [];
afterAll(() => {
  for (const s of sockets) s.close();
  realtime.questions.stop();
  realtime.games.stop();
  server.close();
});

const cookieOf = (res: request.Response) => ((res.headers['set-cookie'] as unknown as string[]) ?? []).map((c) => c.split(';')[0]).join('; ');
const connect = (cookie: string) =>
  new Promise<Socket>((resolve, reject) => {
    const s = ioClient(base, { extraHeaders: { cookie }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
const emit = (s: Socket, ev: string, p: unknown = {}) => new Promise<any>((r) => s.emit(ev, p, r));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Resolves with the next state that matches. */
const until = (s: Socket, ev: string, test: (x: any) => boolean) =>
  new Promise<any>((resolve) => {
    const h = (x: any) => {
      if (test(x)) {
        s.off(ev, h);
        resolve(x);
      }
    };
    s.on(ev, h);
  });

describe('scoring rules', () => {
  const item = { questionId: 1, timeLimit: 20, pointsMode: 'standard' as const, def: { type: 'mc' as const, prompt: 'q', data: { choices: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], correct: ['a'] }, points: 1, timeLimit: 0, explanation: '', settings: { randomize: false, allowRevise: true, showResults: 'on_reveal' as const } } };
  const settings = { teams: 0, names: 'real' as const, streakBonus: true, questionOnDevices: true, autoReveal: true, shuffleQuestions: false, music: true };
  it('rewards speed: all points at once, half at the buzzer', () => {
    expect(roundPoints(item, 1, 0)).toBe(1000);
    expect(roundPoints(item, 1, 10000)).toBe(750);
    expect(roundPoints(item, 1, 20000)).toBe(500);
    expect(roundPoints(item, 1, 99999)).toBe(500);
    expect(roundPoints({ ...item, pointsMode: 'double' }, 1, 0)).toBe(2000);
    expect(roundPoints({ ...item, pointsMode: 'none' }, 1, 0)).toBe(0);
    expect(roundPoints(item, 0.5, 0)).toBe(500);
    expect(roundPoints(item, 0, 0)).toBe(0);
  });
  it('streaks build and reset', () => {
    expect([1, 2, 3, 6, 9].map(streakBonus)).toEqual([0, 100, 200, 500, 500]);
    const right = scoreRound(item, { choice: 'a' }, 0, 2, settings);
    expect(right).toMatchObject({ correct: true, streak: 3, points: 1000, bonus: 200 });
    expect(scoreRound(item, { choice: 'b' }, 0, 2, settings)).toMatchObject({ correct: false, streak: 0, points: 0, bonus: 0 });
    expect(scoreRound(item, null, 20000, 4, settings)).toMatchObject({ correct: false, streak: 0, points: 0 });
    expect(scoreRound(item, { choice: 'a' }, 0, 2, { ...settings, streakBonus: false }).bonus).toBe(0);
    const poll = { ...item, def: { ...item.def, type: 'poll' as const, data: { choices: item.def.data.choices, multiple: false } } };
    expect(scoreRound(poll, { choices: ['a'] }, 0, 3, settings)).toMatchObject({ correct: null, points: 0, streak: 3 });
  });
  it('ordering questions are never handed out already in order', async () => {
    const { studentView } = await import('../src/questions/types.js');
    const def = { ...item.def, type: 'ordering' as const, data: { items: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }, { id: 'c', text: 'C' }] } };
    for (let seed = 0; seed < 300; seed++) expect(studentView(def, seed).data.items.map((x: any) => x.id).join('')).not.toBe('abc');
  });
  it('nicknames are unique and friendly', () => {
    const taken = new Set<string>();
    for (let i = 0; i < 60; i++) taken.add(pickNickname(taken));
    expect(taken.size).toBe(60);
    for (const n of taken) expect(n).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  });
});

describe('quiz games', () => {
  const teacher = request.agent(app);
  const other = request.agent(app);
  let tc = '';
  const students: { agent: ReturnType<typeof request.agent>; cookie: string; name: string }[] = [];
  let outsiderCookie = '';
  let classId = 0;
  let quizId = 0;
  const q: Record<string, number> = {};

  it('sets up a class of three and an outsider', async () => {
    tc = cookieOf(await teacher.post('/api/auth/register/teacher').send({ name: 'Ms. Quiz', login: 'quiz.t', password: 'password1' }).expect(201));
    await other.post('/api/auth/register/teacher').send({ name: 'Other', login: 'quiz.o', password: 'password1' }).expect(201);
    classId = (await teacher.post('/api/classes').send({ name: 'Q' }).expect(201)).body.class.id;
    const added = await teacher
      .post(`/api/classes/${classId}/students`)
      .send({ students: [{ name: 'Ava', login: 'ava.q' }, { name: 'Ben', login: 'ben.q' }, { name: 'Cam', login: 'cam.q' }] })
      .expect(201);
    for (const [i, name] of ['Ava', 'Ben', 'Cam'].entries()) {
      const agent = request.agent(app);
      const cookie = cookieOf(await agent.post('/api/auth/login').send({ login: `${name.toLowerCase()}.q`, password: added.body.added[i].tempPassword }).expect(200));
      students.push({ agent, cookie, name });
    }
    const otherClass = (await other.post('/api/classes').send({ name: 'Elsewhere' }).expect(201)).body.class.id;
    const o = await other.post(`/api/classes/${otherClass}/students`).send({ students: [{ name: 'Out', login: 'out.q' }] }).expect(201);
    outsiderCookie = cookieOf(await request(app).post('/api/auth/login').send({ login: 'out.q', password: o.body.added[0].tempPassword }).expect(200));
  });

  it('builds a quiz from bank questions', async () => {
    const mk = async (k: string, body: object) => (q[k] = (await teacher.post('/api/questions').send(body).expect(201)).body.question.id);
    await mk('mc', { type: 'mc', prompt: 'Largest planet?', data: { choices: [{ id: 'a', text: 'Jupiter' }, { id: 'b', text: 'Mars' }], correct: ['a'] } });
    await mk('tf', { type: 'tf', prompt: 'The Sun is a star.', data: { correct: true } });
    await mk('poll', { type: 'poll', prompt: 'Favourite planet?', data: { choices: [{ id: 'a', text: 'Saturn' }, { id: 'b', text: 'Earth' }] } });
    await mk('order', { type: 'ordering', prompt: 'Order from the Sun', data: { items: [{ id: 'm', text: 'Mercury' }, { id: 'v', text: 'Venus' }, { id: 'e', text: 'Earth' }] } });
    await mk('open', { type: 'open', prompt: 'Explain gravity', data: {} });
    // Open answers cannot be used in a game.
    await teacher.post('/api/quizzes').send({ title: 'Bad', items: [{ questionId: q.open, timeLimit: 20 }] }).expect(400);
    await teacher.post('/api/quizzes').send({ title: 'Bad', items: [{ questionId: q.mc, timeLimit: 7 }] }).expect(400);
    const created = await teacher
      .post('/api/quizzes')
      .send({
        title: 'Space quiz',
        items: [
          { questionId: q.mc, timeLimit: 20 },
          { questionId: q.tf, timeLimit: 10, pointsMode: 'double' },
          { questionId: q.poll, timeLimit: 10 },
          { questionId: q.order, timeLimit: 30 },
        ],
      })
      .expect(201);
    quizId = created.body.quiz.id;
    expect(created.body.quiz.items.map((i: any) => i.question.prompt)).toEqual(['Largest planet?', 'The Sun is a star.', 'Favourite planet?', 'Order from the Sun']);
    await other.get(`/api/quizzes/${quizId}`).expect(404);
    expect((await teacher.get('/api/questions').expect(200)).body.questions.find((x: any) => x.id === q.mc).usedIn).toBe(1);
    const dup = await teacher.post(`/api/quizzes/${quizId}/duplicate`).expect(201);
    expect(dup.body.quiz).toMatchObject({ title: 'Space quiz (copy)', questionCount: 4 });
    await teacher.delete(`/api/quizzes/${dup.body.quiz.id}`).expect(200);
  });

  let gameId = 0;
  let host: Socket;
  const players: Socket[] = [];

  it('runs a live game from lobby to podium', async () => {
    const g = await teacher.post(`/api/quizzes/${quizId}/games`).send({ classId, mode: 'live', settings: { names: 'nicknames' } }).expect(201);
    gameId = g.body.game.id;
    const pin = g.body.game.pin;
    // Only one live quiz per class.
    expect((await teacher.post(`/api/quizzes/${quizId}/games`).send({ classId, mode: 'live' }).expect(409)).body.gameId).toBe(gameId);
    // Students join with the same PIN box as lessons.
    expect((await students[0].agent.post('/api/sessions/join').send({ pin }).expect(200)).body.gameId).toBe(gameId);
    await request(app).post('/api/sessions/join').set('Cookie', outsiderCookie).send({ pin }).expect(403);

    host = await connect(tc);
    const h = await emit(host, 'game:join', { gameId });
    expect(h).toMatchObject({ ok: true, role: 'host' });
    expect(h.state.phase).toBe('lobby');
    expect((await emit(host, 'game:next')).ok).toBe(false); // nobody has joined yet

    const outsider = await connect(outsiderCookie);
    expect((await emit(outsider, 'game:join', { gameId })).ok).toBe(false);

    for (const s of students) {
      const sock = await connect(s.cookie);
      players.push(sock);
      const j = await emit(sock, 'game:join', { gameId });
      expect(j).toMatchObject({ ok: true, role: 'player' });
      expect(j.state.me.nickname).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    }
    // Players cannot drive the game.
    expect((await emit(players[0], 'game:next')).ok).toBe(false);

    // Q1: multiple choice. Ava answers fast and right, Ben slower and right, Cam wrong.
    const q1 = until(players[0], 'game:player', (x) => x.phase === 'question' && x.round.index === 0);
    expect((await emit(host, 'game:next')).ok).toBe(true);
    const v1 = await q1;
    expect(v1.round.question.prompt).toBe('Largest planet?');
    expect(v1.round.key).toBeUndefined();
    expect(JSON.stringify(v1)).not.toContain('"correct":["a"]');
    await wait(80);
    expect((await emit(players[0], 'game:answer', { index: 0, answer: { choice: 'a' } })).ok).toBe(true);
    expect((await emit(players[0], 'game:answer', { index: 0, answer: { choice: 'a' } })).ok).toBe(false); // only once
    await wait(400);
    expect((await emit(players[1], 'game:answer', { index: 0, answer: { choice: 'a' } })).ok).toBe(true);
    const revealed = until(host, 'game:host', (x) => x.phase === 'reveal');
    const avaResult = until(players[0], 'game:player', (x) => x.phase === 'reveal');
    expect((await emit(players[2], 'game:answer', { index: 0, answer: { choice: 'b' } })).ok).toBe(true);
    // Everyone answered, so the answer is revealed without waiting for the timer.
    const hr = await revealed;
    expect(hr.reveal).toMatchObject({ key: { choice: 'a' }, correctCount: 2 });
    expect(hr.reveal.summary.counts).toEqual({ a: 2, b: 1 });
    const ar = await avaResult;
    expect(ar.round.result.correct).toBe(true);
    expect(ar.round.result.points).toBeGreaterThan(950);
    expect(ar.round.key).toEqual({ choice: 'a' });

    // Leaderboard: Ava first, then Ben, Cam last with 0.
    const lb = until(host, 'game:host', (x) => x.phase === 'leaderboard');
    await emit(host, 'game:next');
    const board = (await lb).leaderboard;
    expect(board.map((x: any) => x.score > 0)).toEqual([true, true, false]);
    expect(board[0].score).toBeGreaterThan(board[1].score);
    // Nicknames on the shared screen, not real names.
    expect(board.map((x: any) => x.name)).not.toContain('Ava');

    // Q2: true/false for double points. Ava and Cam answer; the teacher ends the question.
    const q2 = until(players[0], 'game:player', (x) => x.phase === 'question' && x.round.index === 1);
    await emit(host, 'game:next');
    await q2;
    expect((await emit(players[0], 'game:answer', { index: 1, answer: { value: true } })).ok).toBe(true);
    expect((await emit(players[2], 'game:answer', { index: 1, answer: { value: true } })).ok).toBe(true);
    // Answers for another question are refused.
    expect((await emit(players[1], 'game:answer', { index: 0, answer: { choice: 'a' } })).ok).toBe(false);
    const benMissed = until(players[1], 'game:player', (x) => x.phase === 'reveal' && x.round.index === 1);
    await emit(host, 'game:extend', { seconds: 15 });
    await emit(host, 'game:next'); // end early
    expect((await benMissed).round.result).toMatchObject({ correct: false, points: 0, timedOut: true });
    const ava = db.prepare("SELECT p.* FROM game_players p JOIN users u ON u.id = p.student_id WHERE u.name = 'Ava'").get() as any;
    expect(ava).toMatchObject({ streak: 2, correct: 2 });
    const avaQ2 = db.prepare('SELECT * FROM game_answers WHERE player_id = ? AND item_index = 1').get(ava.id) as any;
    expect(avaQ2.points).toBeGreaterThan(1900); // double points
    expect(avaQ2.streak_bonus).toBe(100);

    // Q3: poll — no points, streaks kept.
    await emit(host, 'game:next');
    const q3 = until(players[0], 'game:player', (x) => x.phase === 'question' && x.round.index === 2);
    await emit(host, 'game:next');
    await q3;
    await wait(80);
    const r3 = until(host, 'game:host', (x) => x.phase === 'reveal' && x.index === 2);
    for (const p of players) await emit(p, 'game:answer', { index: 2, answer: { choices: ['a'] } });
    await r3;
    expect((db.prepare('SELECT streak FROM game_players WHERE id = ?').get(ava.id) as any).streak).toBe(2);

    // Q4: ordering with partial credit.
    await emit(host, 'game:next');
    const q4 = until(players[1], 'game:player', (x) => x.phase === 'question' && x.round.index === 3);
    await emit(host, 'game:next');
    const v4 = await q4;
    expect(v4.round.question.data.items).toHaveLength(3);
    await wait(80);
    const r4 = until(host, 'game:host', (x) => x.phase === 'reveal' && x.index === 3);
    await emit(players[0], 'game:answer', { index: 3, answer: { order: ['m', 'v', 'e'] } });
    await emit(players[1], 'game:answer', { index: 3, answer: { order: ['m', 'e', 'v'] } });
    await emit(players[2], 'game:answer', { index: 3, answer: { order: ['e', 'v', 'm'] } });
    await r4;
    const benQ4 = db.prepare("SELECT a.* FROM game_answers a JOIN game_players p ON p.id = a.player_id JOIN users u ON u.id = p.student_id WHERE u.name = 'Ben' AND a.item_index = 3").get() as any;
    expect(benQ4.fraction).toBeCloseTo(1 / 3);
    expect(benQ4.points).toBeGreaterThan(0);

    // Last question: next goes to the podium and the game finishes.
    const podium = until(players[0], 'game:player', (x) => x.phase === 'podium');
    await emit(host, 'game:next');
    const pv = await podium;
    expect(pv.podium[0].rank).toBe(1);
    expect(pv.me.rank).toBe(1);
    expect((db.prepare('SELECT status FROM games WHERE id = ?').get(gameId) as any).status).toBe('finished');
    expect((await emit(host, 'game:next')).ok).toBe(false);
  });

  it('gives the teacher full results and a spreadsheet', async () => {
    await other.get(`/api/games/${gameId}/results`).expect(404);
    await students[0].agent.get(`/api/games/${gameId}/results`).expect(403);
    const r = (await teacher.get(`/api/games/${gameId}/results`).expect(200)).body;
    expect(r.players[0].name).toBe('Ava');
    expect(r.players.map((p: any) => p.name).sort()).toEqual(['Ava', 'Ben', 'Cam']);
    expect(r.players[0]).toMatchObject({ rank: 1, correct: 3, graded: 3, answered: 4, bestStreak: 3 });
    expect(r.questions.map((x: any) => [x.answered, x.correct])).toEqual([
      [3, 2],
      [2, 2],
      [3, 0],
      [3, 1],
    ]);
    const csv = await teacher.get(`/api/games/${gameId}/results.csv`).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    const lines = csv.text.replace('﻿', '').split('\r\n');
    expect(lines[0]).toContain('Rank,Student,Nickname,Team,Score');
    expect(lines[1]).toMatch(/^1,Ava,/);
    expect((await teacher.get('/api/games').expect(200)).body.games[0]).toMatchObject({ id: gameId, status: 'finished', players: 3 });
  });

  it('team mode balances teams and averages their scores', async () => {
    const g = await teacher.post(`/api/quizzes/${quizId}/games`).send({ classId, mode: 'live', settings: { teams: 2, autoReveal: false } }).expect(201);
    const id = g.body.game.id;
    await emit(host, 'game:join', { gameId: id });
    for (const p of players) await emit(p, 'game:join', { gameId: id });
    const started = until(host, 'game:host', (x) => x.phase === 'question');
    await emit(host, 'game:next');
    const st = await started;
    const sizes = [0, 1].map((t) => st.players.filter((p: any) => p.team === t).length).sort();
    expect(sizes).toEqual([1, 2]);
    expect(st.teams.map((t: any) => t.name)).toEqual(expect.arrayContaining(['Teal Tigers', 'Coral Comets']));
    await wait(80);
    for (const p of players) await emit(p, 'game:answer', { index: 0, answer: { choice: 'a' } });
    // autoReveal is off: the teacher decides when to reveal.
    expect((db.prepare('SELECT phase FROM games WHERE id = ?').get(id) as any).phase).toBe('question');
    const rev = until(host, 'game:host', (x) => x.phase === 'reveal');
    await emit(host, 'game:next');
    const hv = await rev;
    for (const t of hv.teams) {
      const members = hv.players.filter((p: any) => p.team === t.team);
      expect(t.score).toBe(Math.round(members.reduce((n: number, p: any) => n + p.score, 0) / members.length));
    }
    // Ending early still keeps results.
    await emit(host, 'game:end');
    expect((db.prepare('SELECT status FROM games WHERE id = ?').get(id) as any).status).toBe('finished');
  });

  it('self-paced challenges run on each student’s own clock until the deadline', async () => {
    await teacher.post(`/api/quizzes/${quizId}/games`).send({ classId, mode: 'self' }).expect(400);
    const deadline = new Date(Date.now() + 3600e3).toISOString();
    const g = await teacher.post(`/api/quizzes/${quizId}/games`).send({ classId, mode: 'self', deadline }).expect(201);
    const id = g.body.game.id;
    expect(g.body.game.status).toBe('running');
    const list = (await students[0].agent.get('/api/games').expect(200)).body.games;
    expect(list.find((x: any) => x.id === id)).toMatchObject({ mode: 'self', status: 'running', me: null });
    expect(list.find((x: any) => x.id === id).pin).toBeUndefined();

    const s = players[0];
    const j = await emit(s, 'game:join', { gameId: id });
    expect(j.state.round).toMatchObject({ index: 0, question: null, finished: false });
    // Cannot answer before opening the question.
    expect((await emit(s, 'game:answer', { index: 0, answer: { choice: 'a' } })).ok).toBe(false);
    const o = await emit(s, 'game:open');
    expect(o.state.round.question.prompt).toBe('Largest planet?');
    const a1 = await emit(s, 'game:answer', { index: 0, answer: { choice: 'a' } });
    expect(a1.result).toMatchObject({ correct: true });
    // Time ran out on the second question.
    await emit(s, 'game:open');
    const a2 = await emit(s, 'game:answer', { index: 1, answer: null });
    expect(a2.result).toMatchObject({ correct: false, points: 0 });
    await emit(s, 'game:open');
    await emit(s, 'game:answer', { index: 2, answer: { choices: ['b'] } });
    await emit(s, 'game:open');
    const last = until(s, 'game:player', (x) => x.round?.finished);
    await emit(s, 'game:answer', { index: 3, answer: { order: ['m', 'v', 'e'] } });
    const done = await last;
    expect(done.round.last).toMatchObject({ index: 3, correct: true });
    expect((await emit(s, 'game:open')).ok).toBe(false);
    expect((await students[0].agent.get('/api/games').expect(200)).body.games.find((x: any) => x.id === id).me).toMatchObject({ progress: 4, finished: true });

    // The teacher ends the challenge early; nobody can start it after that.
    await teacher.patch(`/api/games/${id}`).send({ status: 'finished' }).expect(200);
    expect((await emit(players[1], 'game:join', { gameId: id })).ok).toBe(false);
    // A new deadline reopens it.
    await teacher.patch(`/api/games/${id}`).send({ deadline: new Date(Date.now() + 7200e3).toISOString() }).expect(200);
    expect((await emit(players[1], 'game:join', { gameId: id })).ok).toBe(true);
  });

  it('deleting a question used in a quiz keeps the quiz working', async () => {
    const r = await teacher.delete(`/api/questions/${q.tf}`).expect(200);
    expect(r.body.keptInLessons).toBe(true);
    expect((await teacher.get(`/api/quizzes/${quizId}`).expect(200)).body.quiz.items).toHaveLength(4);
  });
});
