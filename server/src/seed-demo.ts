/**
 * Creates demo accounts, a class and a sample PDF so you can try the platform quickly.
 * Safe to run more than once: existing demo records are left as they are.
 *
 *   npm run seed:demo
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hashPasswordSync } from './passwords.js';
import { config } from './config.js';
import { ensureAdmin, openDb, type UserRow } from './db.js';
import { uniqueJoinCode } from './routes/classes.js';

const db = openDb();
const admin = ensureAdmin(db);

function upsertUser(login: string, name: string, role: 'teacher' | 'student', password: string) {
  const existing = db.prepare('SELECT * FROM users WHERE login = ?').get(login) as UserRow | undefined;
  if (existing) return existing.id;
  return Number(
    db
      .prepare('INSERT INTO users (login, name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(login, name, hashPasswordSync(password), role).lastInsertRowid,
  );
}

/** Writes a small, valid multi-page PDF without extra dependencies. */
function samplePdf(pages: { title: string; lines: string[] }[]) {
  const objects: string[] = [];
  const add = (s: string) => objects.push(s) && objects.length;
  const esc = (s: string) => s.replace(/[\\()]/g, (m) => '\\' + m);
  const catalog = add('');
  const pagesObj = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const kids: number[] = [];
  pages.forEach((p, i) => {
    let content = `0.15 0.27 0.55 rg 0 520 842 75 re f BT /F2 34 Tf 1 1 1 rg 50 545 Td (${esc(p.title)}) Tj ET `;
    content += `BT /F1 22 Tf 0.12 0.16 0.22 rg 60 460 Td 30 TL `;
    for (const l of p.lines) content += `(${esc(l)}) Tj T* `;
    content += `ET BT /F1 12 Tf 0.45 0.5 0.58 rg 760 30 Td (${i + 1} / ${pages.length}) Tj ET`;
    const stream = add(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 ${font} 0 R /F2 ${bold} 0 R >> >> /Contents ${stream} 0 R >>`,
      ),
    );
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const teacherId = upsertUser('teacher', 'Ms. Nguyen', 'teacher', 'teacher123');
const students = [
  ['student1', 'An Tran'],
  ['student2', 'Bao Le'],
  ['student3', 'Chloe Martin'],
  ['student4', 'David Kim'],
].map(([login, name]) => upsertUser(login, name, 'student', 'student123'));

let cls = db.prepare("SELECT id, join_code FROM classes WHERE name = 'Grade 8 Science' AND teacher_id = ?").get(teacherId) as
  | { id: number; join_code: string }
  | undefined;
if (!cls) {
  const code = uniqueJoinCode(db);
  const id = Number(
    db
      .prepare('INSERT INTO classes (name, subject, grade, teacher_id, join_code) VALUES (?, ?, ?, ?, ?)')
      .run('Grade 8 Science', 'Science', 'Grade 8', teacherId, code).lastInsertRowid,
  );
  cls = { id, join_code: code };
}
for (const sid of students) db.prepare('INSERT OR IGNORE INTO class_students (class_id, student_id) VALUES (?, ?)').run(cls.id, sid);

if (!db.prepare('SELECT 1 FROM documents WHERE owner_id = ?').get(teacherId)) {
  const pdf = samplePdf([
    { title: 'The Water Cycle', lines: ['Lesson 4 - Grade 8 Science', '', 'Today we will learn how water moves', 'between the land, oceans and sky.'] },
    { title: '1. Evaporation', lines: ['The sun heats water in oceans and lakes.', 'Liquid water turns into water vapour.', 'Water vapour rises into the air.'] },
    { title: '2. Condensation', lines: ['Water vapour cools as it rises.', 'It condenses into tiny droplets.', 'The droplets form clouds.'] },
    { title: '3. Precipitation', lines: ['Droplets join and grow heavier.', 'They fall as rain, snow, sleet or hail.', 'Water returns to the surface.'] },
    { title: 'Check your understanding', lines: ['Draw the water cycle in your notebook.', 'Label: evaporation, condensation,', 'precipitation and collection.'] },
  ]);
  const stored = `${crypto.randomUUID()}.pdf`;
  fs.writeFileSync(path.join(config.uploadDir, stored), pdf);
  db.prepare(
    'INSERT INTO documents (owner_id, title, original_name, kind, mime, stored_name, size_bytes, page_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(teacherId, 'The Water Cycle', 'water-cycle.pdf', 'pdf', 'application/pdf', stored, pdf.length, 5);
}

console.log(`
Demo data is ready.
  Teacher:  teacher / teacher123
  Students: student1 … student4 / student123
  Class:    Grade 8 Science (class code ${cls.join_code})${admin ? `\n  Admin:    ${admin.login} / ${admin.password}  (change at first sign-in)` : ''}
`);
db.close();
