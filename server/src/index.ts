import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './app.js';
import { appVersion, config } from './config.js';
import { ensureAdmin, openDb } from './db.js';
import { purgeExpiredSessions } from './auth.js';
import { scheduleBackups } from './backup.js';
import { resumeConversions } from './convert/process.js';
import { findFfmpeg, findSoffice } from './convert/tools.js';

const db = openDb();
const created = ensureAdmin(db);
if (created) {
  console.log('\n────────────────────────────────────────────────────');
  console.log(' First administrator account created');
  console.log(`   Login:    ${created.login}`);
  if (process.env.ADMIN_PASSWORD) console.log('   Password: the one set in ADMIN_PASSWORD');
  else {
    console.log(`   Password: ${created.password}`);
    console.log(' You will be asked to change this password after signing in.');
  }
  console.log('────────────────────────────────────────────────────\n');
}

const { server, realtime } = createApp(db);
purgeExpiredSessions(db);
const purge = setInterval(() => purgeExpiredSessions(db), 3600_000);
purge.unref();
const backups = scheduleBackups(db, appVersion());

// A heartbeat file tells `npm run restore` (even from another container) that the server is running.
const lockFile = path.join(config.dataDir, 'server.lock');
const beat = () => fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, host: os.hostname(), heartbeat: Date.now() }));
beat();
setInterval(beat, 30_000).unref();
resumeConversions(db);
console.log(
  `PowerPoint/Word conversion: ${findSoffice() ? `on (${findSoffice()})` : 'OFF — install LibreOffice to present PowerPoint and Word files'}`,
);
console.log(`Video/audio conversion: ${findFfmpeg() ? 'on' : 'off (optional: install FFmpeg to convert .wmv/.avi/.mov clips)'}`);
server.listen(config.port, () => {
  console.log(`Conek server listening on http://localhost:${config.port}`);
  // Addresses other devices on the same network (students' phones and tablets) can use.
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => `http://${a!.address}:${config.port}`);
  if (lan.length) console.log(`On this network, students can open: ${lan.join('  or  ')}`);
});

// Stop cleanly: refuse new connections, let requests in progress finish (up to 10 s),
// write the database's journal back into the main file, then exit.
let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    console.log(`${sig}: shutting down…`);
    const done = () => {
      fs.rmSync(lockFile, { force: true });
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        db.close();
      } catch {
        /* already closed */
      }
      process.exit(0);
    };
    setTimeout(done, 10_000).unref();
    backups?.stop();
    realtime.close();
    server.close(done);
    server.closeIdleConnections?.();
  });
}
