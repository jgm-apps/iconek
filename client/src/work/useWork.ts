import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Author, HelpRequest, SubmissionSummary, WorkItem } from './model';

type Ack = { ok: true; [k: string]: unknown } | { ok: false; error: string };

export type SaveStatus = 'saved' | 'saving' | 'offline';

function makeSocket() {
  return io({ path: '/socket.io', transports: ['websocket', 'polling'], withCredentials: true });
}

/**
 * Live copy of one student's work. Changes show at once and are sent to the server in the background;
 * if the connection drops they are kept and sent when it comes back. Undo and redo only touch
 * the items this person made.
 */
export function useWork(submissionId: number | null) {
  const [items, setItems] = useState<WorkItem[]>([]);
  const [role, setRole] = useState<Author | null>(null);
  const [summary, setSummary] = useState<SubmissionSummary | null>(null);
  const [connected, setConnected] = useState(false);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [assignmentClosed, setAssignmentClosed] = useState<boolean | null>(null);
  const [helpAnswered, setHelpAnswered] = useState(0);
  const socketRef = useRef<Socket | null>(null);
  const undoStack = useRef<{ before: WorkItem | null; after: WorkItem | null }[]>([]);
  const redoStack = useRef<{ before: WorkItem | null; after: WorkItem | null }[]>([]);
  const [, bump] = useState(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  /** Unsent local changes, re-applied over the server copy after a reconnect. */
  const unsent = useRef(new Map<string, WorkItem | null>());

  useEffect(() => {
    if (!submissionId) return;
    const socket = makeSocket();
    socketRef.current = socket;
    const join = () =>
      socket.emit('work:join', { submissionId }, (res: Ack) => {
        if (!res.ok) return setError(res.error);
        setError(null);
        setRole(res.role as Author);
        setSummary(res.summary as SubmissionSummary);
        const map = new Map((res.items as WorkItem[]).map((i) => [i.id, i]));
        for (const [id, it] of unsent.current) {
          if (it) map.set(id, it);
          else map.delete(id);
        }
        setItems([...map.values()]);
        setLoaded(true);
      });
    socket.on('connect', () => {
      setConnected(true);
      join();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('work:put', (p: { submissionId: number; item: WorkItem }) => {
      if (p.submissionId !== submissionId) return;
      setItems((all) => [...all.filter((i) => i.id !== p.item.id), p.item]);
    });
    socket.on('work:del', (p: { submissionId: number; id: string }) => {
      if (p.submissionId !== submissionId) return;
      setItems((all) => all.filter((i) => i.id !== p.id));
    });
    socket.on('work:summary', (s: SubmissionSummary) => s.submissionId === submissionId && setSummary(s));
    socket.on('work:status', (p: { submissionId: number; status: SubmissionSummary['status']; feedback: string }) => {
      if (p.submissionId === submissionId) setSummary((s) => s && { ...s, status: p.status, feedback: p.feedback });
    });
    socket.on('work:assignment', (p: { status: 'open' | 'closed' }) => setAssignmentClosed(p.status === 'closed'));
    socket.on('help:answered', () => {
      setSummary((s) => s && { ...s, help: null });
      setHelpAnswered((n) => n + 1);
    });
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [submissionId]);

  const send = useCallback(
    (event: string, payload: unknown, id: string, value: WorkItem | null, revert: () => void) => {
      const s = socketRef.current;
      if (!s) return;
      unsent.current.set(id, value);
      setPending((n) => n + 1);
      // Socket.IO keeps emits made while offline and sends them on reconnect.
      s.emit(event, payload, (res: Ack) => {
        setPending((n) => n - 1);
        if (unsent.current.get(id) === value) unsent.current.delete(id);
        if (!res.ok) {
          setError(res.error);
          revert();
        }
      });
    },
    [],
  );

  const rawPut = useCallback(
    (item: WorkItem) => {
      const before = itemsRef.current.find((i) => i.id === item.id) ?? null;
      setItems((all) => [...all.filter((i) => i.id !== item.id), item]);
      send('work:put', { submissionId, item: { id: item.id, page: item.page, kind: item.kind, data: item.data } }, item.id, item, () =>
        setItems((all) => (before ? [...all.filter((i) => i.id !== item.id), before] : all.filter((i) => i.id !== item.id))),
      );
      return before;
    },
    [submissionId, send],
  );

  const rawDel = useCallback(
    (id: string) => {
      const before = itemsRef.current.find((i) => i.id === id) ?? null;
      setItems((all) => all.filter((i) => i.id !== id));
      send('work:del', { submissionId, id }, id, null, () => before && setItems((all) => [...all, before]));
      return before;
    },
    [submissionId, send],
  );

  const put = useCallback(
    (item: WorkItem) => {
      setError(null);
      const before = rawPut(item);
      undoStack.current.push({ before, after: item });
      if (undoStack.current.length > 200) undoStack.current.shift();
      redoStack.current = [];
      bump((n) => n + 1);
    },
    [rawPut],
  );

  const remove = useCallback(
    (id: string) => {
      setError(null);
      const before = rawDel(id);
      if (before) {
        undoStack.current.push({ before, after: null });
        redoStack.current = [];
        bump((n) => n + 1);
      }
    },
    [rawDel],
  );

  const apply = (target: WorkItem | null, current: WorkItem | null) => {
    if (target) rawPut(target);
    else if (current) rawDel(current.id);
  };

  const undo = useCallback(() => {
    const step = undoStack.current.pop();
    if (!step) return;
    apply(step.before, step.after);
    redoStack.current.push(step);
    bump((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawPut, rawDel]);

  const redo = useCallback(() => {
    const step = redoStack.current.pop();
    if (!step) return;
    apply(step.after, step.before);
    undoStack.current.push(step);
    bump((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawPut, rawDel]);

  const raiseHand = useCallback(
    (note: string) =>
      new Promise<Ack>((resolve) => {
        const s = socketRef.current;
        if (!s?.connected) return resolve({ ok: false, error: 'Not connected. Try again in a moment.' });
        s.emit('help:raise', { submissionId, note }, (res: Ack) => {
          if (res.ok) setSummary((x) => x && { ...x, help: { id: res.id as number, note, createdAt: new Date().toISOString() } });
          resolve(res);
        });
      }),
    [submissionId],
  );

  const lowerHand = useCallback((id: number) => {
    socketRef.current?.emit('help:resolve', { id }, () => {});
    setSummary((x) => x && { ...x, help: null });
  }, []);

  const status: SaveStatus = !connected ? 'offline' : pending > 0 ? 'saving' : 'saved';

  return {
    items,
    role,
    summary,
    setSummary,
    status,
    error,
    setError,
    loaded,
    assignmentClosed,
    helpAnswered,
    put,
    remove,
    undo,
    redo,
    canUndo: undoStack.current.length > 0,
    canRedo: redoStack.current.length > 0,
    raiseHand,
    lowerHand,
  };
}

/** Teacher's live view of a whole activity: every student's items, status and raised hands. */
export function useMonitor(assignmentId: number, onItem: (submissionId: number, item: WorkItem | { id: string; deleted: true }) => void, onSummary: (s: SubmissionSummary) => void) {
  const [help, setHelp] = useState<HelpRequest[]>([]);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const cb = useRef({ onItem, onSummary });
  cb.current = { onItem, onSummary };

  useEffect(() => {
    const socket = makeSocket();
    socketRef.current = socket;
    socket.on('connect', () => {
      setConnected(true);
      socket.emit('work:monitor', { assignmentId }, (res: Ack) => res.ok && setHelp(res.help as HelpRequest[]));
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('work:put', (p: { submissionId: number; item: WorkItem }) => cb.current.onItem(p.submissionId, p.item));
    socket.on('work:del', (p: { submissionId: number; id: string }) => cb.current.onItem(p.submissionId, { id: p.id, deleted: true }));
    socket.on('work:summary', (s: SubmissionSummary) => cb.current.onSummary(s));
    socket.on('help:list', (h: HelpRequest[]) => setHelp(h));
    return () => {
      socket.disconnect();
    };
  }, [assignmentId]);

  const resolveHelp = useCallback((id: number) => {
    setHelp((h) => h.filter((x) => x.id !== id));
    socketRef.current?.emit('help:resolve', { id }, () => {});
  }, []);

  return { help, connected, resolveHelp };
}
