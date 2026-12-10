/** Phase 8: reports and exports (CSV, Excel, PDF). */
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test8-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { toCsv, toXlsx, fmtDate } = await import('../src/reports/export.js');
const { bounds } = await import('../src/reports/data.js');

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

describe('export writers', () => {
  it('works out local day boundaries in the user’s time zone', () => {
    // 1 Dec in Ho Chi Minh City (UTC+7) starts at 17:00 UTC the day before.
    expect(bounds({ from: '2026-12-01', to: '2026-12-01', tz: 'Asia/Ho_Chi_Minh' })).toEqual({ from: '2026-11-30 17:00:00', to: '2026-12-01 17:00:00' });
    expect(bounds({ from: '2026-07-01', to: null, tz: 'America/New_York' }).from).toBe('2026-07-01 04:00:00');
    expect(fmtDate('2026-11-30 18:30:00', 'Asia/Ho_Chi_Minh', true)).toBe('2026-12-01 01:30');
  });
  it('CSV protects against formulas and keeps Unicode', () => {
    const csv = toCsv(
      {
        name: 'T',
        columns: [
          { key: 'n', label: 'Name' },
          { key: 'p', label: 'Accuracy', type: 'pct' },
          { key: 'v', label: 'Change', type: 'int' },
        ],
        rows: [
          { n: '=HYPERLINK("x")', p: 0.756, v: -3 },
          { n: 'Nguyễn, "An"', p: null, v: 2 },
        ],
      },
      'UTC',
    ).toString('utf8');
    expect(csv.startsWith('﻿')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('Name,Accuracy (%),Change');
    expect(lines[1]).toBe(`"'=HYPERLINK(""x"")",75.6,-3`);
    expect(lines[2]).toBe('"Nguyễn, ""An""",,2');
  });
  it('Excel files have one sheet per table, typed cells and safe names', () => {
    const buf = toXlsx({
      title: 'R & D <test>',
      subtitle: 's',
      timeZone: 'UTC',
      summary: [{ label: 'Students', value: '3' }],
      tables: [
        { name: 'Students/Results: all?', columns: [{ key: 'a', label: 'Name' }, { key: 'b', label: 'Score', type: 'pct' }, { key: 'c', label: 'When', type: 'date' }], rows: [{ a: 'Ann <3', b: 0.5, c: '2026-12-01 10:00:00' }] },
        { name: 'Students/Results: all?', columns: [{ key: 'a', label: 'X' }], rows: [] },
      ],
    });
    const files = unzipSync(new Uint8Array(buf));
    const wb = strFromU8(files['xl/workbook.xml']);
    expect(wb).toContain('name="Summary"');
    expect(wb).toContain('name="Students Results  all"');
    expect(wb).toContain('name="Students Results  all 2"');
    const sheet = strFromU8(files['xl/worksheets/sheet2.xml']);
    expect(sheet).toContain('Ann &lt;3');
    expect(sheet).toMatch(/<c r="B2" s="2"><v>0.5<\/v><\/c>/);
    expect(sheet).toMatch(/<c r="C2" s="3"><v>46357\.41/); // 1 Dec 2026, 10:00 as an Excel date
    expect(sheet).toContain('<pane ySplit="1"');
    expect(strFromU8(files['docProps/core.xml'])).toContain('R &amp; D &lt;test&gt;');
  });
});

describe('class, student and school reports', () => {
  const teacher = request.agent(app);
  const other = request.agent(app);
  const admin = request.agent(app);
  const ann = request.agent(app);
  let classId = 0;
  const ids: Record<string, number> = {};

  it('builds a class with a history', async () => {
    await teacher.post('/api/auth/register/teacher').send({ name: 'Mr. Rep', login: 'rep.t', password: 'password1' }).expect(201);
    await other.post('/api/auth/register/teacher').send({ name: 'Other', login: 'rep.o', password: 'password1' }).expect(201);
    await admin.post('/api/auth/login').send({ login: 'admin', password: 'admin-pass-123' }).expect(200);
    classId = (await teacher.post('/api/classes').send({ name: 'Physics 9' }).expect(201)).body.class.id;
    const added = await teacher.post(`/api/classes/${classId}/students`).send({ students: [{ name: 'Ann', login: 'ann.r' }, { name: 'Ben', login: 'ben.r' }] }).expect(201);
    await ann.post('/api/auth/login').send({ login: 'ann.r', password: added.body.added[0].tempPassword }).expect(200);
    const st = (login: string) => (db.prepare('SELECT id FROM users WHERE login = ?').get(login) as { id: number }).id;
    ids.ann = st('ann.r');
    ids.ben = st('ben.r');
    const tid = st('rep.t');

    // Two lessons: Ann at both, Ben only at the first. Times in UTC.
    const lesson = (title: string, at: string) =>
      Number(db.prepare("INSERT INTO sessions (class_id, teacher_id, title, pin, status, started_at, ended_at) VALUES (?, ?, ?, ?, 'ended', ?, ?)").run(classId, tid, title, String(Math.random()).slice(2, 8), at, at).lastInsertRowid);
    const s1 = lesson('Forces', '2026-11-02 02:00:00');
    const s2 = lesson('Energy', '2026-11-09 02:00:00');
    for (const [s, who, at] of [
      [s1, ids.ann, '2026-11-02 02:01:00'],
      [s1, ids.ben, '2026-11-02 02:02:00'],
      [s2, ids.ann, '2026-11-09 02:01:00'],
    ])
      db.prepare('INSERT INTO session_participants (session_id, student_id, first_joined_at) VALUES (?, ?, ?)').run(s, who, at);
    const mc = { type: 'mc', prompt: 'Unit of force?', data: { choices: [{ id: 'a', text: 'Newton' }, { id: 'b', text: 'Joule' }], correct: ['a'] }, points: 1 };
    const run = (s: number, def: object, at: string) =>
      Number(db.prepare('INSERT INTO question_runs (session_id, snapshot, seed, started_at, status) VALUES (?, ?, 1, ?, ?)').run(s, JSON.stringify(def), at, 'closed').lastInsertRowid);
    const r1 = run(s1, mc, '2026-11-02 02:10:00');
    const r2 = run(s1, { type: 'poll', prompt: 'Fun?', data: { choices: [{ id: 'a', text: 'Yes' }] }, points: 0 }, '2026-11-02 02:20:00');
    const r3 = run(s2, { ...mc, prompt: 'Unit of energy?', data: { ...mc.data, correct: ['b'] } }, '2026-11-09 02:10:00');
    const ans = (run: number, who: number, answer: object, correct: number | null, fraction: number | null, at: string) =>
      db.prepare('INSERT INTO responses (run_id, student_id, answer, correct, fraction, submitted_at) VALUES (?, ?, ?, ?, ?, ?)').run(run, who, JSON.stringify(answer), correct, fraction, at);
    ans(r1, ids.ann, { choice: 'a' }, 1, 1, '2026-11-02 02:10:08');
    ans(r1, ids.ben, { choice: 'b' }, 0, 0, '2026-11-02 02:10:20');
    ans(r2, ids.ann, { choices: ['a'] }, null, null, '2026-11-02 02:20:05');
    ans(r3, ids.ann, { choice: 'a' }, 0, 0, '2026-11-09 02:10:30');

    // An activity Ann handed in late; Ben never started.
    const aid = Number(
      db.prepare("INSERT INTO assignments (class_id, teacher_id, title, blank_pages, page_count, due_at, created_at) VALUES (?, ?, 'Worksheet', 1, 1, ?, ?)").run(classId, tid, '2026-11-05T10:00:00.000Z', '2026-11-03 01:00:00')
        .lastInsertRowid,
    );
    ids.assignment = aid;
    db.prepare("INSERT INTO submissions (assignment_id, student_id, status, submitted_at, feedback) VALUES (?, ?, 'returned', '2026-11-06 09:00:00', 'Check units')").run(aid, ids.ann);
    db.prepare('INSERT INTO help_requests (student_id, session_id, created_at) VALUES (?, ?, ?)').run(ids.ben, s1, '2026-11-02 02:15:00');
    ids.s1 = s1;
  });

  it('works out class figures', async () => {
    await other.get(`/api/reports/classes/${classId}`).expect(403);
    await ann.get(`/api/reports/classes/${classId}`).expect(403);
    const r = (await teacher.get(`/api/reports/classes/${classId}`).query({ from: '2026-11-01', to: '2026-11-30', tz: 'Asia/Ho_Chi_Minh' }).expect(200)).body;
    expect(r.totals).toMatchObject({ students: 2, lessons: 2, questions: 3, answers: 4, activities: 1, helpRequests: 1 });
    expect(r.totals.attendance).toBeCloseTo(0.75); // 2/2 then 1/2
    expect(r.totals.accuracy).toBeCloseTo(1 / 3); // Ann 1, Ben 0, Ann 0 (the poll is not counted)
    const [annRow, benRow] = r.students;
    expect(annRow).toMatchObject({ name: 'Ann', lessonsAttended: 2, answered: 3, askedWhilePresent: 3, activitiesHandedIn: 1, activitiesLate: 1 });
    expect(annRow.accuracy).toBeCloseTo(0.5);
    expect(benRow).toMatchObject({ name: 'Ben', lessonsAttended: 1, answered: 1, askedWhilePresent: 2, activitiesHandedIn: 0, helpRequests: 1 });
    expect(benRow.responseRate).toBeCloseTo(0.5);
    expect(r.lessons.map((l: any) => [l.title, l.attended, l.questions])).toEqual([
      ['Forces', 2, 2],
      ['Energy', 1, 1],
    ]);
    const q1 = r.questions[0];
    expect(q1).toMatchObject({ prompt: 'Unit of force?', answered: 2, commonWrong: 'B Joule', medianSeconds: 14 });
    expect(q1.accuracy).toBeCloseTo(0.5);
    expect(r.questions[1].accuracy).toBeNull(); // poll

    // Date filter: only the second lesson.
    const late = (await teacher.get(`/api/reports/classes/${classId}`).query({ from: '2026-11-05', tz: 'UTC' }).expect(200)).body;
    expect(late.totals.lessons).toBe(1);
    expect(late.totals.activities).toBe(0);
    await teacher.get(`/api/reports/classes/${classId}`).query({ from: '2026-12-01', to: '2026-11-01' }).expect(400);
  });

  it('exports the class report as CSV, Excel and PDF', async () => {
    const csv = await teacher.get(`/api/reports/classes/${classId}`).query({ format: 'csv', table: 'Lessons', tz: 'UTC' }).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain('Class report Physics 9 - Lessons.csv');
    expect(csv.text).toContain('2026-11-02 02:00,Forces,2,100,2,3,75,50');

    const x = await teacher.get(`/api/reports/classes/${classId}`).query({ format: 'xlsx' }).buffer(true).parse(binary).expect(200);
    const files = unzipSync(new Uint8Array(x.body));
    expect(strFromU8(files['xl/workbook.xml']).match(/<sheet /g)).toHaveLength(6); // Summary + 5 tables
    expect(strFromU8(files['xl/worksheets/sheet2.xml'])).toContain('Ann');

    const p = await teacher.get(`/api/reports/classes/${classId}`).query({ format: 'pdf' }).buffer(true).parse(binary).expect(200);
    expect(p.headers['content-type']).toBe('application/pdf');
    const pdf = await PDFDocument.load(p.body);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(pdf.getTitle()).toBe('Class report: Physics 9');
  });

  it('shows one student’s record to their teacher and to themselves', async () => {
    const r = (await teacher.get(`/api/reports/classes/${classId}/students/${ids.ann}`).expect(200)).body;
    expect(r.totals).toMatchObject({ lessons: 2, attended: 2, answered: 3, activities: 1, handedIn: 1, late: 1 });
    expect(r.answers.map((a: any) => [a.prompt, a.answer, a.result])).toEqual([
      ['Unit of force?', 'A Newton', 'Correct'],
      ['Fun?', 'A Yes', 'Not marked (no right answer)'],
      ['Unit of energy?', 'A Newton', 'Not correct'],
    ]);
    expect(r.activities[0]).toMatchObject({ status: 'Returned with feedback', late: 'Late', feedback: 'Check units' });
    await other.get(`/api/reports/classes/${classId}/students/${ids.ann}`).expect(403);
    await teacher.get(`/api/reports/classes/${classId}/students/99999`).expect(404);
    // The student's own view: the same record, no one else's.
    const mine = (await ann.get('/api/reports/me').expect(200)).body;
    expect(mine.student.name).toBe('Ann');
    expect(mine.totals.answered).toBe(3);
    expect(JSON.stringify(mine)).not.toContain('Ben');
    await teacher.get('/api/reports/me').expect(403);
    const pdf = await ann.get('/api/reports/me').query({ format: 'pdf' }).buffer(true).parse(binary).expect(200);
    expect((await PDFDocument.load(pdf.body)).getTitle()).toBe('Student report: Ann');
  });

  it('exports a lesson and an activity', async () => {
    const csv = await teacher.get(`/api/reports/sessions/${ids.s1}`).query({ format: 'csv', table: 'Students' }).expect(200);
    const lines = csv.text.replace('﻿', '').split('\r\n');
    expect(lines[0]).toBe('Student,Present,Answered,Accuracy (%),Q1,Q2');
    expect(lines[1]).toBe('Ann,Yes,2,100,✓ A Newton,A Yes');
    expect(lines[2]).toBe('Ben,Yes,1,0,✗ B Joule,');
    expect((await other.get(`/api/reports/sessions/${ids.s1}`).query({ format: 'csv' })).status).toBeGreaterThanOrEqual(403);
    const act = await teacher.get(`/api/reports/assignments/${ids.assignment}`).query({ format: 'csv' }).expect(200);
    expect(act.text).toContain('Ann,Returned');
    expect(act.text).toContain('Ben,Not started');
    await other.get(`/api/reports/assignments/${ids.assignment}`).query({ format: 'csv' }).expect(403);
  });

  it('gives administrators a school usage report', async () => {
    await teacher.get('/api/reports/school').expect(403);
    const r = (await admin.get('/api/reports/school').query({ from: '2026-11-01', to: '2026-11-30' }).expect(200)).body;
    const row = r.teachers.find((t: any) => t.name === 'Mr. Rep');
    expect(row).toMatchObject({ classes: 1, students: 2, lessons: 2, questions: 3, answers: 4, activities: 1 });
    expect(r.totals.studentsActive).toBe(2);
    expect(r.weeks).toHaveLength(12);
    const x = await admin.get('/api/reports/school').query({ format: 'xlsx' }).buffer(true).parse(binary).expect(200);
    expect(x.headers['content-disposition']).toContain('.xlsx');
  });
});
