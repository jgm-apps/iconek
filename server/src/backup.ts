/**
 * Backups: one .tar file with a consistent copy of the database and every uploaded file.
 *
 * - Administrators download one from School Settings (GET /api/admin/backup).
 * - With BACKUP_DIR set, the server writes one every night and keeps the last BACKUP_KEEP (default 7).
 * - `npm run restore -- <file.tar>` (server stopped) puts one back; see DEPLOY.md.
 *
 * The database copy is made with VACUUM INTO, which is safe while the server is running.
 * Files are streamed, so backups of many gigabytes do not need memory.
 */
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import type { Writable } from 'node:stream';
import { config } from './config.js';
import type { DB } from './db.js';

export const BACKUP_FORMAT = 1;

/* ───────────── Minimal tar (ustar) writer and reader ───────────── */

function header(name: string, size: number, mtime: Date, type: '0' | '5' = '0') {
  const h = Buffer.alloc(512);
  let prefix = '';
  let base = name;
  if (Buffer.byteLength(name) > 100) {
    const cut = name.lastIndexOf('/', 154);
    if (cut <= 0 || Buffer.byteLength(name.slice(cut + 1)) > 100) throw new Error(`File name too long for the backup: ${name}`);
    prefix = name.slice(0, cut);
    base = name.slice(cut + 1);
  }
  const put = (s: string, off: number, len: number) => h.write(s, off, len, 'utf8');
  const oct = (n: number, len: number) => n.toString(8).padStart(len - 1, '0') + '\0';
  put(base, 0, 100);
  put(oct(type === '5' ? 0o755 : 0o644, 8), 100, 8);
  put(oct(0, 8), 108, 8);
  put(oct(0, 8), 116, 8);
  put(oct(size, 12), 124, 12);
  put(oct(Math.floor(mtime.getTime() / 1000), 12), 136, 12);
  put('        ', 148, 8); // checksum placeholder
  put(type, 156, 1);
  put('ustar\0', 257, 6);
  put('00', 263, 2);
  put(prefix, 345, 155);
  let sum = 0;
  for (const b of h) sum += b;
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}

async function write(out: Writable, chunk: Buffer) {
  if (!out.write(chunk)) await once(out, 'drain');
}

async function addFile(out: Writable, name: string, file: string) {
  const st = fs.statSync(file);
  await write(out, header(name, st.size, st.mtime));
  for await (const chunk of fs.createReadStream(file)) await write(out, chunk as Buffer);
  const pad = (512 - (st.size % 512)) % 512;
  if (pad) await write(out, Buffer.alloc(pad));
}

async function addBuffer(out: Writable, name: string, data: Buffer) {
  await write(out, header(name, data.length, new Date()));
  await write(out, data);
  const pad = (512 - (data.length % 512)) % 512;
  if (pad) await write(out, Buffer.alloc(pad));
}

export interface TarEntry {
  name: string;
  size: number;
  offset: number;
}

/** Lists a tar file's entries (name, size and where the data starts). */
export function readTarIndex(file: string): TarEntry[] {
  const fd = fs.openSync(file, 'r');
  const out: TarEntry[] = [];
  try {
    const h = Buffer.alloc(512);
    let pos = 0;
    for (;;) {
      if (fs.readSync(fd, h, 0, 512, pos) < 512) break;
      if (h.every((b) => b === 0)) break;
      let sum = 0;
      for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
      if (sum !== parseInt(h.toString('ascii', 148, 156).replace(/\0.*$/, '').trim(), 8)) throw new Error('This is not a valid backup file (damaged header).');
      const str = (a: number, b: number) => h.toString('utf8', a, b).replace(/\0.*$/s, '');
      const prefix = str(345, 500);
      const name = (prefix ? prefix + '/' : '') + str(0, 100);
      const size = parseInt(str(124, 136).trim() || '0', 8);
      const type = str(156, 157) || '0';
      if (type === '0') out.push({ name, size, offset: pos + 512 });
      pos += 512 + Math.ceil(size / 512) * 512;
    }
  } finally {
    fs.closeSync(fd);
  }
  return out;
}

/* ───────────── Making a backup ───────────── */

export function backupName(date = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `conek-backup-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.tar`;
}

function uploadFiles() {
  const out: string[] = [];
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (e.isFile() && !e.name.endsWith('.part')) out.push(r);
    }
  };
  if (fs.existsSync(config.uploadDir)) walk(config.uploadDir, '');
  return out;
}

/** Writes a complete backup to a stream (an HTTP response or a file). */
export async function writeBackup(db: DB, out: Writable, version: string) {
  const tmp = path.join(config.dataDir, `.backup-${process.pid}-${Date.now()}.db`);
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    // Sign-ins are not part of a backup: a restored server starts with everyone signed out.
    const copy = new DatabaseSync(tmp);
    try {
      copy.exec('DELETE FROM auth_sessions; VACUUM;');
    } finally {
      copy.close();
    }
    const files = uploadFiles();
    const counts = Object.fromEntries(
      ['users', 'classes', 'documents', 'sessions', 'assignments', 'quizzes', 'games'].map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]),
    );
    const manifest = {
      format: BACKUP_FORMAT,
      app: 'interactive-board',
      version,
      createdAt: new Date().toISOString(),
      schemaVersion: (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
      uploads: files.length,
      counts,
    };
    await addBuffer(out, 'backup.json', Buffer.from(JSON.stringify(manifest, null, 2)));
    await addFile(out, 'interactive-board.db', tmp);
    for (const f of files) {
      const full = path.join(config.uploadDir, f);
      if (fs.existsSync(full)) await addFile(out, `uploads/${f}`, full); // a file deleted meanwhile is skipped
    }
    await write(out, Buffer.alloc(1024)); // end of archive
    return manifest;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** Writes a backup file into a folder; the file only gets its final name once complete. */
export async function backupToFolder(db: DB, dir: string, version: string, keep = 7) {
  fs.mkdirSync(dir, { recursive: true });
  const final = path.join(dir, backupName());
  const partial = final + '.part';
  const out = fs.createWriteStream(partial);
  try {
    await writeBackup(db, out, version);
    out.end();
    await once(out, 'finish');
    fs.renameSync(partial, final);
  } catch (e) {
    out.destroy();
    fs.rmSync(partial, { force: true });
    throw e;
  }
  // Keep the newest `keep` backups.
  const all = listBackups(dir);
  for (const old of all.slice(keep)) fs.rmSync(path.join(dir, old.file), { force: true });
  return final;
}

export function listBackups(dir: string) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^(conek|ihub|interactive-board)-backup-.*\.tar$/.test(f)) // older backups had the old name
    .map((file) => {
      const st = fs.statSync(path.join(dir, file));
      return { file, size: st.size, createdAt: st.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Nightly backups at BACKUP_HOUR (server local time, default 2) when BACKUP_DIR is set. */
export function scheduleBackups(db: DB, version: string) {
  const dir = process.env.BACKUP_DIR;
  if (!dir) return null;
  const keep = Math.max(1, Number(process.env.BACKUP_KEEP ?? 7));
  const hour = Number(process.env.BACKUP_HOUR ?? 2);
  let timer: ReturnType<typeof setTimeout>;
  const plan = () => {
    const next = new Date();
    next.setHours(hour, 0, 0, 0);
    if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
    timer = setTimeout(async () => {
      try {
        const file = await backupToFolder(db, dir, version, keep);
        console.log(`Backup written: ${file}`);
      } catch (e) {
        console.error('Nightly backup failed:', e);
      }
      plan();
    }, next.getTime() - Date.now());
    timer.unref();
  };
  plan();
  console.log(`Nightly backups: ${path.resolve(dir)} at ${hour}:00, keeping ${keep}`);
  return { dir: path.resolve(dir), keep, hour, stop: () => clearTimeout(timer) };
}
