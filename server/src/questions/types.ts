/**
 * Question types: what a teacher writes (the definition), what students receive (no answers),
 * what students send back, how answers are scored, and how a class's answers are summarised.
 * All scoring is rule-based and fully visible to the teacher. There is no AI anywhere.
 */
import { z } from 'zod';

export const QUESTION_TYPES = [
  'mc',
  'ms',
  'tf',
  'short',
  'numeric',
  'fill',
  'matching',
  'ordering',
  'categorize',
  'open',
  'exit',
  'poll',
  'wordcloud',
  'ranking',
  'drawing',
  'math',
  'photo',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** Types without a right answer: they are never marked correct or incorrect. */
export const UNGRADED: ReadonlySet<QuestionType> = new Set(['poll', 'wordcloud', 'ranking', 'exit']);
/** Types the teacher marks by hand. */
export const MANUAL: ReadonlySet<QuestionType> = new Set(['open', 'drawing', 'photo']);

/** Whether answers are marked by the teacher (a maths answer is, unless accepted answers were given). */
export function isManual(q: { type: QuestionType; data: Record<string, unknown> }) {
  return MANUAL.has(q.type) || (q.type === 'math' && !((q.data.accepted as unknown[] | undefined)?.length));
}

/**
 * Puts a LaTeX answer into a standard form so equivalent ways of typing the same thing match:
 * spacing, \left/\right, \dfrac, braces around single characters and × vs ·.
 */
export function normalizeLatex(src: string) {
  let s = src
    .replace(/\\(left|right)(?![a-zA-Z])/g, '')
    .replace(/\\[dt]frac/g, '\\frac')
    .replace(/\\cdot|\\times|\*/g, '\\times ')
    .replace(/\\[,;:! ]|~/g, '')
    .replace(/\s+/g, '');
  // x^{2} → x^2, a_{1} → a_1
  s = s.replace(/([\^_])\{([^{}\\])\}/g, '$1$2');
  // \frac{1}{2} and \frac12 are the same
  s = s.replace(/\\frac([^{\\])([^{\\])/g, '\\frac{$1}{$2}');
  return s.replace(/\\times(?=[^a-zA-Z])/g, '\\times');
}

const id = z.string().trim().min(1).max(40);
const text = z.string().trim().max(500);
const image = z.string().regex(/^[0-9a-f-]{36}\.(png|jpg|gif|webp)$/).nullable().optional();
const choice = z.object({ id, text: text.default(''), image });

const choices = (min: number) =>
  z
    .array(choice)
    .min(min, `Add at least ${min} choices.`)
    .max(10, 'Use at most 10 choices.')
    .refine((c) => c.every((x) => x.text || x.image), 'Every choice needs text or a picture.')
    .refine((c) => new Set(c.map((x) => x.id)).size === c.length, 'Choice ids must be unique.');

export const definitionSchemas = {
  mc: z
    .object({ choices: choices(2), correct: z.array(id).length(1, 'Mark the correct answer.') })
    .refine((d) => d.choices.some((c) => c.id === d.correct[0]), 'Mark the correct answer.'),
  ms: z
    .object({ choices: choices(2), correct: z.array(id).min(1, 'Mark at least one correct answer.') })
    .refine((d) => d.correct.every((c) => d.choices.some((x) => x.id === c)), 'Mark the correct answers.'),
  tf: z.object({ correct: z.boolean() }),
  short: z.object({
    accepted: z.array(z.string().trim().min(1).max(200)).min(1, 'Add at least one accepted answer.').max(20),
    caseSensitive: z.boolean().default(false),
  }),
  numeric: z.object({ value: z.number().finite(), tolerance: z.number().min(0).default(0), unit: z.string().trim().max(20).default('') }),
  fill: z
    .object({ text: z.string().trim().min(1).max(2000) })
    .refine((d) => /\[\[[^\]]+\]\]/.test(d.text), 'Mark at least one blank like this: The sun is a [[star]].'),
  matching: z.object({
    pairs: z
      .array(z.object({ id, left: text.min(1, 'Fill in both sides of each pair.'), right: text.min(1, 'Fill in both sides of each pair.') }))
      .min(2, 'Add at least 2 pairs.')
      .max(10),
  }),
  ordering: z.object({ items: z.array(z.object({ id, text: text.min(1, 'Items cannot be empty.') })).min(2, 'Add at least 2 items.').max(10) }),
  categorize: z
    .object({
      categories: z.array(z.object({ id, name: text.min(1, 'Name every category.') })).min(2, 'Add at least 2 categories.').max(6),
      items: z.array(z.object({ id, text: text.min(1, 'Items cannot be empty.'), category: id })).min(2, 'Add at least 2 items.').max(20),
    })
    .refine((d) => d.items.every((i) => d.categories.some((c) => c.id === i.category)), 'Put every item in a category.'),
  open: z.object({ sample: z.string().trim().max(2000).default('') }),
  exit: z.object({ askConfidence: z.boolean().default(true) }),
  poll: z.object({ choices: choices(2), multiple: z.boolean().default(false) }),
  wordcloud: z.object({ maxWords: z.number().int().min(1).max(3).default(1) }),
  ranking: z.object({ items: z.array(z.object({ id, text: text.min(1, 'Items cannot be empty.') })).min(2, 'Add at least 2 items.').max(10) }),
  drawing: z.object({ background: z.enum(['plain', 'lined', 'grid', 'graph', 'dots']).default('plain'), sample: z.string().trim().max(2000).default('') }),
  math: z.object({ accepted: z.array(z.string().trim().min(1).max(500)).max(20).default([]), sample: z.string().trim().max(2000).default('') }),
  photo: z.object({ sample: z.string().trim().max(2000).default('') }),
} satisfies Record<QuestionType, z.ZodType>;

export const settingsSchema = z.object({
  /** Shuffle choices (multiple choice, multiple select, poll) for each student. */
  randomize: z.boolean().default(false),
  /** Students may change their answer until the question is closed. */
  allowRevise: z.boolean().default(true),
  /** When students see the class results: never, or when the teacher reveals the answer. */
  showResults: z.enum(['never', 'on_reveal']).default('on_reveal'),
});
export type QuestionSettings = z.infer<typeof settingsSchema>;

export const questionInputSchema = z
  .object({
    type: z.enum(QUESTION_TYPES),
    prompt: z.string().trim().min(1, 'Write the question.').max(2000),
    image,
    data: z.unknown(),
    points: z.number().min(0).max(100).default(1),
    timeLimit: z.number().int().min(0).max(3600).default(0),
    explanation: z.string().trim().max(2000).default(''),
    settings: settingsSchema.default({ randomize: false, allowRevise: true, showResults: 'on_reveal' }),
    tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  })
  .transform((q, ctx) => {
    const r = definitionSchemas[q.type].safeParse(q.data);
    if (!r.success) {
      ctx.addIssue({ code: 'custom', message: r.error.issues[0]?.message ?? 'Check the question details.', path: ['data'] });
      return z.NEVER;
    }
    return { ...q, data: r.data as Record<string, unknown>, points: UNGRADED.has(q.type) ? 0 : q.points };
  });
export type QuestionInput = z.output<typeof questionInputSchema>;

export interface QuestionDef {
  type: QuestionType;
  prompt: string;
  image?: string | null;
  data: Record<string, unknown>;
  points: number;
  timeLimit: number;
  explanation: string;
  settings: QuestionSettings;
}

/* ───────────── Fill in the blanks ───────────── */

/** Splits "The [[sun|Sun]] is a [[star]]" into text parts and accepted answers for each blank. */
export function parseBlanks(src: string) {
  const parts: string[] = [];
  const blanks: string[][] = [];
  let last = 0;
  for (const m of src.matchAll(/\[\[([^\]]+)\]\]/g)) {
    parts.push(src.slice(last, m.index));
    blanks.push(m[1].split('|').map((s) => s.trim()).filter(Boolean));
    last = m.index! + m[0].length;
  }
  parts.push(src.slice(last));
  return { parts, blanks };
}

/* ───────────── What students receive ───────────── */

/** Deterministic shuffle so every student sees the same order for a given seed. */
export function seededShuffle<T>(arr: T[], seed: number): T[] {
  const out = [...arr];
  let s = seed >>> 0 || 1;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Removes everything that would give the answer away. Orders that are the answer are shuffled. */
export function studentView(q: QuestionDef, seed: number) {
  const d = q.data as Record<string, any>;
  let data: Record<string, unknown>;
  switch (q.type) {
    case 'mc':
    case 'ms':
    case 'poll':
      data = { choices: d.choices, multiple: q.type === 'ms' || (q.type === 'poll' && d.multiple) };
      break;
    case 'tf':
    case 'short':
    case 'open':
    case 'math':
    case 'photo':
      data = {};
      break;
    case 'drawing':
      data = { background: d.background };
      break;
    case 'numeric':
      data = { unit: d.unit };
      break;
    case 'fill': {
      const { parts, blanks } = parseBlanks(d.text);
      data = { parts, blanks: blanks.length };
      break;
    }
    case 'matching':
      data = {
        left: d.pairs.map((p: any) => ({ id: p.id, text: p.left })),
        right: seededShuffle(
          d.pairs.map((p: any) => ({ id: p.id, text: p.right })),
          seed,
        ),
      };
      break;
    case 'ordering':
    case 'ranking': {
      let items = seededShuffle(d.items as { id: string }[], seed + 7);
      // Never hand out an ordering question already in the right order.
      if (q.type === 'ordering' && items.length > 1 && items.every((it, i) => it.id === d.items[i].id)) items = [...items.slice(1), items[0]];
      data = { items };
      break;
    }
    case 'categorize':
      data = { categories: d.categories, items: seededShuffle(d.items.map((i: any) => ({ id: i.id, text: i.text })), seed + 3) };
      break;
    case 'exit':
      data = { askConfidence: d.askConfidence };
      break;
    case 'wordcloud':
      data = { maxWords: d.maxWords };
      break;
  }
  return {
    type: q.type,
    prompt: q.prompt,
    image: q.image ?? null,
    data,
    points: q.points,
    timeLimit: q.timeLimit,
    settings: { randomize: q.settings.randomize, allowRevise: q.settings.allowRevise },
  };
}

/* ───────────── Answers ───────────── */

const word = z.string().trim().min(1).max(40);
export const answerSchemas = {
  mc: z.object({ choice: id }),
  ms: z.object({ choices: z.array(id).max(10) }),
  tf: z.object({ value: z.boolean() }),
  short: z.object({ text: z.string().trim().min(1, 'Write an answer.').max(300) }),
  numeric: z.object({ value: z.number().finite() }),
  fill: z.object({ blanks: z.array(z.string().trim().max(200)).max(50) }),
  matching: z.object({ pairs: z.record(id, id) }),
  ordering: z.object({ order: z.array(id).max(10) }),
  categorize: z.object({ placement: z.record(id, id) }),
  open: z.object({ text: z.string().trim().min(1, 'Write an answer.').max(5000) }),
  exit: z.object({ text: z.string().trim().min(1, 'Write an answer.').max(3000), confidence: z.number().int().min(1).max(4).optional() }),
  poll: z.object({ choices: z.array(id).min(1, 'Choose an option.').max(10) }),
  wordcloud: z.object({ words: z.array(word).min(1, 'Type a word.').max(3) }),
  ranking: z.object({ order: z.array(id).max(10) }),
  drawing: z.object({
    strokes: z
      .array(
        z.object({
          color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
          width: z.number().min(0.5).max(40),
          points: z.array(z.tuple([z.number().min(-0.05).max(1.05), z.number().min(-0.05).max(1.05)])).min(1).max(2000),
        }),
      )
      .min(1, 'Draw your answer first.')
      .max(400, 'That drawing has too many lines. Clear some and try again.')
      .refine((st) => st.reduce((n, x) => n + x.points.length, 0) <= 30000, 'That drawing is too detailed to send. Try fewer lines.'),
  }),
  math: z.object({ latex: z.string().trim().min(1, 'Type your answer.').max(2000) }),
  photo: z.object({ file: z.string().regex(/^[0-9a-f-]{36}\.(png|jpg|gif|webp)$/, 'Add a photo first.') }),
} satisfies Record<QuestionType, z.ZodType>;

export type Answer = Record<string, any>;

/** Checks an answer's shape against the question (e.g. only real choice ids). Returns an error message or null. */
export function validateAnswer(q: QuestionDef, raw: unknown): { answer: Answer } | { error: string } {
  const r = answerSchemas[q.type].safeParse(raw);
  if (!r.success) return { error: r.error.issues[0]?.message ?? 'That answer is not valid.' };
  const a = r.data as Answer;
  const d = q.data as Record<string, any>;
  const ids = (list: { id: string }[]) => new Set(list.map((x) => x.id));
  switch (q.type) {
    case 'mc':
      if (!ids(d.choices).has(a.choice)) return { error: 'Choose one of the options.' };
      break;
    case 'ms':
    case 'poll': {
      const ok = ids(d.choices);
      if (!a.choices.every((c: string) => ok.has(c))) return { error: 'Choose from the options.' };
      if (q.type === 'poll' && !d.multiple && a.choices.length !== 1) return { error: 'Choose one option.' };
      a.choices = [...new Set(a.choices)];
      break;
    }
    case 'ordering':
    case 'ranking': {
      const ok = ids(d.items);
      if (a.order.length !== ok.size || !a.order.every((x: string) => ok.has(x)) || new Set(a.order).size !== ok.size)
        return { error: 'Put every item in order.' };
      break;
    }
    case 'matching': {
      const ok = ids(d.pairs);
      if (!Object.entries(a.pairs).every(([l, r]) => ok.has(l) && ok.has(r as string))) return { error: 'Match items from the lists.' };
      break;
    }
    case 'categorize': {
      const items = ids(d.items);
      const cats = ids(d.categories);
      if (!Object.entries(a.placement).every(([i, c]) => items.has(i) && cats.has(c as string))) return { error: 'Sort the items into the categories.' };
      break;
    }
    case 'fill': {
      const n = parseBlanks(d.text).blanks.length;
      if (a.blanks.length !== n) return { error: `Fill in all ${n} blanks.` };
      break;
    }
    case 'wordcloud':
      if (a.words.length > d.maxWords) return { error: `Type at most ${d.maxWords} word${d.maxWords === 1 ? '' : 's'}.` };
      break;
  }
  return { answer: a };
}

const norm = (s: string, caseSensitive = false) => {
  const t = s.normalize('NFC').trim().replace(/\s+/g, ' ');
  return caseSensitive ? t : t.toLocaleLowerCase();
};

/**
 * Scores an answer. Returns null for questions without a right answer or that the teacher marks.
 * `fraction` is 0–1 (partial credit for blanks, matching, ordering and sorting); `correct` is true only for a full score.
 */
export function scoreAnswer(q: QuestionDef, a: Answer): { correct: boolean; fraction: number; score: number } | null {
  if (UNGRADED.has(q.type) || isManual(q)) return null;
  const d = q.data as Record<string, any>;
  let fraction = 0;
  switch (q.type) {
    case 'mc':
      fraction = d.correct[0] === a.choice ? 1 : 0;
      break;
    case 'ms': {
      const want = new Set<string>(d.correct);
      const got = new Set<string>(a.choices);
      fraction = want.size === got.size && [...want].every((x) => got.has(x)) ? 1 : 0;
      break;
    }
    case 'tf':
      fraction = d.correct === a.value ? 1 : 0;
      break;
    case 'short':
      fraction = d.accepted.some((x: string) => norm(x, d.caseSensitive) === norm(a.text, d.caseSensitive)) ? 1 : 0;
      break;
    case 'numeric':
      fraction = Math.abs(a.value - d.value) <= d.tolerance + 1e-9 ? 1 : 0;
      break;
    case 'fill': {
      const { blanks } = parseBlanks(d.text);
      const right = blanks.filter((acc, i) => acc.some((x) => norm(x) === norm(a.blanks[i] ?? ''))).length;
      fraction = right / blanks.length;
      break;
    }
    case 'matching':
      fraction = d.pairs.filter((p: any) => a.pairs[p.id] === p.id).length / d.pairs.length;
      break;
    case 'ordering':
      fraction = d.items.filter((it: any, i: number) => a.order[i] === it.id).length / d.items.length;
      break;
    case 'categorize':
      fraction = d.items.filter((it: any) => a.placement[it.id] === it.category).length / d.items.length;
      break;
    case 'math': {
      const got = normalizeLatex(a.latex);
      fraction = (d.accepted as string[]).some((x) => normalizeLatex(x) === got) ? 1 : 0;
      break;
    }
  }
  return { correct: fraction === 1, fraction, score: Math.round(fraction * q.points * 100) / 100 };
}

/** The correct answer in the same shape students send, for the reveal. */
export function answerKey(q: QuestionDef): Answer | null {
  const d = q.data as Record<string, any>;
  switch (q.type) {
    case 'mc':
      return { choice: d.correct[0] };
    case 'ms':
      return { choices: d.correct };
    case 'tf':
      return { value: d.correct };
    case 'short':
      return { accepted: d.accepted };
    case 'numeric':
      return { value: d.value, tolerance: d.tolerance, unit: d.unit };
    case 'fill':
      return { blanks: parseBlanks(d.text).blanks };
    case 'matching':
      return { pairs: Object.fromEntries(d.pairs.map((p: any) => [p.id, p.id])) };
    case 'ordering':
      return { order: d.items.map((i: any) => i.id) };
    case 'categorize':
      return { placement: Object.fromEntries(d.items.map((i: any) => [i.id, i.category])) };
    case 'math':
      return d.accepted.length ? { accepted: d.accepted } : null;
    default:
      return null;
  }
}

/* ───────────── Class summary ───────────── */

export interface ResponseRow {
  studentId: number;
  answer: Answer;
  correct: boolean | null;
  fraction: number | null;
}

/** Summarises a class's answers for charts: counts per choice, word frequencies, average rank, etc. */
export function summarize(q: QuestionDef, rows: ResponseRow[]) {
  const d = q.data as Record<string, any>;
  const graded = rows.filter((r) => r.correct !== null);
  const base = {
    answered: rows.length,
    correct: graded.filter((r) => r.correct).length,
    graded: graded.length,
    averageFraction: graded.length ? graded.reduce((s, r) => s + (r.fraction ?? 0), 0) / graded.length : null,
  };
  switch (q.type) {
    case 'mc':
    case 'ms':
    case 'poll': {
      const counts: Record<string, number> = Object.fromEntries(d.choices.map((c: any) => [c.id, 0]));
      for (const r of rows) for (const c of q.type === 'mc' ? [r.answer.choice] : r.answer.choices) if (c in counts) counts[c]++;
      return { ...base, kind: 'choices' as const, counts };
    }
    case 'tf': {
      const counts = { true: 0, false: 0 };
      for (const r of rows) counts[r.answer.value ? 'true' : 'false']++;
      return { ...base, kind: 'choices' as const, counts };
    }
    case 'wordcloud': {
      const freq = new Map<string, { word: string; count: number }>();
      for (const r of rows)
        for (const w of r.answer.words as string[]) {
          const k = norm(w);
          const e = freq.get(k) ?? { word: w.trim(), count: 0 };
          e.count++;
          freq.set(k, e);
        }
      return { ...base, kind: 'words' as const, words: [...freq.values()].sort((a, b) => b.count - a.count).slice(0, 80) };
    }
    case 'ranking': {
      const totals: Record<string, number> = Object.fromEntries(d.items.map((i: any) => [i.id, 0]));
      for (const r of rows) (r.answer.order as string[]).forEach((id, i) => (totals[id] += i + 1));
      const avg = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, rows.length ? v / rows.length : null]));
      return { ...base, kind: 'ranking' as const, averageRank: avg };
    }
    case 'numeric': {
      const values = rows.map((r) => r.answer.value as number).sort((a, b) => a - b);
      const counts = new Map<number, number>();
      for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
      return {
        ...base,
        kind: 'values' as const,
        values: [...counts.entries()].map(([value, count]) => ({ value, count })).slice(0, 30),
        median: values.length ? values[Math.floor(values.length / 2)] : null,
      };
    }
    case 'exit': {
      const confidence = [0, 0, 0, 0];
      for (const r of rows) if (r.answer.confidence) confidence[r.answer.confidence - 1]++;
      return { ...base, kind: 'text' as const, confidence };
    }
    case 'fill':
    case 'matching':
    case 'ordering':
    case 'categorize':
      return { ...base, kind: 'score' as const };
    case 'drawing':
    case 'photo':
      return { ...base, kind: 'gallery' as const };
    default:
      return { ...base, kind: 'text' as const };
  }
}
