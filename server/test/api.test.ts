import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

const db = openDb(':memory:');
ensureAdmin(db);
const { app, server } = createApp(db);
let base = '';

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
});

function agent() {
  return request.agent(app);
}
function cookieOf(res: request.Response) {
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\n4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\n' +
    'trailer<</Root 1 0 R>>\n%%EOF\n',
);

describe('platform foundation', () => {
  const teacher = agent();
  const student = agent();
  const outsider = agent();
  const admin = agent();
  let classId = 0;
  let joinCode = '';
  let docId = 0;
  let sessionId = 0;
  let pin = '';
  let studentLogin = '';
  let studentPassword = '';
  let teacherCookie = '';
  let studentCookie = '';

  it('rejects unauthenticated access', async () => {
    await request(app).get('/api/classes').expect(401);
  });

  it('lets a teacher register and sign in', async () => {
    const res = await teacher
      .post('/api/auth/register/teacher')
      .send({ name: 'Ms. Ha', login: 'ms.ha@school.edu', password: 'secret-123' })
      .expect(201);
    expect(res.body.user.role).toBe('teacher');
    const login = await teacher.post('/api/auth/login').send({ login: 'MS.HA@school.edu', password: 'secret-123' }).expect(200);
    teacherCookie = cookieOf(login);
    await teacher.get('/api/auth/me').expect(200);
  });

  it('rejects a wrong password with a clear message', async () => {
    const res = await request(app).post('/api/auth/login').send({ login: 'ms.ha@school.edu', password: 'nope' }).expect(401);
    expect(res.body.error).toMatch(/do not match/);
  });

  it('blocks teachers from admin routes', async () => {
    await teacher.get('/api/admin/users').expect(403);
  });

  it('creates a class and adds students with temporary passwords', async () => {
    const c = await teacher.post('/api/classes').send({ name: '8A Science', subject: 'Science', grade: '8' }).expect(201);
    classId = c.body.class.id;
    joinCode = c.body.class.joinCode;
    expect(joinCode).toMatch(/^[A-Z2-9]{6}$/);
    const added = await teacher
      .post(`/api/classes/${classId}/students`)
      .send({ students: [{ name: 'Nguyễn Văn An' }, { name: 'Bao Le' }] })
      .expect(201);
    expect(added.body.added).toHaveLength(2);
    studentLogin = added.body.added[0].login;
    studentPassword = added.body.added[0].tempPassword;
    expect(studentLogin).toBe('nguyen.van.an');
  });

  it('lets a student sign in, change their password and see their class', async () => {
    const res = await student.post('/api/auth/login').send({ login: studentLogin, password: studentPassword }).expect(200);
    expect(res.body.user.mustChangePassword).toBe(true);
    await student
      .post('/api/auth/change-password')
      .send({ currentPassword: studentPassword, newPassword: 'my-new-pass' })
      .expect(200);
    const relog = await student.post('/api/auth/login').send({ login: studentLogin, password: 'my-new-pass' }).expect(200);
    studentCookie = cookieOf(relog);
    const classes = await student.get('/api/classes').expect(200);
    expect(classes.body.classes.map((c: { id: number }) => c.id)).toEqual([classId]);
    const detail = await student.get(`/api/classes/${classId}`).expect(200);
    expect(detail.body.class.joinCode).toBeUndefined();
    expect(detail.body.students).toBeUndefined();
  });

  it('lets a student self-register with a class code', async () => {
    const res = await outsider
      .post('/api/auth/register/student')
      .send({ name: 'Chloe', login: 'chloe', password: 'password1', classCode: joinCode.toLowerCase() })
      .expect(201);
    expect(res.body.user.role).toBe('student');
  });

  it('validates uploads by content, not extension', async () => {
    await teacher.post('/api/documents').attach('file', Buffer.from('hello'), 'notes.pdf').expect(415);
    const ppt = await teacher.post('/api/documents').attach('file', Buffer.from('PK..'), 'deck.pptx').expect(415);
    expect(ppt.body.error).toMatch(/could not be read/);
    const ok = await teacher.post('/api/documents').attach('file', PDF, 'lesson.pdf').expect(201);
    docId = ok.body.document.id;
    expect(ok.body.document.pageCount).toBe(2);
    expect(ok.body.document.title).toBe('lesson');
  });

  it('keeps documents private until presented', async () => {
    await student.get(`/api/documents/${docId}/file`).expect(404);
  });

  it('starts a live session with a 6-digit PIN and prevents duplicates', async () => {
    const res = await teacher.post('/api/sessions').send({ classId, documentId: docId }).expect(201);
    sessionId = res.body.session.id;
    pin = res.body.session.pin;
    expect(pin).toMatch(/^[1-9]\d{5}$/);
    const dup = await teacher.post('/api/sessions').send({ classId }).expect(409);
    expect(dup.body.sessionId).toBe(sessionId);
  });

  it('lets an enrolled student join by PIN and open the document', async () => {
    const res = await student.post('/api/sessions/join').send({ pin }).expect(200);
    expect(res.body.sessionId).toBe(sessionId);
    const s = await student.get(`/api/sessions/${sessionId}`).expect(200);
    expect(s.body.session.pin).toBeUndefined();
    expect(s.body.role).toBe('student');
    await student.get(`/api/documents/${docId}/file`).expect(200).expect('Content-Type', /pdf/);
  });

  it('rejects students who are not in the class', async () => {
    const other = agent();
    await admin.post('/api/auth/login').send({ login: 'admin', password: 'admin-pass-123' }).expect(200);
    const created = await admin.post('/api/admin/users').send({ name: 'Zed Outsider', role: 'student' }).expect(201);
    await other.post('/api/auth/login').send({ login: created.body.user.login, password: created.body.tempPassword }).expect(200);
    await other.post('/api/sessions/join').send({ pin }).expect(403);
    await other.post('/api/sessions/join').send({ pin: '000000' }).expect(404);
  });

  it('synchronises pages, annotations and modes in real time', async () => {
    const connect = (cookie: string) =>
      new Promise<Socket>((resolve, reject) => {
        const s = ioClient(base, { extraHeaders: { cookie }, transports: ['websocket'] });
        s.on('connect', () => resolve(s));
        s.on('connect_error', reject);
      });
    const emit = (s: Socket, ev: string, p: unknown) => new Promise<any>((r) => s.emit(ev, p, r));
    const next = (s: Socket, ev: string) => new Promise<any>((r) => s.once(ev, r));

    const t = await connect(teacherCookie);
    const st = await connect(studentCookie);
    const tj = await emit(t, 'session:join', { sessionId });
    expect(tj.ok).toBe(true);
    expect(tj.role).toBe('teacher');

    const presence = next(t, 'presence');
    const sj = await emit(st, 'session:join', { sessionId });
    expect(sj.ok).toBe(true);
    expect(sj.state.pin).toBeUndefined();
    expect((await presence).onlineCount).toBe(1);

    const page = next(st, 'page');
    expect((await emit(t, 'page:set', { page: 99 })).page).toBe(2);
    expect(await page).toEqual({ page: 2 });

    const stroke = { id: 'stroke_abc123', tool: 'pen', color: '#e11d48', width: 4, points: [[0.1, 0.1], [0.5, 0.5]] };
    const added = next(st, 'stroke:add');
    expect((await emit(t, 'stroke:add', { page: 2, stroke })).ok).toBe(true);
    expect((await added).stroke.id).toBe('stroke_abc123');

    // Students cannot control the session.
    const denied = await emit(st, 'page:set', { page: 1 });
    expect(denied.ok).toBe(false);

    const mode = next(st, 'mode');
    await emit(t, 'mode:set', { mode: 'independent' });
    expect((await mode).mode).toBe('independent');

    // Late joiners get the full state, including annotations.
    const state = await teacher.get(`/api/sessions/${sessionId}`).expect(200);
    expect(state.body.session.currentPage).toBe(2);
    expect(state.body.session.strokes['2']).toHaveLength(1);

    const ended = next(st, 'session:ended');
    await teacher.post(`/api/sessions/${sessionId}/end`).expect(200);
    expect((await ended).sessionId).toBe(sessionId);
    expect((await emit(st, 'session:join', { sessionId })).ok).toBe(false);
    t.close();
    st.close();
  });

  it('gives admins usage stats and an activity log', async () => {
    const o = await admin.get('/api/admin/overview').expect(200);
    expect(o.body.stats.teachers).toBe(1);
    expect(o.body.stats.classes).toBe(1);
    const a = await admin.get('/api/admin/activity').expect(200);
    expect(a.body.activity.some((x: { action: string }) => x.action === 'session_start')).toBe(true);
  });

  it('protects the last administrator and can disable teacher sign-up', async () => {
    const me = await admin.get('/api/auth/me');
    await admin.patch(`/api/admin/users/${me.body.user.id}`).send({ active: false }).expect(400);
    await admin.put('/api/admin/settings').send({ allow_teacher_signup: 'false' }).expect(200);
    await request(app)
      .post('/api/auth/register/teacher')
      .send({ name: 'X', login: 'xteacher', password: 'password1' })
      .expect(403);
  });

  it('signs out deactivated users immediately', async () => {
    const users = await admin.get('/api/admin/users?q=chloe').expect(200);
    await admin.patch(`/api/admin/users/${users.body.users[0].id}`).send({ active: false }).expect(200);
    await outsider.get('/api/auth/me').expect(401);
  });
});
