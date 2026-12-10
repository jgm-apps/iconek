/** Draws a sheet (paper, imported page, writing) on a canvas. Shared by the teacher's board and students' screens. */
import type { Item, Paper, Sheet, StrokeItem } from '../store';

export const BW = 1600;
export const BH = 900;

const images = new Map<string, HTMLImageElement>();
/** Loads (and remembers) a page picture; calls back when it is ready to draw. */
export function pageImage(src: string, onReady: () => void) {
  let img = images.get(src);
  if (!img) {
    img = new Image();
    img.onload = onReady;
    img.src = src;
    images.set(src, img);
    if (images.size > 60) images.delete(images.keys().next().value!);
  }
  return img.complete && img.naturalWidth ? img : null;
}

export function drawPaper(ctx: CanvasRenderingContext2D, paper: Paper) {
  ctx.fillStyle = paper === 'dark' ? '#1f2a26' : '#ffffff';
  ctx.fillRect(0, 0, BW, BH);
  ctx.save();
  if (paper === 'lined') {
    ctx.strokeStyle = '#c7d6ee';
    ctx.lineWidth = 2;
    for (let y = 110; y < BH; y += 56) line(ctx, 0, y, BW, y);
    ctx.strokeStyle = '#f2a7b3';
    line(ctx, 120, 0, 120, BH);
  } else if (paper === 'grid') {
    ctx.strokeStyle = '#dde5f1';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= BW; x += 50) line(ctx, x, 0, x, BH);
    for (let y = 0; y <= BH; y += 50) line(ctx, 0, y, BW, y);
  } else if (paper === 'dots') {
    ctx.fillStyle = '#b9c4d6';
    for (let x = 40; x < BW; x += 40) for (let y = 40; y < BH; y += 40) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  }
  ctx.restore();
}
function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

export function drawStroke(ctx: CanvasRenderingContext2D, s: StrokeItem) {
  const p = s.points;
  if (!p.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  if (s.tool === 'hl') {
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = s.width * 4;
    ctx.lineCap = 'butt';
  } else ctx.lineWidth = s.width;
  if (p.length === 1) {
    ctx.beginPath();
    ctx.arc(p[0][0], p[0][1], ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(p[0][0], p[0][1]);
    // Smooth curves through the midpoints, so fast handwriting does not look jagged.
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i][0] + p[i + 1][0]) / 2,
        my = (p[i][1] + p[i + 1][1]) / 2;
      ctx.quadraticCurveTo(p[i][0], p[i][1], mx, my);
    }
    ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawItem(ctx: CanvasRenderingContext2D, it: Item) {
  if (it.kind === 'stroke') return drawStroke(ctx, it);
  ctx.save();
  ctx.fillStyle = it.color;
  ctx.font = `600 ${it.size}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  it.text.split('\n').forEach((ln, i) => ctx.fillText(ln, it.x, it.y + i * it.size * 1.25));
  ctx.restore();
}

/** Draws a whole sheet. `redraw` is called again once an imported page picture has loaded. */
export function renderSheet(ctx: CanvasRenderingContext2D, sheet: Sheet, redraw: () => void, extra?: (ctx: CanvasRenderingContext2D) => void) {
  const scale = ctx.canvas.width / BW;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  drawPaper(ctx, sheet.paper);
  if (sheet.image) {
    const img = pageImage(sheet.image, redraw);
    if (img) {
      // Fit the page inside the board, centred.
      const r = Math.min(BW / img.naturalWidth, BH / img.naturalHeight);
      const w = img.naturalWidth * r,
        h = img.naturalHeight * r;
      ctx.drawImage(img, (BW - w) / 2, (BH - h) / 2, w, h);
    }
  }
  for (const it of sheet.items) drawItem(ctx, it);
  extra?.(ctx);
}

/** Distance from a point to a stroke, for the eraser. */
export function hits(it: Item, x: number, y: number, r: number) {
  if (it.kind === 'text') {
    const lines = it.text.split('\n');
    const w = Math.max(...lines.map((l) => l.length)) * it.size * 0.55;
    return x >= it.x - r && x <= it.x + w + r && y >= it.y - r && y <= it.y + lines.length * it.size * 1.25 + r;
  }
  const rr = r + (it.tool === 'hl' ? it.width * 2 : it.width / 2);
  for (const [px, py] of it.points) if ((px - x) ** 2 + (py - y) ** 2 <= rr * rr) return true;
  return false;
}
