import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import type { DocumentInfo } from '../api';
import { Icon } from '../components/Icon';
import { pageAspect, renderPdfPage, usePdf } from '../live/pdf';
import { GraphView } from './GraphView';
import { MathView } from './math';
import { patternStyle } from './patterns';
import { moveItem, newId, type Author, type Background, type ItemOf, type ShapeData, type ShapeKind, type StampKind, type WorkItem } from './model';

export type WorkTool = 'select' | 'pen' | 'highlighter' | 'eraser' | 'text' | 'shape' | 'math' | 'graph' | 'stamp' | 'comment';

export interface ToolState {
  tool: WorkTool;
  color: string;
  width: number;
  shape: ShapeKind;
  stamp: StampKind;
  textSize: number;
}

export interface PageSource {
  document: DocumentInfo | null;
  /** Page number within the document (for blank pages it is just the index). */
  page: number;
  background: Background;
}

export type PageRequest = { kind: 'math' | 'graph' | 'comment'; x: number; y: number; item?: WorkItem };

const A4 = 1 / Math.SQRT2;
const BASE = 1000;
const round = (v: number) => Math.round(v * 10000) / 10000;

export const STAMPS: Record<StampKind, { glyph: string; label: string }> = {
  check: { glyph: '✓', label: 'Correct' },
  cross: { glyph: '✗', label: 'Not quite' },
  star: { glyph: '★', label: 'Great work' },
  question: { glyph: '?', label: 'Explain this' },
  smile: { glyph: '☺', label: 'Well done' },
};

/* ───────────── Page background ───────────── */

function usePageAspect(src: PageSource) {
  const { doc: pdf } = usePdf(src.document?.kind === 'pdf' ? src.document.fileUrl : null);
  const [aspect, setAspect] = useState<number | null>(src.document ? null : A4);
  useEffect(() => {
    if (!src.document) return setAspect(A4);
    if (src.document.kind === 'pdf' && pdf) {
      let live = true;
      pageAspect(pdf, Math.min(src.page, pdf.numPages)).then((a) => live && setAspect(a));
      return () => {
        live = false;
      };
    }
  }, [src.document, src.page, pdf]);
  return { aspect, setAspect, pdf };
}

function Background({ src, width, height, pdf, onImageAspect }: { src: PageSource; width: number; height: number; pdf: ReturnType<typeof usePdf>['doc']; onImageAspect(a: number): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!pdf || !canvas.current || width < 10) return;
    let task: Awaited<ReturnType<typeof renderPdfPage>> | null = null;
    let cancelled = false;
    const t = setTimeout(async () => {
      task = await renderPdfPage(pdf, Math.min(src.page, pdf.numPages), canvas.current!, width);
      if (cancelled) task.cancel();
      task.promise.catch(() => {});
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(t);
      task?.cancel();
    };
  }, [pdf, src.page, width]);
  if (src.document?.kind === 'pdf') return <canvas ref={canvas} className="wp-bg" style={{ width, height }} />;
  if (src.document?.kind === 'image')
    return <img className="wp-bg" src={src.document.fileUrl} alt="" draggable={false} onLoad={(e) => onImageAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} style={{ width, height }} />;
  return null;
}

/* ───────────── Item drawing ───────────── */

function strokePath(points: [number, number][], H: number) {
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M${(x * BASE).toFixed(1)} ${(y * H).toFixed(1)}l0.1 0.1`;
  }
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * BASE).toFixed(1)} ${(y * H).toFixed(1)}`).join('');
}

function ShapeSvg({ d, H }: { d: ShapeData; H: number }) {
  const x1 = d.x1 * BASE,
    y1 = d.y1 * H,
    x2 = d.x2 * BASE,
    y2 = d.y2 * H;
  const common = { stroke: d.color, strokeWidth: d.width, fill: d.fill ?? 'none', strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  switch (d.shape) {
    case 'rect':
      return <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} {...common} />;
    case 'ellipse':
      return <ellipse cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={Math.abs(x2 - x1) / 2} ry={Math.abs(y2 - y1) / 2} {...common} />;
    case 'triangle':
      return <polygon points={`${(x1 + x2) / 2},${Math.min(y1, y2)} ${Math.min(x1, x2)},${Math.max(y1, y2)} ${Math.max(x1, x2)},${Math.max(y1, y2)}`} {...common} />;
    case 'line':
      return <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />;
    case 'arrow': {
      const a = Math.atan2(y2 - y1, x2 - x1);
      const L = Math.max(10, d.width * 4);
      const p = (t: number) => `${x2 - L * Math.cos(a + t)},${y2 - L * Math.sin(a + t)}`;
      return (
        <g>
          <line x1={x1} y1={y1} x2={x2 - (L / 2) * Math.cos(a)} y2={y2 - (L / 2) * Math.sin(a)} {...common} />
          <polygon points={`${x2},${y2} ${p(0.45)} ${p(-0.45)}`} fill={d.color} stroke={d.color} strokeWidth={1} strokeLinejoin="round" />
        </g>
      );
    }
  }
}

function SvgItem({ item, H, mine }: { item: WorkItem; H: number; mine: boolean }) {
  const attrs = { 'data-item': item.id, 'data-mine': mine ? '1' : undefined, className: 'wp-svg-item' };
  switch (item.kind) {
    case 'stroke': {
      const d = item.data;
      const path = strokePath(d.points, H);
      return (
        <g {...attrs}>
          <path d={path} stroke={d.color} strokeWidth={d.width} fill="none" strokeLinecap={d.tool === 'highlighter' ? 'butt' : 'round'} strokeLinejoin="round" opacity={d.tool === 'highlighter' ? 0.35 : 1} />
          <path d={path} stroke="transparent" strokeWidth={Math.max(16, d.width + 10)} fill="none" className="wp-hit" />
        </g>
      );
    }
    case 'shape':
      return (
        <g {...attrs}>
          <ShapeSvg d={item.data} H={H} />
          <ShapeSvg d={{ ...item.data, color: 'transparent', width: Math.max(16, item.data.width + 10), fill: item.data.fill ? 'transparent' : null }} H={H} />
        </g>
      );
    case 'graph': {
      const g = item.data;
      return (
        <g {...attrs}>
          <GraphView g={g} x={g.x * BASE} y={g.y * H} w={g.w * BASE} h={g.h * H} />
        </g>
      );
    }
    default:
      return null;
  }
}

function fmtDuration(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.round(s % 60)).padStart(2, '0')}`;
}

function AudioChip({ file, duration }: { file: string; duration: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  return (
    <span className="wp-audio">
      <button
        type="button"
        className="wp-audio-btn"
        aria-label={playing ? 'Pause recording' : 'Play recording'}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => {
          const a = ref.current!;
          if (a.paused) void a.play();
          else a.pause();
        }}
      >
        <Icon name={playing ? 'minimize' : 'play'} size={14} />
      </button>
      <span>{fmtDuration(duration)}</span>
      <audio ref={ref} src={`/api/work/files/${file}`} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    </span>
  );
}

function HtmlItem({ item, scale, mine, editing }: { item: WorkItem; scale: number; mine: boolean; editing: boolean }) {
  const px = (v: number) => v * BASE * scale;
  const attrs = { 'data-item': item.id, 'data-mine': mine ? '1' : undefined };
  switch (item.kind) {
    case 'text': {
      const d = item.data;
      if (editing) return null;
      return (
        <div {...attrs} className="wp-item wp-text" style={{ left: px(d.x), top: `${d.y * 100}%`, width: px(d.w), fontSize: d.size * scale, color: d.color }}>
          {d.text}
        </div>
      );
    }
    case 'math': {
      const d = item.data;
      return (
        <div {...attrs} className="wp-item wp-math" style={{ left: px(d.x), top: `${d.y * 100}%`, fontSize: d.size * scale, color: d.color }}>
          <MathView latex={d.latex} />
        </div>
      );
    }
    case 'image': {
      const d = item.data;
      return (
        <img
          {...attrs}
          className="wp-item wp-image"
          src={`/api/work/files/${d.file}`}
          alt="Picture added to the work"
          draggable={false}
          style={{ left: px(d.x), top: `${d.y * 100}%`, width: px(d.w), height: `${d.h * 100}%` }}
        />
      );
    }
    case 'audio': {
      const d = item.data;
      return (
        <div {...attrs} className="wp-item" style={{ left: px(d.x), top: `${d.y * 100}%`, fontSize: Math.max(11, 15 * scale) }}>
          <AudioChip file={d.file} duration={d.duration} />
        </div>
      );
    }
    case 'stamp': {
      const d = item.data;
      const s = STAMPS[d.stamp];
      return (
        <div {...attrs} className="wp-item wp-stamp" title={s.label} style={{ left: px(d.x), top: `${d.y * 100}%`, color: d.color, fontSize: Math.max(16, 44 * scale) }}>
          {s.glyph}
        </div>
      );
    }
    case 'comment': {
      const d = item.data;
      return (
        <div {...attrs} className="wp-item wp-comment" style={{ left: px(d.x), top: `${d.y * 100}%`, fontSize: Math.max(11, 17 * scale), maxWidth: px(0.36) }}>
          <span className="wp-comment-pin" aria-hidden="true">
            <Icon name="notes" size={12} />
          </span>
          {d.text}
        </div>
      );
    }
    default:
      return null;
  }
}

/** The rough area an item covers, as page fractions (used for selection boxes and resizing). */
function itemBox(el: Element | null, page: DOMRect): { x: number; y: number; w: number; h: number } | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: (r.left - page.left) / page.width, y: (r.top - page.top) / page.height, w: r.width / page.width, h: r.height / page.height };
}

/* ───────────── Ruler and protractor ───────────── */

export interface Guide {
  cx: number;
  cy: number;
  angle: number;
}

function useGuideDrag(guide: Guide, setGuide: (g: Guide) => void, pageRef: React.RefObject<HTMLDivElement | null>) {
  const start = useRef<{ mode: 'move' | 'rotate'; px: number; py: number; g: Guide } | null>(null);
  const onDown = (mode: 'move' | 'rotate') => (e: RPointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    start.current = { mode, px: e.clientX, py: e.clientY, g: guide };
  };
  const onMove = (e: RPointerEvent) => {
    const s = start.current;
    const page = pageRef.current?.getBoundingClientRect();
    if (!s || !page) return;
    if (s.mode === 'move') setGuide({ ...s.g, cx: s.g.cx + (e.clientX - s.px) / page.width, cy: s.g.cy + (e.clientY - s.py) / page.height });
    else {
      const cx = page.left + s.g.cx * page.width;
      const cy = page.top + s.g.cy * page.height;
      let a = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
      const snap = Math.round(a / 15) * 15;
      if (Math.abs(a - snap) < 2.5) a = snap;
      setGuide({ ...s.g, angle: a });
    }
  };
  const onUp = () => (start.current = null);
  return { onDown, onMove, onUp };
}

function Ruler({ guide, setGuide, W, H, pageRef }: { guide: Guide; setGuide(g: Guide): void; W: number; H: number; pageRef: React.RefObject<HTMLDivElement | null> }) {
  const L = W * 0.8;
  const T = Math.max(40, W * 0.07);
  const drag = useGuideDrag(guide, setGuide, pageRef);
  const ticks = [];
  const labels = [];
  const units = 20;
  for (let i = 0; i <= units * 10; i++) {
    const x = 12 + ((L - 24) * i) / (units * 10);
    const len = i % 10 === 0 ? T * 0.4 : i % 5 === 0 ? T * 0.28 : T * 0.16;
    ticks.push(<line key={i} x1={x} x2={x} y1={0} y2={len} />);
    if (i % 10 === 0)
      labels.push(
        <text key={`t${i}`} x={x} y={T * 0.66} textAnchor="middle">
          {i / 10}
        </text>,
      );
  }
  return (
    <div
      className="wp-guide wp-ruler"
      style={{ width: L, height: T, left: guide.cx * W - L / 2, top: guide.cy * H - T / 2, transform: `rotate(${guide.angle}deg)` }}
      onPointerDown={drag.onDown('move')}
      onPointerMove={drag.onMove}
      onPointerUp={drag.onUp}
      role="img"
      aria-label={`Ruler at ${Math.round(((guide.angle % 360) + 360) % 360)} degrees`}
    >
      <svg width={L} height={T} aria-hidden="true">
        <g stroke="#1e293b" strokeWidth={1}>{ticks}</g>
        <g style={{ fontSize: Math.max(9, T * 0.22) }} fill="#1e293b">
          {labels}
        </g>
      </svg>
      <span className="wp-guide-angle">{Math.round(((-guide.angle % 360) + 360) % 360)}°</span>
      <span className="wp-guide-rotate" style={{ right: -14 }} onPointerDown={drag.onDown('rotate')} onPointerMove={drag.onMove} onPointerUp={drag.onUp} title="Drag to turn" />
    </div>
  );
}

function Protractor({ guide, setGuide, W, H, pageRef }: { guide: Guide; setGuide(g: Guide): void; W: number; H: number; pageRef: React.RefObject<HTMLDivElement | null> }) {
  const R = W * 0.22;
  const drag = useGuideDrag(guide, setGuide, pageRef);
  const ticks = [];
  for (let d = 0; d <= 180; d++) {
    const a = (Math.PI * d) / 180;
    const len = d % 10 === 0 ? R * 0.12 : d % 5 === 0 ? R * 0.08 : R * 0.045;
    const c = Math.cos(a),
      s = Math.sin(a);
    ticks.push(<line key={d} x1={R + c * R} y1={R - s * R} x2={R + c * (R - len)} y2={R - s * (R - len)} />);
    if (d % 10 === 0) {
      ticks.push(
        <text key={`o${d}`} x={R + c * R * 0.8} y={R - s * R * 0.8 + 4} textAnchor="middle">
          {180 - d}
        </text>,
        <text key={`i${d}`} x={R + c * R * 0.66} y={R - s * R * 0.66 + 4} textAnchor="middle" className="inner">
          {d}
        </text>,
      );
    }
  }
  return (
    <div
      className="wp-guide wp-protractor"
      style={{ width: 2 * R, height: R + 2, left: guide.cx * W - R, top: guide.cy * H - R, transform: `rotate(${guide.angle}deg)`, transformOrigin: `${R}px ${R}px` }}
      onPointerDown={drag.onDown('move')}
      onPointerMove={drag.onMove}
      onPointerUp={drag.onUp}
      role="img"
      aria-label="Protractor"
    >
      <svg width={2 * R} height={R + 2} aria-hidden="true">
        <path d={`M0 ${R} A${R} ${R} 0 0 1 ${2 * R} ${R} Z`} fill="rgba(186, 230, 253, .35)" stroke="#0f172a" strokeWidth={1} />
        <g stroke="#0f172a" strokeWidth={0.8}>{ticks.filter((t) => t.type === 'line')}</g>
        <g fill="#0f172a" style={{ fontSize: Math.max(8, R * 0.07) }}>{ticks.filter((t) => t.type === 'text')}</g>
        <circle cx={R} cy={R} r={3} fill="#e11d48" />
        <line x1={R} y1={R} x2={R} y2={R - R * 0.3} stroke="#e11d48" strokeWidth={0.8} strokeDasharray="3 3" />
      </svg>
      <span className="wp-guide-rotate" style={{ right: -14, bottom: -6 }} onPointerDown={drag.onDown('rotate')} onPointerMove={drag.onMove} onPointerUp={drag.onUp} title="Drag to turn" />
    </div>
  );
}

/** If a stroke starts along the ruler's top edge, straighten it onto that edge. */
function snapToRuler(points: [number, number][], ruler: Guide | null, W: number, H: number): [number, number][] {
  if (!ruler || points.length < 2) return points;
  const T = Math.max(40, W * 0.07);
  const L = W * 0.8;
  const a = (ruler.angle * Math.PI) / 180;
  const ux = Math.cos(a),
    uy = Math.sin(a);
  // Top edge: from the centre, half the thickness "up" relative to the ruler.
  const ex = ruler.cx * W + (T / 2) * uy;
  const ey = ruler.cy * H - (T / 2) * ux;
  const proj = ([x, y]: [number, number]) => {
    const dx = x * W - ex,
      dy = y * H - ey;
    const along = dx * ux + dy * uy;
    const across = -dx * uy + dy * ux;
    return { along, across };
  };
  const first = proj(points[0]);
  if (Math.abs(first.across) > 18 || Math.abs(first.along) > L / 2) return points;
  const ends = points.map(proj).map((p) => Math.max(-L / 2, Math.min(L / 2, p.along)));
  const lo = Math.min(...ends),
    hi = Math.max(...ends);
  const at = (t: number): [number, number] => [round((ex + ux * t) / W), round((ey + uy * t) / H)];
  return ends[0] <= ends[ends.length - 1] ? [at(lo), at(hi)] : [at(hi), at(lo)];
}

/* ───────────── The page ───────────── */

export function WorkPage({
  src,
  width,
  items,
  me,
  tools,
  readOnly,
  ruler,
  setRuler,
  protractor,
  setProtractor,
  onPut,
  onDelete,
  onRequest,
  selectedId,
  onSelect,
  label,
  children,
  onAspect,
}: {
  src: PageSource;
  width: number;
  items: WorkItem[];
  /** Whose items this person can change. */
  me: Author | null;
  tools?: ToolState;
  readOnly?: boolean;
  ruler?: Guide | null;
  setRuler?(g: Guide): void;
  protractor?: Guide | null;
  setProtractor?(g: Guide): void;
  onPut?(item: WorkItem): void;
  onDelete?(id: string): void;
  onRequest?(r: PageRequest): void;
  selectedId?: string | null;
  onSelect?(id: string | null): void;
  label?: string;
  children?: ReactNode;
  onAspect?(a: number): void;
}) {
  const { aspect, setAspect, pdf } = usePageAspect(src);
  const W = Math.max(40, width);
  const ratio = aspect ?? A4;
  useEffect(() => {
    onAspect?.(ratio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratio]);
  const Hpx = W / ratio;
  const H = BASE / ratio;
  const scale = W / BASE;
  const pageRef = useRef<HTMLDivElement>(null);
  const livePath = useRef<SVGPathElement>(null);
  const drawing = useRef<{ id: string; pts: [number, number][]; pointer: number } | null>(null);
  const [shapeDraft, setShapeDraft] = useState<ShapeData | null>(null);
  const shapeStart = useRef<[number, number] | null>(null);
  const [drag, setDrag] = useState<{ id: string; mode: 'move' | 'resize'; sx: number; sy: number; dx: number; dy: number } | null>(null);
  const [textEdit, setTextEdit] = useState<ItemOf<'text'> | null>(null);
  const penSeen = useRef(false);
  const erasing = useRef(false);
  const textOpenedAt = useRef(0);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const tool = readOnly ? null : tools?.tool ?? null;
  const pageNo = src.page;

  const frac = useCallback((e: { clientX: number; clientY: number }): [number, number] => {
    const r = pageRef.current!.getBoundingClientRect();
    return [round((e.clientX - r.left) / r.width), round((e.clientY - r.top) / r.height)];
  }, []);

  const mineOf = (id: string | null | undefined) => {
    const it = id ? items.find((i) => i.id === id) : undefined;
    return it && me && it.author === me ? it : undefined;
  };

  const targetItem = (e: { target: EventTarget | null }) => {
    const el = (e.target as Element | null)?.closest?.('[data-item]');
    return mineOf(el?.getAttribute('data-item'));
  };

  const eraseAt = (x: number, y: number) => {
    for (const el of document.elementsFromPoint(x, y)) {
      const id = el.closest('[data-item]')?.getAttribute('data-item');
      const it = mineOf(id);
      if (it) {
        onDelete?.(it.id);
        return;
      }
    }
  };

  // Commit an open text box when the tool or page changes.
  const commitText = useCallback(
    (t: ItemOf<'text'> | null) => {
      if (!t) return;
      setTextEdit(null);
      const existed = items.some((i) => i.id === t.id);
      if (!t.data.text.trim()) {
        if (existed) onDelete?.(t.id);
      } else onPut?.(t);
    },
    [items, onDelete, onPut],
  );

  useEffect(() => {
    if (textEdit && tool !== 'text' && tool !== 'select') commitText(textEdit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (!tool || !tools || e.button > 0) return;
    if (e.pointerType === 'pen') penSeen.current = true;
    const palm = e.pointerType === 'touch' && penSeen.current;
    const [x, y] = frac(e);
    if (textEdit && !(e.target as Element).closest('.wp-text-edit')) {
      commitText(textEdit);
      if (tool === 'text') return;
    }
    switch (tool) {
      case 'pen':
      case 'highlighter': {
        if (palm) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drawing.current = { id: newId(), pts: [[x, y]], pointer: e.pointerId };
        livePath.current?.setAttribute('d', strokePath([[x, y]], H));
        return;
      }
      case 'eraser':
        if (palm) return;
        erasing.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        eraseAt(e.clientX, e.clientY);
        return;
      case 'shape':
        if (palm) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        shapeStart.current = [x, y];
        setShapeDraft({ shape: tools.shape, x1: x, y1: y, x2: x, y2: y, color: tools.color, width: tools.width, fill: null });
        return;
      case 'text': {
        // Keep the browser from moving focus away from the new text box.
        e.preventDefault();
        textOpenedAt.current = Date.now();
        const hit = targetItem(e);
        if (hit?.kind === 'text') setTextEdit(hit);
        else setTextEdit({ id: newId(), page: pageNo, author: me!, kind: 'text', data: { x, y: Math.max(0, y - 0.012), w: 0.4, text: '', size: tools.textSize, color: tools.color } });
        return;
      }
      case 'stamp':
        onPut?.({ id: newId(), page: pageNo, author: me!, kind: 'stamp', data: { x: round(x - 0.02), y: round(y - 0.025), stamp: tools.stamp, color: tools.color } });
        return;
      case 'math':
      case 'graph':
      case 'comment': {
        const hit = targetItem(e);
        onRequest?.({ kind: tool, x, y, item: hit && hit.kind === tool ? hit : undefined });
        return;
      }
      case 'select': {
        const handle = (e.target as Element).closest('[data-resize]');
        const hit = handle ? mineOf(selectedId) : targetItem(e);
        if (!hit) {
          onSelect?.(null);
          return;
        }
        onSelect?.(hit.id);
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ id: hit.id, mode: handle ? 'resize' : 'move', sx: x, sy: y, dx: 0, dy: 0 });
        return;
      }
    }
  };

  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drawing.current;
    if (d && e.pointerId === d.pointer) {
      const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
      for (const ev of events) {
        const p = frac(ev);
        const last = d.pts[d.pts.length - 1];
        if (Math.hypot((p[0] - last[0]) * W, (p[1] - last[1]) * Hpx) >= 1.5) d.pts.push(p);
      }
      if (d.pts.length >= 3900) {
        finishStroke();
        drawing.current = { id: newId(), pts: [d.pts[d.pts.length - 1]], pointer: d.pointer };
      }
      livePath.current?.setAttribute('d', strokePath(drawing.current!.pts, H));
      return;
    }
    if (erasing.current) {
      eraseAt(e.clientX, e.clientY);
      return;
    }
    if (shapeStart.current && shapeDraft) {
      let [x, y] = frac(e);
      if (e.shiftKey && (shapeDraft.shape === 'rect' || shapeDraft.shape === 'ellipse')) {
        const s = Math.max(Math.abs(x - shapeStart.current[0]) * W, Math.abs(y - shapeStart.current[1]) * Hpx);
        x = shapeStart.current[0] + (Math.sign(x - shapeStart.current[0]) * s) / W;
        y = shapeStart.current[1] + (Math.sign(y - shapeStart.current[1]) * s) / Hpx;
      }
      setShapeDraft({ ...shapeDraft, x2: x, y2: y });
      return;
    }
    if (drag) {
      const [x, y] = frac(e);
      setDrag({ ...drag, dx: x - drag.sx, dy: y - drag.sy });
    }
  };

  const finishStroke = () => {
    const d = drawing.current;
    if (!d || !tools) return;
    const pts = tools.tool === 'pen' || tools.tool === 'highlighter' ? snapToRuler(d.pts, ruler ?? null, W, Hpx) : d.pts;
    onPut?.({ id: d.id, page: pageNo, author: me!, kind: 'stroke', data: { tool: tools.tool === 'highlighter' ? 'highlighter' : 'pen', color: tools.color, width: tools.tool === 'highlighter' ? tools.width * 4 : tools.width, points: pts } });
  };

  const onPointerUp = () => {
    if (drawing.current) {
      finishStroke();
      drawing.current = null;
      livePath.current?.setAttribute('d', '');
    }
    erasing.current = false;
    if (shapeStart.current && shapeDraft) {
      const big = Math.hypot((shapeDraft.x2 - shapeDraft.x1) * W, (shapeDraft.y2 - shapeDraft.y1) * Hpx) > 6;
      if (big) onPut?.({ id: newId(), page: pageNo, author: me!, kind: 'shape', data: shapeDraft });
      shapeStart.current = null;
      setShapeDraft(null);
    }
    if (drag) {
      const it = mineOf(drag.id);
      if (it && (Math.abs(drag.dx) > 0.001 || Math.abs(drag.dy) > 0.001)) onPut?.(applyDrag(it, drag));
      setDrag(null);
    }
  };

  const applyDrag = (it: WorkItem, d: NonNullable<typeof drag>): WorkItem => {
    if (d.mode === 'move') return moveItem(it, d.dx, d.dy);
    const data = it.data as { w?: number; h?: number };
    if (it.kind === 'image' && data.w && data.h) {
      const w = Math.max(0.03, data.w + d.dx);
      return { ...it, data: { ...it.data, w: round(w), h: round((w * data.h) / data.w) } } as WorkItem;
    }
    if (it.kind === 'graph') return { ...it, data: { ...it.data, w: round(Math.max(0.12, it.data.w + d.dx)), h: round(Math.max(0.12, it.data.h + d.dy)) } };
    if (it.kind === 'text') return { ...it, data: { ...it.data, w: round(Math.max(0.05, it.data.w + d.dx)) } };
    return it;
  };

  // Keyboard: Delete removes the selected item.
  useEffect(() => {
    if (tool !== 'select' || !selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, math-field, [contenteditable]')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && mineOf(selectedId)) {
        e.preventDefault();
        onDelete?.(selectedId);
        onSelect?.(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Double-click in select mode opens the matching editor.
  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool !== 'select') return;
    const hit = targetItem(e);
    if (!hit) return;
    const [x, y] = frac(e);
    if (hit.kind === 'text') setTextEdit(hit);
    else if (hit.kind === 'math' || hit.kind === 'graph' || hit.kind === 'comment') onRequest?.({ kind: hit.kind, x, y, item: hit });
  };

  const shown = items.map((it) => (drag && it.id === drag.id ? applyDrag(it, drag) : it));
  const layers: Author[] = ['student', 'teacher'];
  const selected = selectedId && tool === 'select' ? shown.find((i) => i.id === selectedId && i.author === me) : undefined;
  const [selBox, setSelBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (!selected || !pageRef.current) return setSelBox(null);
    const el = pageRef.current.querySelector(`[data-item="${selected.id}"]`);
    setSelBox(itemBox(el, pageRef.current.getBoundingClientRect()));
  }, [selected, W, Hpx]);

  const interactive = tool === 'select' || tool === 'eraser' || tool === 'text' || tool === 'math' || tool === 'graph' || tool === 'comment';
  const touchAction = !tool || tool === 'select' ? 'pan-x pan-y pinch-zoom' : penSeen.current ? 'pan-x pan-y' : 'none';

  return (
    <div
      ref={pageRef}
      className={`wp-page ${tool ? `tool-${tool}` : 'view'} ${interactive ? 'interactive' : ''}`}
      style={{ width: W, height: Hpx, ...(src.document ? {} : patternStyle(src.background, scale)), touchAction, containerType: 'size' } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      aria-label={label}
      role="group"
    >
      <Background src={src} width={W} height={Hpx} pdf={pdf} onImageAspect={setAspect} />
      {layers.map((layer) => (
        <div key={layer} className={`wp-layer wp-layer-${layer}`}>
          <svg className="wp-svg" viewBox={`0 0 ${BASE} ${H}`} preserveAspectRatio="none" width={W} height={Hpx}>
            {shown
              .filter((i) => i.author === layer)
              .map((it) => (
                <SvgItem key={it.id} item={it} H={H} mine={it.author === me} />
              ))}
            {layer === me && (
              <>
                <path ref={livePath} fill="none" strokeLinecap="round" strokeLinejoin="round" stroke={tools?.color} strokeWidth={tools?.tool === 'highlighter' ? tools.width * 4 : tools?.width} opacity={tools?.tool === 'highlighter' ? 0.35 : 1} />
                {shapeDraft && <ShapeSvg d={shapeDraft} H={H} />}
              </>
            )}
          </svg>
          {shown
            .filter((i) => i.author === layer)
            .map((it) => (
              <HtmlItem key={it.id} item={it} scale={scale} mine={it.author === me} editing={textEdit?.id === it.id} />
            ))}
        </div>
      ))}
      {textEdit && (
        <textarea
          className="wp-text-edit"
          autoFocus
          aria-label="Type your text"
          placeholder="Type here"
          value={textEdit.data.text}
          onChange={(e) => setTextEdit({ ...textEdit, data: { ...textEdit.data, text: e.target.value } })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') commitText(textEdit);
          }}
          ref={textRef}
          onBlur={() => {
            // A blur straight after opening comes from the same tap; keep the box open.
            if (Date.now() - textOpenedAt.current < 300) return void requestAnimationFrame(() => textRef.current?.focus());
            commitText(textEdit);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: textEdit.data.x * W, top: textEdit.data.y * Hpx, width: textEdit.data.w * W, fontSize: textEdit.data.size * scale, color: textEdit.data.color }}
        />
      )}
      {selBox && selected && (
        <div className="wp-selection" style={{ left: selBox.x * W - 4, top: selBox.y * Hpx - 4, width: selBox.w * W + 8, height: selBox.h * Hpx + 8 }}>
          {(selected.kind === 'image' || selected.kind === 'graph' || selected.kind === 'text') && <span className="wp-resize" data-resize="1" title="Drag to resize" />}
        </div>
      )}
      {ruler && setRuler && <Ruler guide={ruler} setGuide={setRuler} W={W} H={Hpx} pageRef={pageRef} />}
      {protractor && setProtractor && <Protractor guide={protractor} setGuide={setProtractor} W={W} H={Hpx} pageRef={pageRef} />}
      {children}
    </div>
  );
}
