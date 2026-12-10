import { useLayoutEffect, useRef, useState } from 'react';

export interface Point {
  label: string;
  value: number | null;
  /** Extra line in the tooltip. */
  detail?: string;
}

const fmt = (v: number, unit: 'pct' | 'count') => (unit === 'pct' ? `${Math.round(v * 100)}%` : String(Math.round(v * 10) / 10));

/**
 * One series as columns (a share or a count over time or by item). Hover or focus a column for its value;
 * the same numbers are available as a table underneath.
 */
export function ColumnChart({ title, points, unit = 'pct', height = 200, emptyText = 'Nothing to show for this period.' }: { title: string; points: Point[]; unit?: 'pct' | 'count'; height?: number; emptyText?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const has = points.some((p) => p.value !== null);
  const max = unit === 'pct' ? 1 : Math.max(1, ...points.map((p) => p.value ?? 0));
  const left = 40,
    right = 8,
    top = 10,
    bottom = 26;
  const plotW = Math.max(10, w - left - right);
  const plotH = height - top - bottom;
  const slot = points.length ? plotW / points.length : plotW;
  const bw = Math.max(3, Math.min(36, slot - 2));
  const every = Math.max(1, Math.ceil(points.length / Math.max(1, Math.floor(plotW / 56))));
  const y = (v: number) => top + plotH - (Math.max(0, Math.min(max, v)) / max) * plotH;
  const ticks = unit === 'pct' ? [0, 0.5, 1] : [0, max / 2, max];
  return (
    <figure className="chart" ref={wrap}>
      <figcaption className="chart-title">{title}</figcaption>
      {!has ? (
        <p className="chart-empty">{emptyText}</p>
      ) : (
        <div className="chart-plot" onMouseLeave={() => setHover(null)}>
          <svg width={w} height={height} role="group" aria-label={`${title}. ${points.filter((p) => p.value !== null).map((p) => `${p.label}: ${fmt(p.value!, unit)}`).join(', ')}`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={w - right} y1={y(t)} y2={y(t)} className="chart-grid" />
                <text x={left - 6} y={y(t) + 4} textAnchor="end" className="chart-axis">
                  {fmt(t, unit)}
                </text>
              </g>
            ))}
            {points.map((p, i) => {
              const cx = left + slot * (i + 0.5);
              const h = p.value === null ? 0 : Math.max(2, top + plotH - y(p.value));
              const r = Math.min(4, bw / 2, h);
              return (
                <g key={i}>
                  {p.value === null ? (
                    <line x1={cx - bw / 4} x2={cx + bw / 4} y1={top + plotH - 1} y2={top + plotH - 1} className="chart-null" />
                  ) : (
                    // Rounded top, square base on the axis.
                    <path
                      className={`chart-bar ${hover === i ? 'on' : ''}`}
                      d={`M${cx - bw / 2},${top + plotH} V${top + plotH - h + r} Q${cx - bw / 2},${top + plotH - h} ${cx - bw / 2 + r},${top + plotH - h} H${cx + bw / 2 - r} Q${cx + bw / 2},${top + plotH - h} ${cx + bw / 2},${top + plotH - h + r} V${top + plotH} Z`}
                    />
                  )}
                  {/* A wider, invisible target for hover and keyboard focus. */}
                  <rect
                    x={left + slot * i}
                    y={top}
                    width={slot}
                    height={plotH}
                    fill="transparent"
                    role="img"
                    tabIndex={0}
                    aria-label={`${p.label}: ${p.value === null ? 'no data' : fmt(p.value, unit)}`}
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                  />
                  {i % every === 0 && (
                    <text x={cx} y={height - 8} textAnchor="middle" className="chart-axis">
                      {p.label.length > 10 ? `${p.label.slice(0, 9)}…` : p.label}
                    </text>
                  )}
                </g>
              );
            })}
            <line x1={left} x2={w - right} y1={top + plotH} y2={top + plotH} className="chart-base" />
          </svg>
          {hover !== null && points[hover] && (
            <div className="chart-tip" style={{ left: Math.min(w - 170, Math.max(0, left + slot * (hover + 0.5) - 80)), top: 0 }} role="status">
              <b>{points[hover].label}</b>
              <span>{points[hover].value === null ? 'No data' : fmt(points[hover].value!, unit)}</span>
              {points[hover].detail && <span className="muted">{points[hover].detail}</span>}
            </div>
          )}
        </div>
      )}
      {has && (
        <details className="chart-table">
          <summary>Show as a table</summary>
          <table className="table">
            <tbody>
              {points.map((p, i) => (
                <tr key={i}>
                  <td>{p.label}</td>
                  <td>{p.value === null ? '—' : fmt(p.value, unit)}</td>
                  {points.some((x) => x.detail) && <td className="muted">{p.detail}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </figure>
  );
}

/** A small horizontal share bar for tables. */
export function ShareBar({ value }: { value: number | null }) {
  if (value === null) return <span className="muted">—</span>;
  return (
    <span className="share">
      <span className="share-track" aria-hidden="true">
        <span style={{ width: `${Math.round(value * 100)}%` }} />
      </span>
      <span className="share-n">{Math.round(value * 100)}%</span>
    </span>
  );
}
