/** Hardening: stored sign-ins, sign-out everywhere, login limits, cross-site requests and live connections. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ib-test-sec-'));
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { openDb, ensureAdmin } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { authRoutes, describeDevice } = await import('../src/routes/auth.js');
const { AttemptLimiter } = await import('../src/auth.js');

const db = openDb(':memory:');
ensureAdmin(db);
const { app, server, realtime } = createApp(db);
let base = '';
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  realtime.close();
  server.close();
});

const cookieOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const connect = (cookie: string, origin?: string) =>
  new Promise<Socket>((resolve, reject) => {
    const s = ioClient(base, { extraHeaders: { cookie, ...(origin ? { origin } : {}) }, transports: ['websocket'], reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', (e) => {
      s.close();
      reject(e);
    });
  });
const disconnected = (s: Socket) => new Promise<void>((r) => (s.disconnected ? r() : s.once('disconnect', () => r())));

describe('stored sign-ins', () => {
  const admin = request.agent(app);
  let teacherId = 0;
  let laptop = '',
    phone = '';

  it('signs in on two devices and lists them', async () => {
    await admin.post('/api/auth/login').send({ login: 'admin', password: 'admin-pass-123' }).expect(200);
    const t = await admin.post('/api/admin/users').send({ name: 'Sam Sec', role: 'teacher' }).expect(201);
    teacherId = t.body.user.id;
    const pw = t.body.tempPassword;
    laptop = cookieOf(
      await request(app).post('/api/auth/login').set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/131.0 Safari/537').send({ login: t.body.user.login, password: pw }).expect(200),
    );
    phone = cookieOf(
      await request(app).post('/api/auth/login').set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit Version/18.0 Mobile Safari/604').send({ login: t.body.user.login, password: pw }).expect(200),
    );
    const list = await request(app).get('/api/auth/sessions').set('Cookie', laptop).expect(200);
    expect(list.body.sessions.map((s: { device: string }) => s.device).sort()).toEqual(['Chrome on Windows', 'Safari on iPhone']);
    expect(list.body.sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    // Ids of sign-ins are never sent to the browser.
    expect(JSON.stringify(list.body)).not.toMatch(/"id"/);
  });

  it('signing out ends only that sign-in, and the old cookie stops working', async () => {
    await request(app).post('/api/auth/logout').set('Cookie', phone).expect(200);
    await request(app).get('/api/auth/me').set('Cookie', phone).expect(401);
    await request(app).get('/api/auth/me').set('Cookie', laptop).expect(200);
  });

  it('“sign out other devices” keeps the current one', async () => {
    const row = db.prepare('SELECT login FROM users WHERE id = ?').get(teacherId) as { login: string };
    const reset = await admin.post(`/api/admin/users/${teacherId}/reset-password`).expect(200);
    await request(app).get('/api/auth/me').set('Cookie', laptop).expect(401); // the reset ended every sign-in
    const a = cookieOf(await request(app).post('/api/auth/login').send({ login: row.login, password: reset.body.tempPassword }).expect(200));
    const b = cookieOf(await request(app).post('/api/auth/login').send({ login: row.login, password: reset.body.tempPassword }).expect(200));
    const out = await request(app).post('/api/auth/sessions/sign-out-others').set('Cookie', a).expect(200);
    expect(out.body.ended).toBe(1);
    await request(app).get('/api/auth/me').set('Cookie', a).expect(200);
    await request(app).get('/api/auth/me').set('Cookie', b).expect(401);

    // Changing the password signs out everyone else too.
    const c = cookieOf(await request(app).post('/api/auth/login').send({ login: row.login, password: reset.body.tempPassword }).expect(200));
    await request(app).post('/api/auth/change-password').set('Cookie', a).send({ currentPassword: reset.body.tempPassword, newPassword: 'new-password-1' }).expect(200);
    await request(app).get('/api/auth/me').set('Cookie', a).expect(200);
    await request(app).get('/api/auth/me').set('Cookie', c).expect(401);
    laptop = a;
  });

  it('deactivating an account closes its live connections at once', async () => {
    const s = await connect(laptop);
    expect(s.connected).toBe(true);
    await admin.patch(`/api/admin/users/${teacherId}`).send({ active: false }).expect(200);
    await disconnected(s);
    await request(app).get('/api/auth/me').set('Cookie', laptop).expect(401);
    await expect(connect(laptop)).rejects.toThrow();
  });

  it('cookies from before stored sign-ins, or forged ones, are refused', async () => {
    const jwt = (await import('jsonwebtoken')).default;
    const { config } = await import('../src/config.js');
    const old = jwt.sign({ sub: '1' }, config.jwtSecret, { expiresIn: '1h' });
    await request(app).get('/api/auth/me').set('Cookie', `ib_session=${old}`).expect(401);
    const forged = jwt.sign({ sub: '1', sid: 'guess' }, 'wrong-secret');
    await request(app).get('/api/auth/me').set('Cookie', `ib_session=${forged}`).expect(401);
  });
});

describe('sign-in limits', () => {
  it('limits failures per account and per address', async () => {
    const express = (await import('express')).default;
    const cookieParser = (await import('cookie-parser')).default;
    const { errorHandler } = await import('../src/http.js');
    const mini = express();
    mini.use(express.json());
    mini.use(cookieParser());
    mini.use('/api/auth', authRoutes(db, new AttemptLimiter(3), new AttemptLimiter(5)));
    mini.use(errorHandler);
    for (let i = 0; i < 3; i++) await request(mini).post('/api/auth/login').send({ login: 'admin', password: 'nope' }).expect(401);
    await request(mini).post('/api/auth/login').send({ login: 'admin', password: 'admin-pass-123' }).expect(429);
    // Different logins from the same address: stopped by the address limit after 5 failures in all.
    await request(mini).post('/api/auth/login').send({ login: 'x1', password: 'nope' }).expect(401);
    await request(mini).post('/api/auth/login').send({ login: 'x2', password: 'nope' }).expect(401);
    await request(mini).post('/api/auth/login').send({ login: 'x3', password: 'nope' }).expect(429);
  });
  it('answers unknown logins and wrong passwords the same way', async () => {
    const a = await request(app).post('/api/auth/login').send({ login: 'nobody-here', password: 'x' }).expect(401);
    const b = await request(app).post('/api/auth/login').send({ login: 'admin', password: 'x' }).expect(401);
    expect(a.body).toEqual(b.body);
  });
});

describe('cross-site requests', () => {
  it('refuses changes sent from another website', async () => {
    const admin = request.agent(base);
    await admin.post('/api/auth/login').send({ login: 'admin', password: 'admin-pass-123' }).expect(200);
    await admin.put('/api/admin/settings').set('Origin', 'https://evil.example').send({ school_name: 'Hacked' }).expect(403);
    await admin.put('/api/admin/settings').set('Origin', 'http://school.sub.evil.example').send({ school_name: 'Hacked' }).expect(403);
    await admin.put('/api/admin/settings').set('Origin', base).send({ school_name: 'Riverside' }).expect(200);
    // Reading is allowed (the browser keeps the response from the other site).
    await admin.get('/api/auth/me').set('Origin', 'https://evil.example').expect(200);
  });
  it('refuses live connections opened by another website', async () => {
    const res = await request(app).post('/api/auth/login').send({ login: 'admin', password: 'admin-pass-123' }).expect(200);
    const cookie = cookieOf(res);
    await expect(connect(cookie, 'https://evil.example')).rejects.toThrow();
    const ok = await connect(cookie, base);
    expect(ok.connected).toBe(true);
    ok.close();
  });
  it('treats unreadable request bodies as a bad request, not a server error', async () => {
    await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"login":').expect(400);
  });
});

describe('flood guard', () => {
  it('drops messages beyond the burst allowance', async () => {
    const res = await request(app).post('/api/auth/login').send({ login: 'admin', password: 'admin-pass-123' }).expect(200);
    const s = await connect(cookieOf(res));
    const replies = await Promise.all(
      Array.from({ length: 260 }, () => new Promise<{ ok: boolean; error?: string }>((r) => s.emit('session:leave', {}, r))),
    );
    const refused = replies.filter((r) => r.error?.includes('Too many'));
    expect(refused.length).toBeGreaterThan(40);
    expect(refused.length).toBeLessThan(80);
    s.close();
  });
});

describe('device names', () => {
  it('describes common browsers', () => {
    expect(describeDevice('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/131 Safari/537.36')).toBe('Chrome on Chromebook');
    expect(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Gecko/20100101 Firefox/133.0')).toBe('Firefox on Mac');
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/131 Safari/537 Edg/131')).toBe('Edge on Windows');
    expect(describeDevice('')).toBe('A browser');
  });
});

describe('password hashes', () => {
  it('hashes with scrypt, accepts older bcrypt hashes and upgrades them at sign-in', async () => {
    const { hashPassword, verifyPassword, needsRehash } = await import('../src/passwords.js');
    const bcrypt = (await import('bcryptjs')).default;
    const h = await hashPassword('Correct horse 1');
    expect(h).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(await verifyPassword('Correct horse 1', h)).toBe(true);
    expect(await verifyPassword('correct horse 1', h)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);

    const legacy = bcrypt.hashSync('old-password-1', 4);
    expect(needsRehash(legacy)).toBe(true);
    db.prepare("INSERT INTO users (login, name, password_hash, role) VALUES ('legacy.user', 'Legacy', ?, 'teacher')").run(legacy);
    await request(app).post('/api/auth/login').send({ login: 'legacy.user', password: 'old-password-1' }).expect(200);
    const after = (db.prepare("SELECT password_hash FROM users WHERE login = 'legacy.user'").get() as { password_hash: string }).password_hash;
    expect(after).toMatch(/^scrypt\$/);
    await request(app).post('/api/auth/login').send({ login: 'legacy.user', password: 'old-password-1' }).expect(200);
  });
});
