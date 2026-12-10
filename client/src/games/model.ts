import type { Question, QuestionType, Summary } from '../questions/model';

export const GAME_TYPES: QuestionType[] = ['mc', 'ms', 'tf', 'short', 'numeric', 'fill', 'ordering', 'poll'];
export const TIME_LIMITS = [5, 10, 20, 30, 45, 60, 90, 120, 180, 240];
export type PointsMode = 'standard' | 'double' | 'none';
export const POINTS_LABEL: Record<PointsMode, string> = { standard: 'Standard', double: 'Double points', none: 'No points' };

export interface GameSettings {
  teams: number;
  names: 'real' | 'nicknames';
  streakBonus: boolean;
  questionOnDevices: boolean;
  autoReveal: boolean;
  shuffleQuestions: boolean;
  music: boolean;
}
export const DEFAULT_SETTINGS: GameSettings = { teams: 0, names: 'real', streakBonus: true, questionOnDevices: true, autoReveal: true, shuffleQuestions: false, music: true };

export interface QuizItem {
  id?: number;
  timeLimit: number;
  pointsMode: PointsMode;
  question: Question;
}
export interface Quiz {
  id: number;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  questionCount: number;
  gamesPlayed: number;
  items?: QuizItem[];
}

export interface GameSummary {
  id: number;
  quizId: number | null;
  title: string;
  mode: 'live' | 'self';
  status: 'lobby' | 'running' | 'finished';
  pin?: string;
  classId: number;
  className: string;
  players: number;
  questions: number;
  deadline: string | null;
  createdAt: string;
  endedAt: string | null;
  me?: { score: number; progress: number; finished: boolean } | null;
}

export type Phase = 'lobby' | 'question' | 'reveal' | 'leaderboard' | 'podium' | 'self';

export interface Team {
  team: number;
  name: string;
  color: string;
  members: number;
  score: number;
  rank: number;
}

export interface BoardRow {
  id: number;
  name: string;
  score: number;
  rank: number;
  gained: number;
  moved: number;
  streak: number;
  team: number | null;
}

export interface GameQuestion {
  type: QuestionType;
  prompt: string;
  imageUrl: string | null;
  data: Record<string, any>;
  explanation?: string;
}

export interface HostState {
  id: number;
  title: string;
  pin: string;
  mode: 'live' | 'self';
  status: GameSummary['status'];
  phase: Phase;
  classId: number;
  index: number;
  total: number;
  settings: GameSettings;
  deadline: string | null;
  teams: Team[];
  players: { id: number; name: string; realName: string; team: number | null; connected: boolean; progress: number; score: number; finished: boolean }[];
  serverTime: number;
  round?: { question: GameQuestion; timeLimit: number; pointsMode: PointsMode; startsAt: number; endsAt: number; answered: number; answeredIds: number[] } | null;
  reveal?: { key: Record<string, any> | null; explanation: string; summary: Summary; correctCount: number } | null;
  leaderboard?: BoardRow[] | null;
}

export interface RoundResult {
  correct: boolean | null;
  fraction: number | null;
  points: number;
  bonus: number;
  timedOut?: boolean;
  missed?: boolean;
}

export interface PlayerState {
  id: number;
  title: string;
  mode: 'live' | 'self';
  status: GameSummary['status'];
  phase: Phase;
  total: number;
  settings: { questionOnDevices: boolean; teams: number };
  deadline: string | null;
  me: {
    nickname: string;
    showNickname: boolean;
    team: number | null;
    teamName: string | null;
    teamColor: string | null;
    score: number;
    rank: number;
    of: number;
    streak: number;
    correct: number;
    behind: { name: string; gap: number } | null;
  };
  serverTime: number;
  round: {
    index: number;
    question: GameQuestion | null;
    timeLimit: number;
    startsAt: number | null;
    endsAt: number | null;
    answered?: boolean;
    result?: RoundResult;
    key?: Record<string, any> | null;
    explanation?: string;
    finished?: boolean;
    last?: (RoundResult & { index: number; key: Record<string, any> | null; explanation: string; question: GameQuestion; answer: Record<string, any> | null }) | null;
  } | null;
  podium: { name: string; score: number; rank: number }[] | null;
  teams: Team[];
}

/**
 * Answer choices: a letter and a bright colour each, with dark text so they read on any screen.
 * The letter is what tells them apart (colour is never the only cue).
 */
export const TILES = [
  { color: '#2dd4bf', letter: 'A' }, // teal
  { color: '#fb7185', letter: 'B' }, // coral
  { color: '#a3e635', letter: 'C' }, // lime
  { color: '#7dd3fc', letter: 'D' }, // sky
  { color: '#f0abfc', letter: 'E' }, // orchid
  { color: '#fcd34d', letter: 'F' }, // amber
] as const;

/** The correct answer in words, for the big screen and for students. */
export function keyText(q: GameQuestion, key: Record<string, any> | null | undefined): string {
  if (!key) return '';
  const d = q.data;
  switch (q.type) {
    case 'short':
      return (key.accepted as string[]).join(' / ');
    case 'numeric':
      return `${key.value}${key.tolerance ? ` (± ${key.tolerance})` : ''}${key.unit ? ` ${key.unit}` : ''}`;
    case 'fill':
      return (key.blanks as string[][]).map((b) => b[0]).join(' · ');
    case 'ordering': {
      const items = d.items as { id: string; text: string }[];
      return (key.order as string[]).map((id) => items.find((i) => i.id === id)?.text ?? '').join(' → ');
    }
    case 'tf':
      return key.value ? 'True' : 'False';
    case 'mc':
    case 'ms': {
      const ids: string[] = key.choice ? [key.choice] : key.choices;
      const choices = d.choices as { id: string; text: string }[];
      return ids.map((id) => {
        const i = choices.findIndex((c) => c.id === id);
        return `${TILES[i]?.letter ?? ''} ${choices[i]?.text ?? ''}`.trim();
      }).join(', ');
    }
    default:
      return '';
  }
}

export function choicesOf(q: GameQuestion): { id: string; text: string; imageUrl?: string | null }[] {
  if (q.type === 'tf')
    return [
      { id: 'true', text: 'True' },
      { id: 'false', text: 'False' },
    ];
  return (q.data.choices as { id: string; text: string; imageUrl?: string | null }[]) ?? [];
}

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
