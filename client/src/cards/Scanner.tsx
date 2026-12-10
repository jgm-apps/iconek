import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { StableReader, type Detection, type Letter } from './recognize';
import { detectCards, loadDecoder } from './zxing';

export interface RosterCard {
  code: string;
  number: number;
  studentName: string | null;
}

type Status = 'new' | 'changed' | 'same' | 'unknown' | 'unassigned' | 'invalid';
interface ScanResult {
  code: string;
  letter: Letter;
  status: Status;
  number?: number;
  student?: string | null;
}
type Emit = (event: string, payload: unknown) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>;

const MAX_LIVE_WIDTH = 1920;
const MAX_PHOTO_WIDTH = 3600;

/**
 * Reads QR response cards with the phone's camera. Live mode scans continuously while the
 * teacher pans across the room; photo mode reads one high-resolution picture (and works even
 * where the browser does not allow live camera access, e.g. a plain-HTTP school network).
 */
export function CardScanner({
  runId,
  choiceLabels,
  emit,
  expected,
  notAnswered,
}: {
  runId: number;
  /** Text for each letter, e.g. { A: 'Ice', B: 'Steam' } */
  choiceLabels: Partial<Record<Letter, string>>;
  emit: Emit;
  expected: number;
  notAnswered: { id: number; name: string }[];
}) {
  const liveSupported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
  const [mode, setMode] = useState<'live' | 'photo'>(liveSupported ? 'live' : 'photo');
  const [roster, setRoster] = useState<Map<string, RosterCard>>(new Map());
  const [results, setResults] = useState<Map<string, ScanResult>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [answered, setAnswered] = useState<number | null>(null);
  const [missing, setMissing] = useState(notAnswered);
  const reader = useRef(new StableReader(2));
  const sendQueue = useRef<{ code: string; letter: Letter }[]>([]);
  const sending = useRef(false);

  useEffect(() => {
    loadDecoder().catch(() => setError('The card reader could not start. Refresh the page and try again.'));
    emit('cards:roster', {}).then((r) => {
      if (r.ok) setRoster(new Map((r.cards as RosterCard[]).map((c) => [c.code, c])));
    });
  }, [emit]);
  useEffect(() => setMissing(notAnswered), [notAnswered]);
  useEffect(() => {
    reader.current.reset();
    setResults(new Map());
  }, [runId]);

  const flush = useCallback(async () => {
    if (sending.current || !sendQueue.current.length) return;
    sending.current = true;
    const batch = sendQueue.current.splice(0, sendQueue.current.length);
    const r = await emit('cards:scan', { runId, scans: batch });
    sending.current = false;
    if (!r.ok) {
      setError(r.error ?? 'The answers could not be saved.');
      return;
    }
    setError(null);
    const list = r.results as ScanResult[];
    if (list.some((x) => x.status === 'new' || x.status === 'changed')) navigator.vibrate?.(25);
    setResults((prev) => {
      const next = new Map(prev);
      for (const x of list) next.set(x.code, x);
      return next;
    });
    setAnswered(r.answered as number);
    setMissing(r.notAnswered as { id: number; name: string }[]);
    if (sendQueue.current.length) flush();
  }, [emit, runId]);

  const submit = useCallback(
    (changed: { code: string; letter: Letter }[]) => {
      if (!changed.length) return;
      sendQueue.current.push(...changed);
      flush();
    },
    [flush],
  );

  const label = (d: { code: string; letter: Letter }) => {
    const r = results.get(d.code);
    const c = roster.get(d.code);
    const who = r?.student ?? c?.studentName ?? (c ? `Card ${c.number}` : 'Not a card from this class');
    return `${c ? `${c.number} · ` : ''}${who.split(' ').slice(-1)[0]} · ${d.letter}`;
  };

  const counted = [...results.values()].filter((r) => ['new', 'changed', 'same'].includes(r.status));
  const tally = (['A', 'B', 'C', 'D'] as Letter[]).map((l) => ({ l, n: counted.filter((r) => r.letter === l).length }));

  return (
    <div className="scanner stack" style={{ gap: 10 }}>
      <div className="remote-seg" role="radiogroup" aria-label="Scan mode">
        <button role="radio" aria-checked={mode === 'live'} className={mode === 'live' ? 'on' : ''} onClick={() => setMode('live')} disabled={!liveSupported}>
          <Icon name="eye" size={16} /> Live scan
        </button>
        <button role="radio" aria-checked={mode === 'photo'} className={mode === 'photo' ? 'on' : ''} onClick={() => setMode('photo')}>
          <Icon name="image" size={16} /> Take a photo
        </button>
      </div>
      {!liveSupported && (
        <p className="tiny" style={{ color: '#fcd34d' }}>
          Live scanning needs a secure (https) connection. Use <b>Take a photo</b>: it works on any connection.
        </p>
      )}
      {mode === 'live' ? <LiveView reader={reader.current} onChange={submit} label={label} results={results} /> : <PhotoView reader={reader.current} onChange={submit} label={label} results={results} />}
      {error && (
        <div className="alert alert-error small" role="alert">
          {error}
        </div>
      )}
      <div className="scan-tally" aria-live="polite">
        <div className="scan-count">
          <b>{answered ?? counted.length}</b>
          <span>of {expected} answered</span>
        </div>
        <div className="scan-letters">
          {tally.map(({ l, n }) =>
            choiceLabels[l] !== undefined ? (
              <span key={l} title={choiceLabels[l]}>
                <b>{l}</b> {n}
              </span>
            ) : null,
          )}
        </div>
      </div>
      {missing.length > 0 && (
        <p className="small" style={{ color: '#fcd34d' }}>
          Not answered yet: {missing.map((m) => m.name).join(', ')}
        </p>
      )}
      {[...results.values()].some((r) => r.status === 'unknown' || r.status === 'unassigned' || r.status === 'invalid') && (
        <ul className="scan-problems small">
          {[...results.values()]
            .filter((r) => r.status === 'unknown' || r.status === 'unassigned' || r.status === 'invalid')
            .map((r) => (
              <li key={r.code}>
                {r.status === 'unknown'
                  ? 'A card that does not belong to this class (or was replaced) was ignored.'
                  : r.status === 'unassigned'
                    ? `Card ${r.number} is not given to a student yet.`
                    : `${r.student ?? `Card ${r.number}`} showed ${r.letter}, which is not one of the answers.`}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

const COLOR: Record<string, string> = { ok: '#10b981', pending: '#f59e0b', bad: '#ef4444' };
function colorFor(results: Map<string, ScanResult>, d: Detection, reader: StableReader) {
  const r = results.get(d.code);
  if (r && (r.status === 'unknown' || r.status === 'unassigned' || r.status === 'invalid')) return COLOR.bad;
  return reader.accepted.get(d.code) === d.letter && r ? COLOR.ok : COLOR.pending;
}

function drawOverlay(ctx: CanvasRenderingContext2D, dets: Detection[], scale: number, label: (d: Detection) => string, color: (d: Detection) => string) {
  ctx.lineWidth = Math.max(3, 4 * scale);
  ctx.font = `700 ${Math.max(14, Math.round(22 * scale))}px system-ui, sans-serif`;
  for (const d of dets) {
    const c = d.corners;
    const col = color(d);
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.moveTo(c.topLeft.x * scale, c.topLeft.y * scale);
    ctx.lineTo(c.topRight.x * scale, c.topRight.y * scale);
    ctx.lineTo(c.bottomRight.x * scale, c.bottomRight.y * scale);
    ctx.lineTo(c.bottomLeft.x * scale, c.bottomLeft.y * scale);
    ctx.closePath();
    ctx.stroke();
    const xs = [c.topLeft.x, c.topRight.x, c.bottomRight.x, c.bottomLeft.x].map((v) => v * scale);
    const ys = [c.topLeft.y, c.topRight.y, c.bottomRight.y, c.bottomLeft.y].map((v) => v * scale);
    const text = label(d);
    const tw = ctx.measureText(text).width + 12;
    const x = (Math.min(...xs) + Math.max(...xs)) / 2 - tw / 2;
    const y = Math.min(...ys) - 8;
    ctx.fillStyle = col;
    ctx.fillRect(x, y - 24 * Math.max(1, scale), tw, 24 * Math.max(1, scale));
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x + 6, y - 6 * Math.max(1, scale));
  }
}

interface ViewProps {
  reader: StableReader;
  onChange(c: { code: string; letter: Letter }[]): void;
  label(d: Detection): string;
  results: Map<string, ScanResult>;
}

function LiveView({ reader, onChange, label, results }: ViewProps) {
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<{ min: number; max: number; step: number; value: number } | null>(null);
  const [fps, setFps] = useState(0);
  const track = useRef<MediaStreamTrack | null>(null);
  const latest = useRef({ label, results });
  latest.current = { label, results };

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    const work = document.createElement('canvas');
    const wctx = work.getContext('2d', { willReadFrequently: true })!;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      } catch {
        setError('The camera could not be opened. Allow camera access for this site, or use “Take a photo”.');
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => {});
      track.current = stream.getVideoTracks()[0];
      const caps = (track.current.getCapabilities?.() ?? {}) as { zoom?: { min: number; max: number; step: number } };
      if (caps.zoom && caps.zoom.max > caps.zoom.min) setZoom({ ...caps.zoom, value: caps.zoom.min });
      let frames = 0;
      let since = performance.now();
      while (!stopped) {
        if (v.readyState >= 2 && v.videoWidth) {
          const scale = Math.min(1, MAX_LIVE_WIDTH / v.videoWidth);
          work.width = Math.round(v.videoWidth * scale);
          work.height = Math.round(v.videoHeight * scale);
          wctx.drawImage(v, 0, 0, work.width, work.height);
          const dets = await detectCards(wctx.getImageData(0, 0, work.width, work.height)).catch(() => [] as Detection[]);
          onChange(reader.push(dets));
          const o = overlay.current;
          if (o) {
            const shown = o.getBoundingClientRect();
            o.width = shown.width * devicePixelRatio;
            o.height = shown.height * devicePixelRatio;
            const ctx = o.getContext('2d')!;
            ctx.clearRect(0, 0, o.width, o.height);
            drawOverlay(ctx, dets, o.width / work.width, latest.current.label, (d) => colorFor(latest.current.results, d, reader));
          }
          frames++;
          if (performance.now() - since > 1000) {
            setFps(frames);
            frames = 0;
            since = performance.now();
          }
        }
        await new Promise((r) => setTimeout(r, 60));
      }
    })();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [reader, onChange]);

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="scan-view">
        <video ref={video} playsInline muted aria-label="Camera" />
        <canvas ref={overlay} aria-hidden="true" />
        {error && <div className="scan-error">{error}</div>}
        {!error && fps > 0 && <span className="scan-fps">{fps} scans/s</span>}
      </div>
      {zoom && (
        <label className="row small" style={{ color: '#dfc7fb' }}>
          Zoom
          <input
            type="range"
            className="remote-range"
            min={zoom.min}
            max={zoom.max}
            step={zoom.step || 0.1}
            value={zoom.value}
            onChange={(e) => {
              const value = Number(e.target.value);
              setZoom({ ...zoom, value });
              track.current?.applyConstraints({ advanced: [{ zoom: value } as MediaTrackConstraintSet] }).catch(() => {});
            }}
          />
        </label>
      )}
      <p className="tiny" style={{ color: '#b48ae3' }}>
        Move the phone slowly across the room. Green = saved, orange = reading, red = problem. Cards far away? Zoom in or walk closer.
      </p>
    </div>
  );
}

function PhotoView({ reader, onChange, label, results }: ViewProps) {
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<number | null>(null);
  const [img, setImg] = useState<{ bmp: ImageBitmap; dets: Detection[]; w: number; h: number } | null>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !img) return;
    c.width = img.w;
    c.height = img.h;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img.bmp, 0, 0, img.w, img.h);
    drawOverlay(ctx, img.dets, 1.6, label, (d) => colorFor(results, d, reader));
  }, [img, results, label, reader]);

  return (
    <div className="stack" style={{ gap: 8 }}>
      <button className="remote-btn primary big" onClick={() => input.current?.click()} disabled={busy}>
        <Icon name="image" size={20} /> {busy ? 'Reading cards…' : img ? 'Take another photo' : 'Take a photo of the class'}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setBusy(true);
          try {
            const bmp = await createImageBitmap(f);
            const scale = Math.min(1, MAX_PHOTO_WIDTH / bmp.width);
            const w = Math.round(bmp.width * scale);
            const h = Math.round(bmp.height * scale);
            const work = document.createElement('canvas');
            work.width = w;
            work.height = h;
            const ctx = work.getContext('2d', { willReadFrequently: true })!;
            ctx.drawImage(bmp, 0, 0, w, h);
            const dets = await detectCards(ctx.getImageData(0, 0, w, h));
            setFound(dets.length);
            setImg({ bmp, dets, w, h });
            onChange(reader.acceptAll(dets));
          } finally {
            setBusy(false);
          }
        }}
      />
      {img && <canvas ref={canvas} className="scan-photo" aria-label={`Photo with ${found} cards found`} />}
      {found !== null && (
        <p className="small" style={{ color: '#dfc7fb' }}>
          {found} card{found === 1 ? '' : 's'} found in the photo. Take more photos of other parts of the room: answers add up.
        </p>
      )}
      <p className="tiny" style={{ color: '#b48ae3' }}>Hold the phone steady. Make sure the cards are in focus and not in shadow.</p>
    </div>
  );
}
