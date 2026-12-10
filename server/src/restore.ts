/**
 * Puts a backup back. Stop the server first.
 *
 *   npm run restore -- /path/to/conek-backup-2026-12-10-0200.tar          (checks only)
 *   npm run restore -- /path/to/conek-backup-2026-12-10-0200.tar --yes    (restores)
 *
 * The current database and uploads are moved to DATA_DIR/before-restore-<time>/ first, so nothing
 * is lost if the wrong file was chosen. Delete that folder once you are happy.
 */
import './quiet-sqlite-warning.js';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BACKUP_FORMAT, readTarIndex, type TarEntry } from './backup.js';
import { config } from './config.js';
import { MIGRATIONS } from './db.js';

function fail(msg: string): never {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
}

function readEntry(file: string, e: TarEntry) {
  const fd = fs.openSync(file, 'r');
  try {
    const b = Buffer.alloc(e.size);
    fs.readSync(fd, b, 0, e.size, e.offset);
    return b;
  } finally {
    fs.closeSync(fd);
  }
}

function extract(file: string, e: TarEntry, dest: string) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const fd = fs.openSync(file, 'r');
  const out = fs.openSync(dest, 'w');
  try {
    const chunk = Buffer.alloc(1 << 20);
    let done = 0;
    while (done < e.size) {
      const n = fs.readSync(fd, chunk, 0, Math.min(chunk.length, e.size - done), e.offset + done);
      if (n <= 0) throw new Error('The backup file ends early (incomplete copy?).');
      fs.writeSync(out, chunk, 0, n);
      done += n;
    }
  } finally {
    fs.closeSync(fd);
    fs.closeSync(out);
  }
}

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const go = args.includes('--yes');
if (!file) fail('Give the backup file: npm run restore -- <file.tar> [--yes]');
if (!fs.existsSync(file)) fail(`No such file: ${file}`);

let entries: TarEntry[];
try {
  entries = readTarIndex(file);
} catch (e) {
  fail((e as Error).message);
}
const manifestEntry = entries.find((e) => e.name === 'backup.json');
const dbEntry = entries.find((e) => e.name === 'interactive-board.db');
if (!manifestEntry || !dbEntry) fail('This is not a Conek backup (backup.json or the database is missing).');
const manifest = JSON.parse(readEntry(file, manifestEntry).toString('utf8')) as {
  format: number;
  app: string;
  version: string;
  createdAt: string;
  schemaVersion: number;
  uploads: number;
  counts: Record<string, number>;
};
if (manifest.app !== 'interactive-board' || manifest.format > BACKUP_FORMAT) fail('This backup was made by a different or newer program.');
if (manifest.schemaVersion > MIGRATIONS.length) fail(`This backup comes from a newer version (${manifest.version}). Update the server first.`);
const uploads = entries.filter((e) => e.name.startsWith('uploads/'));
for (const e of uploads) {
  const rel = e.name.slice('uploads/'.length);
  if (!rel || rel.split('/').some((p) => p === '..' || p === '') || path.isAbsolute(rel)) fail(`The backup contains an unsafe file name: ${e.name}`);
}
if (uploads.length !== manifest.uploads) fail(`The backup is incomplete: ${uploads.length} of ${manifest.uploads} files.`);

console.log(`
Backup:    ${path.resolve(file)}
Made:      ${new Date(manifest.createdAt).toLocaleString()} by version ${manifest.version}
Contains:  ${Object.entries(manifest.counts)
  .map(([k, v]) => `${v} ${k}`)
  .join(', ')}; ${manifest.uploads} uploaded files
Restore to: ${config.dataDir}`);

if (!go) {
  console.log('\nThe file looks complete. Stop the server, then run this again with --yes to restore it.\n');
  process.exit(0);
}

// Refuse while the server is running: it rewrites DATA_DIR/server.lock every 30 seconds.
const lock = path.join(config.dataDir, 'server.lock');
if (fs.existsSync(lock)) {
  let beat = 0;
  try {
    beat = (JSON.parse(fs.readFileSync(lock, 'utf8')) as { heartbeat: number }).heartbeat;
  } catch {
    /* unreadable: treat as stale */
  }
  if (Date.now() - beat < 90_000) fail('The server is running. Stop it first (if it has just stopped without shutting down cleanly, wait 2 minutes).');
}
// Also refuse if something else holds a write lock on the database.
if (fs.existsSync(config.dbFile)) {
  try {
    const probe = new DatabaseSync(config.dbFile);
    probe.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE; ROLLBACK;');
    probe.close();
  } catch {
    fail('The database is in use. Stop the server first.');
  }
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const keep = path.join(config.dataDir, `before-restore-${stamp}`);
fs.mkdirSync(keep, { recursive: true });
for (const f of [config.dbFile, `${config.dbFile}-wal`, `${config.dbFile}-shm`]) if (fs.existsSync(f)) fs.renameSync(f, path.join(keep, path.basename(f)));
if (fs.existsSync(config.uploadDir)) fs.renameSync(config.uploadDir, path.join(keep, 'uploads'));
fs.mkdirSync(config.uploadDir, { recursive: true });

extract(file, dbEntry, config.dbFile);
for (const e of uploads) extract(file, e, path.join(config.uploadDir, e.name.slice('uploads/'.length)));
const check = new DatabaseSync(config.dbFile);
try {
  check.exec('DELETE FROM auth_sessions');
} catch {
  /* older backups have no sign-ins table */
}
const ok = (check.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check;
check.close();
if (ok !== 'ok') fail(`The restored database failed its check (${ok}). Your previous data is in ${keep}.`);

console.log(`
✓ Restored. Your previous data was moved to:
  ${keep}
Start the server. Everyone needs to sign in again.
`);
