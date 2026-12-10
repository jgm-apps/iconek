import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DocumentInfo, Stroke } from '../api';
import { contentBox, pageAspect, pageLinks, renderPdfPage, usePdf, type Box, type PdfLink } from './pdf';

export type Tool = 'cursor' | 'pen' | 'highlighter' | 'laser';

const BLANK_ASPECT = 16 / 9;
const FULL: Box = { x: 0, y: 0, w: 1, h: 1 };
/** Stroke widths are stored relative to a 1000px-wide page so they scale with the screen. */
const WIDTH_BASE = 1000;

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  for (const s of strokes) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(1, (s.width * w) / WIDTH_BASE);
    if (s.tool === 'highlighter') {
      ctx.globalAlpha = 0.35;
      ctx.lineCap = 'butt';
    }
    ctx.beginPath();
    const [x0, y0] = s.points[0];
    ctx.moveTo(x0 * w, y0 * h);
    if (s.points.length === 1) ctx.lineTo(x0 * w + 0.1, y0 * h + 0.1);
    for (let i = 1; i < s.points.length; i++) {
      const [x, y] = s.points[i];
      ctx.lineTo(x * w, y * h);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function newId() {
  return 'k' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/**
 * Shows one page of a document with the shared annotation layer on top.
 * Everything placed on the page (ink, links, media, laser) uses coordinates from 0 to 1 of the full
 * page, so it lines up on every screen size, at any zoom, and in Presentation mode (margins hidden).
 */
export function Stage({
  document: doc,
  page,
  zoom,
  strokes,
  tool = 'cursor',
  color = '#e11d48',
  width = 4,
  laser,
  crop = false,
  onStroke,
  onLaser,
  onInternalLink,
  pageOverlay,
  overlay,
}: {
  document: DocumentInfo | null;
  page: number;
  zoom: number;
  strokes: Stroke[];
  tool?: Tool;
  color?: string;
  width?: number;
  laser?: { x: number; y: number } | null;
  /** Presentation mode: hide the page margins and show the content larger. */
  crop?: boolean;
  onStroke?(s: Stroke): void;
  onLaser?(p: { x: number; y: number } | null): void;
  onInternalLink?(page: number): void;
  /** Rendered inside the page, positioned in page fractions. */
  pageOverlay?: ReactNode;
  /** Rendered over the visible stage (not moved by cropping). */
  overlay?: ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const pdfCanvas = useRef<HTMLCanvasElement>(null);
  const inkCanvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [aspect, setAspect] = useState<number | null>(doc ? null : BLANK_ASPECT);
  const [region, setRegion] = useState<Box>(FULL);
  const [links, setLinks] = useState<PdfLink[]>([]);
  const [rendered, setRendered] = useState(false);
  const [imgError, setImgError] = useState(false);
  const { doc: pdf, error: pdfError } = usePdf(doc?.kind === 'pdf' ? doc.fileUrl : null);
  const current = useRef<Stroke | null>(null);
  const lastLaser = useRef(0);
  const pageNo = pdf ? Math.min(page, pdf.numPages) : page;

  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Page shape, content area (for Presentation mode) and links.
  useEffect(() => {
    if (!doc) {
      setAspect(BLANK_ASPECT);
      setRegion(FULL);
      setLinks([]);
      return;
    }
    if (doc.kind !== 'pdf' || !pdf) return;
    let live = true;
    pageAspect(pdf, pageNo).then((a) => live && setAspect(a));
    pageLinks(pdf, pageNo)
      .then((l) => live && setLinks(l))
      .catch(() => live && setLinks([]));
    if (crop) contentBox(pdf, doc.fileUrl, pageNo).then((b) => live && setRegion(b));
    else setRegion(FULL);
    return () => {
      live = false;
    };
  }, [doc, pdf, pageNo, crop]);

  const pad = 16;
  const availW = Math.max(100, box.w - pad * 2);
  const availH = Math.max(100, box.h - pad * 2);
  const r = doc?.kind === 'pdf' ? region : FULL;
  // Visible area aspect = region size in page units.
  const viewAspect = aspect ? (r.w / r.h) * aspect : null;
  let fitW = 0;
  let fitH = 0;
  if (viewAspect) {
    fitW = Math.min(availW, availH * viewAspect);
    fitH = fitW / viewAspect;
  }
  const w = Math.round(fitW * zoom);
  const h = Math.round(fitH * zoom);
  // Size and offset of the full page inside the visible area.
  const pageW = Math.round(w / r.w);
  const pageH = Math.round(h / r.h);
  const offX = -r.x * pageW;
  const offY = -r.y * pageH;

  useEffect(() => {
    setRendered(false);
  }, [pdf, pageNo]);

  // Render the PDF page.
  useEffect(() => {
    if (!pdf || !pdfCanvas.current || !pageW) return;
    let task: { cancel(): void; promise: Promise<void> } | null = null;
    let cancelled = false;
    renderPdfPage(pdf, pageNo, pdfCanvas.current, pageW)
      .then((t) => {
        if (cancelled) return t.cancel();
        task = t;
        return t.promise;
      })
      .then(() => !cancelled && setRendered(true))
      .catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, pageNo, pageW]);

  // Draw annotations.
  useEffect(() => {
    const c = inkCanvas.current;
    if (!c || !pageW) return;
    let dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (pageW * pageH * dpr * dpr > 24e6) dpr = Math.sqrt(24e6 / (pageW * pageH));
    c.width = Math.round(pageW * dpr);
    c.height = Math.round(pageH * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStrokes(ctx, current.current ? [...strokes, current.current] : strokes, pageW, pageH);
  }, [strokes, pageW, pageH]);

  const redrawLive = () => {
    const c = inkCanvas.current;
    if (!c) return;
    drawStrokes(c.getContext('2d')!, current.current ? [...strokes, current.current] : strokes, pageW, pageH);
  };

  const toPoint = (e: React.PointerEvent): [number, number] => {
    const rect = inkCanvas.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - rect.left) / rect.width) * 10000) / 10000, Math.round(((e.clientY - rect.top) / rect.height) * 10000) / 10000];
  };

  const drawing = tool === 'pen' || tool === 'highlighter';
  const interactive = drawing || tool === 'laser';
  const loading = doc?.kind === 'pdf' && !pdfError && (!pdf || !rendered);

  return (
    <div className="stage-wrap" ref={wrapRef}>
      {viewAspect && w > 0 && (
        <div className="stage" style={{ width: w, height: h, margin: 'auto', overflow: 'hidden', cursor: drawing ? 'crosshair' : tool === 'laser' ? 'none' : 'default' }}>
          <div className="stage-page" style={{ position: 'absolute', left: offX, top: offY, width: pageW, height: pageH }}>
            {doc?.kind === 'pdf' && <canvas ref={pdfCanvas} aria-label={`Page ${page} of ${doc.title}`} role="img" />}
            {doc?.kind === 'image' && !imgError && (
              <img
                src={doc.fileUrl}
                alt={doc.title}
                draggable={false}
                style={{ objectFit: 'contain' }}
                onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
                onError={() => setImgError(true)}
              />
            )}
            <canvas
              ref={inkCanvas}
              className="ink"
              style={{ pointerEvents: interactive ? 'auto' : 'none', zIndex: 1 }}
              onPointerDown={(e) => {
                if (!drawing) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                current.current = {
                  id: newId(),
                  tool: tool as 'pen' | 'highlighter',
                  color,
                  width: tool === 'highlighter' ? width * 4 : width,
                  points: [toPoint(e)],
                };
                redrawLive();
              }}
              onPointerMove={(e) => {
                if (tool === 'laser') {
                  const now = performance.now();
                  if (now - lastLaser.current > 30) {
                    lastLaser.current = now;
                    const [x, y] = toPoint(e);
                    onLaser?.({ x, y });
                  }
                  return;
                }
                const s = current.current;
                if (!s) return;
                const p = toPoint(e);
                const last = s.points[s.points.length - 1];
                if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.0015 || s.points.length >= 3900) return;
                s.points.push(p);
                redrawLive();
              }}
              onPointerUp={() => {
                const s = current.current;
                current.current = null;
                if (s) onStroke?.(s);
              }}
              onPointerCancel={() => {
                current.current = null;
                redrawLive();
              }}
              onPointerLeave={() => tool === 'laser' && onLaser?.(null)}
            />
            {!interactive && links.length > 0 && (
              <div className="link-layer">
                {links.map((l, i) => {
                  const style = { left: `${l.x * 100}%`, top: `${l.y * 100}%`, width: `${l.w * 100}%`, height: `${l.h * 100}%` };
                  return l.url ? (
                    <a key={i} href={l.url} target="_blank" rel="noopener noreferrer" style={style} title={l.url} aria-label={`Open link: ${l.url}`} />
                  ) : (
                    <button key={i} style={style} title={`Go to page ${l.page}`} aria-label={`Go to page ${l.page}`} onClick={() => onInternalLink?.(l.page!)} />
                  );
                })}
              </div>
            )}
            {pageOverlay && <div className="media-layer">{pageOverlay}</div>}
            {laser && <div className="laser" style={{ left: `${laser.x * 100}%`, top: `${laser.y * 100}%` }} />}
          </div>
          {loading && (
            <div className="stage-loading">
              <span className="spinner" />
            </div>
          )}
          {(pdfError || imgError) && (
            <div className="stage-loading" style={{ padding: 20, textAlign: 'center' }}>
              {pdfError ?? 'This image could not be loaded.'}
            </div>
          )}
          {overlay}
        </div>
      )}
      {!viewAspect && (
        <div className="stage-loading" style={{ color: '#cda7f8' }}>
          {pdfError ?? <span className="spinner" />}
        </div>
      )}
    </div>
  );
}

/** Small page preview for the presenter's page strip. */
export function PageThumb({ document: doc, page }: { document: DocumentInfo; page: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { doc: pdf } = usePdf(doc.kind === 'pdf' ? doc.fileUrl : null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!pdf || !visible || !ref.current) return;
    let task: { cancel(): void; promise: Promise<void> } | null = null;
    renderPdfPage(pdf, page, ref.current, 220)
      .then((t) => {
        task = t;
        return t.promise;
      })
      .catch(() => {});
    return () => task?.cancel();
  }, [pdf, page, visible]);
  if (doc.kind === 'image') return <img src={doc.fileUrl} alt="" />;
  return <canvas ref={ref} style={{ background: '#fff' }} />;
}

export { newId };
