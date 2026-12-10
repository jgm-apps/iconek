/** Marking and quiz scoring for Conek Lite (the same rules as full Conek's quizzes, simplified). */
import type { Question } from '../store';

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const normalise = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s.,!?;:'"“”‘’()-]+/g, ' ')
    .trim();

/** Is this answer right? null for polls and for short answers with no accepted answers (the teacher reads them). */
export function mark(q: Question, value: string): boolean | null {
  if (q.type === 'poll') return null;
  if (q.type === 'short') {
    const acc = (q.accept ?? []).map(normalise).filter(Boolean);
    if (!acc.length) return null;
    return acc.includes(normalise(value));
  }
  const picked = value
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n))
    .sort();
  const want = [...q.correct].sort();
  return picked.length === want.length && picked.every((n, i) => n === want[i]);
}

/** How many chose each choice (multiple choice, true/false, poll). */
export function tally(q: Question, values: string[]) {
  const counts = q.choices.map(() => 0);
  for (const v of values)
    for (const n of v.split(',').map(Number)) if (Number.isInteger(n) && n >= 0 && n < counts.length) counts[n]++;
  return counts;
}

/** Quiz points: up to 1000 for a right answer, falling to 500 at the buzzer; nothing for a wrong one. */
export function points(correct: boolean | null, ms: number, timeLimit: number) {
  if (!correct) return 0;
  const f = Math.min(1, Math.max(0, ms / (timeLimit * 1000)));
  return Math.round(1000 * (1 - f / 2));
}

/** +100 for the 2nd right answer in a row, up to +500. */
export const streakBonus = (streak: number) => (streak >= 2 ? Math.min(500, (streak - 1) * 100) : 0);

export function questionTemplate(type: Question['type']): Pick<Question, 'choices' | 'correct'> {
  if (type === 'tf') return { choices: ['True', 'False'], correct: [0] };
  if (type === 'short') return { choices: [], correct: [] };
  return { choices: ['', '', '', ''], correct: type === 'poll' ? [] : [0] };
}

export function validQuestion(q: Question): string | null {
  if (!q.prompt.trim()) return 'Type the question.';
  if (q.type === 'mc' || q.type === 'poll') {
    if (q.choices.filter((c) => c.trim()).length < 2) return 'Write at least two choices.';
    if (q.type === 'mc' && !q.correct.some((i) => q.choices[i]?.trim())) return 'Tick the correct choice.';
  }
  return null;
}
