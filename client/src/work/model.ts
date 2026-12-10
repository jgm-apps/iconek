import type { DocumentInfo } from '../api';

export type ItemKind = 'stroke' | 'text' | 'shape' | 'math' | 'graph' | 'image' | 'audio' | 'stamp' | 'comment';
export type Author = 'student' | 'teacher';
export type Background = 'plain' | 'lined' | 'grid' | 'graph' | 'dots';

export interface StrokeData {
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  points: [number, number][];
}
export interface TextData {
  x: number;
  y: number;
  w: number;
  text: string;
  size: number;
  color: string;
}
export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow' | 'triangle';
export interface ShapeData {
  shape: ShapeKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  fill: string | null;
}
export interface MathData {
  x: number;
  y: number;
  latex: string;
  size: number;
  color: string;
}
export interface GraphData {
  x: number;
  y: number;
  w: number;
  h: number;
  xmin: number;
  xmax: number;
  ymin: number;
  ymax: number;
  fns: { expr: string; color: string }[];
  points: [number, number][];
}
export interface ImageData {
  x: number;
  y: number;
  w: number;
  h: number;
  file: string;
}
export interface AudioData {
  x: number;
  y: number;
  file: string;
  duration: number;
}
export type StampKind = 'check' | 'cross' | 'star' | 'question' | 'smile';
export interface StampData {
  x: number;
  y: number;
  stamp: StampKind;
  color: string;
}
export interface CommentData {
  x: number;
  y: number;
  text: string;
}

export interface DataOf {
  stroke: StrokeData;
  text: TextData;
  shape: ShapeData;
  math: MathData;
  graph: GraphData;
  image: ImageData;
  audio: AudioData;
  stamp: StampData;
  comment: CommentData;
}

export type WorkItem = { [K in ItemKind]: { id: string; page: number; author: Author; kind: K; data: DataOf[K]; seq?: number } }[ItemKind];
export type ItemOf<K extends ItemKind> = Extract<WorkItem, { kind: K }>;

export interface Assignment {
  id: number;
  classId: number;
  className: string;
  title: string;
  instructions: string;
  document: DocumentInfo | null;
  blankPages: number;
  background: Background;
  pageCount: number;
  status: 'open' | 'closed';
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TeacherAssignment extends Assignment {
  students: number;
  working: number;
  submitted: number;
  returned: number;
  help: number;
}

export interface StudentAssignment extends Assignment {
  submission: {
    id: number;
    status: SubmissionStatus;
    updatedAt: string;
    submittedAt: string | null;
    returnedAt: string | null;
    hasFeedback: boolean;
    feedbackUnread: boolean;
  } | null;
}

export type SubmissionStatus = 'in_progress' | 'submitted' | 'returned';

export interface SubmissionSummary {
  submissionId: number;
  studentId: number;
  status: SubmissionStatus;
  feedback: string;
  startedAt: string;
  updatedAt: string;
  submittedAt: string | null;
  returnedAt: string | null;
  itemCount: number;
  teacherItems: number;
  pagesTouched: number;
  lastPage: number;
  help: { id: number; note: string; createdAt: string } | null;
}

export interface HelpRequest {
  id: number;
  studentId: number;
  name: string;
  note: string;
  createdAt: string;
  submissionId: number | null;
  sessionId: number | null;
}

export interface Workspace {
  assignmentId: number;
  title: string;
  pageCount: number;
}

export const STATUS_LABEL: Record<SubmissionStatus, string> = {
  in_progress: 'Working',
  submitted: 'Handed in',
  returned: 'Returned',
};

export function newId() {
  return 'w' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/** Moves an item by a fraction of the page. */
export function moveItem(item: WorkItem, dx: number, dy: number): WorkItem {
  const c = (v: number) => Math.round(Math.max(-0.2, Math.min(1.2, v)) * 10000) / 10000;
  switch (item.kind) {
    case 'stroke':
      return { ...item, data: { ...item.data, points: item.data.points.map(([x, y]) => [c(x + dx), c(y + dy)] as [number, number]) } };
    case 'shape':
      return { ...item, data: { ...item.data, x1: c(item.data.x1 + dx), y1: c(item.data.y1 + dy), x2: c(item.data.x2 + dx), y2: c(item.data.y2 + dy) } };
    default:
      return { ...item, data: { ...item.data, x: c(item.data.x + dx), y: c(item.data.y + dy) } } as WorkItem;
  }
}

export const PALETTE = ['#111827', '#e11d48', '#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#ffffff'];
