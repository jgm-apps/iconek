/**
 * Writes a backup now, while the server keeps running.
 *   npm run backup -- [folder]      (default: BACKUP_DIR, or DATA_DIR/backups)
 */
import './quiet-sqlite-warning.js';
import path from 'node:path';
import { backupToFolder } from './backup.js';
import { appVersion, config } from './config.js';
import { openDb } from './db.js';

const dir = path.resolve(process.argv[2] ?? process.env.BACKUP_DIR ?? path.join(config.dataDir, 'backups'));
const db = openDb();
const file = await backupToFolder(db, dir, appVersion(), Math.max(1, Number(process.env.BACKUP_KEEP ?? 7)));
db.close();
console.log(`Backup written: ${file}`);
