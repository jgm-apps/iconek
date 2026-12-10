/** Phase 5: QR response cards — management, printing, and recording scanned answers. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test5-'));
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
const binary = (res: request.Response, cb: (e: Error | null, b: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};
const hasPoppler = (() => {
  try {
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('QR response cards', () => {
  const teacher = request.agent(app);
  const student = request.agent(app);
  let tc = '';
  let sc = '';
  let classId = 0;
  let cards: { id: number; number: number; code: string; studentId: number | null; studentName: string | null }[] = [];
  let students: { id: number; name: string }[] = [];

  it('creates one card per student, plus spares, without duplicates', async () => {
    tc = cookieOf(await teacher.post('/api/auth/register/teacher').send({ name: 'T', login: 'cards.t', password: 'password1' }).expect(201));
    classId = (await teacher.post('/api/classes').send({ name: 'Lớp 8A' }).expect(201)).body.class.id;
    const added = await teacher
      .post(`/api/classes/${classId}/students`)
      .send({ students: [{ name: 'Nguyễn Văn An', login: 'an.ng' }, { name: 'Trần Thị Bích', login: 'bich' }, { name: 'Lê Minh Châu', login: 'chau' }] })
      .expect(201);
    sc = cookieOf(await student.post('/api/auth/login').send({ login: 'an.ng', password: added.body.added[0].tempPassword }).expect(200));
    await student.get(`/api/classes/${classId}/cards`).expect(403);
    const g = await teacher.post(`/api/classes/${classId}/cards/generate`).send({ spares: 1 }).expect(201);
    expect(g.body.created).toBe(4);
    cards = g.body.cards;
    students = g.body.students;
    expect(cards.map((c) => c.number)).toEqual([1, 2, 3, 4]);
    expect(cards.every((c) => /^[A-Z2-9]{6}$/.test(c.code))).toBe(true);
    expect(cards[3].studentId).toBeNull();
    expect((await teacher.post(`/api/classes/${classId}/cards/generate`).send({}).expect(201)).body.created).toBe(0);
  });

  it('reassigns cards so each student has exactly one', async () => {
    const an = students.find((s) => s.name.startsWith('Nguyễn'))!;
    const r = await teacher.patch(`/api/classes/${classId}/cards/${cards[3].id}`).send({ studentId: an.id }).expect(200);
    const anCards = r.body.cards.filter((c: { studentId: number }) => c.studentId === an.id);
    expect(anCards.map((c: { number: number }) => c.number)).toEqual([4]);
    expect(r.body.students.find((s: { id: number }) => s.id === an.id).cardNumber).toBe(4);
    await teacher.patch(`/api/classes/${classId}/cards/${cards[3].id}`).send({ studentId: 999999 }).expect(400);
    cards = r.body.cards;
  });

  it('replaces a lost card: same number, new code, old code stops working', async () => {
    const lost = cards.find((c) => c.number === 2)!;
    const r = await teacher.post(`/api/classes/${classId}/cards/${lost.id}/replace`).expect(200);
    const fresh = r.body.cards.find((c: { number: number }) => c.number === 2);
    expect(fresh.code).not.toBe(lost.code);
    expect(fresh.studentId).toBe(lost.studentId);
    cards = r.body.cards;
    (globalThis as { lostCode?: string }).lostCode = lost.code;
  });

  it('prints class sets as PDF with 1, 2 or 4 cards per page', async () => {
    for (const [layout, pages] of [
      [1, 4],
      [2, 2],
      [4, 1],
    ]) {
      const res = await teacher.get(`/api/classes/${classId}/cards/pdf?layout=${layout}`).buffer(true).parse(binary).expect(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const doc = await getDocument({ data: new Uint8Array(res.body as Buffer) }).promise;
      expect(doc.numPages).toBe(pages);
      if (layout === 4) {
        const text = (await (await doc.getPage(1)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' ');
        expect(text).toContain('Nguyễn Văn An'); // names with accents print correctly
        expect(text).toMatch(/\bA\b.*\bB\b.*\bC\b.*\bD\b/s);
      }
    }
    const one = await teacher.get(`/api/classes/${classId}/cards/pdf?layout=1&ids=${cards[0].id}`).buffer(true).parse(binary).expect(200);
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    expect((await getDocument({ data: new Uint8Array(one.body as Buffer) }).promise).numPages).toBe(1);
  });

  it.skipIf(!hasPoppler)('prints QR codes that read back as the right card with A on top', async () => {
    const res = await teacher.get(`/api/classes/${classId}/cards/pdf?layout=4`).buffer(true).parse(binary).expect(200);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-pdf-'));
    fs.writeFileSync(path.join(dir, 'c.pdf'), res.body as Buffer);
    execFileSync('pdftoppm', ['-gray', '-r', '60', '-f', '1', '-l', '1', path.join(dir, 'c.pdf'), path.join(dir, 'p')]);
    const pgm = fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.pgm'))!));
    // Parse a binary PGM: "P5\n<w> <h>\n255\n<pixels>"
    const header = pgm.subarray(0, 40).toString('latin1').split(/\s+/);
    const w = Number(header[1]);
    const h = Number(header[2]);
    const pixels = pgm.subarray(pgm.length - w * h);
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) rgba.set([pixels[i], pixels[i], pixels[i], 255], i * 4);
    const { readBarcodes, prepareZXingModule } = await import('zxing-wasm/reader');
    const wasm = fs.readFileSync(path.resolve(import.meta.dirname, '../../node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'));
    prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer }, fireImmediately: true });
    const found = await readBarcodes({ data: rgba, width: w, height: h, colorSpace: 'srgb' } as ImageData, { formats: ['QRCode'], maxNumberOfSymbols: 10 });
    const texts = found.map((f) => f.text).sort();
    expect(texts).toEqual(cards.map((c) => `IB${c.code}`).sort());
    // Printed upright, every card reads as "A".
    for (const f of found) expect(f.position.topLeft.y).toBeLessThan(f.position.bottomLeft.y);
  });

  it('records scanned answers, keeps the latest reading, and reports problems', async () => {
    const pdf = await teacher.post('/api/documents').attach('file', Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'), 'x.pdf').expect(201);
    const sessionId = (await teacher.post('/api/sessions').send({ classId, documentId: pdf.body.document.id }).expect(201)).body.session.id;
    const t = await connect(tc);
    const st = await connect(sc);
    await emit(t, 'session:join', { sessionId });
    await emit(st, 'session:join', { sessionId });
    const roster = await emit(t, 'cards:roster', {});
    expect(roster.cards).toHaveLength(4);
    expect((await emit(st, 'cards:roster', {})).ok).toBe(false);

    const launch = await emit(t, 'question:launch', {
      inline: { type: 'mc', prompt: 'Which is a gas?', data: { choices: [{ id: 'x', text: 'Ice' }, { id: 'y', text: 'Steam' }, { id: 'z', text: 'Rock' }], correct: ['y'] } },
    });
    const runId = launch.run.runId;
    const byNum = (n: number) => cards.find((c) => c.number === n)!.code;
    const first = await emit(t, 'cards:scan', {
      runId,
      scans: [
        { code: byNum(1), letter: 'B' },
        { code: byNum(3), letter: 'A' },
        { code: byNum(4), letter: 'D' }, // only 3 choices
        { code: (globalThis as { lostCode?: string }).lostCode, letter: 'A' }, // replaced card
        { code: 'ZZZZZZ', letter: 'A' },
      ],
    });
    expect(first.results.map((r: { status: string }) => r.status)).toEqual(['new', 'new', 'invalid', 'unknown', 'unknown']);
    expect(first.results[0].student).toBeTruthy();
    expect(first.answered).toBe(2);
    expect(first.notAnswered).toHaveLength(1);

    const again = await emit(t, 'cards:scan', { runId, scans: [{ code: byNum(1), letter: 'B' }, { code: byNum(3), letter: 'B' }] });
    expect(again.results.map((r: { status: string }) => r.status)).toEqual(['same', 'changed']);

    // A student with a device can answer too; a later card reading replaces it.
    await emit(st, 'question:answer', { runId, answer: { choice: 'x' } });
    const anCode = cards.find((c) => c.studentName?.startsWith('Nguyễn'))!.code;
    expect((await emit(t, 'cards:scan', { runId, scans: [{ code: anCode, letter: 'B' }] })).results[0].status).toBe('changed');

    const closed = await emit(t, 'question:reveal', { runId });
    expect(closed.run.summary).toMatchObject({ answered: 3, correct: 3, counts: { x: 0, y: 3, z: 0 } });
    expect(closed.run.cardAnswers).toBe(3);
    expect(closed.run.responses.every((r: { source: string }) => r.source === 'card')).toBe(true);
    expect((await emit(t, 'cards:scan', { runId, scans: [{ code: byNum(1), letter: 'A' }] })).error).toMatch(/closed/);
    expect((await emit(st, 'cards:scan', { runId, scans: [] })).ok).toBe(false);

    // True/false: A = True, B = False.
    const tf = await emit(t, 'question:launch', { inline: { type: 'tf', prompt: 'Water boils at 100 °C at sea level.', data: { correct: true } } });
    const tfScan = await emit(t, 'cards:scan', { runId: tf.run.runId, scans: [{ code: byNum(1), letter: 'A' }, { code: byNum(3), letter: 'B' }, { code: anCode, letter: 'C' }] });
    expect(tfScan.results.map((r: { status: string }) => r.status)).toEqual(['new', 'new', 'invalid']);
    const tfDone = await emit(t, 'question:close', { runId: tf.run.runId });
    expect(tfDone.run.summary).toMatchObject({ answered: 2, correct: 1 });

    // Questions that need more than one letter cannot be answered with cards.
    const ms = await emit(t, 'question:launch', { inline: { type: 'ms', prompt: 'Pick two', data: { choices: [{ id: 'a', text: '1' }, { id: 'b', text: '2' }], correct: ['a', 'b'] } } });
    expect((await emit(t, 'cards:scan', { runId: ms.run.runId, scans: [{ code: byNum(1), letter: 'A' }] })).error).toMatch(/Response cards work with/);

    // A paired phone can scan.
    const pc = await teacher.post(`/api/sessions/${sessionId}/remote/pair-code`).expect(201);
    const phone = request.agent(app);
    const paired = await phone.post('/api/remote/pair').send({ code: pc.body.code }).expect(200);
    const p = await connect(cookieOf(paired), { mode: 'remote' });
    await emit(p, 'session:join', { sessionId });
    const poll = await emit(p, 'question:launch', { inline: { type: 'poll', prompt: 'Favourite?', data: { choices: [{ id: 'p', text: 'P' }, { id: 'q', text: 'Q' }] } } });
    expect((await emit(p, 'cards:scan', { runId: poll.run.runId, scans: [{ code: byNum(1), letter: 'B' }] })).results[0].status).toBe('new');
    [t, st, p].forEach((s) => s.close());
  });
});
