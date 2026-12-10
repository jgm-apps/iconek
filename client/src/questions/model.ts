import type { IconName } from '../components/Icon';

export type QuestionType =
  | 'mc'
  | 'ms'
  | 'tf'
  | 'short'
  | 'numeric'
  | 'fill'
  | 'matching'
  | 'ordering'
  | 'categorize'
  | 'open'
  | 'exit'
  | 'poll'
  | 'wordcloud'
  | 'ranking'
  | 'drawing'
  | 'math'
  | 'photo';

export interface Choice {
  id: string;
  text: string;
  image?: string | null;
  imageUrl?: string | null;
}

export interface QuestionSettings {
  randomize: boolean;
  allowRevise: boolean;
  showResults: 'never' | 'on_reveal';
}

export interface QuestionDraft {
  type: QuestionType;
  prompt: string;
  image: string | null;
  imageUrl?: string | null;
  data: Record<string, any>;
  points: number;
  timeLimit: number;
  explanation: string;
  settings: QuestionSettings;
  tags: string[];
  inBank?: boolean;
}

export interface Question extends QuestionDraft {
  id: number;
  usedIn: number;
  createdAt: string;
  updatedAt: string;
}

/** What students receive: no answers. */
export interface StudentView {
  type: QuestionType;
  prompt: string;
  image: string | null;
  imageUrl: string | null;
  data: Record<string, any>;
  points: number;
  timeLimit: number;
  settings: { randomize: boolean; allowRevise: boolean };
}

export type Answer = Record<string, any>;

export interface Summary {
  answered: number;
  correct: number;
  graded: number;
  averageFraction: number | null;
  kind: 'choices' | 'words' | 'ranking' | 'values' | 'text' | 'score' | 'gallery';
  counts?: Record<string, number>;
  words?: { word: string; count: number }[];
  averageRank?: Record<string, number | null>;
  values?: { value: number; count: number }[];
  median?: number | null;
  confidence?: number[];
}

export interface ResponseInfo {
  id: number;
  studentId?: number;
  name: string;
  answer: Answer;
  correct: boolean | null;
  fraction?: number | null;
  score: number | null;
  markedByTeacher: boolean;
  feedback: string;
}

export const TYPES: { type: QuestionType; label: string; icon: IconName; help: string; group: 'Check understanding' | 'Gather views' | 'Open responses' }[] = [
  { type: 'mc', label: 'Multiple choice', icon: 'check', help: 'One correct answer from a list.', group: 'Check understanding' },
  { type: 'ms', label: 'Multiple select', icon: 'checks', help: 'Several correct answers from a list.', group: 'Check understanding' },
  { type: 'tf', label: 'True or false', icon: 'toggle', help: 'A statement that is true or false.', group: 'Check understanding' },
  { type: 'short', label: 'Short answer', icon: 'type', help: 'A word or phrase, checked against accepted answers.', group: 'Check understanding' },
  { type: 'numeric', label: 'Numerical', icon: 'hash', help: 'A number, with an optional tolerance and unit.', group: 'Check understanding' },
  { type: 'fill', label: 'Fill in the blanks', icon: 'type', help: 'Text with gaps. Partial credit per blank.', group: 'Check understanding' },
  { type: 'matching', label: 'Matching', icon: 'link', help: 'Match each item to its partner.', group: 'Check understanding' },
  { type: 'ordering', label: 'Ordering', icon: 'list', help: 'Put steps or events in the right order.', group: 'Check understanding' },
  { type: 'categorize', label: 'Categorization', icon: 'grid', help: 'Sort items into groups.', group: 'Check understanding' },
  { type: 'poll', label: 'Poll', icon: 'bars', help: 'Opinions or predictions. No right answer.', group: 'Gather views' },
  { type: 'wordcloud', label: 'Word cloud', icon: 'cloud', help: 'Students type words; popular words grow bigger.', group: 'Gather views' },
  { type: 'ranking', label: 'Ranking', icon: 'list', help: 'Students rank items. Shows the class average.', group: 'Gather views' },
  { type: 'open', label: 'Open-ended', icon: 'notes', help: 'A written explanation that you mark.', group: 'Open responses' },
  { type: 'exit', label: 'Exit ticket', icon: 'logout', help: 'An end-of-lesson reflection with a confidence rating.', group: 'Open responses' },
  { type: 'drawing', label: 'Drawing', icon: 'pen', help: 'Students draw or sketch their answer. You mark it.', group: 'Open responses' },
  { type: 'math', label: 'Maths answer', icon: 'sigma', help: 'A formula or expression, typed with a maths keyboard.', group: 'Check understanding' },
  { type: 'photo', label: 'Photo', icon: 'image', help: 'Students photograph their work or a model. You mark it.', group: 'Open responses' },
];
export const TYPE_LABEL = Object.fromEntries(TYPES.map((t) => [t.type, t.label])) as Record<QuestionType, string>;
export const UNGRADED = new Set<QuestionType>(['poll', 'wordcloud', 'ranking', 'exit']);

let counter = 0;
export const uid = (p = 'x') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export function defaultData(type: QuestionType): Record<string, any> {
  const choices = () => [
    { id: uid('c'), text: '' },
    { id: uid('c'), text: '' },
    { id: uid('c'), text: '' },
    { id: uid('c'), text: '' },
  ];
  switch (type) {
    case 'mc':
      return { choices: choices(), correct: [] };
    case 'ms':
      return { choices: choices(), correct: [] };
    case 'poll':
      return { choices: choices(), multiple: false };
    case 'tf':
      return { correct: true };
    case 'short':
      return { accepted: [''], caseSensitive: false };
    case 'numeric':
      return { value: 0, tolerance: 0, unit: '' };
    case 'fill':
      return { text: '' };
    case 'matching':
      return { pairs: [0, 1, 2].map(() => ({ id: uid('p'), left: '', right: '' })) };
    case 'ordering':
    case 'ranking':
      return { items: [0, 1, 2].map(() => ({ id: uid('i'), text: '' })) };
    case 'categorize': {
      const a = uid('g');
      const b = uid('g');
      return {
        categories: [
          { id: a, name: '' },
          { id: b, name: '' },
        ],
        items: [
          { id: uid('i'), text: '', category: a },
          { id: uid('i'), text: '', category: b },
        ],
      };
    }
    case 'open':
      return { sample: '' };
    case 'exit':
      return { askConfidence: true };
    case 'wordcloud':
      return { maxWords: 1 };
    case 'drawing':
      return { background: 'plain', sample: '' };
    case 'math':
      return { accepted: [], sample: '' };
    case 'photo':
      return { sample: '' };
  }
}

/** Answers the teacher marks by hand. */
export function isManual(type: QuestionType, data: Record<string, any>) {
  return type === 'open' || type === 'drawing' || type === 'photo' || (type === 'math' && !data.accepted?.length);
}

export function newDraft(type: QuestionType = 'mc'): QuestionDraft {
  return {
    type,
    prompt: '',
    image: null,
    data: defaultData(type),
    points: UNGRADED.has(type) ? 0 : 1,
    timeLimit: 0,
    explanation: '',
    settings: { randomize: false, allowRevise: true, showResults: 'on_reveal' },
    tags: [],
    inBank: true,
  };
}

/** Removes empty rows before saving so half-filled lists do not block validation. */
export function cleanDraft(d: QuestionDraft): QuestionDraft {
  const data = structuredClone(d.data);
  if (Array.isArray(data.choices)) data.choices = data.choices.filter((c: Choice) => c.text.trim() || c.image);
  if (Array.isArray(data.correct)) data.correct = data.correct.filter((id: string) => data.choices?.some((c: Choice) => c.id === id));
  if (Array.isArray(data.accepted)) data.accepted = data.accepted.map((s: string) => s.trim()).filter(Boolean);
  if (Array.isArray(data.items)) data.items = data.items.filter((i: { text: string }) => i.text.trim());
  if (Array.isArray(data.pairs)) data.pairs = data.pairs.filter((p: { left: string; right: string }) => p.left.trim() || p.right.trim());
  const { imageUrl: _i, ...rest } = d;
  return { ...rest, data, points: UNGRADED.has(d.type) ? 0 : d.points };
}

export const LETTERS = 'ABCDEFGHIJ';

export function formatSeconds(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

/** Short text version of an answer, for lists. */
export function answerText(view: { type: QuestionType; data: Record<string, any> }, a: Answer | null | undefined): string {
  if (!a) return '';
  const d = view.data;
  const choiceLabel = (id: string) => {
    const i = (d.choices as Choice[] | undefined)?.findIndex((c) => c.id === id) ?? -1;
    return i >= 0 ? `${LETTERS[i]}${d.choices[i].text ? ` ${d.choices[i].text}` : ''}` : id;
  };
  switch (view.type) {
    case 'mc':
      return choiceLabel(a.choice);
    case 'ms':
    case 'poll':
      return (a.choices as string[]).map(choiceLabel).join(', ');
    case 'tf':
      return a.value ? 'True' : 'False';
    case 'short':
    case 'open':
      return a.text;
    case 'exit':
      return `${a.text}${a.confidence ? ` (confidence ${a.confidence}/4)` : ''}`;
    case 'numeric':
      return `${a.value}${d.unit ? ` ${d.unit}` : ''}`;
    case 'fill':
      return (a.blanks as string[]).join(' · ');
    case 'wordcloud':
      return (a.words as string[]).join(', ');
    case 'drawing':
      return `Drawing (${(a.strokes as unknown[]).length} line${(a.strokes as unknown[]).length === 1 ? '' : 's'})`;
    case 'math':
      return a.latex;
    case 'photo':
      return 'Photo';
    case 'ordering':
    case 'ranking': {
      const items = d.items as { id: string; text: string }[];
      return (a.order as string[]).map((id) => items.find((i) => i.id === id)?.text ?? id).join(' → ');
    }
    case 'matching': {
      const left = (d.left ?? d.pairs?.map((p: any) => ({ id: p.id, text: p.left }))) as { id: string; text: string }[];
      const right = (d.right ?? d.pairs?.map((p: any) => ({ id: p.id, text: p.right }))) as { id: string; text: string }[];
      return Object.entries(a.pairs as Record<string, string>)
        .map(([l, r]) => `${left.find((x) => x.id === l)?.text} = ${right.find((x) => x.id === r)?.text}`)
        .join('; ');
    }
    case 'categorize': {
      const cats = d.categories as { id: string; name: string }[];
      const items = d.items as { id: string; text: string }[];
      return Object.entries(a.placement as Record<string, string>)
        .map(([i, c]) => `${items.find((x) => x.id === i)?.text} → ${cats.find((x) => x.id === c)?.name}`)
        .join('; ');
    }
  }
}
