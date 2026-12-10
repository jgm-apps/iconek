/** Classroom tools: class points. */
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test-pts-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const db = openDb(':memory:');
ensureAdmin(db);
const { app, realtime } = createApp(db);
afterAll(() => realtime.close());

describe('class points', () => {
  const teacher = request.agent(app);
  const other = request.agent(app);
  const ann = request.agent(app);
  let classId = 0;
  let ids: number[] = [];

  it('starts at zero for every student', async () => {
    await teacher.post('/api/auth/register/teacher').send({ name: 'Ms. Pts', login: 'pts.t', password: 'password1' }).expect(201);
    await other.post('/api/auth/register/teacher').send({ name: 'Other', login: 'pts.o', password: 'password1' }).expect(201);
    classId = (await teacher.post('/api/classes').send({ name: 'Year 5' }).expect(201)).body.class.id;
    const added = await teacher.post(`/api/classes/${classId}/students`).send({ students: [{ name: 'Ann' }, { name: 'Ben' }, { name: 'Cam' }] }).expect(201);
    ids = added.body.added.map((a: { id: number }) => a.id);
    await ann.post('/api/auth/login').send({ login: added.body.added[0].login, password: added.body.added[0].tempPassword }).expect(200);
    const r = await teacher.get(`/api/classes/${classId}/points`).expect(200);
    expect(r.body.students.map((s: { name: string; points: number }) => [s.name, s.points])).toEqual([
      ['Ann', 0],
      ['Ben', 0],
      ['Cam', 0],
    ]);
  });

  it('awards and takes away points with a reason, and can undo one award', async () => {
    await teacher.post(`/api/classes/${classId}/points`).send({ studentIds: [ids[0], ids[1]], points: 1, reason: 'Teamwork' }).expect(201);
    await teacher.post(`/api/classes/${classId}/points`).send({ studentIds: [ids[0]], points: 2 }).expect(201);
    const after = await teacher.post(`/api/classes/${classId}/points`).send({ studentIds: [ids[1]], points: -1 }).expect(201);
    expect(after.body.students.find((s: { id: number }) => s.id === ids[0]).points).toBe(3);
    expect(after.body.students.find((s: { id: number }) => s.id === ids[1]).points).toBe(0);
    const r = await teacher.get(`/api/classes/${classId}/points`).expect(200);
    expect(r.body.recent[0]).toMatchObject({ name: 'Ben', points: -1 });
    expect(r.body.recent.at(-1)).toMatchObject({ reason: 'Teamwork' });
    const undone = await teacher.delete(`/api/classes/${classId}/points/${r.body.recent[0].id}`).expect(200);
    expect(undone.body.students.find((s: { id: number }) => s.id === ids[1]).points).toBe(1);
  });

  it('checks the input and who is asking', async () => {
    await teacher.post(`/api/classes/${classId}/points`).send({ studentIds: [ids[0]], points: 0 }).expect(400);
    await teacher.post(`/api/classes/${classId}/points`).send({ studentIds: [ids[0]], points: 50 }).expect(400);
    await teacher.post(`/api/classes/${classId}/points`).send({ studentIds: [999999], points: 1 }).expect(400);
    await other.get(`/api/classes/${classId}/points`).expect(403);
    await other.post(`/api/classes/${classId}/points`).send({ studentIds: [ids[0]], points: 1 }).expect(403);
    await ann.post(`/api/classes/${classId}/points`).send({ studentIds: [ids[0]], points: 1 }).expect(403);
    // A student sees only their own total.
    const mine = await ann.get(`/api/classes/${classId}/points`).expect(200);
    expect(mine.body).toEqual({ me: { points: 3 } });
  });

  it('starts again for the whole class', async () => {
    const r = await teacher.post(`/api/classes/${classId}/points/reset`).expect(200);
    expect(r.body.students.every((s: { points: number }) => s.points === 0)).toBe(true);
  });
});

describe('address for students when the teacher uses localhost', () => {
  it('is only given to a browser on the server itself', async () => {
    const r = await request(app).get('/api/auth/public-settings').expect(200);
    // supertest connects over loopback, so the field is present (an address, or null with no network).
    expect('lanOrigin' in r.body).toBe(true);
  });
});
