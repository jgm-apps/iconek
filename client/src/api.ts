export class ApiError extends Error {
  constructor(public status: number, message: string, public data: Record<string, unknown> = {}) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your internet connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status}).`, data);
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  patch: <T>(url: string, body?: unknown) => request<T>('PATCH', url, body ?? {}),
  del: <T>(url: string) => request<T>('DELETE', url),
  /** Upload with progress reporting (fetch cannot report upload progress). */
  upload<T>(url: string, form: FormData, onProgress?: (fraction: number) => void): Promise<T> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
      xhr.onload = () => {
        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          /* ignore */
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
        else reject(new ApiError(xhr.status, (data.error as string) ?? `Upload failed (${xhr.status}).`));
      };
      xhr.onerror = () => reject(new ApiError(0, 'The upload was interrupted. Check your connection and try again.'));
      xhr.send(form);
    });
  },
};

export type Role = 'admin' | 'teacher' | 'student';

/** Personal display settings (Account settings → Display). */
export interface Preferences {
  textSize?: 'normal' | 'large' | 'larger';
  contrast?: 'normal' | 'high';
  motion?: 'system' | 'reduce';
  spacing?: 'normal' | 'wide';
  links?: 'normal' | 'underline';
}

export interface User {
  id: number;
  login: string;
  name: string;
  role: Role;
  active: boolean;
  mustChangePassword: boolean;
  onboardingDismissed: boolean;
  /** Interactive tutorials this person has finished. */
  toursDone: string[];
  preferences: Preferences;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface ClassSummary {
  id: number;
  name: string;
  subject: string;
  grade: string;
  teacherId: number;
  teacherName: string;
  joinCode?: string;
  archived: boolean;
  createdAt: string;
  studentCount: number;
  activeSession: { id: number; title: string; pin: string } | null;
}

export interface StudentRow {
  id: number;
  name: string;
  login: string;
  active: boolean;
  lastLoginAt: string | null;
  addedAt: string;
}

export interface DocumentInfo {
  id: number;
  title: string;
  originalName: string;
  /** How the document is displayed: PDF (also used for converted PowerPoint/Word) or a single image. */
  kind: 'pdf' | 'image';
  sourceFormat: string;
  mime: string;
  sizeBytes: number;
  pageCount: number;
  createdAt: string;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  hasReport: boolean;
  warnings: number;
  problems: number;
  mediaCount?: number;
  questionCount?: number;
  fileUrl: string;
}

export interface MediaInfo {
  id: number;
  page: number;
  source: 'embedded' | 'teacher';
  kind: 'video' | 'audio' | 'youtube';
  title: string;
  src: string | null;
  youtubeId: string | null;
  poster: string | null;
  rect: { x: number; y: number; w: number; h: number } | null;
}

export interface MediaState {
  /** True when this device made the change itself (it should not be applied back to its own player). */
  local?: boolean;
  mediaId: number;
  open: boolean;
  playing: boolean;
  time: number;
  updatedAt: number;
}

export interface ReportItem {
  level: 'ok' | 'info' | 'warn' | 'error';
  feature: string;
  message: string;
  pages?: number[];
}

export interface CompatibilityReport {
  sourceFormat: string;
  converter: string;
  createdAt: string;
  stats: Record<string, number>;
  items: ReportItem[];
}

export interface DocumentDetail {
  document: DocumentInfo;
  report: CompatibilityReport | null;
  notes: string[];
  media: MediaInfo[];
}

export const FORMAT_LABEL: Record<string, string> = {
  pptx: 'PowerPoint',
  ppt: 'PowerPoint',
  docx: 'Word',
  doc: 'Word',
  pdf: 'PDF',
  png: 'Image',
  jpg: 'Image',
  gif: 'Image',
  webp: 'Image',
};
export function formatClass(f: string) {
  return f.startsWith('ppt') ? 'pptx' : f.startsWith('doc') ? 'docx' : f === 'pdf' ? 'pdf' : 'image';
}
export function formatTag(f: string) {
  return f.startsWith('ppt') ? 'PPT' : f.startsWith('doc') ? 'DOC' : f === 'pdf' ? 'PDF' : 'IMG';
}

export interface Stroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  points: [number, number][];
}

export interface SessionState {
  id: number;
  title: string;
  pin?: string;
  status: 'active' | 'ended';
  viewMode: 'follow' | 'independent';
  displayMode: 'document' | 'presentation';
  currentPage: number;
  zoom: number;
  pageCount: number;
  startedAt: string;
  endedAt: string | null;
  class: { id: number; name: string };
  teacherName: string;
  document: DocumentInfo | null;
  media: MediaInfo[];
  /** Speaker notes per page (teacher only). */
  notes: string[];
  strokes: Record<string, Stroke[]>;
  /** The activity students are working on during the lesson, if the teacher opened one. */
  workspace: { assignmentId: number; title: string; pageCount: number } | null;
}

export interface LiveHelp {
  id: number;
  studentId: number;
  name: string;
  note: string;
  createdAt: string;
  submissionId: number | null;
  sessionId: number | null;
}

export interface SessionListItem {
  id: number;
  title: string;
  pin?: string;
  status: 'active' | 'ended';
  classId: number;
  className: string;
  participants: number;
  questionCount?: number;
  startedAt: string;
  endedAt: string | null;
}

/** SQLite timestamps are UTC without a zone marker. */
export function parseDate(s: string | null | undefined) {
  if (!s) return null;
  return new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
}

export function timeAgo(s: string | null | undefined) {
  const d = parseDate(s);
  if (!d) return 'Never';
  const sec = Math.round((Date.now() - d.getTime()) / 1000);
  if (sec < 60) return 'Just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return d.toLocaleDateString();
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export interface RemoteDevice {
  id: number;
  label: string;
  pairedAt: string | null;
  lastSeenAt: string | null;
  connected: boolean;
}
