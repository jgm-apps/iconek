/** Phase 4: pairing a phone as a wireless controller, its limited access, and live control. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test4-'));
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
afterAll(() => {
  realtime.questions.stop();
  realtime.games.stop();
  server.close();
});

const cookieOf = (res: request.Response) => ((res.headers['set-cookie'] as unknown as string[]) ?? []).map((c) => c.split(';')[0]).join('; ');
const connect = (cookie: string, auth?: Record<string, string>) =>
  new Promise<Socket>((resolve, reject) => {
    const s = ioClient(base, { extraHeaders: { cookie }, transports: ['websocket'], auth, reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
const emit = (s: Socket, ev: string, p: unknown) => new Promise<any>((r) => s.emit(ev, p, r));
const next = (s: Socket, ev: string) => new Promise<any>((r) => s.once(ev, r));
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\n4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

describe('wireless controller', () => {
  const teacher = request.agent(app);
  const student = request.agent(app);
  const phone = request.agent(app);
  let tc = '';
  let sc = '';
  let pc = '';
  let classId = 0;
  let sessionId = 0;
  let docId = 0;
  let otherDocId = 0;
  let deviceId = 0;

  it('sets up a teacher, a student and a live session', async () => {
    tc = cookieOf(await teacher.post('/api/auth/register/teacher').send({ name: 'Ms. Remote', login: 'remote.t', password: 'password1' }).expect(201));
    classId = (await teacher.post('/api/classes').send({ name: 'R' }).expect(201)).body.class.id;
    const added = await teacher.post(`/api/classes/${classId}/students`).send({ students: [{ name: 'Sue', login: 'sue' }] }).expect(201);
    sc = cookieOf(await student.post('/api/auth/login').send({ login: 'sue', password: added.body.added[0].tempPassword }).expect(200));
    docId = (await teacher.post('/api/documents').attach('file', PDF, 'a.pdf').expect(201)).body.document.id;
    otherDocId = (await teacher.post('/api/documents').attach('file', PDF, 'b.pdf').expect(201)).body.document.id;
    sessionId = (await teacher.post('/api/sessions').send({ classId, documentId: docId }).expect(201)).body.session.id;
  });

  it('only the session teacher can create pairing codes', async () => {
    await student.post(`/api/sessions/${sessionId}/remote/pair-code`).expect(403);
    await request(app).post(`/api/sessions/${sessionId}/remote/pair-code`).expect(401);
  });

  it('pairs a phone with a short code, once', async () => {
    const pc1 = await teacher.post(`/api/sessions/${sessionId}/remote/pair-code`).expect(201);
    expect(pc1.body.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(pc1.body.expiresAt - Date.now()).toBeGreaterThan(4 * 60 * 1000);
    await phone.post('/api/remote/pair').send({ code: 'AAAAAA' }).expect(400);
    // Typed in lower case with a space still works.
    const code = pc1.body.code.toLowerCase();
    const paired = await phone
      .post('/api/remote/pair')
      .set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile')
      .send({ code: `${code.slice(0, 3)} ${code.slice(3)}` })
      .expect(200);
    expect(paired.body.sessionId).toBe(sessionId);
    pc = cookieOf(paired);
    expect(pc).toMatch(/^ib_remote=/);
    // The code cannot be used twice.
    await request(app).post('/api/remote/pair').send({ code: pc1.body.code }).expect(400);
    const me = await phone.get('/api/remote/me').expect(200);
    expect(me.body).toMatchObject({ sessionId, teacherName: 'Ms. Remote' });
    deviceId = me.body.deviceId;
    const list = await teacher.get(`/api/sessions/${sessionId}/remote`).expect(200);
    expect(list.body.devices).toEqual([expect.objectContaining({ id: deviceId, label: 'iPhone' })]);
  });

  it('pairs with the QR token, and rejects expired codes', async () => {
    const pc2 = await teacher.post(`/api/sessions/${sessionId}/remote/pair-code`).expect(201);
    db.prepare('UPDATE remote_devices SET code_expires_at = ? WHERE pair_token_hash IS NOT NULL').run(Date.now() - 1);
    const expired = await request(app).post('/api/remote/pair').send({ token: pc2.body.token }).expect(400);
    expect(expired.body.error).toMatch(/expired/);
    const pc3 = await teacher.post(`/api/sessions/${sessionId}/remote/pair-code`).expect(201);
    const tablet = request.agent(app);
    await tablet.post('/api/remote/pair').send({ token: pc3.body.token }).expect(200);
    await tablet.post('/api/remote/unpair').expect(200);
    await tablet.get('/api/remote/me').expect(401);
  });

  it('gives the phone access to its own session only', async () => {
    await phone.get('/api/classes').expect(403);
    await phone.get('/api/documents').expect(403);
    await phone.post('/api/sessions').send({ classId }).expect(403);
    await phone.post(`/api/sessions/${sessionId}/remote/pair-code`).expect(403);
    await phone.get(`/api/documents/${docId}/file`).expect(200);
    await phone.get(`/api/documents/${otherDocId}/file`).expect(403);
    await phone.get(`/api/sessions/${sessionId}`).expect(200);
    await phone.get('/api/auth/me').expect(403);
    // Pages and script files are not API calls and are never blocked for a paired phone.
    expect((await phone.get('/assets/pdf.worker.min.mjs')).status).not.toBe(403);
    expect((await phone.get('/remote')).status).not.toBe(403);
  });

  it('controls the live session: pages, questions, and the teacher sees the phone connected', async () => {
    const t = await connect(tc);
    const s = await connect(sc);
    await emit(t, 'session:join', { sessionId });
    await emit(s, 'session:join', { sessionId });
    const devices = next(t, 'remote:devices');
    const p = await connect(pc, { mode: 'remote' });
    const pj = await emit(p, 'session:join', { sessionId });
    expect(pj).toMatchObject({ ok: true, role: 'teacher' });
    expect((await devices)[0]).toMatchObject({ id: deviceId, connected: true });

    const studentPage = next(s, 'page');
    const teacherPage = next(t, 'page');
    expect((await emit(p, 'page:set', { page: 2 })).ok).toBe(true);
    expect(await studentPage).toEqual({ page: 2 });
    expect(await teacherPage).toEqual({ page: 2 });

    const shown = next(t, 'question:teacher');
    const q = await emit(p, 'question:launch', { inline: { type: 'tf', prompt: 'Is the sky blue?', data: { correct: true } } });
    expect(q.run.key).toEqual({ value: true }); // the phone sees the answer key privately
    expect((await shown).runId).toBe(q.run.runId);
    const dismissed = next(t, 'question:dismiss');
    await emit(p, 'question:dismiss', { runId: q.run.runId });
    await dismissed;

    // A phone paired with this session cannot join another one.
    const other = (await teacher.post('/api/sessions').send({ classId: (await teacher.post('/api/classes').send({ name: 'Other' })).body.class.id }).expect(201)).body.session.id;
    expect((await emit(p, 'session:join', { sessionId: other })).ok).toBe(false);

    // Disconnecting the phone from the computer ends its access immediately.
    const revoked = next(p, 'remote:revoked');
    const gone = next(p, 'disconnect');
    await teacher.delete(`/api/sessions/${sessionId}/remote/${deviceId}`).expect(200);
    await revoked;
    await gone;
    await phone.get('/api/remote/me').expect(401);
    await phone.get(`/api/documents/${docId}/file`).expect(401);
    await expect(connect(pc, { mode: 'remote' })).rejects.toThrow();
    t.close();
    s.close();
  });

  it('ends every pairing when the session ends', async () => {
    const pcode = await teacher.post(`/api/sessions/${sessionId}/remote/pair-code`).expect(201);
    const ph = request.agent(app);
    await ph.post('/api/remote/pair').send({ code: pcode.body.code }).expect(200);
    await ph.get('/api/remote/me').expect(200);
    await teacher.post(`/api/sessions/${sessionId}/end`).expect(200);
    await ph.get('/api/remote/me').expect(401);
    await teacher.post(`/api/sessions/${sessionId}/remote/pair-code`).expect(409);
  });

  it('limits guessing of pairing codes', async () => {
    const guesser = request.agent(app);
    let last = 0;
    for (let i = 0; i < 14; i++) last = (await guesser.post('/api/remote/pair').send({ code: `ZZZZZ${i % 10}` })).status;
    expect(last).toBe(429);
  });
});
