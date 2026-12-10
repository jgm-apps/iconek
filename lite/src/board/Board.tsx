/** The board: a 16:9 canvas that fits its box. Teachers write on it; students' copies are read-only. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { uid, type Item, type Point, type Sheet, type StrokeItem } from '../store';
import { BH, BW, hits, renderSheet } from './render';

export type Tool = 'pen' | 'hl' | 'eraser' | 'text' | 'laser';

export function Board({
  sheet,
  tool = 'pen',
  color = '#1f2937',
  width = 4,
  readOnly,
  laser,
  onAdd,
  onRemove,
  onLaser,
}: {
  sheet: Sheet;
  tool?: Tool;
  color?: string;
  width?: number;
  readOnly?: boolean;
  laser?: { x: number; y: number } | null;
  onAdd?(it: Item): void;
  onRemove?(ids: string[]): void;
  onLaser?(p: { x: number; y: number } | null): void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const current = useRef<StrokeItem | null>(null);
  const myLaser = useRef<{ x: number; y: number } | null>(null);
  const lastLaser = useRef(0);
  const [typing, setTyping] = useState<{ x: number; y: number; text: string } | null>(null);
  const [, force] = useState(0);

  useLayoutEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const w = Math.min(r.width, (r.height * BW) / BH);
      setSize({ w: Math.floor(w), h: Math.floor((w * BH) / BW) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const draw = useCallback(() => {
    const c = canvas.current;
    if (!c || !size.w) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (c.width !== Math.round(size.w * dpr)) {
      c.width = Math.round(size.w * dpr);
      c.height = Math.round(size.h * dpr);
    }
    const ctx = c.getContext('2d')!;
    renderSheet(ctx, sheet, () => force((n) => n + 1), (g) => {
      if (current.current) {
        // the stroke being drawn
        const s = current.current;
        g.save();
        renderStroke(g, s);
        g.restore();
      }
      const lp = laser ?? myLaser.current;
      if (lp) {
        g.save();
        const grad = g.createRadialGradient(lp.x, lp.y, 0, lp.x, lp.y, 22);
        grad.addColorStop(0, 'rgba(255,40,40,1)');
        grad.addColorStop(0.35, 'rgba(255,40,40,.85)');
        grad.addColorStop(1, 'rgba(255,40,40,0)');
        g.fillStyle = grad;
        g.beginPath();
        g.arc(lp.x, lp.y, 22, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    });
  }, [sheet, size, laser]);
  useEffect(draw);

  const toBoard = (e: React.PointerEvent): Point => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * BW * 10) / 10, Math.round(((e.clientY - r.top) / r.height) * BH * 10) / 10];
  };

  const erasing = useRef(false);
  const erase = (p: Point) => {
    const ids = sheet.items.filter((it) => hits(it, p[0], p[1], 14)).map((it) => it.id);
    if (ids.length) onRemove?.(ids);
  };

  const down = (e: React.PointerEvent) => {
    if (readOnly || typing) return;
    if (e.pointerType === 'touch' && e.isPrimary === false) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = toBoard(e);
    if (tool === 'text') {
      setTyping({ x: p[0], y: p[1], text: '' });
      return;
    }
    if (tool === 'eraser') {
      erasing.current = true;
      erase(p);
      return;
    }
    if (tool === 'laser') {
      myLaser.current = { x: p[0], y: p[1] };
      onLaser?.(myLaser.current);
      draw();
      return;
    }
    current.current = { id: uid('i'), kind: 'stroke', tool: tool === 'hl' ? 'hl' : 'pen', color: tool === 'hl' && color === '#1f2937' ? '#fec303' : color, width, points: [p] };
    draw();
  };
  const move = (e: React.PointerEvent) => {
    if (readOnly) return;
    const p = toBoard(e);
    if (tool === 'laser' && (e.buttons || e.pointerType === 'mouse')) {
      myLaser.current = { x: p[0], y: p[1] };
      const now = performance.now();
      if (now - lastLaser.current > 33) {
        lastLaser.current = now;
        onLaser?.(myLaser.current);
      }
      draw();
      return;
    }
    if (erasing.current) return erase(p);
    const s = current.current;
    if (!s) return;
    // Use the browser's in-between points for smooth fast strokes.
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const r = canvas.current!.getBoundingClientRect();
    for (const ev of events) {
      const q: Point = [Math.round(((ev.clientX - r.left) / r.width) * BW * 10) / 10, Math.round(((ev.clientY - r.top) / r.height) * BH * 10) / 10];
      const last = s.points[s.points.length - 1];
      if ((q[0] - last[0]) ** 2 + (q[1] - last[1]) ** 2 > 2) s.points.push(q);
    }
    draw();
  };
  const up = () => {
    erasing.current = false;
    const s = current.current;
    current.current = null;
    if (s) onAdd?.(s);
  };
  const leave = () => {
    if (tool === 'laser') {
      myLaser.current = null;
      onLaser?.(null);
      draw();
    }
  };

  const commitText = () => {
    if (typing && typing.text.trim()) onAdd?.({ id: uid('t'), kind: 'text', x: typing.x, y: typing.y, text: typing.text.trimEnd(), color, size: 30 + width * 3 });
    setTyping(null);
  };

  return (
    <div className="board-wrap" ref={wrap}>
      <div className="board-box" style={{ width: size.w, height: size.h }}>
        <canvas
          ref={canvas}
          className={`board-canvas tool-${readOnly ? 'none' : tool}`}
          style={{ width: size.w, height: size.h }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={leave}
          aria-label={readOnly ? 'The teacher’s board' : 'Board. Draw with the selected tool.'}
          role="img"
        />
        {typing && (
          <textarea
            className="board-text"
            autoFocus
            value={typing.text}
            style={{ left: (typing.x / BW) * size.w, top: (typing.y / BH) * size.h, color, fontSize: ((30 + width * 3) / BW) * size.w }}
            placeholder="Type, then press Enter"
            onChange={(e) => setTyping({ ...typing, text: e.target.value })}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitText();
              } else if (e.key === 'Escape') setTyping(null);
            }}
          />
        )}
      </div>
    </div>
  );
}

function renderStroke(g: CanvasRenderingContext2D, s: StrokeItem) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = s.color;
  if (s.tool === 'hl') {
    g.globalAlpha = 0.35;
    g.lineWidth = s.width * 4;
  } else g.lineWidth = s.width;
  g.beginPath();
  s.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (s.points.length === 1) g.lineTo(s.points[0][0] + 0.1, s.points[0][1]);
  g.stroke();
}
