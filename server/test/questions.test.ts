/** Phase 3: question types, scoring, the question bank, placements and live question runs. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test3-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const T = await import('../src/questions/types.js');

const FIX = path.join(import.meta.dirname, 'fixtures');

/* ───────────── Scoring rules ───────────── */
const def = (type: T.QuestionType, data: Record<string, unknown>, points = 2): T.QuestionDef => ({
  type,
  prompt: 'Q',
  image: null,
  data,
  points,
  timeLimit: 0,
  explanation: '',
  settings: { randomize: false, allowRevise: true, showResults: 'on_reveal' },
});
const score = (q: T.QuestionDef, a: unknown) => {
  const v = T.validateAnswer(q, a);
  if ('error' in v) throw new Error(v.error);
  return T.scoreAnswer(q, v.answer);
};
const ch = (...ids: string[]) => ids.map((id) => ({ id, text: id.toUpperCase() }));

describe('question scoring', () => {
  it('scores choice questions', () => {
    const mc = def('mc', { choices: ch('a', 'b', 'c'), correct: ['b'] });
    expect(score(mc, { choice: 'b' })).toEqual({ correct: true, fraction: 1, score: 2 });
    expect(score(mc, { choice: 'a' })?.correct).toBe(false);
    expect(T.validateAnswer(mc, { choice: 'zzz' })).toHaveProperty('error');
    const ms = def('ms', { choices: ch('a', 'b', 'c'), correct: ['a', 'c'] });
    expect(score(ms, { choices: ['c', 'a'] })?.correct).toBe(true);
    expect(score(ms, { choices: ['a'] })?.correct).toBe(false);
    expect(score(def('tf', { correct: false }), { value: false })?.correct).toBe(true);
  });

  it('scores typed answers fairly', () => {
    const short = def('short', { accepted: ['Photosynthesis'], caseSensitive: false });
    expect(score(short, { text: '  photosynthesis ' })?.correct).toBe(true);
    expect(score(short, { text: 'respiration' })?.correct).toBe(false);
    const num = def('numeric', { value: 9.8, tolerance: 0.1, unit: 'm/s²' });
    expect(score(num, { value: 9.75 })?.correct).toBe(true);
    expect(score(num, { value: 10 })?.correct).toBe(false);
    const fill = def('fill', { text: 'Water [[evaporates|evaporate]] and forms [[clouds]].' }, 4);
    expect(score(fill, { blanks: ['Evaporate', 'rain'] })).toEqual({ correct: false, fraction: 0.5, score: 2 });
    expect(score(fill, { blanks: ['evaporates', 'Clouds'] })?.correct).toBe(true);
    expect(T.validateAnswer(fill, { blanks: ['x'] })).toHaveProperty('error');
  });

  it('gives partial credit for matching, ordering and sorting', () => {
    const m = def('matching', { pairs: [ { id: 'p1', left: 'H2O', right: 'Water' }, { id: 'p2', left: 'CO2', right: 'Carbon dioxide' } ] });
    expect(score(m, { pairs: { p1: 'p1', p2: 'p1' } })?.fraction).toBe(0.5);
    const o = def('ordering', { items: ch('x', 'y', 'z') });
    expect(score(o, { order: ['x', 'y', 'z'] })?.correct).toBe(true);
    expect(score(o, { order: ['x', 'z', 'y'] })?.fraction).toBeCloseTo(1 / 3);
    expect(T.validateAnswer(o, { order: ['x', 'x', 'y'] })).toHaveProperty('error');
    const c = def('categorize', {
      categories: [ { id: 'c1', name: 'Living' }, { id: 'c2', name: 'Non-living' } ],
      items: [ { id: 'i1', text: 'Tree', category: 'c1' }, { id: 'i2', text: 'Rock', category: 'c2' } ],
    });
    expect(score(c, { placement: { i1: 'c1', i2: 'c1' } })?.fraction).toBe(0.5);
  });

  it('never marks polls, word clouds, rankings or exit tickets, and leaves open answers to the teacher', () => {
    expect(score(def('poll', { choices: ch('a', 'b'), multiple: false }), { choices: ['a'] })).toBeNull();
    expect(score(def('wordcloud', { maxWords: 2 }), { words: ['sun', 'rain'] })).toBeNull();
    expect(score(def('ranking', { items: ch('a', 'b') }), { order: ['b', 'a'] })).toBeNull();
    expect(score(def('exit', { askConfidence: true }), { text: 'ok', confidence: 3 })).toBeNull();
    expect(score(def('open', { sample: '' }), { text: 'because…' })).toBeNull();
  });

  it('never sends answers to students', () => {
    const qs = [
      def('mc', { choices: ch('a', 'b'), correct: ['b'] }),
      def('short', { accepted: ['secret-answer'], caseSensitive: false }),
      def('numeric', { value: 4242, tolerance: 0, unit: 'kg' }),
      def('fill', { text: 'The [[hiddenword]] here' }),
      def('categorize', { categories: [ { id: 'c1', name: 'A' }, { id: 'c2', name: 'B' } ], items: [ { id: 'i1', text: 'x', category: 'c2' }, { id: 'i2', text: 'y', category: 'c1' } ] }),
    ];
    for (const q of qs) {
      const json = JSON.stringify(T.studentView(q, 99));
      expect(json).not.toMatch(/correct|accepted|secret-answer|4242|hiddenword|"category"/);
    }
    // The order students receive is shuffled, so it does not give the answer away.
    const items = Array.from({ length: 8 }, (_, i) => ({ id: `i${i}`, text: `Item ${i}` }));
    const view = T.studentView(def('ordering', { items }), 12345).data as { items: { id: string }[] };
    expect(view.items.map((i) => i.id)).not.toEqual(items.map((i) => i.id));
  });

  it('summarises a class: choices, word clouds and ranking', () => {
    const poll = def('poll', { choices: ch('a', 'b'), multiple: false });
    expect(T.summarize(poll, [ { studentId: 1, answer: { choices: ['a'] }, correct: null, fraction: null }, { studentId: 2, answer: { choices: ['a'] }, correct: null, fraction: null } ])).toMatchObject({ counts: { a: 2, b: 0 } });
    const wc = T.summarize(def('wordcloud', { maxWords: 2 }), [
      { studentId: 1, answer: { words: ['Sun', 'rain'] }, correct: null, fraction: null },
      { studentId: 2, answer: { words: ['sun '] }, correct: null, fraction: null },
    ]) as { words: { word: string; count: number }[] };
    expect(wc.words[0]).toEqual({ word: 'Sun', count: 2 });
  });
});

/* ───────────── API and live runs ───────────── */
const db = openDb(':memory:');
ensureAdmin(db);
const { app, server, realtime } = createApp(db);
let base = '';
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  realtime.questions.stop();
  realtime.games.stop();
  server.close();
});
const cookieOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const connect = (cookie: string) =>
  new Promise<Socket>((resolve, reject) => {
    const s = ioClient(base, { extraHeaders: { cookie }, transports: ['websocket'] });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
const emit = (s: Socket, ev: string, p: unknown) => new Promise<any>((r) => s.emit(ev, p, r));
const next = (s: Socket, ev: string) => new Promise<any>((r) => s.once(ev, r));
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\n4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

describe('question bank, placements and live questions', () => {
  const teacher = request.agent(app);
  const s1 = request.agent(app);
  const s2 = request.agent(app);
  let tc = '';
  let c1 = '';
  let c2 = '';
  let classId = 0;
  let docId = 0;
  let mcId = 0;
  let videoId = 0;
  let sessionId = 0;

  const mcBody = {
    type: 'mc',
    prompt: 'What does a plant need for photosynthesis?',
    data: { choices: [ { id: 'a', text: 'Sunlight' }, { id: 'b', text: 'Sand' }, { id: 'c', text: 'Salt' } ], correct: ['a'] },
    points: 2,
    explanation: 'Plants use light energy.',
    tags: ['science', 'plants'],
  };

  it('sets up a teacher, class with two students, and a PDF with a video', async () => {
    tc = cookieOf(await teacher.post('/api/auth/register/teacher').send({ name: 'T', login: 'qteacher', password: 'password1' }).expect(201));
    classId = (await teacher.post('/api/classes').send({ name: 'Bio' }).expect(201)).body.class.id;
    const added = await teacher.post(`/api/classes/${classId}/students`).send({ students: [ { name: 'Ann', login: 'ann' }, { name: 'Ben', login: 'ben' } ] }).expect(201);
    c1 = cookieOf(await s1.post('/api/auth/login').send({ login: 'ann', password: added.body.added[0].tempPassword }).expect(200));
    c2 = cookieOf(await s2.post('/api/auth/login').send({ login: 'ben', password: added.body.added[1].tempPassword }).expect(200));
    docId = (await teacher.post('/api/documents').attach('file', PDF, 'lesson.pdf').expect(201)).body.document.id;
    videoId = (await teacher.post(`/api/documents/${docId}/media`).field('page', '2').attach('file', path.join(FIX, 'clip.mp4')).expect(201)).body.media.id;
  });

  it('validates questions with clear messages', async () => {
    const bad = await teacher.post('/api/questions').send({ ...mcBody, data: { choices: mcBody.data.choices, correct: [] } }).expect(400);
    expect(bad.body.error).toMatch(/Mark the correct answer/);
    const noBlank = await teacher.post('/api/questions').send({ type: 'fill', prompt: 'Fill', data: { text: 'no blanks here' } }).expect(400);
    expect(noBlank.body.error).toMatch(/\[\[star\]\]/);
    await s1.post('/api/questions').send(mcBody).expect(403);
  });

  it('builds a searchable question bank', async () => {
    mcId = (await teacher.post('/api/questions').send(mcBody).expect(201)).body.question.id;
    await teacher.post('/api/questions').send({ type: 'poll', prompt: 'Favourite season?', data: { choices: [ { id: 'w', text: 'Winter' }, { id: 's', text: 'Summer' } ] }, tags: ['fun'] }).expect(201);
    const poll = await teacher.get('/api/questions?type=poll').expect(200);
    expect(poll.body.questions).toHaveLength(1);
    expect(poll.body.questions[0].points).toBe(0); // polls are never scored
    const tagged = await teacher.get('/api/questions?tag=plants').expect(200);
    expect(tagged.body.questions.map((q: { id: number }) => q.id)).toEqual([mcId]);
    expect((await teacher.get('/api/questions').expect(200)).body.tags).toEqual(['fun', 'plants', 'science']);
    const dup = await teacher.post(`/api/questions/${mcId}/duplicate`).expect(201);
    expect(dup.body.question.prompt).toBe(mcBody.prompt);
    await teacher.delete(`/api/questions/${dup.body.question.id}`).expect(200);
    const check = await teacher.post('/api/questions/check').send({ question: mcBody, answer: { choice: 'a' } }).expect(200);
    expect(check.body.result.correct).toBe(true);
    const preview = await teacher.post('/api/questions/preview').send(mcBody).expect(200);
    expect(JSON.stringify(preview.body.view)).not.toMatch(/correct/);
  });

  it('uploads question pictures', async () => {
    const img = await teacher.post('/api/questions/images').attach('file', path.join(FIX, 'poster.png')).expect(201);
    await s1.get(img.body.url).expect(200);
    await request(app).get(img.body.url).expect(401);
    await teacher.post('/api/questions/images').attach('file', Buffer.from('not an image'), 'x.png').expect(415);
  });

  let pagePlacement = 0;
  let videoPlacement = 0;
  let timedId = 0;
  it('places questions on pages and at video times', async () => {
    pagePlacement = (await teacher.post(`/api/documents/${docId}/placements`).send({ questionId: mcId, page: 1, required: true }).expect(201)).body.placement.id;
    timedId = (
      await teacher
        .post('/api/questions')
        .send({ type: 'tf', prompt: 'The video showed colours?', data: { correct: true }, timeLimit: 1, settings: { allowRevise: false, randomize: false, showResults: 'on_reveal' }, inBank: false })
        .expect(201)
    ).body.question.id;
    const vp = await teacher.post(`/api/documents/${docId}/placements`).send({ questionId: timedId, page: 1, mediaId: videoId, atSeconds: 3, autoResume: true }).expect(201);
    videoPlacement = vp.body.placement.id;
    expect(vp.body.placement.page).toBe(2); // follows the video's page
    await teacher.post(`/api/documents/${docId}/placements`).send({ questionId: mcId, page: 1, mediaId: videoId }).expect(400);
    await teacher.post(`/api/documents/${docId}/placements`).send({ questionId: mcId, page: 9 }).expect(400);
    const list = await teacher.get(`/api/documents/${docId}/placements`).expect(200);
    expect(list.body.placements.map((p: { id: number }) => p.id)).toEqual([pagePlacement, videoPlacement]);
    // The question stays out of the bank but is still used by the lesson.
    expect((await teacher.get('/api/questions').expect(200)).body.questions.some((q: { id: number }) => q.id === timedId)).toBe(false);
  });

  it('runs a question live: students answer privately, the teacher sees progress, then reveals', async () => {
    sessionId = (await teacher.post('/api/sessions').send({ classId, documentId: docId }).expect(201)).body.session.id;
    const t = await connect(tc);
    const a = await connect(c1);
    const b = await connect(c2);
    const tj = await emit(t, 'session:join', { sessionId });
    expect(tj.questions.placements).toHaveLength(2);
    const aj = await emit(a, 'session:join', { sessionId });
    expect(aj.questions.placements).toEqual([]);
    await emit(b, 'session:join', { sessionId });

    const opened = next(a, 'question:open');
    const launch = await emit(t, 'question:launch', { placementId: pagePlacement });
    expect(launch.ok).toBe(true);
    expect(launch.run.key).toEqual({ choice: 'a' });
    expect(launch.run.required).toBe(true);
    const view = await opened;
    expect(JSON.stringify(view)).not.toMatch(/"correct"|explanation|Plants use light/);
    const runId = view.runId;

    expect((await emit(a, 'question:launch', { questionId: mcId })).ok).toBe(false);
    const prog = next(t, 'question:progress');
    const ans = await emit(a, 'question:answer', { runId, answer: { choice: 'b' } });
    expect(ans).toMatchObject({ ok: true, canRevise: true });
    expect(ans.correct).toBeUndefined(); // not revealed yet
    expect((await prog).summary.answered).toBe(1);
    // Revising is allowed for this question.
    await emit(a, 'question:answer', { runId, answer: { choice: 'a' } });
    expect((await emit(b, 'question:answer', { runId, answer: { choice: 'zzz' } })).ok).toBe(false);
    await emit(b, 'question:answer', { runId, answer: { choice: 'c' } });

    const closed = next(b, 'question:closed');
    await emit(t, 'question:close', { runId });
    await closed;
    const late = await emit(b, 'question:answer', { runId, answer: { choice: 'a' } });
    expect(late.ok).toBe(false);
    expect(late.error).toMatch(/closed/);

    const revA = next(a, 'question:reveal');
    const revB = next(b, 'question:reveal');
    const rev = await emit(t, 'question:reveal', { runId });
    expect(rev.run.summary).toMatchObject({ answered: 2, correct: 1, counts: { a: 1, b: 0, c: 1 } });
    expect(rev.run.notAnswered).toEqual([]);
    const ra = await revA;
    expect(ra.myResult).toMatchObject({ correct: true, score: 2 });
    expect(ra.explanation).toBe('Plants use light energy.');
    expect(ra.classSummary.counts.a).toBe(1);
    expect((await revB).myResult.correct).toBe(false);

    const dismissed = next(a, 'question:dismiss');
    await emit(t, 'question:dismiss', { runId });
    await dismissed;
    const rejoin = await emit(a, 'session:join', { sessionId });
    expect(rejoin.questions.activeRun).toBeNull();
    [t, a, b].forEach((s) => s.close());
  });

  it('closes timed questions automatically and blocks second answers when revising is off', async () => {
    const t = await connect(tc);
    const a = await connect(c1);
    await emit(t, 'session:join', { sessionId });
    await emit(a, 'session:join', { sessionId });
    const opened = next(a, 'question:open');
    await emit(t, 'question:launch', { placementId: videoPlacement });
    const v = await opened;
    expect(v.endsAt).toBeGreaterThan(Date.now());
    expect((await emit(a, 'question:answer', { runId: v.runId, answer: { value: true } })).ok).toBe(true);
    const again = await emit(a, 'question:answer', { runId: v.runId, answer: { value: false } });
    expect(again.error).toMatch(/already answered/);
    const closed = next(a, 'question:closed');
    await closed; // after the 1 s time limit
    t.close();
    a.close();
  });

  it('launches quick polls and lets the teacher mark open answers', async () => {
    const t = await connect(tc);
    const a = await connect(c1);
    const b = await connect(c2);
    await emit(t, 'session:join', { sessionId });
    await emit(a, 'session:join', { sessionId });
    await emit(b, 'session:join', { sessionId });
    const bad = await emit(t, 'question:launch', { inline: { type: 'poll', prompt: 'x', data: { choices: [] } } });
    expect(bad.ok).toBe(false);
    const open = next(a, 'question:open');
    const l = await emit(t, 'question:launch', { inline: { type: 'open', prompt: 'Explain why leaves are green.', data: {}, points: 3 } });
    const runId = (await open).runId;
    expect(l.run.manual).toBe(true);
    await emit(a, 'question:answer', { runId, answer: { text: 'Chlorophyll reflects green light.' } });
    await emit(b, 'question:answer', { runId, answer: { text: 'Because.' } });
    const progress = await new Promise<any>((r) => setTimeout(async () => r((await emit(t, 'question:close', { runId })).run), 300));
    const [ra, rb] = progress.responses;
    expect(ra.correct).toBeNull();
    await emit(t, 'question:mark', { runId, responseId: ra.id, correct: true, feedback: 'Well explained!' });
    const marked = await emit(t, 'question:mark', { runId, responseId: rb.id, correct: false, score: 1 });
    expect(marked.run.summary).toMatchObject({ graded: 2, correct: 1 });
    const rev = next(a, 'question:reveal');
    await emit(t, 'question:reveal', { runId });
    expect((await rev).myResult).toMatchObject({ correct: true, score: 3, feedback: 'Well explained!' });
    [t, a, b].forEach((s) => s.close());
  });

  it('lists every question and answer in the session results', async () => {
    const r = await teacher.get(`/api/sessions/${sessionId}/results`).expect(200);
    expect(r.body.questions).toHaveLength(3);
    expect(r.body.questions[0].responses.map((x: { name: string }) => x.name)).toEqual(['Ann', 'Ben']);
    expect(r.body.questions[2].responses[0].feedback).toBe('Well explained!');
    await s1.get(`/api/sessions/${sessionId}/results`).expect(403);
    const list = await teacher.get('/api/sessions').expect(200);
    expect(list.body.sessions[0].questionCount).toBe(3);
  });

  it('keeps questions used in lessons when removed from the bank', async () => {
    const del = await teacher.delete(`/api/questions/${mcId}`).expect(200);
    expect(del.body.keptInLessons).toBe(true);
    expect((await teacher.get(`/api/documents/${docId}/placements`).expect(200)).body.placements).toHaveLength(2);
  });
});
