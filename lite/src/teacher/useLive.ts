/** The teacher's live class: opens a room, keeps students' screens on the current sheet, and passes answers on. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { shrinkForStudents } from '../board/importer';
import { Host, type Joined, type ToStudent, type ToTeacher } from '../live/peer';
import type { ClassRec, Item, Sheet } from '../store';

export interface LiveStudent {
  peerId: string;
  key: string;
  name: string;
  studentId: number | null;
  hand: boolean;
}

export function useLive({ sheet, index, count, title, cls }: { sheet: Sheet | null; index: number; count: number; title: string; cls: ClassRec | null }) {
  const host = useRef<Host | null>(null);
  const [code, setCode] = useState('');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [students, setStudents] = useState<LiveStudent[]>([]);
  const answerHandler = useRef<(s: Joined, qid: string, value: string) => void>(() => {});
  const smallImages = useRef(new Map<string, string>());
  const state = useRef({ sheet, index, count, title, cls });
  state.current = { sheet, index, count, title, cls };
  const extraGreeting = useRef<(s: Joined) => void>(() => {});

  const sheetMsg = useCallback(async (): Promise<ToStudent | null> => {
    const { sheet: sh, index: i, count: n } = state.current;
    if (!sh) return null;
    let image: string | null = null;
    if (sh.image) {
      image = smallImages.current.get(sh.id) ?? null;
      if (!image) {
        image = await shrinkForStudents(sh.image);
        smallImages.current.set(sh.id, image);
      }
    }
    return { t: 'sheet', id: sh.id, paper: sh.paper, image, items: sh.items, index: i, count: n };
  }, []);

  const refresh = () => {
    const h = host.current;
    setStudents(h ? [...h.students.values()].map(({ peerId, key, name, studentId, hand }) => ({ peerId, key, name, studentId, hand })) : []);
  };

  const start = async () => {
    setStarting(true);
    setError(null);
    const h = new Host();
    h.onChange = refresh;
    h.onError = (e) => setError(e);
    h.greet = async (s) => {
      const { cls: c, title: t } = state.current;
      h.send(s, { t: 'welcome', className: c?.name ?? null, roster: c?.students ?? [], title: t });
      const m = await sheetMsg();
      if (m) h.send(s, m);
      extraGreeting.current(s);
    };
    h.onMessage = (s, msg: ToTeacher) => {
      if (msg.t === 'hand') {
        s.hand = !!msg.up;
        h.send(s, { t: 'ack', what: 'hand' });
        refresh();
      } else if (msg.t === 'answer') answerHandler.current(s, String(msg.qid), String(msg.value).slice(0, 300));
    };
    try {
      const c = await h.start();
      host.current = h;
      setCode(c);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const stop = () => {
    host.current?.stop();
    host.current = null;
    setCode('');
    setStudents([]);
  };
  useEffect(() => () => host.current?.stop(), []);

  // Send the sheet whenever the teacher changes to another one (or a new room opens).
  const sheetId = sheet?.id;
  useEffect(() => {
    if (!code) return;
    void sheetMsg().then((m) => m && host.current?.broadcast(m));
  }, [code, sheetId, sheet?.paper, index, count, sheetMsg]);

  // Send the whole roster again when the class changes.
  useEffect(() => {
    const h = host.current;
    if (!h) return;
    for (const s of h.students.values()) h.send(s, { t: 'welcome', className: cls?.name ?? null, roster: cls?.students ?? [], title });
  }, [cls, title]);

  return {
    code,
    starting,
    error,
    students,
    start,
    stop,
    broadcast: (m: ToStudent) => host.current?.broadcast(m),
    sendTo: (key: string, m: ToStudent) => {
      const h = host.current;
      if (!h) return;
      for (const s of h.students.values()) if (s.key === key) h.send(s, m);
    },
    item: (it: Item) => host.current?.broadcast({ t: 'item', item: it }),
    remove: (ids: string[]) => host.current?.broadcast({ t: 'remove', ids }),
    laser: (p: { x: number; y: number } | null) => host.current?.broadcast(p ? { t: 'laser', x: p.x, y: p.y } : { t: 'laser', x: null, y: null }),
    resendSheet: () => void sheetMsg().then((m) => m && host.current?.broadcast(m)),
    lowerHand: (peerId: string) => {
      const s = host.current?.students.get(peerId);
      if (s) {
        s.hand = false;
        refresh();
      }
    },
    kick: (peerId: string) => host.current?.kick(peerId),
    onAnswer: (fn: (s: Joined, qid: string, value: string) => void) => (answerHandler.current = fn),
    onGreet: (fn: (s: Joined) => void) => (extraGreeting.current = fn),
  };
}
export type Live = ReturnType<typeof useLive>;
