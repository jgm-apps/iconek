/**
 * Classroom tools: timer, noise meter, brain break, random picker and points.
 * Each opens full screen over whatever the teacher is showing (the presenter or the Tools page),
 * so the class sees it on the board. The timer keeps running when its screen is closed.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { api } from '../api';
import { Icon, type IconName } from '../components/Icon';
import { Button, ConfirmModal, useToast } from '../components/ui';
import { chime, fanfare, tick, unlockAudio } from '../games/sounds';

export type ToolId = 'timer' | 'noise' | 'break' | 'picker' | 'points';
export interface ToolStudent {
  id: number;
  name: string;
  online?: boolean;
}

export const TOOLS: { id: ToolId; label: string; icon: IconName; desc: string; needsClass?: boolean }[] = [
  { id: 'timer', label: 'Timer', icon: 'timer', desc: 'Count down or up, full screen, with a chime at the end.' },
  { id: 'noise', label: 'Noise meter', icon: 'mic', desc: 'Shows how loud the room is. Nothing is recorded.' },
  { id: 'break', label: 'Brain break', icon: 'leaf', desc: 'A guided minute of breathing, stretching or moving.' },
  { id: 'picker', label: 'Random picker', icon: 'dice', desc: 'Picks a student fairly, without repeats.', needsClass: true },
  { id: 'points', label: 'Points', icon: 'star', desc: 'Give points for effort and teamwork; see the class board.', needsClass: true },
];

const reduceMotion = () =>
  document.documentElement.dataset.motion === 'reduce' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ───────────── Timer (kept outside React so it survives closing its screen) ───────────── */

interface TimerState {
  mode: 'down' | 'up';
  total: number; // seconds (count down)
  running: boolean;
  /** When running: the time it will reach 0 (down) or started (up), in ms. When paused: seconds left / elapsed. */
  at: number;
  paused: number;
  done: boolean;
}
let timer: TimerState = { mode: 'down', total: 300, running: false, at: 0, paused: 300, done: false };
const listeners = new Set<() => void>();
const setTimer = (t: Partial<TimerState>) => {
  timer = { ...timer, ...t };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
function timerSeconds(t: TimerState, now = Date.now()) {
  if (!t.running) return t.paused;
  return t.mode === 'down' ? Math.max(0, (t.at - now) / 1000) : (now - t.at) / 1000;
}
const fmt = (sec: number) => {
  const s = Math.ceil(sec);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
};
// One clock for the whole page: finishes the countdown even when no timer screen is open.
setInterval(() => {
  if (timer.running && timer.mode === 'down') {
    const left = timerSeconds(timer);
    if (left <= 0) {
      setTimer({ running: false, paused: 0, done: true });
      chime(true);
      setTimeout(() => chime(true), 450);
    } else if (left <= 5.05 && Math.abs(left - Math.round(left)) < 0.13) tick(true);
  }
}, 250);

export function useTimer() {
  const t = useSyncExternalStore(subscribe, () => timer);
  const [, force] = useState(0);
  useEffect(() => {
    if (!t.running) return;
    const id = setInterval(() => force((n) => n + 1), 200);
    return () => clearInterval(id);
  }, [t.running]);
  return { t, seconds: timerSeconds(t) };
}

function TimerTool() {
  const { t, seconds } = useTimer();
  const [custom, setCustom] = useState('');
  const start = () => {
    unlockAudio();
    if (t.mode === 'down') {
      const left = t.done || t.paused <= 0 ? t.total : t.paused;
      setTimer({ running: true, at: Date.now() + left * 1000, done: false });
    } else setTimer({ running: true, at: Date.now() - t.paused * 1000, done: false });
  };
  const pause = () => setTimer({ running: false, paused: timerSeconds(t) });
  const set = (sec: number) => setTimer({ mode: 'down', total: sec, paused: sec, running: false, done: false });
  const add = (sec: number) =>
    t.running ? setTimer({ at: t.at + sec * 1000 }) : setTimer({ paused: Math.max(0, t.paused + sec), total: Math.max(t.total, t.paused + sec), done: false });
  const frac = t.mode === 'down' ? Math.min(1, seconds / Math.max(1, t.total)) : (seconds % 60) / 60;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        if (timer.running) setTimer({ running: false, paused: timerSeconds(timer) });
        else start();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <div className="ct-timer">
      <div className="segmented" role="radiogroup" aria-label="Timer type">
        {(['down', 'up'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={t.mode === m} className={t.mode === m ? 'on' : ''} onClick={() => setTimer({ mode: m, running: false, paused: m === 'down' ? t.total : 0, done: false })}>
            {m === 'down' ? 'Count down' : 'Stopwatch'}
          </button>
        ))}
      </div>
      <div className={`ct-ring ${t.done ? 'done' : ''} ${t.mode === 'down' && t.running && seconds <= 10 ? 'low' : ''}`} role="timer" aria-live="off">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="45" className="track" />
          <circle cx="50" cy="50" r="45" className="bar" strokeDasharray={`${frac * 282.7} 400`} />
        </svg>
        <span>{t.done ? "Time's up!" : fmt(t.mode === 'up' ? Math.floor(seconds) : seconds)}</span>
      </div>
      <div className="ct-row">
        {t.running ? (
          <Button size="lg" variant="primary" onClick={pause}>
            Pause
          </Button>
        ) : (
          <Button size="lg" variant="primary" icon="play" onClick={start}>
            {t.done || (t.mode === 'down' ? t.paused === t.total : t.paused === 0) ? 'Start' : 'Continue'}
          </Button>
        )}
        <Button size="lg" icon="refresh" onClick={() => setTimer({ running: false, paused: t.mode === 'down' ? t.total : 0, done: false })}>
          Reset
        </Button>
        {t.mode === 'down' && (
          <>
            <Button size="lg" onClick={() => add(30)}>
              +30 s
            </Button>
            <Button size="lg" onClick={() => add(60)}>
              +1 min
            </Button>
          </>
        )}
      </div>
      {t.mode === 'down' && !t.running && (
        <div className="ct-row">
          {[1, 2, 3, 5, 10, 15].map((m) => (
            <button key={m} type="button" className={`ct-chip ${t.total === m * 60 ? 'on' : ''}`} onClick={() => set(m * 60)}>
              {m} min
            </button>
          ))}
          <form
            className="ct-custom"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(custom);
              if (n > 0 && n <= 180) set(Math.round(n * 60));
              setCustom('');
            }}
          >
            <input className="input" inputMode="decimal" placeholder="Minutes" aria-label="Minutes" value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ''))} />
            <Button type="submit">Set</Button>
          </form>
        </div>
      )}
      <p className="ct-hint">Space starts and pauses. The timer keeps running if you close this screen.</p>
    </div>
  );
}

/* ───────────── Noise meter ───────────── */

function NoiseTool() {
  const [state, setState] = useState<'off' | 'on' | 'denied' | 'unsupported'>(() => (navigator.mediaDevices && window.isSecureContext ? 'off' : 'unsupported'));
  const [level, setLevel] = useState(0);
  const [limit, setLimit] = useState(() => Number(localStorage.getItem('conek-noise-limit') ?? 65));
  const [beep, setBeep] = useState(false);
  const [loudCount, setLoudCount] = useState(0);
  const [loud, setLoud] = useState(false);
  const stop = useRef<() => void>(() => {});
  const over = useRef(0);
  const limitRef = useRef(limit);
  limitRef.current = limit;
  const beepRef = useRef(beep);
  beepRef.current = beep;

  const begin = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      let smooth = 0;
      let raf = 0;
      let wasLoud = false;
      const loop = () => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const db = 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-8); // about -90 (silence) … 0 (very loud)
        const pct = Math.max(0, Math.min(100, ((db + 70) / 60) * 100));
        smooth = smooth * 0.85 + pct * 0.15;
        setLevel(smooth);
        // "Too loud" after about a second above the limit, so one cough does not count.
        over.current = smooth > limitRef.current ? over.current + 1 : Math.max(0, over.current - 2);
        const isLoud = over.current > 45;
        if (isLoud && !wasLoud) {
          setLoudCount((n) => n + 1);
          if (beepRef.current) chime(false);
        }
        if (isLoud !== wasLoud) setLoud(isLoud);
        wasLoud = isLoud;
        raf = requestAnimationFrame(loop);
      };
      loop();
      stop.current = () => {
        cancelAnimationFrame(raf);
        stream.getTracks().forEach((tr) => tr.stop());
        void ctx.close();
      };
      setState('on');
    } catch {
      setState('denied');
    }
  };
  useEffect(() => () => stop.current(), []);
  const zone = loud ? 'loud' : level > limit * 0.8 ? 'warn' : 'calm';
  if (state !== 'on')
    return (
      <div className="ct-center">
        <Icon name="mic" size={64} />
        {state === 'unsupported' ? (
          <p className="ct-msg">
            This browser cannot use the microphone here. Microphones work on <b>https://</b> addresses and on <b>http://localhost</b> (the computer running Conek).
          </p>
        ) : state === 'denied' ? (
          <p className="ct-msg">The microphone was blocked. Allow it in the browser's address bar, then try again.</p>
        ) : (
          <p className="ct-msg">The meter listens to the room's volume only. Nothing is recorded, saved or sent anywhere.</p>
        )}
        {state !== 'unsupported' && (
          <Button size="lg" variant="primary" icon="mic" onClick={begin}>
            Start listening
          </Button>
        )}
      </div>
    );
  return (
    <div className={`ct-noise ${zone}`}>
      <div className="ct-face" aria-live="polite">
        {zone === 'loud' ? 'Too loud!' : zone === 'warn' ? 'Getting louder…' : 'Nice and calm'}
      </div>
      <div className="ct-meter" role="meter" aria-label="Noise level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level)}>
        <div className="ct-meter-fill" style={{ width: `${level}%` }} />
        <div className="ct-meter-limit" style={{ left: `${limit}%` }} aria-hidden="true" />
      </div>
      <div className="ct-row">
        <label className="ct-slider">
          Limit
          <input
            type="range"
            min={20}
            max={95}
            value={limit}
            onChange={(e) => {
              setLimit(Number(e.target.value));
              localStorage.setItem('conek-noise-limit', e.target.value);
            }}
          />
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={beep} onChange={(e) => setBeep(e.target.checked)} /> Sound when too loud
        </label>
        <span className="ct-hint">Too loud {loudCount} time{loudCount === 1 ? '' : 's'}</span>
      </div>
    </div>
  );
}

/* ───────────── Brain break ───────────── */

const BREAKS: { id: string; title: string; icon: IconName; secs: number; steps: string[] }[] = [
  { id: 'breathe', title: 'Breathe', icon: 'leaf', secs: 8, steps: ['Breathe in slowly… and out', 'Breathe in… hold… and out', 'In through your nose… out through your mouth', 'One more slow breath', 'Notice how calm you feel', 'Last breath in… and out'] },
  {
    id: 'stretch',
    title: 'Stretch',
    icon: 'users',
    secs: 10,
    steps: ['Reach up high to the sky', 'Touch your toes', 'Roll your shoulders back', 'Twist gently to the left', 'Now twist to the right', 'Stretch your arms out wide', 'Shake out your hands', 'Big smile — and sit down'],
  },
  {
    id: 'move',
    title: 'Move',
    icon: 'activity',
    secs: 12,
    steps: ['March on the spot', 'Do 5 star jumps', 'Hop on one foot', 'Swim like a fish', 'Pretend to climb a ladder', 'Freeze like a statue!', 'Wave both arms', 'Sit down slowly'],
  },
  { id: 'senses', title: '5 senses', icon: 'eye', secs: 12, steps: ['Find 5 things you can see', 'Notice 4 things you can feel', 'Listen for 3 sounds', 'Notice 2 things you can smell', 'Think of 1 thing you are grateful for'] },
];

function BreakTool() {
  const [pick, setPick] = useState<(typeof BREAKS)[number] | null>(null);
  const [i, setI] = useState(0);
  const [left, setLeft] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!pick || paused) return;
    const id = setInterval(() => {
      setLeft((l) => {
        if (l > 1) return l - 1;
        setI((n) => {
          if (n + 1 >= pick.steps.length) {
            chime(true);
            return n + 1;
          }
          tick();
          return n + 1;
        });
        return pick.secs;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [pick, paused]);
  if (!pick)
    return (
      <div className="ct-cards">
        {BREAKS.map((b) => (
          <button
            key={b.id}
            type="button"
            className="ct-card"
            onClick={() => {
              unlockAudio();
              setPick(b);
              setI(0);
              setLeft(b.secs);
              setPaused(false);
            }}
          >
            <Icon name={b.icon} size={36} />
            <b>{b.title}</b>
            <span>about {Math.round((b.secs * b.steps.length) / 60) || 1} min</span>
          </button>
        ))}
      </div>
    );
  const finished = i >= pick.steps.length;
  return (
    <div className="ct-center">
      {pick.id === 'breathe' && !finished && <div className="ct-breath" aria-hidden="true" />}
      <p className="ct-step" aria-live="polite">
        {finished ? 'Well done! Ready to learn again.' : pick.steps[i]}
      </p>
      {!finished && (
        <div className="ct-progress" aria-hidden="true">
          <div style={{ width: `${((i + (pick.secs - left) / pick.secs) / pick.steps.length) * 100}%` }} />
        </div>
      )}
      <div className="ct-row">
        {!finished && (
          <>
            <Button size="lg" onClick={() => setPaused((p) => !p)}>
              {paused ? 'Continue' : 'Pause'}
            </Button>
            <Button size="lg" onClick={() => (setI((n) => n + 1), setLeft(pick.secs))}>
              Next
            </Button>
          </>
        )}
        <Button size="lg" variant={finished ? 'primary' : undefined} onClick={() => setPick(null)}>
          {finished ? 'Choose another' : 'Stop'}
        </Button>
      </div>
    </div>
  );
}

/* ───────────── Points (shared by the picker) ───────────── */

export interface PointRow {
  id: number;
  name: string;
  points: number;
}
export interface PointAward {
  id: number;
  name: string;
  points: number;
  reason: string;
}
/** Where points are kept: the Conek server, or (in Conek Lite) this browser. */
export interface PointsBackend {
  load(classId: number): Promise<{ students: PointRow[]; recent: PointAward[] }>;
  award(classId: number, studentIds: number[], points: number, reason: string): Promise<void>;
  undo(classId: number, awardId: number): Promise<void>;
  reset(classId: number): Promise<void>;
}
export const serverPoints: PointsBackend = {
  load: (classId) => api.get(`/api/classes/${classId}/points`),
  award: async (classId, studentIds, points, reason) => void (await api.post(`/api/classes/${classId}/points`, { studentIds, points, reason })),
  undo: async (classId, awardId) => void (await api.del(`/api/classes/${classId}/points/${awardId}`)),
  reset: async (classId) => void (await api.post(`/api/classes/${classId}/points/reset`, {})),
};
export const PointsBackendContext = createContext<PointsBackend>(serverPoints);

function usePoints(classId: number | null) {
  const backend = useContext(PointsBackendContext);
  const [rows, setRows] = useState<PointRow[] | null>(null);
  const [recent, setRecent] = useState<PointAward[]>([]);
  const toast = useToast();
  const load = useCallback(() => {
    if (!classId) return;
    backend
      .load(classId)
      .then((r) => {
        setRows(r.students);
        setRecent(r.recent);
      })
      .catch((e) => toast((e as Error).message, 'error'));
  }, [classId, toast, backend]);
  useEffect(load, [load]);
  const award = async (studentIds: number[], points: number, reason = '') => {
    if (!classId) return;
    try {
      await backend.award(classId, studentIds, points, reason);
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const undo = async () => {
    if (!classId || !recent[0]) return;
    await backend.undo(classId, recent[0].id).catch(() => {});
    load();
  };
  const reset = async () => {
    if (!classId) return;
    await backend.reset(classId);
    load();
  };
  return { rows, recent, award, undo, reset };
}

const REASONS = ['Great answer', 'Teamwork', 'Helping others', 'Hard work', 'Kindness', 'Focus'];

function PointsTool({ classId }: { classId: number }) {
  const { rows, recent, award, undo, reset } = usePoints(classId);
  const [reason, setReason] = useState('');
  const [sort, setSort] = useState<'name' | 'points'>('name');
  const [confirm, setConfirm] = useState(false);
  const [pop, setPop] = useState<number | null>(null);
  if (!rows) return <p className="ct-msg">Loading…</p>;
  if (!rows.length) return <p className="ct-msg">This class has no students yet.</p>;
  const sorted = [...rows].sort((a, b) => (sort === 'points' ? b.points - a.points || a.name.localeCompare(b.name) : a.name.localeCompare(b.name)));
  const top = [...rows].sort((a, b) => b.points - a.points).filter((r) => r.points > 0);
  const rank = (r: PointRow) => (r.points > 0 ? top.findIndex((x) => x.points === r.points) : -1);
  return (
    <div className="ct-points">
      <div className="ct-row ct-points-bar">
        <span className="ct-hint">Reason:</span>
        {REASONS.map((r) => (
          <button key={r} type="button" className={`ct-chip ${reason === r ? 'on' : ''}`} aria-pressed={reason === r} onClick={() => setReason(reason === r ? '' : r)}>
            {r}
          </button>
        ))}
        <span className="spacer" />
        <div className="segmented" role="radiogroup" aria-label="Order">
          {(['name', 'points'] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={sort === s} className={sort === s ? 'on' : ''} onClick={() => setSort(s)}>
              {s === 'name' ? 'A–Z' : 'Most points'}
            </button>
          ))}
        </div>
      </div>
      <ul className="ct-pgrid">
        {sorted.map((r) => {
          const k = rank(r);
          return (
            <li key={r.id} className={`ct-pcard ${pop === r.id ? 'pop' : ''} ${k >= 0 && k < 3 ? `top${k}` : ''}`}>
              <button
                type="button"
                className="ct-pmain"
                onClick={() => {
                  void award([r.id], 1, reason);
                  setPop(r.id);
                  setTimeout(() => setPop(null), 600);
                }}
              >
                <span className="ct-pname">{r.name}</span>
                <span className="ct-ppts">
                  {r.points}
                  <span className="sr-only"> point{r.points === 1 ? '' : 's'}. Give a point{reason ? ` for ${reason}` : ''}</span>
                </span>
              </button>
              <button type="button" className="ct-pminus" title="Take away a point" onClick={() => award([r.id], -1, reason)}>
                −1<span className="sr-only"> point from {r.name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="ct-row">
        <Button icon="star" variant="primary" onClick={() => award(rows.map((r) => r.id), 1, reason || 'Whole class')}>
          Everyone +1
        </Button>
        <Button icon="undo" disabled={!recent.length} onClick={undo}>
          Undo {recent[0] ? `(${recent[0].points > 0 ? '+' : ''}${recent[0].points} ${recent[0].name})` : ''}
        </Button>
        <Button variant="ghost" icon="refresh" onClick={() => setConfirm(true)}>
          Start again
        </Button>
      </div>
      {confirm && (
        <ConfirmModal
          title="Start the points again?"
          message="Every student in this class goes back to 0 points. This cannot be undone."
          confirmLabel="Start again"
          danger
          onConfirm={async () => {
            await reset();
            setConfirm(false);
          }}
          onClose={() => setConfirm(false)}
        />
      )}
    </div>
  );
}

/* ───────────── Random picker ───────────── */

function PickerTool({ classId, students }: { classId: number; students: ToolStudent[] }) {
  const { award } = usePoints(classId);
  const anyOnline = students.some((s) => s.online);
  const [onlineOnly, setOnlineOnly] = useState(anyOnline);
  const [noRepeat, setNoRepeat] = useState(true);
  const key = `conek-picked-${classId}`;
  const [picked, setPicked] = useState<number[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? '[]') as number[];
    } catch {
      return [];
    }
  });
  const [show, setShow] = useState<ToolStudent | null>(null);
  const [rolling, setRolling] = useState(false);
  const [given, setGiven] = useState(false);
  const pool = useMemo(() => {
    const base = students.filter((s) => !onlineOnly || s.online);
    const fresh = noRepeat ? base.filter((s) => !picked.includes(s.id)) : base;
    return { base, fresh };
  }, [students, onlineOnly, noRepeat, picked]);
  const savePicked = (ids: number[]) => {
    setPicked(ids);
    try {
      sessionStorage.setItem(key, JSON.stringify(ids));
    } catch {
      /* private mode */
    }
  };
  const go = () => {
    unlockAudio();
    let candidates = pool.fresh;
    let list = picked;
    if (!candidates.length) {
      // Everyone has had a turn: start a new round.
      candidates = pool.base;
      list = [];
    }
    if (!candidates.length) return;
    const winner = candidates[Math.floor(Math.random() * candidates.length)];
    setGiven(false);
    const finish = () => {
      setShow(winner);
      setRolling(false);
      fanfare();
      if (noRepeat) savePicked([...list, winner.id]);
    };
    if (reduceMotion() || candidates.length < 2) return finish();
    setRolling(true);
    let n = 0;
    const steps = 18;
    const spin = () => {
      setShow(candidates[Math.floor(Math.random() * candidates.length)]);
      n++;
      if (n < steps) setTimeout(spin, 40 + n * n * 1.4);
      else finish();
    };
    spin();
  };
  return (
    <div className="ct-center">
      <div className={`ct-pick ${rolling ? 'rolling' : show ? 'chosen' : ''}`} aria-live="polite">
        {show ? show.name : 'Who will it be?'}
      </div>
      <div className="ct-row">
        <Button size="lg" variant="primary" icon="dice" disabled={rolling || !pool.base.length} onClick={go}>
          {show ? 'Pick again' : 'Pick a student'}
        </Button>
        {show && !rolling && (
          <Button
            size="lg"
            icon="star"
            disabled={given}
            onClick={() => {
              void award([show.id], 1, 'Picked');
              setGiven(true);
            }}
          >
            {given ? 'Point given' : '+1 point'}
          </Button>
        )}
      </div>
      <div className="ct-row">
        {anyOnline && (
          <label className="checkbox">
            <input type="checkbox" checked={onlineOnly} onChange={(e) => setOnlineOnly(e.target.checked)} /> Only students in this lesson
          </label>
        )}
        <label className="checkbox">
          <input type="checkbox" checked={noRepeat} onChange={(e) => setNoRepeat(e.target.checked)} /> Everyone gets a turn before repeats
        </label>
        {noRepeat && (
          <span className="ct-hint">
            {pool.fresh.length} of {pool.base.length} still to pick ·{' '}
            <button type="button" className="link-btn" onClick={() => savePicked([])}>
              Start a new round
            </button>
          </span>
        )}
      </div>
      {!pool.base.length && <p className="ct-msg">No students to pick from{onlineOnly ? ' in this lesson' : ''}.</p>}
    </div>
  );
}

/* ───────────── The full-screen frame and the menu ───────────── */

export function ToolScreen({
  tool,
  classId,
  className,
  students,
  onClose,
  onSwitch,
}: {
  tool: ToolId;
  classId: number | null;
  className?: string;
  students: ToolStudent[];
  onClose(): void;
  onSwitch(t: ToolId): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('.ct-tabs button.on')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.modal') && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, [onClose]);
  const meta = TOOLS.find((t) => t.id === tool)!;
  return (
    <div className="ct" role="dialog" aria-modal="true" aria-label={meta.label} ref={ref}>
      <header className="ct-head">
        <img src={`${import.meta.env.BASE_URL}conek-lockup-dark.png`} height={28} alt="conek" />
        {className && <span className="ct-class">{className}</span>}
        <nav className="ct-tabs" aria-label="Classroom tools">
          {TOOLS.filter((t) => !t.needsClass || classId).map((t) => (
            <button key={t.id} type="button" className={t.id === tool ? 'on' : ''} aria-current={t.id === tool ? 'page' : undefined} onClick={() => onSwitch(t.id)}>
              <Icon name={t.icon} size={18} /> <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <button type="button" className="ct-close" onClick={onClose} aria-label="Close tools">
          <Icon name="x" size={22} />
        </button>
      </header>
      <main className="ct-body">
        {tool === 'timer' && <TimerTool />}
        {tool === 'noise' && <NoiseTool />}
        {tool === 'break' && <BreakTool />}
        {tool === 'picker' && classId && <PickerTool classId={classId} students={students} />}
        {tool === 'points' && classId && <PointsTool classId={classId} />}
      </main>
    </div>
  );
}

/** "Tools" button with a menu, for the presenter's toolbar. Shows the timer while it runs. */
export function ToolsMenu({ onPick, hasClass }: { onPick(t: ToolId): void; hasClass: boolean }) {
  const [open, setOpen] = useState(false);
  const { t, seconds } = useTimer();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const live = t.running || t.done;
  return (
    <div className="ct-menu" ref={ref}>
      <Button size="sm" icon="tools" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={live ? 'on' : ''} title="Classroom tools">
        {live ? <span className="ct-chiptime">{t.done ? "Time's up" : fmt(t.mode === 'up' ? Math.floor(seconds) : seconds)}</span> : 'Tools'}
      </Button>
      {open && (
        <div className="ct-pop" role="menu">
          {TOOLS.filter((x) => !x.needsClass || hasClass).map((x) => (
            <button
              key={x.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPick(x.id);
              }}
            >
              <Icon name={x.icon} size={18} />
              <span>
                <b>{x.label}</b>
                <small>{x.desc}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
