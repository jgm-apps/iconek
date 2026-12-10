/** Quiz games over Socket.IO: joining, the host's controls, answers, timers and per-player updates. */
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import { logActivity, transaction, type DB, type UserRow } from '../db.js';
import { HttpError } from '../http.js';
import { validateAnswer } from '../questions/types.js';
import {
  GET_READY_MS,
  GRACE_MS,
  gameItems,
  gameSettings,
  hostView,
  pickNickname,
  playerView,
  playerViewContext,
  scoreRound,
  smallestTeam,
  type GameRow,
  type PlayerRow,
} from './engine.js';

type Ack = (res: { ok: true; [k: string]: unknown }) => void;
type On = (event: string, handler: (payload: unknown, ack: Ack) => void) => void;

const room = (id: number) => `g:${id}`;
const hostRoom = (id: number) => `g:${id}:host`;
const playerRoom = (id: number, studentId: number) => `g:${id}:p:${studentId}`;

export function createGameLive(db: DB, io: Server) {
  const getGame = (id: number) => db.prepare('SELECT * FROM games WHERE id = ?').get(id) as GameRow | undefined;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  /** gameId -> studentId -> open connections */
  const online = new Map<number, Map<number, number>>();
  const connected = (gameId: number) => new Set([...(online.get(gameId)?.entries() ?? [])].filter(([, n]) => n > 0).map(([id]) => id));

  function pushHost(g: GameRow) {
    io.to(hostRoom(g.id)).emit('game:host', hostView(db, g, connected(g.id)));
  }
  /** While answers pour in, the host's screen is refreshed at most every 200 ms instead of once per answer. */
  const hostPending = new Map<number, ReturnType<typeof setTimeout>>();
  function pushHostSoon(id: number) {
    if (hostPending.has(id)) return;
    hostPending.set(
      id,
      setTimeout(() => {
        hostPending.delete(id);
        const g = getGame(id);
        if (g) pushHost(g);
      }, 200),
    );
  }
  function pushPlayer(g: GameRow, p: PlayerRow, ctx?: ReturnType<typeof playerViewContext>) {
    io.to(playerRoom(g.id, p.student_id)).emit('game:player', playerView(db, g, p, ctx));
  }
  function pushAll(id: number) {
    const g = getGame(id)!;
    clearTimeout(hostPending.get(id));
    hostPending.delete(id);
    pushHost(g);
    const ctx = playerViewContext(db, g);
    for (const p of db.prepare('SELECT * FROM game_players WHERE game_id = ?').all(id) as PlayerRow[]) pushPlayer(g, p, ctx);
  }

  /** Self-paced challenges end at their deadline. */
  function checkDeadline(g: GameRow) {
    if (g.mode === 'self' && g.status !== 'finished' && g.deadline && Date.parse(g.deadline) <= Date.now()) {
      db.prepare("UPDATE games SET status = 'finished', phase = 'podium', ended_at = datetime('now') WHERE id = ?").run(g.id);
      return getGame(g.id)!;
    }
    return g;
  }

  function schedule(g: GameRow) {
    clearTimeout(timers.get(g.id));
    timers.delete(g.id);
    if (g.mode === 'live' && g.phase === 'question' && g.question_ends_at) {
      const wait = Math.max(0, g.question_ends_at + 800 - Date.now());
      timers.set(
        g.id,
        setTimeout(() => {
          const fresh = getGame(g.id);
          if (fresh && fresh.phase === 'question' && fresh.current_index === g.current_index) reveal(fresh);
        }, wait),
      );
    }
  }

  function startQuestion(g: GameRow, index: number) {
    const item = gameItems(g)[index];
    const startsAt = Date.now() + GET_READY_MS;
    db.prepare("UPDATE games SET status = 'running', phase = 'question', current_index = ?, question_started_at = ?, question_ends_at = ? WHERE id = ?").run(
      index,
      startsAt,
      startsAt + item.timeLimit * 1000,
      g.id,
    );
    const fresh = getGame(g.id)!;
    schedule(fresh);
    pushAll(g.id);
  }

  /** Ends answering for the current question. Players who did not answer lose their streak. */
  function reveal(g: GameRow) {
    if (g.phase !== 'question') return;
    const item = gameItems(g)[g.current_index];
    transaction(db, () => {
      const missing = db
        .prepare('SELECT * FROM game_players WHERE game_id = ? AND id NOT IN (SELECT player_id FROM game_answers WHERE game_id = ? AND item_index = ?)')
        .all(g.id, g.id, g.current_index) as PlayerRow[];
      for (const p of missing) {
        const r = scoreRound(item, null, item.timeLimit * 1000, p.streak, gameSettings(g));
        db.prepare('INSERT INTO game_answers (game_id, player_id, item_index, answer, correct, fraction, points, streak_bonus, ms) VALUES (?, ?, ?, NULL, ?, ?, 0, 0, ?)').run(
          g.id,
          p.id,
          g.current_index,
          r.correct === null ? null : 0,
          r.fraction,
          item.timeLimit * 1000,
        );
        db.prepare('UPDATE game_players SET streak = ? WHERE id = ?').run(r.streak, p.id);
      }
      db.prepare("UPDATE games SET phase = 'reveal', question_ends_at = MIN(COALESCE(question_ends_at, ?), ?) WHERE id = ?").run(Date.now(), Date.now(), g.id);
    });
    schedule(getGame(g.id)!);
    pushAll(g.id);
  }

  function finish(g: GameRow) {
    clearTimeout(timers.get(g.id));
    db.prepare("UPDATE games SET status = 'finished', phase = 'podium', ended_at = COALESCE(ended_at, datetime('now')) WHERE id = ?").run(g.id);
    logActivity(db, g.teacher_id, 'game_finish', g.title);
    pushAll(g.id);
  }

  /** Records an answer, scores it and updates the player's total and streak. */
  function record(g: GameRow, p: PlayerRow, index: number, answer: Record<string, unknown> | null, ms: number) {
    const item = gameItems(g)[index];
    const settings = gameSettings(g);
    const r = scoreRound(item, answer, ms, p.streak, settings);
    transaction(db, () => {
      db.prepare('INSERT INTO game_answers (game_id, player_id, item_index, answer, correct, fraction, points, streak_bonus, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        g.id,
        p.id,
        index,
        answer ? JSON.stringify(answer) : null,
        r.correct === null ? null : r.correct ? 1 : 0,
        r.fraction,
        r.points,
        r.bonus,
        Math.round(ms),
      );
      db.prepare('UPDATE game_players SET score = score + ?, streak = ?, best_streak = MAX(best_streak, ?), correct = correct + ? WHERE id = ?').run(
        r.points + r.bonus,
        r.streak,
        r.streak,
        r.correct ? 1 : 0,
        p.id,
      );
    });
    return r;
  }

  function register(socket: Socket, on: On) {
    const data = socket.data as { user: UserRow; remote?: unknown; gameId?: number; gameRole?: 'host' | 'player' };
    const user = () => {
      if (data.remote) throw new HttpError(403, 'This phone can only control the presentation it is paired with.');
      return data.user;
    };
    const leaveGame = () => {
      const id = data.gameId;
      if (!id) return;
      socket.leave(room(id));
      socket.leave(hostRoom(id));
      socket.leave(playerRoom(id, data.user.id));
      if (data.gameRole === 'player') {
        const m = online.get(id);
        if (m) m.set(data.user.id, Math.max(0, (m.get(data.user.id) ?? 1) - 1));
        const g = getGame(id);
        if (g) pushHost(g);
      }
      data.gameId = undefined;
      data.gameRole = undefined;
    };
    const current = (needHost: boolean) => {
      const id = data.gameId;
      if (!id) throw new HttpError(400, 'Join the game first.');
      const g = getGame(id);
      if (!g) throw new HttpError(404, 'Game not found.');
      if (needHost && data.gameRole !== 'host') throw new HttpError(403, 'Only the teacher can do that.');
      return g;
    };

    on('game:join', (payload, ack) => {
      const { gameId } = z.object({ gameId: z.number().int() }).parse(payload);
      const u = user();
      let g = getGame(gameId);
      if (!g) throw new HttpError(404, 'Game not found.');
      g = checkDeadline(g);
      leaveGame();
      if (u.role === 'admin' || (u.role === 'teacher' && g.teacher_id === u.id)) {
        data.gameId = g.id;
        data.gameRole = 'host';
        socket.join(room(g.id));
        socket.join(hostRoom(g.id));
        // After a server restart the timer is gone: reveal if time has run out.
        if (g.mode === 'live' && g.phase === 'question' && g.question_ends_at && g.question_ends_at < Date.now()) reveal(g);
        else schedule(g);
        return ack({ ok: true, role: 'host', state: hostView(db, getGame(g.id)!, connected(g.id)) });
      }
      if (u.role !== 'student' || !db.prepare('SELECT 1 FROM class_students cs JOIN classes c ON c.id = cs.class_id WHERE cs.class_id = ? AND cs.student_id = ? AND c.archived = 0').get(g.class_id, u.id))
        throw new HttpError(403, 'This quiz is for another class.');
      let p = db.prepare('SELECT * FROM game_players WHERE game_id = ? AND student_id = ?').get(g.id, u.id) as PlayerRow | undefined;
      if (!p) {
        if (g.status === 'finished') throw new HttpError(410, 'This quiz has finished.');
        const s = gameSettings(g);
        const taken = new Set((db.prepare('SELECT nickname FROM game_players WHERE game_id = ?').all(g.id) as { nickname: string }[]).map((x) => x.nickname));
        // In a live game teams are drawn when it starts; anyone joining later goes to the smallest team.
        const team = s.teams && (g.mode === 'self' || g.status !== 'lobby') ? smallestTeam(db, g.id, s.teams) : null;
        db.prepare('INSERT INTO game_players (game_id, student_id, nickname, team) VALUES (?, ?, ?, ?)').run(g.id, u.id, pickNickname(taken), team);
        p = db.prepare('SELECT * FROM game_players WHERE game_id = ? AND student_id = ?').get(g.id, u.id) as PlayerRow;
      }
      data.gameId = g.id;
      data.gameRole = 'player';
      socket.join(room(g.id));
      socket.join(playerRoom(g.id, u.id));
      const m = online.get(g.id) ?? new Map<number, number>();
      m.set(u.id, (m.get(u.id) ?? 0) + 1);
      online.set(g.id, m);
      pushHost(g);
      ack({ ok: true, role: 'player', state: playerView(db, g, p) });
    });

    on('game:leave', (_p, ack) => {
      leaveGame();
      ack({ ok: true });
    });

    /** Host: move the game on. Lobby → question → answer → leaderboard → next question … → podium. */
    on('game:next', (_p, ack) => {
      const g = current(true);
      if (g.mode !== 'live') throw new HttpError(400, 'Self-paced challenges move on by themselves.');
      const total = gameItems(g).length;
      switch (g.phase) {
        case 'lobby': {
          const ps = db.prepare('SELECT * FROM game_players WHERE game_id = ?').all(g.id) as PlayerRow[];
          if (!ps.length) throw new HttpError(409, 'Wait for at least one student to join.');
          const s = gameSettings(g);
          transaction(db, () => {
            if (s.teams) {
              // Draw balanced teams at random.
              const order = [...ps].sort(() => Math.random() - 0.5);
              order.forEach((p, i) => db.prepare('UPDATE game_players SET team = ? WHERE id = ?').run(i % s.teams, p.id));
            }
            if (s.shuffleQuestions) {
              const items = gameItems(g).sort(() => Math.random() - 0.5);
              db.prepare('UPDATE games SET items = ? WHERE id = ?').run(JSON.stringify(items), g.id);
            }
            db.prepare("UPDATE games SET started_at = datetime('now') WHERE id = ?").run(g.id);
          });
          logActivity(db, g.teacher_id, 'game_start', g.title);
          startQuestion(getGame(g.id)!, 0);
          break;
        }
        case 'question':
          reveal(g);
          break;
        case 'reveal':
          if (g.current_index >= total - 1) finish(g);
          else {
            db.prepare("UPDATE games SET phase = 'leaderboard' WHERE id = ?").run(g.id);
            pushAll(g.id);
          }
          break;
        case 'leaderboard':
          startQuestion(g, g.current_index + 1);
          break;
        default:
          throw new HttpError(409, 'The game has finished.');
      }
      ack({ ok: true });
    });

    /** Host: extra time on the current question. */
    on('game:extend', (payload, ack) => {
      const g = current(true);
      const { seconds } = z.object({ seconds: z.number().int().min(5).max(120) }).parse(payload);
      if (g.phase !== 'question' || !g.question_ends_at) throw new HttpError(409, 'No question is running.');
      db.prepare('UPDATE games SET question_ends_at = ? WHERE id = ?').run(Math.max(g.question_ends_at, Date.now()) + seconds * 1000, g.id);
      schedule(getGame(g.id)!);
      pushAll(g.id);
      ack({ ok: true });
    });

    on('game:end', (_p, ack) => {
      const g = current(true);
      if (g.status === 'lobby') {
        db.prepare('DELETE FROM games WHERE id = ?').run(g.id);
        io.to(room(g.id)).emit('game:cancelled');
      } else finish(g);
      ack({ ok: true });
    });

    on('game:answer', (payload, ack) => {
      const p0 = z.object({ index: z.number().int(), answer: z.unknown().nullable() }).parse(payload);
      let g = current(false);
      if (data.gameRole !== 'player') throw new HttpError(403, 'Only players answer.');
      g = checkDeadline(g);
      if (g.status === 'finished') throw new HttpError(410, 'This quiz has finished.');
      const p = db.prepare('SELECT * FROM game_players WHERE game_id = ? AND student_id = ?').get(g.id, data.user.id) as PlayerRow;
      const items = gameItems(g);
      const now = Date.now();
      let ms: number;
      if (g.mode === 'live') {
        if (g.phase !== 'question' || p0.index !== g.current_index) throw new HttpError(409, 'Answers for this question are closed.');
        if (now < g.question_started_at! - 200) throw new HttpError(409, 'Wait for the answers to appear.');
        if (now > g.question_ends_at! + GRACE_MS) throw new HttpError(409, 'Time is up.');
        ms = Math.max(0, now - g.question_started_at!);
      } else {
        if (p0.index !== p.progress || !p.item_started_at) throw new HttpError(409, 'Open the question first.');
        ms = now - p.item_started_at;
      }
      if (db.prepare('SELECT 1 FROM game_answers WHERE game_id = ? AND player_id = ? AND item_index = ?').get(g.id, p.id, p0.index)) throw new HttpError(409, 'You have already answered.');
      const item = items[p0.index];
      let answer: Record<string, unknown> | null = null;
      if (p0.answer !== null) {
        const v = validateAnswer(item.def, p0.answer);
        if ('error' in v) throw new HttpError(400, v.error);
        answer = v.answer;
      }
      // Answers after the time limit (self-paced) count as no answer.
      if (g.mode === 'self' && ms > item.timeLimit * 1000 + GRACE_MS) answer = null;
      const r = record(g, p, p0.index, answer, Math.min(ms, item.timeLimit * 1000));
      if (g.mode === 'self') {
        const done = p0.index + 1 >= items.length;
        db.prepare(`UPDATE game_players SET progress = progress + 1, item_started_at = NULL ${done ? ", finished_at = datetime('now')" : ''} WHERE id = ?`).run(p.id);
      }
      const fresh = getGame(g.id)!;
      const freshP = db.prepare('SELECT * FROM game_players WHERE id = ?').get(p.id) as PlayerRow;
      pushHostSoon(fresh.id);
      pushPlayer(fresh, freshP);
      // Reveal straight away when every connected player has answered.
      const on = connected(g.id);
      const count = (db.prepare('SELECT COUNT(*) AS n FROM game_answers WHERE game_id = ? AND item_index = ?').get(g.id, g.current_index) as { n: number }).n;
      if (g.mode === 'live' && gameSettings(g).autoReveal && on.size && count >= on.size) {
        const answered = new Set((db.prepare('SELECT p.student_id FROM game_answers a JOIN game_players p ON p.id = a.player_id WHERE a.game_id = ? AND a.item_index = ?').all(g.id, g.current_index) as { student_id: number }[]).map((x) => x.student_id));
        if ([...on].every((id) => answered.has(id))) reveal(fresh);
      }
      ack({ ok: true, result: g.mode === 'self' ? r : { received: true } });
    });

    /** Self-paced: show the next question and start its timer. */
    on('game:open', (_p, ack) => {
      let g = current(false);
      g = checkDeadline(g);
      if (g.mode !== 'self') throw new HttpError(400, 'Not a self-paced challenge.');
      if (g.status === 'finished') throw new HttpError(410, 'This challenge has finished.');
      const p = db.prepare('SELECT * FROM game_players WHERE game_id = ? AND student_id = ?').get(g.id, data.user.id) as PlayerRow;
      if (p.progress >= gameItems(g).length) throw new HttpError(409, 'You have answered every question.');
      if (!p.item_started_at) db.prepare('UPDATE game_players SET item_started_at = ? WHERE id = ?').run(Date.now(), p.id);
      const freshP = db.prepare('SELECT * FROM game_players WHERE id = ?').get(p.id) as PlayerRow;
      pushHost(g);
      ack({ ok: true, state: playerView(db, g, freshP) });
    });

    socket.on('disconnect', leaveGame);
  }

  return {
    register,
    stop() {
      for (const t of timers.values()) clearTimeout(t);
      for (const t of hostPending.values()) clearTimeout(t);
    },
    /** Called when a game is created or changed over HTTP. */
    changed: (id: number) => getGame(id) && pushAll(id),
  };
}
