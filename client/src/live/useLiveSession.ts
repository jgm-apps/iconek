import { useEffect, useRef, useState, useCallback } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { LiveHelp, MediaState, RemoteDevice, SessionState, Stroke } from '../api';
import type { LivePlacement, StudentRun, TeacherRun } from './questionTypes';

export interface Presence {
  students: { id: number; name: string; online: boolean }[];
  onlineCount: number;
  enrolledCount: number;
}

export interface LaserPoint {
  x: number;
  y: number;
  page: number;
}

type AckResult = { ok: true; [k: string]: unknown } | { ok: false; error: string };

/**
 * Connects to the live session over Socket.IO, keeps a local copy of the shared state,
 * and re-joins automatically after a dropped connection.
 */
export function useLiveSession(sessionId: number, opts: { remote?: boolean } = {}) {
  const [state, setState] = useState<SessionState | null>(null);
  const [role, setRole] = useState<'teacher' | 'student' | null>(null);
  const [presence, setPresence] = useState<Presence | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [laser, setLaser] = useState<LaserPoint | null>(null);
  const [teacherRun, setTeacherRun] = useState<TeacherRun | null>(null);
  const [studentRun, setStudentRun] = useState<StudentRun | null>(null);
  const [placements, setPlacements] = useState<LivePlacement[]>([]);
  const [devices, setDevices] = useState<RemoteDevice[]>([]);
  const [revoked, setRevoked] = useState(false);
  const [help, setHelp] = useState<LiveHelp[]>([]);
  /** This student's raised hand in the lesson, if any. */
  const [myHelp, setMyHelp] = useState<number | null>(null);
  const [mediaStates, setMediaStates] = useState<Record<number, MediaState>>({});
  /** Difference between the server clock and this device's clock, in ms. */
  const serverOffset = useRef(0);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const socket = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      withCredentials: true,
      auth: opts.remote ? { mode: 'remote' } : undefined,
    });
    socketRef.current = socket;
    let laserTimer: ReturnType<typeof setTimeout> | undefined;

    const join = () =>
      socket.emit('session:join', { sessionId }, (res: AckResult) => {
        if (!res.ok) {
          if (/ended/i.test(res.error)) setEnded(true);
          else setError(res.error);
          return;
        }
        setError(null);
        setRole(res.role as 'teacher' | 'student');
        setState(res.state as SessionState);
        setMediaStates((res.media as Record<number, MediaState>) ?? {});
        if (typeof res.serverTime === 'number') serverOffset.current = res.serverTime - Date.now();
        const q = res.questions as { activeRun: TeacherRun | StudentRun | null; placements: LivePlacement[] } | undefined;
        if (q) {
          setPlacements(q.placements);
          if (res.role === 'teacher') setTeacherRun(q.activeRun as TeacherRun | null);
          else setStudentRun(q.activeRun as StudentRun | null);
        }
        if (res.presence) setPresence(res.presence as Presence);
        if (res.devices) setDevices(res.devices as RemoteDevice[]);
        if (res.help) setHelp(res.help as LiveHelp[]);
        if (res.myHelp !== undefined) setMyHelp((res.myHelp as number | null) ?? null);
      });

    socket.on('connect', () => {
      setConnected(true);
      join();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', (err) => {
      setConnected(false);
      if (err.message === 'unauthorized') {
        if (opts.remote) setRevoked(true);
        else setError('Your sign-in has expired. Please sign in again.');
      }
    });

    socket.on('page', ({ page }: { page: number }) => setState((s) => s && { ...s, currentPage: page }));
    socket.on('zoom', ({ zoom }: { zoom: number }) => setState((s) => s && { ...s, zoom }));
    socket.on('mode', ({ mode }: { mode: SessionState['viewMode'] }) => setState((s) => s && { ...s, viewMode: mode }));
    socket.on('stroke:add', ({ page, stroke }: { page: number; stroke: Stroke }) =>
      setState((s) => {
        if (!s) return s;
        const list = (s.strokes[page] ?? []).filter((x) => x.id !== stroke.id);
        return { ...s, strokes: { ...s.strokes, [page]: [...list, stroke] } };
      }),
    );
    socket.on('stroke:remove', ({ page, id }: { page: number; id: string }) =>
      setState((s) => s && { ...s, strokes: { ...s.strokes, [page]: (s.strokes[page] ?? []).filter((x) => x.id !== id) } }),
    );
    socket.on('page:clear', ({ page }: { page: number }) => setState((s) => s && { ...s, strokes: { ...s.strokes, [page]: [] } }));
    socket.on('display', ({ mode }: { mode: SessionState['displayMode'] }) => setState((s) => s && { ...s, displayMode: mode }));
    socket.on('media:state', (m: MediaState & { serverTime: number }) => {
      serverOffset.current = m.serverTime - Date.now();
      setMediaStates((all) => ({ ...all, [m.mediaId]: m }));
    });
    socket.on('remote:devices', (d: RemoteDevice[]) => setDevices(d));
    socket.on('remote:revoked', () => {
      setRevoked(true);
      socket.disconnect();
    });
    socket.on('question:open', (r: StudentRun) => setStudentRun(r));
    socket.on('question:reveal', (r: StudentRun) => setStudentRun(r));
    socket.on('question:teacher', (r: TeacherRun) => setTeacherRun(r));
    socket.on('question:closed', ({ runId }: { runId: number }) => {
      setStudentRun((r) => (r && r.runId === runId ? { ...r, status: 'closed' } : r));
      setTeacherRun((r) => (r && r.runId === runId ? { ...r, status: 'closed' } : r));
    });
    socket.on('question:dismiss', ({ runId }: { runId: number }) => {
      setStudentRun((r) => (r && r.runId === runId ? null : r));
      setTeacherRun((r) => (r && r.runId === runId ? null : r));
    });
    socket.on('question:progress', (p: Partial<TeacherRun> & { runId: number }) =>
      setTeacherRun((r) => (r && r.runId === p.runId ? { ...r, ...p } : r)),
    );
    socket.on('presence', (p: Presence) => setPresence(p));
    socket.on('laser', (p: LaserPoint | null) => {
      setLaser(p);
      clearTimeout(laserTimer);
      if (p) laserTimer = setTimeout(() => setLaser(null), 2500);
    });
    socket.on('session:ended', () => setEnded(true));
    socket.on('help:list', (h: LiveHelp[]) => setHelp(h));
    socket.on('help:answered', ({ id }: { id: number }) => setMyHelp((m) => (m === id ? null : m)));
    socket.on('workspace', ({ workspace }: { workspace: SessionState['workspace'] }) => setState((s) => s && { ...s, workspace }));

    return () => {
      clearTimeout(laserTimer);
      socket.emit('session:leave');
      socket.disconnect();
    };
  }, [sessionId, opts.remote]);

  const emit = useCallback(
    (event: string, payload: unknown) =>
      new Promise<AckResult>((resolve) => {
        const s = socketRef.current;
        if (!s || !s.connected) return resolve({ ok: false, error: 'Not connected. Reconnecting…' });
        s.timeout(8000).emit(event, payload, (err: unknown, res: AckResult) =>
          resolve(err ? { ok: false, error: 'The server did not respond. Check your connection.' } : res),
        );
      }),
    [],
  );

  const sendLaser = useCallback((p: LaserPoint | null) => {
    socketRef.current?.volatile.emit('laser', p);
  }, []);

  return {
    state,
    setState,
    role,
    presence,
    connected,
    error,
    ended,
    laser,
    emit,
    sendLaser,
    mediaStates,
    setMediaStates,
    serverOffset,
    teacherRun,
    setTeacherRun,
    studentRun,
    setStudentRun,
    placements,
    setPlacements,
    devices,
    revoked,
    help,
    setHelp,
    myHelp,
    setMyHelp,
  };
}
