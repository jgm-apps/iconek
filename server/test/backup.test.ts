/** Backups: download, contents, nightly folder rotation and restoring into an empty server. */
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import request from 'supertest';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test-bk-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { readTarIndex, backupToFolder, listBackups } = await import('../src/backup.js');
const { config } = await import('../src/config.js');

const db = openDb(':memory:');
ensureAdmin(db);
const { app, realtime } = createApp(db);
afterAll(() => realtime.close());

const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('backups', () => {
  const admin = request.agent(app);
  const teacher = request.agent(app);
  let file = '';

  it('only administrators can download one', async () => {
    await admin.post('/api/auth/login').send({ login: 'admin', password: 'admin-pass-123' }).expect(200);
    const t = await admin.post('/api/admin/users').send({ name: 'Backup Teacher', role: 'teacher' }).expect(201);
    await teacher.post('/api/auth/login').send({ login: t.body.user.login, password: t.body.tempPassword }).expect(200);
    await teacher.get('/api/admin/backup').expect(403);
    await request(app).get('/api/admin/backup').expect(401);
  });

  it('contains the database, every upload and a description', async () => {
    fs.mkdirSync(path.join(config.uploadDir, 'media'), { recursive: true });
    fs.writeFileSync(path.join(config.uploadDir, 'a1b2c3.pdf'), Buffer.alloc(1500, 7));
    fs.writeFileSync(path.join(config.uploadDir, 'media', 'clip.mp4'), 'video');
    fs.writeFileSync(path.join(config.uploadDir, 'half-written.part'), 'x');
    const res = await admin.get('/api/admin/backup').buffer(true).parse(binary).expect(200);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="conek-backup-\d{4}-\d\d-\d\d-\d{4}\.tar"/);
    file = path.join(os.tmpdir(), `ib-backup-${Date.now()}.tar`);
    fs.writeFileSync(file, res.body as Buffer);
    const entries = readTarIndex(file);
    expect(entries.map((e) => e.name).sort()).toEqual(['backup.json', 'interactive-board.db', 'uploads/a1b2c3.pdf', 'uploads/media/clip.mp4']);
    const m = entries.find((e) => e.name === 'backup.json')!;
    const manifest = JSON.parse(fs.readFileSync(file).subarray(m.offset, m.offset + m.size).toString());
    expect(manifest).toMatchObject({ app: 'interactive-board', format: 1, uploads: 2, counts: { users: 2 } });
    // GNU tar can read it too, when it is installed.
    try {
      const list = execFileSync('tar', ['-tf', file], { encoding: 'utf8' });
      expect(list).toContain('uploads/media/clip.mp4');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  });

  it('nightly backups keep only the newest ones', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-nightly-'));
    for (let i = 0; i < 3; i++) {
      const f = await backupToFolder(db, dir, 'test', 2);
      fs.utimesSync(f, new Date(Date.now() - (3 - i) * 86400_000), new Date(Date.now() - (3 - i) * 86400_000));
      if (i < 2) fs.renameSync(f, f.replace('.tar', `-${i}.tar`)); // distinct names within the same minute
    }
    expect(listBackups(dir).length).toBeLessThanOrEqual(3);
    await backupToFolder(db, dir, 'test', 2);
    expect(listBackups(dir)).toHaveLength(2);
    expect(fs.readdirSync(dir).some((f) => f.endsWith('.part'))).toBe(false);
  });

  it('restores into an empty server, keeping the old data aside', async () => {
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-restore-'));
    fs.mkdirSync(path.join(target, 'uploads'));
    fs.writeFileSync(path.join(target, 'uploads', 'old.txt'), 'old');
    const run = (...args: string[]) =>
      execFileSync(process.execPath, ['--import', 'tsx', path.join(__dirname, '..', 'src', 'restore.ts'), ...args], {
        env: { ...process.env, DATA_DIR: target },
        encoding: 'utf8',
      });
    expect(run(file)).toMatch(/looks complete/);
    expect(fs.existsSync(path.join(target, 'interactive-board.db'))).toBe(false); // nothing changed without --yes
    // Refused while a server is running on that data (its heartbeat is recent).
    fs.writeFileSync(path.join(target, 'server.lock'), JSON.stringify({ pid: 1, heartbeat: Date.now() }));
    expect(() => run(file, '--yes')).toThrow();
    fs.writeFileSync(path.join(target, 'server.lock'), JSON.stringify({ pid: 1, heartbeat: Date.now() - 300_000 }));
    expect(run(file, '--yes')).toMatch(/Restored/);
    const restored = new DatabaseSync(path.join(target, 'interactive-board.db'));
    expect((restored.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n).toBe(2);
    expect((restored.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get() as { n: number }).n).toBe(0);
    restored.close();
    expect(fs.readFileSync(path.join(target, 'uploads', 'a1b2c3.pdf')).length).toBe(1500);
    const aside = fs.readdirSync(target).find((f) => f.startsWith('before-restore-'))!;
    expect(fs.readFileSync(path.join(target, aside, 'uploads', 'old.txt'), 'utf8')).toBe('old');

    // A damaged or foreign file is refused.
    const bad = path.join(os.tmpdir(), `ib-bad-${Date.now()}.tar`);
    fs.writeFileSync(bad, fs.readFileSync(file).subarray(0, 700));
    expect(() => run(bad)).toThrow();
  });
});
