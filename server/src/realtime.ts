import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { COOKIE_NAME, onSessionsRevoked, parseCookieHeader, sessionIdFromToken, userFromToken } from './auth.js';
import { config } from './config.js';
import { isSameOrigin } from './http.js';
import type { DB, UserRow } from './db.js';
import { HttpError } from './http.js';
import { activeWorkspace, getSession, sessionAccess, sessionState, type SessionAccess } from './sessions.js';
import { createQuestionLive } from './questions/live.js';
import { createWorkLive, openHelp } from './work.js';
import { createGameLive } from './games/live.js';
import { devicesFor, remoteFromToken, revokeSessionDevices, REMOTE_COOKIE, type RemoteContext } from './remote.js';

interface SocketData {
  user: UserRow;
  /** The stored sign-in this connection uses (not set for paired phones). */
  authSession?: string;
  sessionId?: number;
  role?: SessionAccess;
  /** Set when this connection is a paired phone or tablet controlling one session. */
  remote?: RemoteContext;
}

type Ack = (res: { ok: true; [k: string]: unknown } | { ok: false; error: string }) => void;

const strokeSchema = z.object({
  id: z.string().min(6).max(64).regex(/^[A-Za-z0-9_-]+$/),
  tool: z.enum(['pen', 'highlighter']),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  width: z.number().min(0.5).max(60),
  points: z
    .array(z.tuple([z.number().min(-0.1).max(1.1), z.number().min(-0.1).max(1.1)]))
    .min(1)
    .max(4000),
});

export interface MediaState {
  mediaId: number;
  /** Whether the player is shown (teacher-added media starts hidden). */
  open: boolean;
  playing: boolean;
  /** Playback position in seconds at `updatedAt`. */
  time: number;
  /** Server time (ms) when this state was set. */
  updatedAt: number;
}

const room = (id: number) => `s:${id}`;
const teacherRoom = (id: number) => `s:${id}:teachers`;

export function attachRealtime(httpServer: HttpServer, db: DB) {
  const io = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(httpServer, {
    cors: { origin: false },
    maxHttpBufferSize: 1e6,
    // Live connections carry the sign-in cookie, so only the app's own pages may open them.
    allowRequest: (req, cb) => cb(null, !req.headers.origin || isSameOrigin(req.headers.origin, req.headers.host, config.allowedOrigins)),
  });

  // Signing out, a password reset or a deactivated account closes that sign-in's live connections at once.
  const stopRevokeListener = onSessionsRevoked((userId, ids) => {
    const ended = new Set(ids);
    for (const s of io.sockets.sockets.values()) if (s.data.user?.id === userId && s.data.authSession && ended.has(s.data.authSession)) s.disconnect(true);
  });

  const questions = createQuestionLive(db, io as unknown as Server);
  const work = createWorkLive(db, io as unknown as Server);
  const games = createGameLive(db, io as unknown as Server);

  /** sessionId -> studentId -> number of open connections */
  const presence = new Map<number, Map<number, number>>();

  /** sessionId -> mediaId -> playback state shared with students. Kept in memory: it only matters while live. */
  const mediaStates = new Map<number, Map<number, MediaState>>();

  /** sessionId -> deviceId -> number of open connections from paired phones */
  const controllers = new Map<number, Map<number, number>>();

  io.use((socket, next) => {
    const cookies = parseCookieHeader(socket.handshake.headers.cookie);
    // The controller page asks for its paired-phone identity explicitly, even if someone is also signed in on that phone.
    const wantsRemote = (socket.handshake.auth as { mode?: string } | undefined)?.mode === 'remote';
    const user = wantsRemote ? null : userFromToken(db, cookies[COOKIE_NAME]);
    if (user) {
      socket.data.user = user;
      socket.data.authSession = sessionIdFromToken(cookies[COOKIE_NAME]) ?? undefined;
      return next();
    }
    const r = remoteFromToken(db, cookies[REMOTE_COOKIE]);
    if (!r) return next(new Error('unauthorized'));
    socket.data.user = r.user;
    socket.data.remote = r.remote;
    next();
  });

  const connectedDevices = (sessionId: number) => [...(controllers.get(sessionId)?.entries() ?? [])].filter(([, n]) => n > 0).map(([id]) => id);
  const devicesChanged = (sessionId: number) =>
    io.to(teacherRoom(sessionId)).emit('remote:devices' as never, devicesFor(db, sessionId, connectedDevices(sessionId)) as never);

  function presencePayload(sessionId: number) {
    const s = getSession(db, sessionId);
    if (!s) return null;
    const enrolled = db
      .prepare(
        `SELECT u.id, u.name FROM class_students cs JOIN users u ON u.id = cs.student_id
         WHERE cs.class_id = ? AND u.active = 1 ORDER BY u.name COLLATE NOCASE`,
      )
      .all(s.class_id) as { id: number; name: string }[];
    const online = presence.get(sessionId) ?? new Map();
    return {
      students: enrolled.map((st) => ({ ...st, online: (online.get(st.id) ?? 0) > 0 })),
      onlineCount: enrolled.filter((st) => (online.get(st.id) ?? 0) > 0).length,
      enrolledCount: enrolled.length,
    };
  }

  function pushPresence(sessionId: number) {
    const p = presencePayload(sessionId);
    if (p) io.to(teacherRoom(sessionId)).emit('presence' as never, p as never);
  }

  function leave(socket: Socket<never, never, never, SocketData>) {
    const { sessionId, role, user } = socket.data;
    if (!sessionId) return;
    socket.leave(room(sessionId));
    socket.leave(teacherRoom(sessionId));
    if (socket.data.remote) {
      const m = controllers.get(sessionId);
      const id = socket.data.remote.deviceId;
      if (m) {
        const n = (m.get(id) ?? 1) - 1;
        if (n <= 0) m.delete(id);
        else m.set(id, n);
      }
      devicesChanged(sessionId);
    }
    if (role === 'student') {
      const m = presence.get(sessionId);
      if (m) {
        const n = (m.get(user.id) ?? 1) - 1;
        if (n <= 0) m.delete(user.id);
        else m.set(user.id, n);
      }
      db.prepare("UPDATE session_participants SET last_seen_at = datetime('now') WHERE session_id = ? AND student_id = ?").run(
        sessionId,
        user.id,
      );
      pushPresence(sessionId);
    }
    socket.data.sessionId = undefined;
    socket.data.role = undefined;
  }

  io.on('connection', (rawSocket) => {
    const socket = rawSocket as unknown as Socket<never, never, never, SocketData>;
    // Flood guard: each connection may send bursts of up to 200 messages, refilled at 50 a second
    // (far above what drawing or answering needs). Extra messages are dropped and answered with an error.
    let tokens = 200,
      last = Date.now(),
      warned = 0;
    rawSocket.use((packet, next) => {
      const now = Date.now();
      tokens = Math.min(200, tokens + ((now - last) / 1000) * 50);
      last = now;
      if (tokens >= 1) {
        tokens -= 1;
        return next();
      }
      const ack = packet[packet.length - 1];
      if (typeof ack === 'function') ack({ ok: false, error: 'Too many messages. Please slow down.' });
      if (now - warned > 60_000) {
        warned = now;
        console.warn(`Socket flood guard: user #${socket.data.user?.id} sent too many messages`);
      }
    });
    const on = (event: string, handler: (payload: unknown, ack: Ack) => void) => {
      (socket as unknown as Socket).on(event, (payload: unknown, ack?: Ack) => {
        const reply: Ack = typeof ack === 'function' ? ack : () => {};
        try {
          handler(payload, reply);
        } catch (err) {
          const msg =
            err instanceof HttpError ? err.message : err instanceof z.ZodError ? 'Invalid data.' : 'Something went wrong.';
          if (!(err instanceof HttpError) && !(err instanceof z.ZodError)) console.error(err);
          reply({ ok: false, error: msg });
        }
      });
    };
    const emitTo = (target: string, event: string, payload: unknown) =>
      (socket as unknown as Socket).to(target).emit(event, payload);

    /** Loads the joined session and checks it is live and that this socket is its teacher. */
    const requireTeacher = () => {
      const { sessionId, role } = socket.data;
      if (!sessionId || role !== 'teacher') throw new HttpError(403, 'Only the teacher can do that.');
      const s = getSession(db, sessionId);
      if (!s || s.status !== 'active') throw new HttpError(410, 'This session has ended.');
      return s;
    };

    on('session:join', (payload, ack) => {
      const { sessionId } = z.object({ sessionId: z.number().int() }).parse(payload);
      const s = getSession(db, sessionId);
      if (!s) throw new HttpError(404, 'Session not found.');
      if (s.status !== 'active') throw new HttpError(410, 'This session has ended.');
      // Re-read the user so deactivations take effect immediately.
      const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(socket.data.user.id) as UserRow | undefined;
      if (!fresh || !fresh.active) throw new HttpError(401, 'Please sign in again.');
      const remote = socket.data.remote;
      if (remote) {
        if (remote.sessionId !== s.id) throw new HttpError(403, 'This phone is paired with a different session.');
        const d = db.prepare('SELECT revoked_at FROM remote_devices WHERE id = ?').get(remote.deviceId) as { revoked_at: string | null } | undefined;
        if (!d || d.revoked_at) throw new HttpError(401, 'This phone was disconnected. Pair it again from the computer.');
      }
      socket.data.user = fresh;
      const role = sessionAccess(db, fresh, s);
      leave(socket);
      socket.data.sessionId = s.id;
      socket.data.role = role;
      socket.join(room(s.id));
      if (role === 'teacher') socket.join(teacherRoom(s.id));
      else {
        db.prepare(
          `INSERT INTO session_participants (session_id, student_id) VALUES (?, ?)
           ON CONFLICT(session_id, student_id) DO UPDATE SET last_seen_at = datetime('now')`,
        ).run(s.id, fresh.id);
        const m = presence.get(s.id) ?? new Map<number, number>();
        m.set(fresh.id, (m.get(fresh.id) ?? 0) + 1);
        presence.set(s.id, m);
      }
      if (remote) {
        const m = controllers.get(s.id) ?? new Map<number, number>();
        m.set(remote.deviceId, (m.get(remote.deviceId) ?? 0) + 1);
        controllers.set(s.id, m);
        db.prepare("UPDATE remote_devices SET last_seen_at = datetime('now') WHERE id = ?").run(remote.deviceId);
        devicesChanged(s.id);
      }
      const state = sessionState(db, s, { teacher: role === 'teacher' });
      ack({
        ok: true,
        role,
        state,
        media: Object.fromEntries(mediaStates.get(s.id) ?? []),
        serverTime: Date.now(),
        questions: questions.stateFor(s, role, fresh.id),
        presence: role === 'teacher' ? presencePayload(s.id) : undefined,
        devices: role === 'teacher' && !remote ? devicesFor(db, s.id, connectedDevices(s.id)) : undefined,
        help: role === 'teacher' ? openHelp(db, { sessionId: s.id }) : undefined,
        myHelp:
          role === 'student'
            ? ((db.prepare('SELECT id FROM help_requests WHERE student_id = ? AND session_id = ? AND resolved_at IS NULL').get(fresh.id, s.id) as { id: number } | undefined)?.id ?? null)
            : undefined,
      });
      if (role === 'student') pushPresence(s.id);
    });

    on('session:leave', (_p, ack) => {
      leave(socket);
      ack({ ok: true });
    });

    on('page:set', (payload, ack) => {
      const s = requireTeacher();
      const { page } = z.object({ page: z.number().int() }).parse(payload);
      const clamped = Math.max(1, Math.min(s.page_count, page));
      db.prepare('UPDATE sessions SET current_page = ? WHERE id = ?').run(clamped, s.id);
      emitTo(room(s.id), 'page', { page: clamped });
      ack({ ok: true, page: clamped });
    });

    on('zoom:set', (payload, ack) => {
      const s = requireTeacher();
      const { zoom } = z.object({ zoom: z.number() }).parse(payload);
      const clamped = Math.max(0.5, Math.min(3, Math.round(zoom * 100) / 100));
      db.prepare('UPDATE sessions SET zoom = ? WHERE id = ?').run(clamped, s.id);
      emitTo(room(s.id), 'zoom', { zoom: clamped });
      ack({ ok: true, zoom: clamped });
    });

    on('mode:set', (payload, ack) => {
      const s = requireTeacher();
      const { mode } = z.object({ mode: z.enum(['follow', 'independent']) }).parse(payload);
      db.prepare('UPDATE sessions SET view_mode = ? WHERE id = ?').run(mode, s.id);
      emitTo(room(s.id), 'mode', { mode, page: s.current_page });
      ack({ ok: true, mode });
    });

    on('display:set', (payload, ack) => {
      const s = requireTeacher();
      const { mode } = z.object({ mode: z.enum(['document', 'presentation']) }).parse(payload);
      db.prepare('UPDATE sessions SET display_mode = ? WHERE id = ?').run(mode, s.id);
      emitTo(room(s.id), 'display', { mode });
      ack({ ok: true, mode });
    });

    on('media:control', (payload, ack) => {
      const s = requireTeacher();
      const p = z
        .object({
          mediaId: z.number().int(),
          open: z.boolean().optional(),
          playing: z.boolean().optional(),
          time: z.number().min(0).max(24 * 3600).optional(),
        })
        .parse(payload);
      const media = db.prepare('SELECT id FROM document_media WHERE id = ? AND document_id = ?').get(p.mediaId, s.document_id ?? -1);
      if (!media) throw new HttpError(404, 'That media item is not part of this presentation.');
      const states = mediaStates.get(s.id) ?? new Map<number, MediaState>();
      mediaStates.set(s.id, states);
      const prev = states.get(p.mediaId) ?? { mediaId: p.mediaId, open: false, playing: false, time: 0, updatedAt: Date.now() };
      const now = Date.now();
      const currentTime = prev.playing ? prev.time + (now - prev.updatedAt) / 1000 : prev.time;
      const next: MediaState = {
        mediaId: p.mediaId,
        open: p.open ?? (p.playing ? true : prev.open),
        playing: p.playing ?? prev.playing,
        time: p.time ?? currentTime,
        updatedAt: now,
      };
      if (!next.open) next.playing = false;
      states.set(p.mediaId, next);
      emitTo(room(s.id), 'media:state', { ...next, serverTime: now });
      ack({ ok: true, state: next });
    });

    on('stroke:add', (payload, ack) => {
      const s = requireTeacher();
      const { page, stroke } = z.object({ page: z.number().int(), stroke: strokeSchema }).parse(payload);
      if (page < 1 || page > s.page_count) throw new HttpError(400, 'Invalid page.');
      const seq = (
        db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM strokes WHERE session_id = ? AND page = ?').get(s.id, page) as {
          n: number;
        }
      ).n;
      db.prepare('INSERT OR REPLACE INTO strokes (id, session_id, page, seq, data) VALUES (?, ?, ?, ?, ?)').run(
        stroke.id,
        s.id,
        page,
        seq,
        JSON.stringify(stroke),
      );
      emitTo(room(s.id), 'stroke:add', { page, stroke });
      ack({ ok: true });
    });

    on('stroke:remove', (payload, ack) => {
      const s = requireTeacher();
      const { page, id } = z.object({ page: z.number().int(), id: z.string().max(64) }).parse(payload);
      db.prepare('DELETE FROM strokes WHERE session_id = ? AND page = ? AND id = ?').run(s.id, page, id);
      emitTo(room(s.id), 'stroke:remove', { page, id });
      ack({ ok: true });
    });

    on('page:clear', (payload, ack) => {
      const s = requireTeacher();
      const { page } = z.object({ page: z.number().int() }).parse(payload);
      db.prepare('DELETE FROM strokes WHERE session_id = ? AND page = ?').run(s.id, page);
      emitTo(room(s.id), 'page:clear', { page });
      ack({ ok: true });
    });

    on('laser', (payload) => {
      const { sessionId, role } = socket.data;
      if (!sessionId || role !== 'teacher') return;
      const p = z.object({ x: z.number(), y: z.number(), page: z.number().int() }).nullable().safeParse(payload);
      if (!p.success) return;
      (socket as unknown as Socket).volatile.to(room(sessionId)).emit('laser', p.data);
    });

    questions.register(socket as unknown as Socket, on, requireTeacher);
    work.register(socket as unknown as Socket, on as never);
    games.register(socket as unknown as Socket, on as never);

    /** Teacher sends the class to work on an activity's pages during the lesson (and back again). */
    on('workspace:open', (payload, ack) => {
      const s = requireTeacher();
      const { assignmentId } = z.object({ assignmentId: z.number().int() }).parse(payload);
      const a = db.prepare("SELECT id, class_id, status FROM assignments WHERE id = ?").get(assignmentId) as { id: number; class_id: number; status: string } | undefined;
      if (!a || a.class_id !== s.class_id) throw new HttpError(404, 'That activity is not part of this class.');
      if (a.status !== 'open') throw new HttpError(409, 'Reopen the activity first.');
      db.prepare('UPDATE sessions SET active_assignment_id = ? WHERE id = ?').run(a.id, s.id);
      const ws = activeWorkspace(db, getSession(db, s.id)!);
      emitTo(room(s.id), 'workspace', { workspace: ws });
      work.pushHelp(a.id, s.id);
      ack({ ok: true, workspace: ws });
    });

    on('workspace:close', (_p, ack) => {
      const s = requireTeacher();
      db.prepare('UPDATE sessions SET active_assignment_id = NULL WHERE id = ?').run(s.id);
      emitTo(room(s.id), 'workspace', { workspace: null });
      work.pushHelp(null, s.id);
      ack({ ok: true, workspace: null });
    });

    socket.on('disconnect' as never, () => leave(socket));
  });

  return {
    io,
    questions,
    work,
    games,
    remote: {
      devicesChanged,
      connectedDevices,
      async disconnectDevice(deviceId: number) {
        for (const sock of await io.fetchSockets()) {
          if ((sock.data as SocketData).remote?.deviceId === deviceId) {
            (sock as unknown as { emit(e: string): void }).emit('remote:revoked');
            sock.disconnect(true);
          }
        }
      },
    },
    /** For shutdown: stop timers and close every live connection (clients reconnect to the restarted server). */
    close() {
      questions.stop();
      games.stop();
      stopRevokeListener();
      io.close();
    },
    sessionEnded(sessionId: number) {
      io.to(room(sessionId)).emit('session:ended' as never, { sessionId } as never);
      io.in(room(sessionId)).socketsLeave([room(sessionId), teacherRoom(sessionId)]);
      presence.delete(sessionId);
      mediaStates.delete(sessionId);
      controllers.delete(sessionId);
      revokeSessionDevices(db, sessionId);
    },
  };
}
