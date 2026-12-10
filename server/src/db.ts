import { createRequire } from 'node:module';
import './quiet-sqlite-warning.js';

// Loaded after the warning filter is installed (static imports of built-ins are evaluated too early).
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
import { hashPasswordSync } from './passwords.js';
import crypto from 'node:crypto';
import { config } from './config.js';

export type Role = 'admin' | 'teacher' | 'student';

export interface UserRow {
  id: number;
  login: string;
  name: string;
  password_hash: string;
  role: Role;
  active: number;
  must_change_password: number;
  onboarding_dismissed: number;
  created_at: string;
  last_login_at: string | null;
  tours_done?: string;
  preferences?: string;
}

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','teacher','student')),
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  onboarding_dismissed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  grade TEXT NOT NULL DEFAULT '',
  teacher_id INTEGER NOT NULL REFERENCES users(id),
  join_code TEXT NOT NULL UNIQUE,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS class_students (
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (class_id, student_id)
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  original_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('pdf','image')),
  mime TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  page_count INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY,
  class_id INTEGER NOT NULL REFERENCES classes(id),
  teacher_id INTEGER NOT NULL REFERENCES users(id),
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  pin TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
  view_mode TEXT NOT NULL DEFAULT 'follow' CHECK (view_mode IN ('follow','independent')),
  current_page INTEGER NOT NULL DEFAULT 1,
  zoom REAL NOT NULL DEFAULT 1,
  page_count INTEGER NOT NULL DEFAULT 1,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_active_pin ON sessions(pin) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS session_participants (
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (session_id, student_id)
);

CREATE TABLE IF NOT EXISTS strokes (
  id TEXT PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS strokes_session_page ON strokes(session_id, page, seq);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS activity_created ON activity_log(created_at);
`;

/**
 * Schema changes after the first release. Each entry runs once, in order; PRAGMA user_version
 * records how many have been applied, so existing databases upgrade in place without data loss.
 */
export const MIGRATIONS: string[] = [
  // 1 — Phase 2: Office documents, conversion status, compatibility reports, speaker notes, media.
  `
  ALTER TABLE documents ADD COLUMN source_format TEXT NOT NULL DEFAULT 'pdf';
  ALTER TABLE documents ADD COLUMN render_name TEXT;
  ALTER TABLE documents ADD COLUMN status TEXT NOT NULL DEFAULT 'ready';
  ALTER TABLE documents ADD COLUMN error TEXT;
  ALTER TABLE documents ADD COLUMN report TEXT;
  ALTER TABLE documents ADD COLUMN notes TEXT;
  UPDATE documents SET source_format = CASE mime
      WHEN 'image/png' THEN 'png' WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/gif' THEN 'gif' WHEN 'image/webp' THEN 'webp' ELSE 'pdf' END;

  CREATE TABLE document_media (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('embedded','teacher')),
    kind TEXT NOT NULL CHECK (kind IN ('video','audio','youtube')),
    title TEXT NOT NULL DEFAULT '',
    stored_name TEXT,
    poster_name TEXT,
    mime TEXT,
    url TEXT,
    x REAL, y REAL, w REAL, h REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX document_media_doc ON document_media(document_id, page);

  ALTER TABLE sessions ADD COLUMN display_mode TEXT NOT NULL DEFAULT 'document';
  `,
  // 2 — Phase 3: question bank, questions placed on pages and video timestamps, live runs and responses.
  `
  CREATE TABLE questions (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    type TEXT NOT NULL,
    prompt TEXT NOT NULL,
    image TEXT,
    data TEXT NOT NULL,
    points REAL NOT NULL DEFAULT 1,
    time_limit INTEGER NOT NULL DEFAULT 0,
    explanation TEXT NOT NULL DEFAULT '',
    settings TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    in_bank INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX questions_owner ON questions(owner_id, in_bank);

  CREATE TABLE placements (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    media_id INTEGER REFERENCES document_media(id) ON DELETE CASCADE,
    at_seconds REAL,
    auto_launch INTEGER NOT NULL DEFAULT 1,
    required INTEGER NOT NULL DEFAULT 0,
    auto_resume INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX placements_doc ON placements(document_id, page);

  CREATE TABLE question_runs (
    id INTEGER PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    question_id INTEGER REFERENCES questions(id) ON DELETE SET NULL,
    placement_id INTEGER REFERENCES placements(id) ON DELETE SET NULL,
    snapshot TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    revealed INTEGER NOT NULL DEFAULT 0,
    seed INTEGER NOT NULL,
    page INTEGER,
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    ends_at INTEGER,
    closed_at TEXT
  );
  CREATE INDEX runs_session ON question_runs(session_id, id);

  CREATE TABLE responses (
    id INTEGER PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES question_runs(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    answer TEXT NOT NULL,
    correct INTEGER,
    fraction REAL,
    score REAL,
    marked_by_teacher INTEGER NOT NULL DEFAULT 0,
    feedback TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 1,
    submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (run_id, student_id)
  );

  ALTER TABLE sessions ADD COLUMN active_run_id INTEGER;
  `,
  // 3 — Phase 4: phones and tablets paired as wireless presentation controllers.
  `
  CREATE TABLE remote_devices (
    id INTEGER PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pair_code_hash TEXT,
    pair_token_hash TEXT,
    code_expires_at INTEGER,
    label TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    paired_at TEXT,
    last_seen_at TEXT,
    revoked_at TEXT
  );
  CREATE INDEX remote_devices_session ON remote_devices(session_id);
  `,
  // 4 — Phase 5: printable QR response cards, and recording which answers came from a card.
  `
  CREATE TABLE response_cards (
    id INTEGER PRIMARY KEY,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    student_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    number INTEGER NOT NULL,
    code TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','retired')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    retired_at TEXT
  );
  CREATE UNIQUE INDEX response_cards_number ON response_cards(class_id, number) WHERE status = 'active';
  CREATE UNIQUE INDEX response_cards_student ON response_cards(class_id, student_id) WHERE status = 'active' AND student_id IS NOT NULL;
  ALTER TABLE responses ADD COLUMN source TEXT NOT NULL DEFAULT 'device';
  ALTER TABLE responses ADD COLUMN card_id INTEGER;
  `,
  // 5 — Phase 6: student workspace — assignments, students' work, feedback, files and help requests.
  `
  CREATE TABLE assignments (
    id INTEGER PRIMARY KEY,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    teacher_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    instructions TEXT NOT NULL DEFAULT '',
    document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
    blank_pages INTEGER NOT NULL DEFAULT 0,
    background TEXT NOT NULL DEFAULT 'plain' CHECK (background IN ('plain','lined','grid','graph','dots')),
    page_count INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    due_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX assignments_class ON assignments(class_id);

  CREATE TABLE submissions (
    id INTEGER PRIMARY KEY,
    assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','submitted','returned')),
    feedback TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    submitted_at TEXT,
    returned_at TEXT,
    feedback_seen_at TEXT,
    UNIQUE (assignment_id, student_id)
  );

  CREATE TABLE work_items (
    id TEXT PRIMARY KEY,
    submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    author TEXT NOT NULL CHECK (author IN ('student','teacher')),
    kind TEXT NOT NULL,
    data TEXT NOT NULL,
    seq INTEGER NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX work_items_sub ON work_items(submission_id, page, seq);

  CREATE TABLE work_files (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    submission_id INTEGER REFERENCES submissions(id) ON DELETE CASCADE,
    session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
    stored_name TEXT NOT NULL UNIQUE,
    mime TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE help_requests (
    id INTEGER PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
    submission_id INTEGER REFERENCES submissions(id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT,
    resolved_by INTEGER REFERENCES users(id)
  );
  CREATE INDEX help_open ON help_requests(resolved_at, session_id, submission_id);

  ALTER TABLE sessions ADD COLUMN active_assignment_id INTEGER;
  `,
  // 6 — Phase 7: quizzes played as live games or self-paced challenges.
  `
  CREATE TABLE quizzes (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE quiz_items (
    id INTEGER PRIMARY KEY,
    quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id),
    position INTEGER NOT NULL,
    time_limit INTEGER NOT NULL DEFAULT 20,
    points_mode TEXT NOT NULL DEFAULT 'standard' CHECK (points_mode IN ('standard','double','none'))
  );
  CREATE INDEX quiz_items_quiz ON quiz_items(quiz_id, position);

  CREATE TABLE games (
    id INTEGER PRIMARY KEY,
    quiz_id INTEGER REFERENCES quizzes(id) ON DELETE SET NULL,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    teacher_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    pin TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('live','self')),
    status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby','running','finished')),
    phase TEXT NOT NULL DEFAULT 'lobby',
    settings TEXT NOT NULL,
    items TEXT NOT NULL,
    current_index INTEGER NOT NULL DEFAULT -1,
    question_started_at INTEGER,
    question_ends_at INTEGER,
    deadline TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    started_at TEXT,
    ended_at TEXT
  );
  CREATE INDEX games_class ON games(class_id, status);

  CREATE TABLE game_players (
    id INTEGER PRIMARY KEY,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    nickname TEXT NOT NULL,
    team INTEGER,
    score INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0,
    best_streak INTEGER NOT NULL DEFAULT 0,
    correct INTEGER NOT NULL DEFAULT 0,
    progress INTEGER NOT NULL DEFAULT 0,
    item_started_at INTEGER,
    finished_at TEXT,
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (game_id, student_id)
  );

  CREATE TABLE game_answers (
    id INTEGER PRIMARY KEY,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    player_id INTEGER NOT NULL REFERENCES game_players(id) ON DELETE CASCADE,
    item_index INTEGER NOT NULL,
    answer TEXT,
    correct INTEGER,
    fraction REAL,
    points INTEGER NOT NULL DEFAULT 0,
    streak_bonus INTEGER NOT NULL DEFAULT 0,
    ms INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (game_id, player_id, item_index)
  );
  `,
  // 7 — Phase 9: finished interactive tutorials and personal display settings, kept per user.
  `
  ALTER TABLE users ADD COLUMN tours_done TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE users ADD COLUMN preferences TEXT NOT NULL DEFAULT '{}';
  `,
  // 8 — Hardening: sign-ins are stored, so signing out, changing or resetting a password and
  // deactivating an account end them on every device. Earlier cookies stop working (sign in again).
  `
  CREATE TABLE auth_sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX auth_sessions_user ON auth_sessions (user_id);
  `,
  // 9 — Classroom tools: points awarded to students (each award is kept, so totals can be explained).
  `
  CREATE TABLE class_points (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    points INTEGER NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX class_points_class ON class_points (class_id, student_id);
  `,
];

function migrate(db: DB) {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = current; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

export const DEFAULT_SETTINGS: Record<string, string> = {
  school_name: 'My School',
  allow_teacher_signup: 'true',
  allow_student_signup: 'true',
};

export function openDb(file = config.dbFile) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  migrate(db as unknown as DB);
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insertSetting.run(k, v);
  return db as unknown as DB;
}

/* Typed view of node:sqlite. Rows are cast to their row interfaces at each call site. */
export interface Statement {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(...params: unknown[]): any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  all(...params: unknown[]): any[];
  run(...params: unknown[]): { lastInsertRowid: number | bigint; changes: number | bigint };
}
export interface DB {
  prepare(sql: string): Statement;
  exec(sql: string): void;
  close(): void;
}

/** Runs fn inside a transaction; rolls back if it throws. */
export function transaction<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Creates the first administrator if none exists. Returns the generated credentials when one was created. */
export function ensureAdmin(db: DB): { login: string; password: string } | null {
  const existing = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (existing) return null;
  const login = process.env.ADMIN_LOGIN ?? 'admin';
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  db.prepare(
    'INSERT INTO users (login, name, password_hash, role, must_change_password) VALUES (?, ?, ?, ?, ?)',
  ).run(login, 'School Administrator', hashPasswordSync(password), 'admin', process.env.ADMIN_PASSWORD ? 0 : 1);
  return { login, password };
}

export function getSetting(db: DB, key: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? DEFAULT_SETTINGS[key] ?? '';
}

export function logActivity(db: DB, userId: number | null, action: string, detail = '') {
  db.prepare('INSERT INTO activity_log (user_id, action, detail) VALUES (?, ?, ?)').run(userId, action, detail);
}

/** Code alphabet without easily confused characters (0/O, 1/I/L). */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function randomCode(length: number, alphabet = CODE_ALPHABET) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function safeJson<T>(s: string | undefined, fallback: T): T {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Display settings a person can choose for themselves (Account settings → Display). */
export const PREFERENCE_VALUES = {
  textSize: ['normal', 'large', 'larger'],
  contrast: ['normal', 'high'],
  motion: ['system', 'reduce'],
  spacing: ['normal', 'wide'],
  links: ['normal', 'underline'],
} as const;

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    login: u.login,
    name: u.name,
    role: u.role,
    active: !!u.active,
    mustChangePassword: !!u.must_change_password,
    onboardingDismissed: !!u.onboarding_dismissed,
    toursDone: safeJson<string[]>(u.tours_done, []),
    preferences: safeJson<Record<string, string>>(u.preferences, {}),
    createdAt: u.created_at,
    lastLoginAt: u.last_login_at,
  };
}
