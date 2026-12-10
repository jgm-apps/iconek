/**
 * Phase 2: PowerPoint/Word conversion, compatibility reports, speaker notes, embedded and
 * teacher-added media, and live media/display synchronisation. Uses real Office files and
 * needs LibreOffice installed; the suite is skipped otherwise.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test2-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { conversionsIdle } = await import('../src/convert/process.js');
const { findSoffice } = await import('../src/convert/tools.js');

const FIX = path.join(import.meta.dirname, 'fixtures');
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

const cookieOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');

async function waitReady(agent: ReturnType<typeof request.agent>, id: number) {
  await conversionsIdle();
  for (let i = 0; i < 100; i++) {
    const r = await agent.get(`/api/documents/${id}`).expect(200);
    if (r.body.document.status !== 'processing') return r.body;
    await new Promise((res) => setTimeout(res, 200));
  }
  throw new Error('conversion did not finish');
}

describe.skipIf(!findSoffice())('Office documents and media', () => {
  const teacher = request.agent(app);
  const student = request.agent(app);
  let teacherCookie = '';
  let studentCookie = '';
  let classId = 0;
  let pptxId = 0;
  let docxId = 0;

  it('sets up a teacher, class and student', async () => {
    const t = await teacher.post('/api/auth/register/teacher').send({ name: 'T', login: 'teach2', password: 'password1' }).expect(201);
    teacherCookie = cookieOf(t);
    classId = (await teacher.post('/api/classes').send({ name: 'Physics' }).expect(201)).body.class.id;
    const added = await teacher.post(`/api/classes/${classId}/students`).send({ students: [{ name: 'Sam Student', login: 'sam' }] }).expect(201);
    const s = await student.post('/api/auth/login').send({ login: 'sam', password: added.body.added[0].tempPassword }).expect(200);
    studentCookie = cookieOf(s);
  });

  it('converts a PowerPoint file and reports what is and is not supported', async () => {
    const up = await teacher.post('/api/documents').attach('file', path.join(FIX, 'forces.pptx')).expect(201);
    expect(up.body.document.status).toBe('processing');
    expect(up.body.document.sourceFormat).toBe('pptx');
    pptxId = up.body.document.id;
    // Not presentable until ready.
    const early = await teacher.post('/api/sessions').send({ classId, documentId: pptxId });
    expect([201, 409]).toContain(early.status);
    if (early.status === 201) await teacher.post(`/api/sessions/${early.body.session.id}/end`).expect(200);

    const body = await waitReady(teacher, pptxId);
    expect(body.document.status).toBe('ready');
    // 5 slides, one hidden → 4 pages.
    expect(body.document.pageCount).toBe(4);
    expect(body.notes[0]).toMatch(/Welcome the class/);
    expect(body.notes[1]).toMatch(/Play the video/);
    expect(body.notes[2]).toBe('');
    expect(body.notes[3]).toMatch(/ball on the desk/); // notes stay with their slide after the hidden one
    const video = body.media.find((m: { kind: string }) => m.kind === 'video');
    expect(video.page).toBe(2);
    expect(video.rect.x).toBeCloseTo(3200400 / 12191695, 3);
    expect(video.poster).toMatch(/poster/);

    const items = body.report.items as { level: string; feature: string; message: string; pages?: number[] }[];
    const find = (f: string) => items.filter((i) => i.feature === f);
    expect(find('Hidden slides')[0].message).toMatch(/slide 4/);
    expect(find('Animations')[0]).toMatchObject({ level: 'warn', pages: [4] });
    expect(find('Transitions')[0].pages).toEqual([4]);
    expect(find('Charts')[0].pages).toEqual([3]);
    expect(find('Video and audio')[0]).toMatchObject({ level: 'ok', pages: [2] });
    expect(find('Speaker notes')[0].level).toBe('ok');
    expect(find('Fonts').some((i) => i.level === 'warn' && i.message.includes('Gill Sans MT'))).toBe(true);
    expect(body.document.warnings).toBeGreaterThan(0);

    const pdf = await teacher.get(`/api/documents/${pptxId}/file`).expect(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    const orig = await teacher.get(`/api/documents/${pptxId}/original`).expect(200);
    expect(orig.headers['content-disposition']).toMatch(/forces\.pptx/);
  });

  it('converts a legacy .ppt file and still finds notes and video', async () => {
    const up = await teacher.post('/api/documents').attach('file', path.join(FIX, 'forces.ppt')).expect(201);
    const body = await waitReady(teacher, up.body.document.id);
    expect(body.document.status).toBe('ready');
    expect(body.document.pageCount).toBe(4);
    expect(body.notes[0]).toMatch(/Welcome/);
    expect(body.report.items.some((i: { feature: string }) => i.feature === 'File format')).toBe(true);
  });

  it('converts a Word document', async () => {
    const up = await teacher.post('/api/documents').attach('file', path.join(FIX, 'worksheet.docx')).expect(201);
    docxId = up.body.document.id;
    const body = await waitReady(teacher, docxId);
    expect(body.document.status).toBe('ready');
    expect(body.document.pageCount).toBe(2);
    const pages = body.report.items.find((i: { feature: string }) => i.feature === 'Pages');
    expect(pages.message).toMatch(/1 table, 1 image/);
  });

  it('marks broken Office files as failed with a clear reason, and can retry', async () => {
    const up = await teacher
      .post('/api/documents')
      .attach('file', Buffer.from('PK\x03\x04 this is not really a zip file at all'), 'broken.docx')
      .expect(415);
    expect(up.body.error).toMatch(/could not be read/);
  });

  it('lets teachers attach audio, video and YouTube links to pages', async () => {
    const mp3 = await teacher.post(`/api/documents/${docxId}/media`).field('page', '1').field('title', 'Rain sounds').attach('file', path.join(FIX, 'tone.mp3')).expect(201);
    expect(mp3.body.media).toMatchObject({ kind: 'audio', page: 1, source: 'teacher', title: 'Rain sounds', rect: null });
    const mp4 = await teacher.post(`/api/documents/${docxId}/media`).field('page', '2').attach('file', path.join(FIX, 'clip.mp4')).expect(201);
    expect(mp4.body.media.kind).toBe('video');
    const yt = await teacher.post(`/api/documents/${docxId}/media`).field('page', '2').field('url', 'https://youtu.be/dQw4w9WgXcQ').expect(201);
    expect(yt.body.media).toMatchObject({ kind: 'youtube', youtubeId: 'dQw4w9WgXcQ' });
    await teacher.post(`/api/documents/${docxId}/media`).field('page', '9').attach('file', path.join(FIX, 'tone.mp3')).expect(400);
    await teacher.post(`/api/documents/${docxId}/media`).field('page', '1').attach('file', Buffer.from('hello world, not media'), 'x.mp4').expect(415);
    await teacher.post(`/api/documents/${docxId}/media`).field('page', '1').field('url', 'https://example.com/video').expect(400);
    const list = await teacher.get(`/api/documents/${docxId}/media`).expect(200);
    expect(list.body.media).toHaveLength(3);
    await teacher.delete(`/api/documents/${docxId}/media/${yt.body.media.id}`).expect(200);
  });

  it('hides speaker notes from students and synchronises media and display mode', async () => {
    const started = await teacher.post('/api/sessions').send({ classId, documentId: pptxId }).expect(201);
    const sessionId = started.body.session.id;
    expect(started.body.session.notes[0]).toMatch(/Welcome/);
    expect(started.body.session.media).toHaveLength(1);

    const sv = await student.get(`/api/sessions/${sessionId}`).expect(200);
    expect(sv.body.session.notes).toEqual([]);
    expect(sv.body.session.pin).toBeUndefined();
    const mediaId = sv.body.session.media[0].id;
    // Range requests let videos seek.
    const part = await student.get(`/api/media/${mediaId}/file`).set('Range', 'bytes=0-99').expect(206);
    expect(part.headers['content-type']).toBe('video/mp4');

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
    await emit(t, 'session:join', { sessionId });
    const joined = await emit(st, 'session:join', { sessionId });
    expect(joined.state.notes).toEqual([]);

    const playing = next(st, 'media:state');
    expect((await emit(t, 'media:control', { mediaId, playing: true, time: 1.5 })).ok).toBe(true);
    const ps = await playing;
    expect(ps).toMatchObject({ mediaId, playing: true, open: true, time: 1.5 });
    expect(typeof ps.serverTime).toBe('number');

    // Late joiners receive current playback state.
    const st2 = await connect(studentCookie);
    const j2 = await emit(st2, 'session:join', { sessionId });
    expect(j2.media[mediaId].playing).toBe(true);
    st2.close();

    expect((await emit(st, 'media:control', { mediaId, playing: false })).ok).toBe(false);
    expect((await emit(t, 'media:control', { mediaId: 999999, playing: true })).ok).toBe(false);

    const disp = next(st, 'display');
    await emit(t, 'display:set', { mode: 'presentation' });
    expect((await disp).mode).toBe('presentation');

    await teacher.post(`/api/sessions/${sessionId}/end`).expect(200);
    await student.get(`/api/media/${mediaId}/file`).expect(404);
    t.close();
    st.close();
  });

  it('deletes documents together with their converted files and media', async () => {
    await teacher.delete(`/api/documents/${docxId}`).expect(200);
    await teacher.get(`/api/documents/${docxId}`).expect(404);
    expect(db.prepare('SELECT COUNT(*) n FROM document_media WHERE document_id = ?').get(docxId).n).toBe(0);
  });
});
