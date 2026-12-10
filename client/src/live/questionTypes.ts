import type { Answer, QuestionDraft, QuestionType, ResponseInfo, StudentView, Summary } from '../questions/model';

export interface TeacherRun {
  runId: number;
  questionId: number | null;
  placementId: number | null;
  page: number | null;
  question: QuestionDraft & { imageUrl: string | null };
  key: Answer | null;
  required: boolean;
  autoResume: boolean;
  mediaId: number | null;
  graded: boolean;
  manual: boolean;
  status: 'open' | 'closed';
  revealed: boolean;
  endsAt: number | null;
  summary: Summary;
  notAnswered: { id: number; name: string }[];
  responses: (ResponseInfo & { studentId: number; attempts: number; submittedAt: string })[];
  serverTime: number;
  /** Answers recorded from QR response cards. */
  cardAnswers?: number;
}

export interface StudentRun {
  runId: number;
  page: number | null;
  status: 'open' | 'closed';
  revealed: boolean;
  endsAt: number | null;
  serverTime: number;
  required: boolean;
  question: StudentView;
  myAnswer: Answer | null;
  key?: Answer | null;
  explanation?: string;
  fullQuestion?: { type: QuestionType; data: Record<string, any> };
  myResult?: { correct: boolean | null; fraction: number | null; score: number | null; feedback: string; points: number } | null;
  classSummary?: Summary | null;
}

export interface LivePlacement {
  id: number;
  page: number;
  mediaId: number | null;
  atSeconds: number | null;
  autoLaunch: boolean;
  required: boolean;
  autoResume: boolean;
  type?: QuestionType;
  prompt: string;
  lastRunId: number | null;
}
