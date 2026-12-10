/** Phase 6: activities, the student workspace, live monitoring, help requests and returning work. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test6-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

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
const emit = (s: Socket, ev: string, p: unknown) => new Promise<any>((r) => s.emit(ev, p, r));
const next = (s: Socket, ev: string) => new Promise<any>((r) => s.once(ev, r));
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\n4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const stroke = (id: string, page = 1) => ({ id, page, kind: 'stroke', data: { tool: 'pen', color: '#112233', width: 3, points: [[0.1, 0.1], [0.2, 0.3]] } });

describe('student workspace', () => {
  const teacher = request.agent(app);
  const other = request.agent(app);
  const ann = request.agent(app);
  const ben = request.agent(app);
  let tc = '';
  let ac = '';
  let bc = '';
  let classId = 0;
  let docId = 0;
  let asgId = 0;
  let blankId = 0;
  let annSub = 0;
  let tSock: Socket;
  let aSock: Socket;

  it('sets up a class with two students', async () => {
    tc = cookieOf(await teacher.post('/api/auth/register/teacher').send({ name: 'Mr. Work', login: 'work.t', password: 'password1' }).expect(201));
    await other.post('/api/auth/register/teacher').send({ name: 'Other', login: 'other.t', password: 'password1' }).expect(201);
    classId = (await teacher.post('/api/classes').send({ name: 'W' }).expect(201)).body.class.id;
    const added = await teacher
      .post(`/api/classes/${classId}/students`)
      .send({ students: [{ name: 'Ann', login: 'ann.w' }, { name: 'Ben', login: 'ben.w' }] })
      .expect(201);
    ac = cookieOf(await ann.post('/api/auth/login').send({ login: 'ann.w', password: added.body.added[0].tempPassword }).expect(200));
    bc = cookieOf(await ben.post('/api/auth/login').send({ login: 'ben.w', password: added.body.added[1].tempPassword }).expect(200));
    docId = (await teacher.post('/api/documents').attach('file', PDF, 'sheet.pdf').expect(201)).body.document.id;
  });

  it('creates activities from a file or from blank pages', async () => {
    await teacher.post('/api/assignments').send({ classId, title: 'Nothing' }).expect(400);
    await other.post('/api/assignments').send({ classId, title: 'Not mine', blankPages: 1 }).expect(403);
    const a = await teacher.post('/api/assignments').send({ classId, title: 'Forces sheet', instructions: 'Label the arrows.', documentId: docId }).expect(201);
    asgId = a.body.assignment.id;
    expect(a.body.assignment.pageCount).toBe(2);
    expect(a.body.assignment.document.id).toBe(docId);
    const b = await teacher.post('/api/assignments').send({ classId, title: 'Graph practice', blankPages: 3, background: 'graph' }).expect(201);
    blankId = b.body.assignment.id;
    expect(b.body.assignment).toMatchObject({ pageCount: 3, background: 'graph', document: null });
    const list = await teacher.get('/api/assignments').expect(200);
    expect(list.body.assignments.map((x: any) => x.title)).toEqual(['Graph practice', 'Forces sheet']);
    expect(list.body.assignments[0].students).toBe(2);
    await other.get(`/api/assignments/${asgId}/monitor`).expect(403);
  });

  it('students see their activities and the worksheet file', async () => {
    const mine = await ann.get('/api/my/assignments').expect(200);
    expect(mine.body.assignments).toHaveLength(2);
    expect(mine.body.assignments[0].submission).toBeNull();
    await ann.get(`/api/documents/${docId}/file`).expect(200);
    await teacher.get('/api/my/assignments').expect(403);
    const opened = await ann.post(`/api/my/assignments/${asgId}/open`).expect(200);
    annSub = opened.body.submission.submissionId;
    expect(opened.body.submission.status).toBe('in_progress');
    expect(opened.body.items).toEqual([]);
    // Opening again returns the same copy.
    expect((await ann.post(`/api/my/assignments/${asgId}/open`).expect(200)).body.submission.submissionId).toBe(annSub);
  });

  it('saves work live and shows it on the teacher monitor', async () => {
    tSock = await connect(tc);
    aSock = await connect(ac);
    const bSock = await connect(bc);
    const mon = await emit(tSock, 'work:monitor', { assignmentId: asgId });
    expect(mon.ok).toBe(true);
    expect((await emit(aSock, 'work:monitor', { assignmentId: asgId })).ok).toBe(false);
    const j = await emit(aSock, 'work:join', { submissionId: annSub });
    expect(j).toMatchObject({ ok: true, role: 'student', items: [] });
    // Another student cannot open Ann's work.
    expect(await emit(bSock, 'work:join', { submissionId: annSub })).toMatchObject({ ok: false });
    expect((await emit(bSock, 'work:put', { submissionId: annSub, item: stroke('bens-stroke') })).ok).toBe(false);

    const seen = next(tSock, 'work:put');
    const summary = next(tSock, 'work:summary');
    const put = await emit(aSock, 'work:put', { submissionId: annSub, item: stroke('ann-stroke-1') });
    expect(put.ok).toBe(true);
    expect((await seen).item).toMatchObject({ id: 'ann-stroke-1', author: 'student', kind: 'stroke' });
    expect((await summary).itemCount).toBe(1);

    for (const item of [
      { id: 'ann-text-1', page: 2, kind: 'text', data: { x: 0.1, y: 0.2, w: 0.4, text: 'Friction', size: 18, color: '#000000' } },
      { id: 'ann-math-1', page: 2, kind: 'math', data: { x: 0.5, y: 0.5, latex: '\\frac{F}{m}=a', size: 20, color: '#000000' } },
      { id: 'ann-graph-1', page: 1, kind: 'graph', data: { x: 0.1, y: 0.4, w: 0.5, h: 0.4, xmin: -5, xmax: 5, ymin: -5, ymax: 5, fns: [{ expr: 'x^2-1', color: '#2255cc' }], points: [[1, 0]] } },
      { id: 'ann-shape-1', page: 1, kind: 'shape', data: { shape: 'arrow', x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.1, color: '#cc0000', width: 3 } },
    ])
      expect((await emit(aSock, 'work:put', { submissionId: annSub, item })).ok).toBe(true);
    // Bad data, a page that does not exist and teacher-only marks are refused.
    expect((await emit(aSock, 'work:put', { submissionId: annSub, item: { id: 'bad-text-1', page: 1, kind: 'text', data: { x: 'a' } } })).ok).toBe(false);
    expect((await emit(aSock, 'work:put', { submissionId: annSub, item: stroke('ann-page-9', 9) })).ok).toBe(false);
    const stamp = { id: 'ann-stamp-1', page: 1, kind: 'stamp', data: { x: 0.5, y: 0.5, stamp: 'check', color: '#00aa00' } };
    expect(await emit(aSock, 'work:put', { submissionId: annSub, item: stamp })).toMatchObject({ ok: false, error: 'Only teachers can add that.' });

    const m = await teacher.get(`/api/assignments/${asgId}/monitor`).expect(200);
    const annRow = m.body.students.find((s: any) => s.name === 'Ann');
    expect(annRow.items).toHaveLength(5);
    expect(annRow.submission).toMatchObject({ status: 'in_progress', itemCount: 5, pagesTouched: 2 });
    expect(m.body.students.find((s: any) => s.name === 'Ben').submission).toBeNull();

    // Undo: the student removes their own item.
    expect((await emit(aSock, 'work:del', { submissionId: annSub, id: 'ann-shape-1' })).ok).toBe(true);
    bSock.close();
  });

  it('pictures and recordings are stored privately', async () => {
    await ann.post('/api/work/files').field('submissionId', String(annSub)).attach('file', Buffer.from('not an image'), 'x.txt').expect(415);
    await ben.post('/api/work/files').field('submissionId', String(annSub)).attach('file', PNG, 'p.png').expect(403);
    const up = await ann.post('/api/work/files').field('submissionId', String(annSub)).attach('file', PNG, 'p.png').expect(201);
    expect(up.body.mime).toBe('image/png');
    const item = { id: 'ann-img-1', page: 1, kind: 'image', data: { x: 0.6, y: 0.1, w: 0.2, h: 0.2, file: up.body.file } };
    expect((await emit(aSock, 'work:put', { submissionId: annSub, item })).ok).toBe(true);
    await ann.get(up.body.url).expect(200).expect('Content-Type', 'image/png');
    await teacher.get(up.body.url).expect(200);
    await ben.get(up.body.url).expect(404);
  });

  it('a raised hand reaches the teacher, who can answer it', async () => {
    const list = next(tSock, 'help:list');
    const r = await emit(aSock, 'help:raise', { submissionId: annSub, note: 'Stuck on question 2' });
    expect(r.ok).toBe(true);
    const help = await list;
    expect(help).toHaveLength(1);
    expect(help[0]).toMatchObject({ name: 'Ann', note: 'Stuck on question 2', submissionId: annSub });
    // Raising again only updates the note.
    expect((await emit(aSock, 'help:raise', { submissionId: annSub, note: 'Question 2 please' })).id).toBe(r.id);
    expect((await teacher.get('/api/assignments').expect(200)).body.assignments.find((a: any) => a.id === asgId).help).toBe(1);
    const answered = next(aSock, 'help:answered');
    expect((await emit(tSock, 'help:resolve', { id: r.id })).ok).toBe(true);
    expect((await answered).id).toBe(r.id);
    expect((await teacher.get(`/api/assignments/${asgId}/monitor`).expect(200)).body.help).toEqual([]);
  });

  it('teacher marks and comments sit on their own layer', async () => {
    const seen = next(aSock, 'work:put');
    const stamp = { id: 'tch-stamp-1', page: 1, kind: 'stamp', data: { x: 0.5, y: 0.5, stamp: 'star', color: '#e0a000' } };
    expect((await emit(tSock, 'work:put', { submissionId: annSub, item: stamp })).ok).toBe(true);
    expect((await seen).item.author).toBe('teacher');
    const comment = { id: 'tch-comment-1', page: 2, kind: 'comment', data: { x: 0.2, y: 0.6, text: 'Check the units.' } };
    expect((await emit(tSock, 'work:put', { submissionId: annSub, item: comment })).ok).toBe(true);
    // Neither side can change or delete the other's items.
    expect((await emit(aSock, 'work:put', { submissionId: annSub, item: { ...stroke('tch-stamp-1') } })).ok).toBe(false);
    await emit(aSock, 'work:del', { submissionId: annSub, id: 'tch-stamp-1' });
    expect((await emit(tSock, 'work:put', { submissionId: annSub, item: stroke('ann-stroke-1') })).ok).toBe(false);
    await emit(tSock, 'work:del', { submissionId: annSub, id: 'ann-stroke-1' });
    const ids = (await emit(aSock, 'work:join', { submissionId: annSub })).items.map((i: any) => i.id);
    expect(ids).toContain('tch-stamp-1');
    expect(ids).toContain('ann-stroke-1');
  });

  it('submit locks the work; return with feedback reopens it (workflow E)', async () => {
    await ben.post(`/api/my/assignments/${asgId}/submit`).expect(400);
    const sub = await ann.post(`/api/my/assignments/${asgId}/submit`).expect(200);
    expect(sub.body.submission.status).toBe('submitted');
    expect(await emit(aSock, 'work:put', { submissionId: annSub, item: stroke('ann-late-1') })).toMatchObject({ ok: false });

    const status = next(aSock, 'work:status');
    const ret = await teacher.post(`/api/assignments/${asgId}/submissions/${annSub}/feedback`).send({ feedback: 'Good start. Add units to Q2.', returnToStudent: true }).expect(200);
    expect(ret.body.submission.status).toBe('returned');
    expect(await status).toMatchObject({ status: 'returned', feedback: 'Good start. Add units to Q2.' });

    const fb = await ann.get('/api/my/feedback').expect(200);
    expect(fb.body.work[0]).toMatchObject({ title: 'Forces sheet', feedback: 'Good start. Add units to Q2.', unread: true, marks: 2 });
    const mine = (await ann.get('/api/my/assignments').expect(200)).body.assignments.find((a: any) => a.id === asgId);
    expect(mine.submission).toMatchObject({ status: 'returned', hasFeedback: true, feedbackUnread: true });
    // Opening marks the feedback as read, and the student can revise and hand in again.
    await ann.post(`/api/my/assignments/${asgId}/open`).expect(200);
    expect((await ann.get('/api/my/feedback').expect(200)).body.work[0].unread).toBe(false);
    expect((await emit(aSock, 'work:put', { submissionId: annSub, item: stroke('ann-fix-1', 2) })).ok).toBe(true);
    expect((await ann.post(`/api/my/assignments/${asgId}/submit`).expect(200)).body.submission.status).toBe('submitted');
  });

  it('closing an activity stops new work', async () => {
    const note = next(aSock, 'work:assignment');
    await teacher.patch(`/api/assignments/${asgId}`).send({ status: 'closed' }).expect(200);
    expect(await note).toMatchObject({ assignmentId: asgId, status: 'closed' });
    await ben.post(`/api/my/assignments/${asgId}/open`).expect(409);
    await teacher.patch(`/api/assignments/${asgId}`).send({ status: 'open' }).expect(200);
  });

  it('opens an activity during a live lesson, with help from the lesson', async () => {
    const sessionId = (await teacher.post('/api/sessions').send({ classId, documentId: docId }).expect(201)).body.session.id;
    const tj = await emit(tSock, 'session:join', { sessionId });
    expect(tj).toMatchObject({ ok: true, help: [] });
    expect(tj.state.workspace).toBeNull();
    const bSock = await connect(bc);
    expect((await emit(bSock, 'session:join', { sessionId })).myHelp).toBeNull();
    expect((await emit(bSock, 'workspace:open', { assignmentId: blankId })).ok).toBe(false);

    const ws = next(bSock, 'workspace');
    expect((await emit(tSock, 'workspace:open', { assignmentId: blankId })).ok).toBe(true);
    expect((await ws).workspace).toMatchObject({ assignmentId: blankId, title: 'Graph practice', pageCount: 3 });
    expect((await emit(bSock, 'session:join', { sessionId })).state.workspace.assignmentId).toBe(blankId);

    // A hand raised from the lesson (not from a worksheet) shows in the presenter's list.
    const list = next(tSock, 'help:list');
    const h = await emit(bSock, 'help:raise', { sessionId });
    expect(h.ok).toBe(true);
    expect((await list)[0]).toMatchObject({ name: 'Ben', sessionId });
    expect((await emit(bSock, 'session:join', { sessionId })).myHelp).toBe(h.id);
    // The student can lower their own hand.
    expect((await emit(bSock, 'help:resolve', { id: h.id })).ok).toBe(true);

    const closed = next(bSock, 'workspace');
    await emit(tSock, 'workspace:close', {});
    expect((await closed).workspace).toBeNull();
    bSock.close();
    await teacher.post(`/api/sessions/${sessionId}/end`).expect(200);
  });

  it('drawing, maths and photo questions', async () => {
    const check = (question: unknown, answer: unknown) => teacher.post('/api/questions/check').send({ question, answer }).expect(200).then((r) => r.body);
    const math = { type: 'math', prompt: 'Speed?', data: { accepted: ['\\frac{d}{t}'] } };
    expect((await check(math, { latex: '\\dfrac{d}{t}' })).result).toMatchObject({ correct: true });
    expect((await check(math, { latex: '\\left( \\frac d t \\right)' })).result).toMatchObject({ correct: false });
    expect((await check({ ...math, data: { accepted: ['x^{2}+2\\cdot x'] } }, { latex: 'x^2 + 2 \\times x' })).result).toMatchObject({ correct: true });
    // Without accepted answers the teacher marks it.
    expect((await check({ ...math, data: {} }, { latex: 'v=12' })).result).toBeNull();
    const drawing = { type: 'drawing', prompt: 'Draw a circuit', data: { background: 'grid' } };
    expect((await check(drawing, { strokes: [] })).error).toBe('Draw your answer first.');
    expect(await check(drawing, { strokes: [{ color: '#000000', width: 3, points: [[0.1, 0.1], [0.5, 0.5]] }] })).toMatchObject({ ok: true, result: null });
    expect((await check({ type: 'photo', prompt: 'Photo of your model', data: {} }, { file: 'nope' })).error).toBe('Add a photo first.');

    // A photo answer in a live lesson must be the student's own upload from that lesson.
    const sessionId = (await teacher.post('/api/sessions').send({ classId, documentId: docId }).expect(201)).body.session.id;
    const photoQ = (await teacher.post('/api/questions').send({ type: 'photo', prompt: 'Show your model', data: {} }).expect(201)).body.question.id;
    await emit(tSock, 'session:join', { sessionId });
    const bSock = await connect(bc);
    await emit(bSock, 'session:join', { sessionId });
    const run = (await emit(tSock, 'question:launch', { questionId: photoQ })).run;
    const annUp = await ann.post('/api/work/files').field('sessionId', String(sessionId)).attach('file', PNG, 'p.png').expect(201);
    expect((await emit(bSock, 'question:answer', { runId: run.runId, answer: { file: annUp.body.file } })).ok).toBe(false);
    const benUp = await ben.post('/api/work/files').field('sessionId', String(sessionId)).attach('file', PNG, 'p.png').expect(201);
    expect((await emit(bSock, 'question:answer', { runId: run.runId, answer: { file: benUp.body.file } })).ok).toBe(true);
    await teacher.get(benUp.body.url).expect(200);
    await teacher.post(`/api/sessions/${sessionId}/end`).expect(200);
    bSock.close();
  });

  it('deleting an activity removes the students’ work', async () => {
    await other.delete(`/api/assignments/${asgId}`).expect(403);
    await teacher.delete(`/api/assignments/${asgId}`).expect(200);
    expect((db.prepare('SELECT COUNT(*) n FROM work_items').get() as { n: number }).n).toBe(0);
    await ann.get(`/api/documents/${docId}/file`).expect(404);
  });
});
