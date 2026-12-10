import { useEffect, useRef, useState } from 'react';
import { Button, ErrorAlert, Modal } from '../components/ui';
import { compile } from './expr';
import { GraphView } from './GraphView';
import { MathInput, MathView } from './math';
import type { GraphData } from './model';

export { prepareImage, uploadWorkFile, type UploadTarget } from './files';
import { uploadWorkFile, type UploadTarget } from './files';

/* ───────────── Maths ───────────── */

export function MathModal({ initial, onSave, onClose }: { initial?: string; onSave(latex: string): void; onClose(): void }) {
  const [latex, setLatex] = useState(initial ?? '');
  return (
    <Modal
      title={initial ? 'Edit formula' : 'Add a formula'}
      description="Type with your keyboard or the on-screen maths keys. Use / for a fraction and ^ for a power."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!latex.trim()} onClick={() => onSave(latex)}>
            {initial ? 'Save' : 'Add to page'}
          </Button>
        </>
      }
    >
      <MathInput value={latex} onChange={setLatex} autoFocus />
      <div className="math-hints">
        {[
          ['Fraction', '\\frac{a}{b}'],
          ['Power', 'x^{2}'],
          ['Square root', '\\sqrt{x}'],
          ['Times', '\\times'],
          ['Divide', '\\div'],
          ['Pi', '\\pi'],
          ['Degrees', '^{\\circ}'],
          ['Not equal', '\\ne'],
          ['Less or equal', '\\le'],
        ].map(([label, tex]) => (
          <button key={label} type="button" className="chip-btn" title={label} onClick={() => setLatex((v) => v + tex)}>
            <MathView latex={tex} />
          </button>
        ))}
      </div>
    </Modal>
  );
}

/* ───────────── Graphs ───────────── */

const FN_COLORS = ['#2563eb', '#e11d48', '#16a34a', '#9333ea', '#f59e0b', '#0f172a'];

export function defaultGraph(x: number, y: number): GraphData {
  return { x: Math.min(x, 0.45), y: Math.min(y, 0.55), w: 0.5, h: 0.4, xmin: -10, xmax: 10, ymin: -10, ymax: 10, fns: [], points: [] };
}

export function GraphModal({ initial, onSave, onClose }: { initial: GraphData; onSave(g: GraphData): void; onClose(): void }) {
  const [g, setG] = useState<GraphData>(initial);
  const [pointsText, setPointsText] = useState(initial.points.map(([a, b]) => `(${a}, ${b})`).join(' '));
  const [range, setRange] = useState({ xmin: String(initial.xmin), xmax: String(initial.xmax), ymin: String(initial.ymin), ymax: String(initial.ymax) });
  const errors = g.fns.map((f) => (f.expr.trim() ? compile(f.expr) : null));
  const rangeOk = g.xmax > g.xmin && g.ymax > g.ymin;
  const setRangeField = (k: keyof typeof range, v: string) => {
    setRange((r) => ({ ...r, [k]: v }));
    const n = Number(v);
    if (v.trim() !== '' && Number.isFinite(n) && Math.abs(n) <= 1000) setG((x) => ({ ...x, [k]: n }));
  };
  const parsePoints = (t: string) => {
    setPointsText(t);
    const pts: [number, number][] = [];
    for (const m of t.matchAll(/\(?\s*(-?\d*\.?\d+)\s*[,;]\s*(-?\d*\.?\d+)\s*\)?/g)) pts.push([Number(m[1]), Number(m[2])]);
    setG((x) => ({ ...x, points: pts.slice(0, 60) }));
  };
  const valid = rangeOk && errors.every((e) => !e || e.ok);
  return (
    <Modal
      wide
      title="Graph"
      description="Plot lines and curves on a coordinate plane. Type expressions using x, such as 2x + 1, x^2 − 3 or sin x."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={() => onSave({ ...g, fns: g.fns.filter((f) => f.expr.trim()) })}>
            Save graph
          </Button>
        </>
      }
    >
      <div className="graph-editor">
        <div className="graph-form">
          <div className="field">
            <label>Lines and curves</label>
            {g.fns.map((f, i) => (
              <div key={i} className="graph-fn">
                <span className="swatch" style={{ background: f.color }} aria-hidden="true" />
                <span className="graph-y">y =</span>
                <input
                  className="input"
                  aria-label={`Expression ${i + 1}`}
                  value={f.expr}
                  maxLength={120}
                  onChange={(e) => setG({ ...g, fns: g.fns.map((x, j) => (j === i ? { ...x, expr: e.target.value } : x)) })}
                />
                <Button size="sm" variant="ghost" icon="x" aria-label="Remove" onClick={() => setG({ ...g, fns: g.fns.filter((_, j) => j !== i) })} />
                {errors[i] && !errors[i]!.ok && <div className="field-error">{(errors[i] as { error: string }).error}</div>}
              </div>
            ))}
            {g.fns.length < 6 && (
              <Button size="sm" icon="plus" onClick={() => setG({ ...g, fns: [...g.fns, { expr: '', color: FN_COLORS[g.fns.length % FN_COLORS.length] }] })}>
                Add line or curve
              </Button>
            )}
          </div>
          <div className="field">
            <label htmlFor="g-points">Points</label>
            <input id="g-points" className="input" placeholder="(1, 2) (3, -1)" value={pointsText} onChange={(e) => parsePoints(e.target.value)} />
            <div className="hint">{g.points.length ? `${g.points.length} point${g.points.length === 1 ? '' : 's'}` : 'Optional: type coordinates to plot.'}</div>
          </div>
          <div className="graph-range">
            {(['xmin', 'xmax', 'ymin', 'ymax'] as const).map((k) => (
              <label key={k}>
                {k.replace('min', ' from').replace('max', ' to')}
                <input className="input" inputMode="decimal" value={range[k]} onChange={(e) => setRangeField(k, e.target.value)} />
              </label>
            ))}
          </div>
          {!rangeOk && <div className="field-error">Each “to” value must be bigger than its “from” value.</div>}
        </div>
        <svg className="graph-preview" viewBox="0 0 320 320" role="img" aria-label="Graph preview">
          <GraphView g={g} x={2} y={2} w={316} h={316} />
        </svg>
      </div>
    </Modal>
  );
}

/* ───────────── Teacher comment ───────────── */

export function CommentModal({ initial, onSave, onDelete, onClose }: { initial?: string; onSave(text: string): void; onDelete?(): void; onClose(): void }) {
  const [text, setText] = useState(initial ?? '');
  return (
    <Modal
      title={initial ? 'Edit comment' : 'Add a comment'}
      description="The student sees this note on their page."
      onClose={onClose}
      footer={
        <>
          {onDelete && (
            <Button variant="danger" onClick={onDelete} style={{ marginRight: 'auto' }}>
              Delete
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!text.trim()} onClick={() => onSave(text.trim())}>
            Save comment
          </Button>
        </>
      }
    >
      <textarea className="input" rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} aria-label="Comment" />
    </Modal>
  );
}

/* ───────────── Voice recording ───────────── */

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'])
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  return '';
}

const MAX_SECONDS = 300;

export function RecorderModal({ target, onDone, onClose }: { target: UploadTarget; onDone(file: string, duration: number): void; onClose(): void }) {
  const [state, setState] = useState<'idle' | 'recording' | 'recorded' | 'saving'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const started = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const mime = pickMime();
  const canRecord = mime !== null && !!navigator.mediaDevices?.getUserMedia;

  const stopTracks = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    clearInterval(timer.current);
  };
  useEffect(() => () => {
    stopTracks();
    if (url) URL.revokeObjectURL(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    setError(null);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError('The microphone is blocked. Allow microphone access in your browser, or choose a recording from your device instead.');
      return;
    }
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream.current, mime ? { mimeType: mime } : undefined);
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      stopTracks();
      const b = new Blob(chunks, { type: r.mimeType || mime || 'audio/webm' });
      setBlob(b);
      setUrl(URL.createObjectURL(b));
      setSeconds((Date.now() - started.current) / 1000);
      setState('recorded');
    };
    rec.current = r;
    r.start(1000);
    started.current = Date.now();
    setSeconds(0);
    setState('recording');
    timer.current = setInterval(() => {
      const s = (Date.now() - started.current) / 1000;
      setSeconds(s);
      if (s >= MAX_SECONDS) r.stop();
    }, 250);
  };

  const save = async (b: Blob, duration: number, name: string) => {
    setState('saving');
    setError(null);
    try {
      const up = await uploadWorkFile(b, name, target);
      onDone(up.file, Math.min(600, Math.round(duration * 10) / 10));
    } catch (e) {
      setError((e as Error).message);
      setState(blob ? 'recorded' : 'idle');
    }
  };

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 15e6) return setError('That recording is too large (15 MB at most).');
    const duration = await new Promise<number>((resolve) => {
      const a = new Audio();
      a.preload = 'metadata';
      a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : 0);
      a.onerror = () => resolve(0);
      a.src = URL.createObjectURL(f);
    });
    void save(f, duration, f.name);
  };

  const ext = (blob?.type ?? '').includes('mp4') ? 'm4a' : (blob?.type ?? '').includes('ogg') ? 'ogg' : 'webm';
  return (
    <Modal
      title="Record your voice"
      description="Explain your thinking out loud. Recordings can be up to 5 minutes."
      onClose={() => {
        if (state === 'recording') rec.current?.stop();
        onClose();
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={state !== 'recorded' || !blob} loading={state === 'saving'} onClick={() => blob && save(blob, seconds, `recording.${ext}`)}>
            Add to page
          </Button>
        </>
      }
    >
      <ErrorAlert error={error} />
      <div className="recorder">
        {canRecord ? (
          state === 'recording' ? (
            <Button variant="danger" size="lg" icon="minimize" onClick={() => rec.current?.stop()}>
              Stop · {Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, '0')}
            </Button>
          ) : (
            <Button variant="primary" size="lg" icon="volume" onClick={start} disabled={state === 'saving'}>
              {state === 'recorded' ? 'Record again' : 'Start recording'}
            </Button>
          )
        ) : (
          <p className="muted">This browser cannot record here. Record with your device’s voice recorder, then choose the file below.</p>
        )}
        {url && state !== 'recording' && <audio controls src={url} className="recorder-preview" />}
        <div className="recorder-alt">
          <Button size="sm" variant="ghost" icon="upload" onClick={() => fileInput.current?.click()} disabled={state === 'recording' || state === 'saving'}>
            Choose a recording from this device
          </Button>
          <input ref={fileInput} type="file" accept="audio/*" capture="user" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
        </div>
      </div>
    </Modal>
  );
}
