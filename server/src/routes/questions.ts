import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { config } from '../config.js';
import { logActivity, type DB } from '../db.js';
import { HttpError, parse } from '../http.js';
import { placementJson, questionJson, saveQuestion, toDef, type PlacementRow, type QuestionRow } from '../questions/store.js';
import { answerKey, questionInputSchema, scoreAnswer, studentView, validateAnswer } from '../questions/types.js';
import type { DocumentRow } from './documents.js';

const IMAGE_TYPES: [string, (b: Buffer) => boolean][] = [
  ['png', (b) => b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG'],
  ['jpg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['gif', (b) => b.subarray(0, 4).toString('latin1') === 'GIF8'],
  ['webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];

const withBank = (body: unknown) => {
  const q = parse(questionInputSchema, body);
  const inBank = (body as { inBank?: unknown })?.inBank;
  return { ...q, inBank: inBank === undefined ? true : !!inBank };
};

export function questionRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth('teacher', 'admin'));
  const upload = multer({ dest: path.join(config.uploadDir, 'tmp'), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

  const own = (req: AuthedRequest) => {
    const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(Number(req.params.id)) as QuestionRow | undefined;
    if (!q || q.owner_id !== req.user!.id) throw new HttpError(404, 'Question not found.');
    return q;
  };

  r.get('/', (req: AuthedRequest, res) => {
    const where = ['owner_id = ?', 'in_bank = 1'];
    const params: unknown[] = [req.user!.id];
    const { q, type, tag } = req.query as Record<string, string | undefined>;
    if (q?.trim()) {
      where.push('(prompt LIKE ? OR tags LIKE ?)');
      params.push(`%${q.trim()}%`, `%${q.trim()}%`);
    }
    if (type) {
      where.push('type = ?');
      params.push(type);
    }
    if (tag) {
      where.push('tags LIKE ?');
      params.push(`%${JSON.stringify(tag).slice(1, -1)}%`);
    }
    const rows = db.prepare(`SELECT * FROM questions WHERE ${where.join(' AND ')} ORDER BY updated_at DESC, id DESC LIMIT 500`).all(...params) as QuestionRow[];
    const allTags = new Set<string>();
    for (const row of db.prepare('SELECT tags FROM questions WHERE owner_id = ? AND in_bank = 1').all(req.user!.id) as { tags: string }[])
      for (const t of JSON.parse(row.tags) as string[]) allTags.add(t);
    res.json({ questions: rows.map((x) => questionJson(db, x)), tags: [...allTags].sort((a, b) => a.localeCompare(b)) });
  });

  r.post('/', (req: AuthedRequest, res) => {
    const q = withBank(req.body);
    const id = saveQuestion(db, req.user!.id, q);
    logActivity(db, req.user!.id, 'question_create', q.prompt.slice(0, 80));
    res.status(201).json({ question: questionJson(db, db.prepare('SELECT * FROM questions WHERE id = ?').get(id) as QuestionRow) });
  });

  /** Tries an answer against a question without saving anything (for the editor preview). */
  r.post('/check', (req, res) => {
    const body = z.object({ question: z.unknown(), answer: z.unknown() }).parse(req.body);
    const q = parse(questionInputSchema, body.question);
    const def = { ...q, image: q.image ?? null };
    const v = validateAnswer(def, body.answer);
    if ('error' in v) return res.json({ ok: false, error: v.error });
    res.json({ ok: true, result: scoreAnswer(def, v.answer), key: answerKey(def), explanation: def.explanation });
  });

  /** Student view of a question, for previews. */
  r.post('/preview', (req, res) => {
    const q = parse(questionInputSchema, req.body);
    res.json({ view: { ...studentView({ ...q, image: q.image ?? null }, 1), imageUrl: q.image ? `/api/question-images/${q.image}` : null } });
  });

  r.post('/images', upload.single('file'), (req: AuthedRequest, res) => {
    const file = req.file;
    if (!file) throw new HttpError(400, 'Choose a picture.');
    try {
      const head = Buffer.alloc(12);
      const fd = fs.openSync(file.path, 'r');
      fs.readSync(fd, head, 0, 12, 0);
      fs.closeSync(fd);
      const ext = IMAGE_TYPES.find(([, test]) => test(head))?.[0];
      if (!ext) throw new HttpError(415, 'Use a PNG, JPG, GIF or WebP picture.');
      const name = `${crypto.randomUUID()}.${ext}`;
      fs.renameSync(file.path, path.join(config.uploadDir, name));
      res.status(201).json({ name, url: `/api/question-images/${name}` });
    } finally {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    }
  });

  r.get('/:id', (req: AuthedRequest, res) => {
    res.json({ question: questionJson(db, own(req)) });
  });

  r.put('/:id', (req: AuthedRequest, res) => {
    const existing = own(req);
    const q = withBank(req.body);
    saveQuestion(db, req.user!.id, q, existing.id);
    res.json({ question: questionJson(db, db.prepare('SELECT * FROM questions WHERE id = ?').get(existing.id) as QuestionRow) });
  });

  r.post('/:id/duplicate', (req: AuthedRequest, res) => {
    const q = own(req);
    const def = toDef(q);
    const id = saveQuestion(db, req.user!.id, {
      ...def,
      image: def.image ?? null,
      prompt: def.prompt,
      tags: JSON.parse(q.tags),
      inBank: true,
    });
    res.status(201).json({ question: questionJson(db, db.prepare('SELECT * FROM questions WHERE id = ?').get(id) as QuestionRow) });
  });

  r.delete('/:id', (req: AuthedRequest, res) => {
    const q = own(req);
    // Questions used in lessons stay available to those lessons; they are only removed from the bank.
    const used = (db.prepare('SELECT (SELECT COUNT(*) FROM placements WHERE question_id = ?) + (SELECT COUNT(*) FROM quiz_items WHERE question_id = ?) AS n').get(q.id, q.id) as { n: number }).n;
    if (used && req.query.everywhere !== '1') db.prepare('UPDATE questions SET in_bank = 0 WHERE id = ?').run(q.id);
    else {
      db.prepare('DELETE FROM quiz_items WHERE question_id = ?').run(q.id);
      db.prepare('DELETE FROM questions WHERE id = ?').run(q.id);
    }
    res.json({ ok: true, keptInLessons: used > 0 && req.query.everywhere !== '1' });
  });

  return r;
}

/** Question pictures. Names are random and unguessable; any signed-in user may load them. */
export function questionImageRoutes() {
  const r = Router();
  r.use(requireAuth());
  r.get('/:name', (req, res) => {
    const name = req.params.name;
    if (!/^[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(name)) throw new HttpError(404, 'Not found.');
    const file = path.join(config.uploadDir, name);
    if (!fs.existsSync(file)) throw new HttpError(404, 'Not found.');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(file);
  });
  return r;
}

/** Questions placed on document pages and at video/audio timestamps. Mounted at /api/documents/:docId/placements. */
export function placementRoutes(db: DB) {
  const r = Router({ mergeParams: true });
  r.use(requireAuth('teacher', 'admin'));

  const ownDoc = (req: AuthedRequest) => {
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number((req.params as { docId: string }).docId)) as DocumentRow | undefined;
    if (!doc || doc.owner_id !== req.user!.id) throw new HttpError(404, 'Document not found.');
    if (doc.status !== 'ready') throw new HttpError(409, 'Wait until the document is ready.');
    return doc;
  };

  const body = z.object({
    questionId: z.number().int(),
    page: z.number().int().min(1),
    mediaId: z.number().int().nullable().optional(),
    atSeconds: z.number().min(0).max(24 * 3600).nullable().optional(),
    autoLaunch: z.boolean().default(true),
    required: z.boolean().default(false),
    autoResume: z.boolean().default(false),
  });

  const check = (req: AuthedRequest, doc: DocumentRow, b: z.infer<typeof body>) => {
    const q = db.prepare('SELECT owner_id FROM questions WHERE id = ?').get(b.questionId) as { owner_id: number } | undefined;
    if (!q || q.owner_id !== req.user!.id) throw new HttpError(404, 'Question not found.');
    if (b.page > doc.page_count) throw new HttpError(400, `This document has ${doc.page_count} pages.`);
    if (b.mediaId) {
      const m = db.prepare('SELECT kind, page FROM document_media WHERE id = ? AND document_id = ?').get(b.mediaId, doc.id) as
        | { kind: string; page: number }
        | undefined;
      if (!m) throw new HttpError(404, 'That video is not part of this document.');
      if (m.kind === 'youtube') throw new HttpError(400, 'Checkpoints need a video or audio file. YouTube videos cannot be paused automatically.');
      if (b.atSeconds === null || b.atSeconds === undefined) throw new HttpError(400, 'Choose the time in the video.');
      b.page = m.page;
    } else b.atSeconds = null;
  };

  r.get('/', (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    const rows = db
      .prepare('SELECT * FROM placements WHERE document_id = ? ORDER BY page, media_id IS NOT NULL, at_seconds, id')
      .all(doc.id) as PlacementRow[];
    res.json({ placements: rows.map((p) => placementJson(db, p)) });
  });

  r.post('/', (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    const b = parse(body, req.body);
    check(req, doc, b);
    const info = db
      .prepare(
        'INSERT INTO placements (document_id, question_id, page, media_id, at_seconds, auto_launch, required, auto_resume) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(doc.id, b.questionId, b.page, b.mediaId ?? null, b.atSeconds ?? null, b.autoLaunch ? 1 : 0, b.required ? 1 : 0, b.autoResume ? 1 : 0);
    res.status(201).json({ placement: placementJson(db, db.prepare('SELECT * FROM placements WHERE id = ?').get(info.lastInsertRowid) as PlacementRow) });
  });

  r.patch('/:pid', (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    const p = db.prepare('SELECT * FROM placements WHERE id = ? AND document_id = ?').get(Number(req.params.pid), doc.id) as PlacementRow | undefined;
    if (!p) throw new HttpError(404, 'Not found.');
    const b = parse(body.partial(), req.body);
    const merged = {
      questionId: p.question_id,
      page: b.page ?? p.page,
      mediaId: b.mediaId === undefined ? p.media_id : b.mediaId,
      atSeconds: b.atSeconds === undefined ? p.at_seconds : b.atSeconds,
      autoLaunch: b.autoLaunch ?? !!p.auto_launch,
      required: b.required ?? !!p.required,
      autoResume: b.autoResume ?? !!p.auto_resume,
    };
    check(req, doc, merged);
    db.prepare('UPDATE placements SET page = ?, media_id = ?, at_seconds = ?, auto_launch = ?, required = ?, auto_resume = ? WHERE id = ?').run(
      merged.page,
      merged.mediaId,
      merged.atSeconds,
      merged.autoLaunch ? 1 : 0,
      merged.required ? 1 : 0,
      merged.autoResume ? 1 : 0,
      p.id,
    );
    res.json({ placement: placementJson(db, db.prepare('SELECT * FROM placements WHERE id = ?').get(p.id) as PlacementRow) });
  });

  r.delete('/:pid', (req: AuthedRequest, res) => {
    const doc = ownDoc(req);
    db.prepare('DELETE FROM placements WHERE id = ? AND document_id = ?').run(Number(req.params.pid), doc.id);
    res.json({ ok: true });
  });

  return r;
}
