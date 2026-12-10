import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/ui';
import { prepareImage, uploadWorkFile } from '../work/files';
import { patternStyle } from '../work/patterns';
import type { Background } from '../work/model';

/* Maths editing pulls in a large library, so it loads only when a maths question is shown. */
const LazyMathInput = lazy(() => import('../work/math').then((m) => ({ default: m.MathInput })));
const LazyMathView = lazy(() => import('../work/math').then((m) => ({ default: m.MathView })));

export function MathField(props: { value: string; onChange(v: string): void; label?: string; autoFocus?: boolean }) {
  return (
    <Suspense fallback={<input className="input" disabled placeholder="Loading the formula editor…" />}>
      <LazyMathInput {...props} />
    </Suspense>
  );
}

export function MathText({ latex }: { latex: string }) {
  return (
    <Suspense fallback={<code>{latex}</code>}>
      <LazyMathView latex={latex} />
    </Suspense>
  );
}

/* ───────────── Drawing ───────────── */

export interface DrawStroke {
  color: string;
  width: number;
  points: [number, number][];
}

const ASPECT = 4 / 3;
const COLORS = ['#111827', '#e11d48', '#2563eb', '#16a34a'];

function path(points: [number, number][], W: number, H: number) {
  if (points.length === 1) return `M${points[0][0] * W} ${points[0][1] * H}l0.1 0.1`;
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * W).toFixed(1)} ${(y * H).toFixed(1)}`).join('');
}

/** A drawing shown at any size (results, feedback). Stroke widths are relative to a 1000-unit-wide pad. */
export function DrawingView({ strokes, background = 'plain', width }: { strokes: DrawStroke[]; background?: Background; width?: number }) {
  const H = 1000 / ASPECT;
  return (
    <div className="drawing-view" style={{ width, ...patternStyle(background, (width ?? 300) / 1000) }}>
      <svg viewBox={`0 0 1000 ${H}`} role="img" aria-label="Drawing">
        {strokes.map((s, i) => (
          <path key={i} d={path(s.points, 1000, H)} stroke={s.color} strokeWidth={s.width} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>
    </div>
  );
}

/** A drawing pad for a drawing question. */
export function DrawingPad({ strokes, onChange, background = 'plain', disabled }: { strokes: DrawStroke[]; onChange(s: DrawStroke[]): void; background?: Background; disabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const live = useRef<SVGPathElement>(null);
  const cur = useRef<DrawStroke | null>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [erase, setErase] = useState(false);
  const [w, setW] = useState(400);
  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const H = 1000 / ASPECT;
  const pt = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    const c = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
    return [c((e.clientX - r.left) / r.width), c((e.clientY - r.top) / r.height)];
  };
  const eraseAt = (p: [number, number]) => {
    const hit = strokes.findIndex((s) => s.points.some(([x, y]) => Math.hypot((x - p[0]) * w, (y - p[1]) * (w / ASPECT)) < 12));
    if (hit >= 0) onChange(strokes.filter((_, i) => i !== hit));
  };
  return (
    <div className="drawing-pad">
      <div className="row wrap" style={{ gap: 6, marginBottom: 6 }}>
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={`ws-color ${!erase && color === c ? 'on' : ''}`}
            style={{ background: c }}
            aria-label={`Pen colour ${c}`}
            aria-pressed={!erase && color === c}
            disabled={disabled}
            onClick={() => {
              setColor(c);
              setErase(false);
            }}
          />
        ))}
        <button type="button" className={`ws-tool ${erase ? 'on' : ''}`} aria-label="Eraser" aria-pressed={erase} disabled={disabled} onClick={() => setErase((x) => !x)}>
          <Icon name="eraser" size={18} />
        </button>
        <span className="spacer" />
        <Button size="sm" variant="ghost" icon="undo" disabled={disabled || !strokes.length} onClick={() => onChange(strokes.slice(0, -1))}>
          Undo
        </Button>
        <Button size="sm" variant="ghost" icon="trash" disabled={disabled || !strokes.length} onClick={() => onChange([])}>
          Clear
        </Button>
      </div>
      <div
        ref={ref}
        className={`drawing-view drawing-input ${disabled ? 'disabled' : ''}`}
        style={patternStyle(background, w / 1000)}
        aria-label="Drawing area"
        role="img"
        onPointerDown={(e) => {
          if (disabled || e.button > 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = pt(e);
          if (erase) return eraseAt(p);
          cur.current = { color, width: 5, points: [p] };
          live.current?.setAttribute('d', path([p], 1000, H));
        }}
        onPointerMove={(e) => {
          if (disabled) return;
          if (erase) {
            if (e.buttons) eraseAt(pt(e));
            return;
          }
          const c = cur.current;
          if (!c) return;
          const p = pt(e);
          const last = c.points[c.points.length - 1];
          if (Math.hypot((p[0] - last[0]) * w, (p[1] - last[1]) * w) < 1.5 || c.points.length >= 1999) return;
          c.points.push(p);
          live.current?.setAttribute('d', path(c.points, 1000, H));
        }}
        onPointerUp={() => {
          if (cur.current) onChange([...strokes, cur.current]);
          cur.current = null;
          live.current?.setAttribute('d', '');
        }}
      >
        <svg viewBox={`0 0 1000 ${H}`}>
          {strokes.map((s, i) => (
            <path key={i} d={path(s.points, 1000, H)} stroke={s.color} strokeWidth={s.width} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ))}
          <path ref={live} stroke={color} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}

/* ───────────── Photo ───────────── */

export function PhotoAnswer({ file, onChange, sessionId, disabled }: { file: string | undefined; onChange(file: string): void; sessionId?: number; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setError(null);
    try {
      const img = await prepareImage(f);
      const up = await uploadWorkFile(img.blob, img.name, { sessionId });
      onChange(up.file);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div className="photo-answer">
      {file ? <img src={`/api/work/files/${file}`} alt="Your photo" /> : <div className="photo-empty">Take a photo of your work, or choose a picture.</div>}
      {error && <p className="small text-red">{error}</p>}
      <div className="row wrap" style={{ gap: 8 }}>
        <Button icon="image" loading={busy} disabled={disabled} onClick={() => input.current?.click()}>
          {file ? 'Use a different photo' : 'Take or choose a photo'}
        </Button>
      </div>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
    </div>
  );
}
