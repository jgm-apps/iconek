/**
 * Live class without a server of our own: the teacher's browser is the hub, and students' browsers
 * connect straight to it (WebRTC, peer to peer). A free public "introduction" service (PeerJS) is used
 * only so the devices can find each other; lesson content, answers and names go directly between them.
 *
 * Works best when the teacher and students are on the same Wi-Fi. Some school networks block direct
 * connections; then students see "Cannot reach your teacher's computer".
 *
 * For testing or a school's own introduction service: add ?peer=host:port (or ?peer=https://host/path) to the address.
 */
import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import type { Item, Question, Student } from '../store';

export const PREFIX = 'conek-lite-';

export function peerOptions(): PeerOptions {
  const q = new URLSearchParams(location.search).get('peer');
  const base: PeerOptions = { debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] } };
  if (!q) return base;
  const u = new URL(q.includes('://') ? q : `http://${q}`);
  return { ...base, host: u.hostname, port: Number(u.port || (u.protocol === 'https:' ? 443 : 80)), path: u.pathname === '/' ? '/' : u.pathname, secure: u.protocol === 'https:' };
}

/** Teacher → students */
export type ToStudent =
  | { t: 'welcome'; className: string | null; roster: Student[]; title: string }
  | { t: 'sheet'; id: string; paper: string; image: string | null; items: Item[]; index: number; count: number }
  | { t: 'item'; item: Item }
  | { t: 'remove'; ids: string[] }
  | { t: 'laser'; x: number; y: number } | { t: 'laser'; x: null; y: null }
  | { t: 'question'; q: Omit<Question, 'correct' | 'accept'>; endsAt: number | null; quiz?: { index: number; total: number } }
  | { t: 'closed' }
  | { t: 'reveal'; correct: number[]; accept?: string[]; counts: number[]; mine?: { correct: boolean | null; points?: number; total?: number; rank?: number }; explanation?: string }
  | { t: 'clearq' }
  | { t: 'quizEnd'; rank: number | null; score: number; top: { name: string; score: number }[] }
  | { t: 'ack'; what: 'answer' | 'hand' }
  | { t: 'kicked' }
  | { t: 'ended' };

/** Students → teacher */
export type ToTeacher = { t: 'hello'; key: string; name: string; studentId: number | null } | { t: 'answer'; qid: string; value: string } | { t: 'hand'; up: boolean };

export interface Joined {
  peerId: string;
  key: string;
  name: string;
  studentId: number | null;
  hand: boolean;
  conn: DataConnection;
}

/** The teacher's side: opens a room with a 6-letter code. */
export class Host {
  peer: Peer | null = null;
  code = '';
  students = new Map<string, Joined>();
  onChange: () => void = () => {};
  onMessage: (from: Joined, msg: ToTeacher) => void = () => {};
  onError: (e: string) => void = () => {};
  /** Sent to each student right after they say hello. */
  greet: (s: Joined) => void = () => {};

  start(): Promise<string> {
    return new Promise((resolve, reject) => {
      const tryCode = (attempt: number) => {
        const code = Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');
        const peer = new Peer(PREFIX + code, peerOptions());
        let opened = false;
        peer.on('open', () => {
          opened = true;
          this.peer = peer;
          this.code = code;
          resolve(code);
        });
        peer.on('error', (err: Error & { type?: string }) => {
          if (!opened && err.type === 'unavailable-id' && attempt < 5) {
            peer.destroy();
            return tryCode(attempt + 1);
          }
          if (!opened) {
            peer.destroy();
            return reject(new Error(err.type === 'network' || err.type === 'server-error' ? 'Could not reach the connection service. Check the internet connection.' : err.message));
          }
          if (err.type !== 'peer-unavailable') this.onError(err.message);
        });
        peer.on('disconnected', () => {
          // Lost the introduction service (students already connected keep working); try to get it back.
          setTimeout(() => !peer.destroyed && peer.reconnect(), 2000);
        });
        peer.on('connection', (conn) => {
          conn.on('data', (raw) => {
            const msg = raw as ToTeacher;
            if (msg?.t === 'hello') {
              const name = String(msg.name ?? '').trim().slice(0, 40) || 'Student';
              // The same device (key) reconnecting replaces its old connection.
              for (const [id, s] of this.students) if (s.key === msg.key && id !== conn.peer) this.students.delete(id);
              const j: Joined = { peerId: conn.peer, key: String(msg.key).slice(0, 40), name, studentId: typeof msg.studentId === 'number' ? msg.studentId : null, hand: false, conn };
              this.students.set(conn.peer, j);
              this.greet(j);
              this.onChange();
              return;
            }
            const s = this.students.get(conn.peer);
            if (s && msg && typeof msg === 'object') this.onMessage(s, msg);
          });
          conn.on('close', () => {
            this.students.delete(conn.peer);
            this.onChange();
          });
          conn.on('error', () => {
            this.students.delete(conn.peer);
            this.onChange();
          });
        });
      };
      tryCode(0);
    });
  }

  send(s: Joined, msg: ToStudent) {
    if (s.conn.open) s.conn.send(msg);
  }
  broadcast(msg: ToStudent) {
    for (const s of this.students.values()) this.send(s, msg);
  }
  kick(peerId: string) {
    const s = this.students.get(peerId);
    if (!s) return;
    this.send(s, { t: 'kicked' });
    setTimeout(() => s.conn.close(), 200);
    this.students.delete(peerId);
    this.onChange();
  }
  stop() {
    this.broadcast({ t: 'ended' });
    setTimeout(() => this.peer?.destroy(), 300);
    this.students.clear();
    this.peer = null;
    this.code = '';
    this.onChange();
  }
}

/** A student's side. */
export class Guest {
  peer: Peer | null = null;
  conn: DataConnection | null = null;
  onMessage: (m: ToStudent) => void = () => {};
  onStatus: (s: 'connecting' | 'open' | 'lost' | 'failed', why?: string) => void = () => {};
  private hello: ToTeacher | null = null;
  private code = '';
  private closedByUs = false;

  join(code: string, hello: ToTeacher) {
    this.code = code.toUpperCase();
    this.hello = hello;
    this.onStatus('connecting');
    const peer = new Peer(peerOptions());
    this.peer = peer;
    peer.on('open', () => this.connect());
    peer.on('error', (err: Error & { type?: string }) => {
      if (err.type === 'peer-unavailable') this.onStatus('failed', 'No class uses this code right now. Check the code on the board.');
      else if (err.type === 'network' || err.type === 'server-error') this.onStatus('failed', 'Could not reach the connection service. Check the internet connection.');
      else this.onStatus('failed', err.message);
    });
  }

  private connect() {
    if (!this.peer) return;
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true });
    this.conn = conn;
    const timer = setTimeout(() => !conn.open && this.onStatus('failed', "Cannot reach your teacher's computer. Make sure you are on the same Wi-Fi, then try again."), 15000);
    conn.on('open', () => {
      clearTimeout(timer);
      conn.send(this.hello);
      this.onStatus('open');
    });
    conn.on('data', (m) => this.onMessage(m as ToStudent));
    conn.on('close', () => {
      if (this.closedByUs) return;
      this.onStatus('lost');
      // Try to reconnect (the teacher's page may have been reloaded).
      setTimeout(() => !this.closedByUs && this.connect(), 3000);
    });
  }

  send(m: ToTeacher) {
    if (this.conn?.open) this.conn.send(m);
  }
  leave() {
    this.closedByUs = true;
    this.conn?.close();
    this.peer?.destroy();
  }
}
