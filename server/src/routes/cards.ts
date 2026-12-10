import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { logActivity, randomCode, transaction, type DB } from '../db.js';
import { HttpError, parse } from '../http.js';
import { cardsPdf, type Layout } from '../cards/pdf.js';
import { loadClassFor } from './classes.js';

export interface CardRow {
  id: number;
  class_id: number;
  student_id: number | null;
  number: number;
  code: string;
  status: 'active' | 'retired';
}

function newCode(db: DB) {
  for (;;) {
    const c = randomCode(6);
    if (!db.prepare('SELECT 1 FROM response_cards WHERE code = ?').get(c)) return c;
  }
}

function nextNumber(db: DB, classId: number) {
  const used = new Set((db.prepare("SELECT number FROM response_cards WHERE class_id = ? AND status = 'active'").all(classId) as { number: number }[]).map((r) => r.number));
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

export function listCards(db: DB, classId: number) {
  const cards = db
    .prepare(
      `SELECT c.id, c.number, c.code, c.student_id AS studentId, u.name AS studentName
       FROM response_cards c LEFT JOIN users u ON u.id = c.student_id
       WHERE c.class_id = ? AND c.status = 'active' ORDER BY c.number`,
    )
    .all(classId) as { id: number; number: number; code: string; studentId: number | null; studentName: string | null }[];
  const students = db
    .prepare(
      `SELECT u.id, u.name FROM class_students cs JOIN users u ON u.id = cs.student_id
       WHERE cs.class_id = ? AND u.active = 1 ORDER BY u.name COLLATE NOCASE`,
    )
    .all(classId) as { id: number; name: string }[];
  const byStudent = new Map(cards.filter((c) => c.studentId).map((c) => [c.studentId!, c.number]));
  return { cards, students: students.map((s) => ({ ...s, cardNumber: byStudent.get(s.id) ?? null })) };
}

/** QR response cards for a class: /api/classes/:id/cards */
export function cardRoutes(db: DB) {
  const r = Router({ mergeParams: true });
  r.use(requireAuth('teacher', 'admin'));
  const cls = (req: AuthedRequest) => loadClassFor(db, req.user!, Number((req.params as { id: string }).id), { manage: true });
  const card = (req: AuthedRequest, classId: number) => {
    const c = db.prepare("SELECT * FROM response_cards WHERE id = ? AND class_id = ? AND status = 'active'").get(Number(req.params.cardId), classId) as CardRow | undefined;
    if (!c) throw new HttpError(404, 'Card not found.');
    return c;
  };

  r.get('/', (req: AuthedRequest, res) => {
    res.json(listCards(db, cls(req).id));
  });

  /** Creates a card for every student who has none, plus optional spare cards. */
  r.post('/generate', (req: AuthedRequest, res) => {
    const c = cls(req);
    const { spares } = parse(z.object({ spares: z.number().int().min(0).max(20).default(0) }), req.body ?? {});
    const created = transaction(db, () => {
      const { students } = listCards(db, c.id);
      const without = students.filter((s) => s.cardNumber === null);
      const ins = db.prepare('INSERT INTO response_cards (class_id, student_id, number, code) VALUES (?, ?, ?, ?)');
      for (const s of without) ins.run(c.id, s.id, nextNumber(db, c.id), newCode(db));
      for (let i = 0; i < spares; i++) ins.run(c.id, null, nextNumber(db, c.id), newCode(db));
      return without.length + spares;
    });
    if (created) logActivity(db, req.user!.id, 'cards_generate', `${created} card(s) for "${c.name}"`);
    res.status(201).json({ created, ...listCards(db, c.id) });
  });

  /** Gives a card to a student (or unassigns it). A student who already had a card loses it, so each student has one card. */
  r.patch('/:cardId', (req: AuthedRequest, res) => {
    const c = cls(req);
    const k = card(req, c.id);
    const { studentId } = parse(z.object({ studentId: z.number().int().nullable() }), req.body);
    if (studentId !== null) {
      const enrolled = db.prepare('SELECT 1 FROM class_students WHERE class_id = ? AND student_id = ?').get(c.id, studentId);
      if (!enrolled) throw new HttpError(400, 'That student is not in this class.');
    }
    transaction(db, () => {
      if (studentId !== null)
        db.prepare("UPDATE response_cards SET student_id = NULL WHERE class_id = ? AND student_id = ? AND status = 'active' AND id <> ?").run(c.id, studentId, k.id);
      db.prepare('UPDATE response_cards SET student_id = ? WHERE id = ?').run(studentId, k.id);
    });
    res.json(listCards(db, c.id));
  });

  /** A lost card: the old one stops working and a new card with the same number is made. */
  r.post('/:cardId/replace', (req: AuthedRequest, res) => {
    const c = cls(req);
    const k = card(req, c.id);
    const id = transaction(db, () => {
      db.prepare("UPDATE response_cards SET status = 'retired', retired_at = datetime('now') WHERE id = ?").run(k.id);
      return Number(
        db.prepare('INSERT INTO response_cards (class_id, student_id, number, code) VALUES (?, ?, ?, ?)').run(c.id, k.student_id, k.number, newCode(db)).lastInsertRowid,
      );
    });
    logActivity(db, req.user!.id, 'card_replace', `card ${k.number} in "${c.name}"`);
    res.json({ cardId: id, ...listCards(db, c.id) });
  });

  r.delete('/:cardId', (req: AuthedRequest, res) => {
    const c = cls(req);
    const k = card(req, c.id);
    db.prepare("UPDATE response_cards SET status = 'retired', retired_at = datetime('now') WHERE id = ?").run(k.id);
    res.json(listCards(db, c.id));
  });

  /** PDF to print: all cards, or the ones listed in ?ids=1,2,3. ?layout=1|2|4 cards per A4 page. */
  r.get('/pdf', async (req: AuthedRequest, res) => {
    const c = cls(req);
    const layout = Number(req.query.layout ?? 2) as Layout;
    if (![1, 2, 4].includes(layout)) throw new HttpError(400, 'Choose 1, 2 or 4 cards per page.');
    const ids = typeof req.query.ids === 'string' && req.query.ids ? new Set(req.query.ids.split(',').map(Number)) : null;
    const cards = listCards(db, c.id).cards.filter((k) => !ids || ids.has(k.id));
    if (!cards.length) throw new HttpError(400, 'There are no cards to print. Create cards first.');
    const pdf = await cardsPdf(
      cards.map((k) => ({ number: k.number, code: k.code, studentName: k.studentName })),
      layout,
      `Response cards – ${c.name}`,
    );
    const safe = c.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'class';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`Response cards - ${safe}.pdf`)}`);
    res.send(pdf);
  });

  return r;
}
