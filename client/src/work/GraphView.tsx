import { useMemo } from 'react';
import { compile, sample } from './expr';
import type { GraphData } from './model';

function niceStep(span: number, target = 10) {
  const raw = span / target;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / pow;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * pow;
}

/**
 * A coordinate plane drawn in SVG units: (x, y, w, h) is where the graph sits in the parent's viewBox.
 * Used on the page and in the graph editor's preview.
 */
export function GraphView({ g, x, y, w, h, fontScale = 1 }: { g: GraphData; x: number; y: number; w: number; h: number; fontScale?: number }) {
  const { xmin, xmax, ymin, ymax } = g;
  const okRange = xmax > xmin && ymax > ymin;
  const sx = (v: number) => x + ((v - xmin) / (xmax - xmin)) * w;
  const sy = (v: number) => y + h - ((v - ymin) / (ymax - ymin)) * h;
  const curves = useMemo(
    () =>
      okRange
        ? g.fns.map((fn) => {
            const c = compile(fn.expr);
            return { color: fn.color, segs: c.ok ? sample(c.f, xmin, xmax, ymin, ymax) : [] };
          })
        : [],
    [g.fns, xmin, xmax, ymin, ymax, okRange],
  );
  if (!okRange) return <rect x={x} y={y} width={w} height={h} fill="#fff" stroke="#e11d48" />;
  const xs = niceStep(xmax - xmin);
  const ys = niceStep(ymax - ymin);
  const fs = Math.max(7, Math.min(w, h) / 28) * fontScale;
  const lines = [];
  for (let v = Math.ceil(xmin / xs) * xs; v <= xmax + 1e-9; v += xs) lines.push(<line key={`x${v}`} x1={sx(v)} x2={sx(v)} y1={y} y2={y + h} />);
  for (let v = Math.ceil(ymin / ys) * ys; v <= ymax + 1e-9; v += ys) lines.push(<line key={`y${v}`} x1={x} x2={x + w} y1={sy(v)} y2={sy(v)} />);
  const ax = Math.min(Math.max(0, ymin), ymax);
  const ay = Math.min(Math.max(0, xmin), xmax);
  const labels = [];
  for (let v = Math.ceil(xmin / xs) * xs; v <= xmax + 1e-9; v += xs)
    if (Math.abs(v) > 1e-9) labels.push(<text key={`lx${v}`} x={sx(v)} y={Math.min(sy(ax) + fs * 1.1, y + h - 2)} textAnchor="middle">{+v.toFixed(6)}</text>);
  for (let v = Math.ceil(ymin / ys) * ys; v <= ymax + 1e-9; v += ys)
    if (Math.abs(v) > 1e-9) labels.push(<text key={`ly${v}`} x={Math.max(sx(ay) - fs * 0.4, x + fs * 1.6)} y={sy(v) + fs * 0.35} textAnchor="end">{+v.toFixed(6)}</text>);
  const clip = `gclip-${Math.round(x * 7 + y * 13 + w * 17)}`;
  return (
    <g className="graph">
      <defs>
        <clipPath id={clip}>
          <rect x={x} y={y} width={w} height={h} />
        </clipPath>
      </defs>
      <rect x={x} y={y} width={w} height={h} fill="#fff" stroke="#94a3b8" strokeWidth={1} />
      <g stroke="#e2e8f0" strokeWidth={0.8}>{lines}</g>
      <g stroke="#334155" strokeWidth={1.4}>
        <line x1={x} x2={x + w} y1={sy(ax)} y2={sy(ax)} />
        <line x1={sx(ay)} x2={sx(ay)} y1={y} y2={y + h} />
      </g>
      <g fill="#475569" fontSize={fs} fontFamily="system-ui, sans-serif">{labels}</g>
      <g clipPath={`url(#${clip})`} fill="none" strokeWidth={2.2} strokeLinejoin="round">
        {curves.map((c, i) =>
          c.segs.map((s, j) => <polyline key={`${i}-${j}`} stroke={c.color} points={s.map(([a, b]) => `${sx(a).toFixed(1)},${sy(b).toFixed(1)}`).join(' ')} />),
        )}
        {g.points.map(([a, b], i) => (
          <circle key={i} cx={sx(a)} cy={sy(b)} r={Math.max(2.5, fs * 0.35)} fill="#111827" />
        ))}
      </g>
    </g>
  );
}
