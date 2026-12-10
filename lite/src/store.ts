/**
 * Everything Conek Lite keeps lives in this browser (IndexedDB): classes, lessons (boards), quizzes,
 * reports and points. "Backup" downloads it all as one file that "Restore" reads back, so work can move
 * to another computer or be kept safe.
 */
export interface Student {
  id: number;
  name: string;
}
export interface ClassRec {
  id: number;
  name: string;
  students: Student[];
}
export type Point = [number, number];
export interface StrokeItem {
  id: string;
  kind: 'stroke';
  tool: 'pen' | 'hl';
  color: string;
  width: number;
  points: Point[];
}
export interface TextItem {
  id: string;
  kind: 'text';
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
}
export type Item = StrokeItem | TextItem;
export type Paper = 'blank' | 'lined' | 'grid' | 'dots' | 'dark';
export interface Sheet {
  id: string;
  paper: Paper;
  /** A page imported from a PDF or a picture (a JPEG data URL), drawn under the writing. */
  image?: string;
  items: Item[];
}
export interface Deck {
  id: number;
  title: string;
  sheets: Sheet[];
  updatedAt: number;
}
export type QType = 'mc' | 'tf' | 'poll' | 'short';
export interface Question {
  id: string;
  type: QType;
  prompt: string;
  choices: string[];
  /** Indexes of the correct choices (mc, tf); accepted answers for short answers are in `accept`. */
  correct: number[];
  accept?: string[];
  time: number;
}
export interface Quiz {
  id: number;
  title: string;
  questions: Question[];
}
export interface AnswerRec {
  key: string;
  name: string;
  q: number;
  answer: string;
  correct: boolean | null;
  ms?: number;
  points?: number;
}
export interface Report {
  id: number;
  at: number;
  kind: 'question' | 'quiz';
  title: string;
  classId: number | null;
  className: string | null;
  questions: Question[];
  answers: AnswerRec[];
  /** Show-of-hands counts typed in by the teacher (for classes without devices). */
  hands?: Record<number, number[]>;
}
export interface Award {
  id: number;
  studentId: number;
  points: number;
  reason: string;
  at: number;
}

/* ───────────── A tiny IndexedDB key–value store ───────────── */

const DB = 'conek-lite';
let dbp: Promise<IDBDatabase> | null = null;
function db() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction('kv', mode);
    const r = run(t.objectStore('kv'));
    t.oncomplete = () => resolve(r.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('Saving failed (is the browser storage full?)'));
  });
}
export const kv = {
  get: <T>(key: string) => tx<T | undefined>('readonly', (s) => s.get(key) as IDBRequest<T | undefined>),
  set: (key: string, value: unknown) => tx('readwrite', (s) => s.put(value, key)),
  del: (key: string) => tx('readwrite', (s) => s.delete(key)),
  keys: () => tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys()),
  clear: () => tx('readwrite', (s) => s.clear()),
};

export const newId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);
export const uid = (p = '') => p + Math.random().toString(36).slice(2, 10);

/* ───────────── Typed helpers ───────────── */

export const store = {
  classes: async () => (await kv.get<ClassRec[]>('classes')) ?? [],
  saveClasses: (c: ClassRec[]) => kv.set('classes', c),
  decks: async () => (await kv.get<{ id: number; title: string; updatedAt: number; count: number }[]>('decks')) ?? [],
  deck: (id: number) => kv.get<Deck>(`deck:${id}`),
  async saveDeck(d: Deck) {
    d.updatedAt = Date.now();
    await kv.set(`deck:${d.id}`, d);
    const list = (await store.decks()).filter((x) => x.id !== d.id);
    list.unshift({ id: d.id, title: d.title, updatedAt: d.updatedAt, count: d.sheets.length });
    await kv.set('decks', list);
  },
  async deleteDeck(id: number) {
    await kv.del(`deck:${id}`);
    await kv.set('decks', (await store.decks()).filter((x) => x.id !== id));
  },
  quizzes: async () => (await kv.get<Quiz[]>('quizzes')) ?? [],
  saveQuizzes: (q: Quiz[]) => kv.set('quizzes', q),
  reports: async () => (await kv.get<Report[]>('reports')) ?? [],
  async addReport(r: Report) {
    const all = await store.reports();
    const i = all.findIndex((x) => x.id === r.id);
    if (i >= 0) all[i] = r;
    else all.unshift(r);
    await kv.set('reports', all.slice(0, 500));
  },
  async deleteReport(id: number) {
    await kv.set('reports', (await store.reports()).filter((r) => r.id !== id));
  },
  awards: async (classId: number) => (await kv.get<Award[]>(`points:${classId}`)) ?? [],
  saveAwards: (classId: number, a: Award[]) => kv.set(`points:${classId}`, a),
};

/* ───────────── Backup and restore ───────────── */

export async function exportAll() {
  const out: Record<string, unknown> = {};
  for (const k of await kv.keys()) out[String(k)] = await kv.get(String(k));
  return new Blob([JSON.stringify({ app: 'conek-lite', format: 1, savedAt: new Date().toISOString(), data: out })], { type: 'application/json' });
}

export async function importAll(file: File) {
  const parsed = JSON.parse(await file.text()) as { app?: string; data?: Record<string, unknown> };
  if (parsed.app !== 'conek-lite' || !parsed.data) throw new Error('This is not a Conek Lite backup file.');
  await kv.clear();
  for (const [k, v] of Object.entries(parsed.data)) await kv.set(k, v);
}

/** Asks the browser not to clear this site's storage when space runs low. */
export function keepStorage() {
  void navigator.storage?.persist?.().catch(() => {});
}
