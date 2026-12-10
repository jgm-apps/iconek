import type { DB } from '../db.js';
import type { QuestionDef, QuestionInput, QuestionSettings, QuestionType } from './types.js';

export interface QuestionRow {
  id: number;
  owner_id: number;
  type: QuestionType;
  prompt: string;
  image: string | null;
  data: string;
  points: number;
  time_limit: number;
  explanation: string;
  settings: string;
  tags: string;
  in_bank: number;
  created_at: string;
  updated_at: string;
}

export interface PlacementRow {
  id: number;
  document_id: number;
  question_id: number;
  page: number;
  media_id: number | null;
  at_seconds: number | null;
  auto_launch: number;
  required: number;
  auto_resume: number;
}

export const imageUrl = (name: string | null | undefined) => (name ? `/api/question-images/${name}` : null);

export function toDef(r: QuestionRow): QuestionDef {
  return {
    type: r.type,
    prompt: r.prompt,
    image: r.image,
    data: JSON.parse(r.data),
    points: r.points,
    timeLimit: r.time_limit,
    explanation: r.explanation,
    settings: JSON.parse(r.settings) as QuestionSettings,
  };
}

export function questionJson(db: DB, r: QuestionRow) {
  const used = db.prepare('SELECT (SELECT COUNT(*) FROM placements WHERE question_id = ?) + (SELECT COUNT(*) FROM quiz_items WHERE question_id = ?) AS n').get(r.id, r.id) as { n: number };
  return {
    id: r.id,
    ...toDef(r),
    tags: JSON.parse(r.tags) as string[],
    inBank: !!r.in_bank,
    usedIn: used.n,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function saveQuestion(db: DB, ownerId: number, q: QuestionInput & { inBank?: boolean }, id?: number) {
  const values = [
    q.type,
    q.prompt,
    q.image ?? null,
    JSON.stringify(q.data),
    q.points,
    q.timeLimit,
    q.explanation,
    JSON.stringify(q.settings),
    JSON.stringify([...new Set(q.tags)]),
    q.inBank === false ? 0 : 1,
  ];
  if (id) {
    db.prepare(
      `UPDATE questions SET type = ?, prompt = ?, image = ?, data = ?, points = ?, time_limit = ?, explanation = ?, settings = ?, tags = ?, in_bank = ?,
       updated_at = datetime('now') WHERE id = ? AND owner_id = ?`,
    ).run(...values, id, ownerId);
    return id;
  }
  return Number(
    db
      .prepare(
        `INSERT INTO questions (type, prompt, image, data, points, time_limit, explanation, settings, tags, in_bank, owner_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(...values, ownerId).lastInsertRowid,
  );
}

export function placementJson(db: DB, p: PlacementRow) {
  const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(p.question_id) as QuestionRow | undefined;
  return {
    id: p.id,
    page: p.page,
    mediaId: p.media_id,
    atSeconds: p.at_seconds,
    autoLaunch: !!p.auto_launch,
    required: !!p.required,
    autoResume: !!p.auto_resume,
    question: q ? questionJson(db, q) : null,
  };
}
