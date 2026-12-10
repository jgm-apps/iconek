import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { HostState, PlayerState } from './model';

type Ack = { ok: true; [k: string]: unknown } | { ok: false; error: string };

/** Connects to a quiz game as its host (teacher) or a player (student), and keeps the latest state. */
export function useGame(gameId: number) {
  const [role, setRole] = useState<'host' | 'player' | null>(null);
  const [host, setHost] = useState<HostState | null>(null);
  const [player, setPlayer] = useState<PlayerState | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const offset = useRef(0);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'], withCredentials: true });
    socketRef.current = socket;
    const join = () =>
      socket.emit('game:join', { gameId }, (res: Ack) => {
        if (!res.ok) return setError(res.error);
        setError(null);
        setRole(res.role as 'host' | 'player');
        const st = res.state as HostState | PlayerState;
        offset.current = st.serverTime - Date.now();
        if (res.role === 'host') setHost(st as HostState);
        else setPlayer(st as PlayerState);
      });
    socket.on('connect', () => {
      setConnected(true);
      join();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('game:host', (s: HostState) => {
      offset.current = s.serverTime - Date.now();
      setHost(s);
    });
    socket.on('game:player', (s: PlayerState) => {
      offset.current = s.serverTime - Date.now();
      setPlayer(s);
    });
    socket.on('game:cancelled', () => setCancelled(true));
    return () => {
      socket.emit('game:leave', {});
      socket.disconnect();
    };
  }, [gameId]);

  const emit = useCallback(
    (event: string, payload: unknown = {}) =>
      new Promise<Ack>((resolve) => {
        const s = socketRef.current;
        if (!s?.connected) return resolve({ ok: false, error: 'Not connected. Reconnecting…' });
        s.timeout(8000).emit(event, payload, (err: unknown, res: Ack) => resolve(err ? { ok: false, error: 'The server did not respond.' } : res));
      }),
    [],
  );

  return { role, host, player, setPlayer, connected, error, cancelled, offset, emit };
}

/** Seconds (with tenths) until a server timestamp; null when there is none. */
export function useClock(target: number | null | undefined, offset: React.MutableRefObject<number>) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!target) return setLeft(null);
    const tick = () => setLeft(Math.max(0, (target - (Date.now() + offset.current)) / 1000));
    tick();
    const t = setInterval(tick, 100);
    return () => clearInterval(t);
  }, [target, offset]);
  return left;
}
