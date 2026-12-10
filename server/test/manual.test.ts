/** Phase 9: PDF manuals, tutorial progress and display preferences. */
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test9-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { parseManualHtml, loadArticles } = await import('../src/manual/pdf.js');

const db = openDb(':memory:');
ensureAdmin(db);
const { app, realtime } = createApp(db);
afterAll(() => {
  realtime.questions.stop();
  realtime.games.stop();
});

const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('manual source', () => {
  it('has articles for every audience', () => {
    const arts = loadArticles();
    for (const a of ['teacher', 'student', 'admin'] as const) expect(arts.filter((x) => x.audience === a).length).toBeGreaterThan(2);
    expect(arts.some((a) => a.id === 'accessibility')).toBe(true);
  });
  it('parses the article HTML into blocks with inline styles', () => {
    const blocks = parseManualHtml('<p>Press <span class="kbd">Esc</span> to <b>stop</b>.</p><ul><li>One</li><li>Two <i>more</i></li></ul><h3>Next</h3>');
    expect(blocks.map((b) => b.kind)).toEqual(['p', 'li', 'li', 'h3']);
    expect(blocks[0].runs.find((r) => r.text === 'Esc')?.kbd).toBe(true);
    expect(blocks[1].marker).toBeTruthy();
  });
});

describe('PDF manual downloads', () => {
  const teacher = request.agent(app);
  const admin = request.agent(app);

  it('serves the teacher and student manuals', async () => {
    await teacher.post('/api/auth/register/teacher').send({ name: 'Ms. Man', login: 'man.t', password: 'password1' }).expect(201);
    const res = await teacher.get('/api/manual/teacher.pdf?download=1').buffer(true).parse(binary).expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="Conek - Teacher manual\.pdf"/);
    const pdf = await PDFDocument.load(res.body as Buffer);
    expect(pdf.getPageCount()).toBeGreaterThan(8);
    expect(pdf.getTitle()).toMatch(/Teacher manual/);

    const st = await teacher.get('/api/manual/student.pdf').buffer(true).parse(binary).expect(200);
    expect(st.headers['content-disposition']).toMatch(/^inline/);
    const spdf = await PDFDocument.load(st.body as Buffer);
    expect(spdf.getPageCount()).toBeLessThan(pdf.getPageCount());
  });

  it('keeps the administrator manuals for administrators', async () => {
    await teacher.get('/api/manual/admin.pdf').expect(403);
    await teacher.get('/api/manual/all.pdf').expect(403);
    await request(app).get('/api/manual/admin.pdf').expect(403);
    await teacher.get('/api/manual/secret.pdf').expect(404);
    await teacher.get('/api/manual/..%2Fpackage.json').expect(404);
    await admin.post('/api/auth/login').send({ login: 'admin', password: 'admin-pass-123' }).expect(200);
    const all = await admin.get('/api/manual/all.pdf').buffer(true).parse(binary).expect(200);
    const teach = await admin.get('/api/manual/teacher.pdf').buffer(true).parse(binary).expect(200);
    const [a, t] = await Promise.all([PDFDocument.load(all.body as Buffer), PDFDocument.load(teach.body as Buffer)]);
    expect(a.getPageCount()).toBeGreaterThan(t.getPageCount());
  });

  it('puts the school name on the cover', async () => {
    await admin.put('/api/admin/settings').send({ school_name: 'Riverside High' }).expect(200);
    const res = await teacher.get('/api/manual/student.pdf').buffer(true).parse(binary).expect(200);
    const pdf = await PDFDocument.load(res.body as Buffer);
    expect(`${pdf.getSubject() ?? ''} ${pdf.getTitle() ?? ''} ${pdf.getAuthor() ?? ''}`).toMatch(/Riverside High/);
  });
});

describe('tutorials and display preferences', () => {
  const user = request.agent(app);
  it('starts with no tutorials done and default preferences', async () => {
    const res = await user.post('/api/auth/register/teacher').send({ name: 'Pref', login: 'pref.t', password: 'password1' }).expect(201);
    expect(res.body.user.toursDone).toEqual([]);
    expect(res.body.user.preferences).toEqual({});
  });
  it('records finished tutorials once and can reset them', async () => {
    await user.patch('/api/auth/me').send({ tourDone: 'teacher-basics' }).expect(200);
    const res = await user.patch('/api/auth/me').send({ tourDone: 'teacher-basics' }).expect(200);
    expect(res.body.user.toursDone).toEqual(['teacher-basics']);
    await user.patch('/api/auth/me').send({ tourDone: 'Bad Id!' }).expect(400);
    const reset = await user.patch('/api/auth/me').send({ toursReset: true }).expect(200);
    expect(reset.body.user.toursDone).toEqual([]);
  });
  it('merges valid display preferences and rejects unknown values', async () => {
    await user.patch('/api/auth/me').send({ preferences: { textSize: 'large' } }).expect(200);
    const res = await user.patch('/api/auth/me').send({ preferences: { contrast: 'high' } }).expect(200);
    expect(res.body.user.preferences).toEqual({ textSize: 'large', contrast: 'high' });
    await user.patch('/api/auth/me').send({ preferences: { textSize: 'huge' } }).expect(400);
    await user.patch('/api/auth/me').send({ preferences: { colour: 'red' } }).expect(400);
    const me = await user.get('/api/auth/me').expect(200);
    expect(me.body.user.preferences).toEqual({ textSize: 'large', contrast: 'high' });
  });
});
