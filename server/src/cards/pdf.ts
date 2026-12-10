/**
 * Printable QR response cards as a PDF. The QR code is drawn as vector squares, so it prints
 * sharply at any size. Letters A–D sit on the four edges, each facing outwards so it reads the
 * right way up when that edge is at the top.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';

export interface PrintCard {
  number: number;
  code: string;
  studentName: string | null;
}

export type Layout = 1 | 2 | 4;

const here = path.dirname(fileURLToPath(import.meta.url));
export function fontPath(name: string) {
  // Works from src/ (development) and dist/ (production).
  for (const base of [path.join(here, '..', '..', 'assets', 'fonts'), path.join(process.cwd(), 'assets', 'fonts')]) {
    const p = path.join(base, name);
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`Font ${name} not found`);
}

const A4: [number, number] = [595.28, 841.89];
const INK = rgb(0.05, 0.07, 0.12);
const GREY = rgb(0.45, 0.48, 0.55);

function drawQr(page: PDFPage, text: string, x: number, y: number, side: number) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'H' });
  const n = qr.modules.size;
  const m = side / n;
  for (let row = 0; row < n; row++) {
    let col = 0;
    while (col < n) {
      if (!qr.modules.get(row, col)) {
        col++;
        continue;
      }
      let end = col;
      while (end + 1 < n && qr.modules.get(row, end + 1)) end++;
      // Slight overlap avoids hairline gaps between squares in some PDF viewers.
      page.drawRectangle({ x: x + col * m, y: y + side - (row + 1) * m, width: (end - col + 1) * m + 0.15, height: m + 0.15, color: INK });
      col = end + 1;
    }
  }
}

/** Text centred on (cx, cy) and rotated by `rot` degrees (anticlockwise). */
function centredText(page: PDFPage, text: string, font: PDFFont, size: number, cx: number, cy: number, rot: number, color = INK) {
  const w = font.widthOfTextAtSize(text, size);
  const h = font.heightAtSize(size) * 0.72;
  const r = (rot * Math.PI) / 180;
  // Offset from the centre to the text origin (bottom-left of the text box), rotated.
  const ox = -w / 2;
  const oy = -h / 2;
  page.drawText(text, {
    x: cx + ox * Math.cos(r) - oy * Math.sin(r),
    y: cy + ox * Math.sin(r) + oy * Math.cos(r),
    size,
    font,
    color,
    rotate: degrees(rot),
  });
}

function drawCard(page: PDFPage, card: PrintCard, x: number, y: number, w: number, h: number, bold: PDFFont, regular: PDFFont) {
  const S = Math.min(w, h) * 0.92;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const Q = S * 0.6;
  drawQr(page, `IB${card.code}`, cx - Q / 2, cy - Q / 2, Q);
  const letterSize = S * 0.075;
  const gap = Q / 2 + S * 0.11; // well outside the QR's quiet zone
  const label = `${card.number}${card.studentName ? ` · ${card.studentName}` : ''}`;
  const labelSize = Math.max(6.5, S * 0.03);
  const labelGap = gap + letterSize * 0.95;
  // Rotation that makes each edge's text upright when that edge is at the top.
  const edges: [string, number, number, number][] = [
    ['A', 0, 1, 0],
    ['B', 1, 0, -90],
    ['C', 0, -1, 180],
    ['D', -1, 0, 90],
  ];
  for (const [letter, dx, dy, rot] of edges) {
    centredText(page, letter, bold, letterSize, cx + dx * gap, cy + dy * gap, rot);
    centredText(page, label, regular, labelSize, cx + dx * labelGap, cy + dy * labelGap, rot, GREY);
  }
}

export async function cardsPdf(cards: PrintCard[], layout: Layout, title: string) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(title);
  doc.setCreator('Conek');
  const bold = await doc.embedFont(fs.readFileSync(fontPath('DejaVuSans-Bold.ttf')), { subset: true });
  const regular = await doc.embedFont(fs.readFileSync(fontPath('DejaVuSans.ttf')), { subset: true });
  const [PW, PH] = A4;
  const margin = 24;
  const cells: [number, number, number, number][] =
    layout === 1
      ? [[margin, margin, PW - 2 * margin, PH - 2 * margin]]
      : layout === 2
        ? [
            [margin, PH / 2, PW - 2 * margin, PH / 2 - margin],
            [margin, margin, PW - 2 * margin, PH / 2 - margin],
          ]
        : [
            [margin, PH / 2, PW / 2 - margin, PH / 2 - margin],
            [PW / 2, PH / 2, PW / 2 - margin, PH / 2 - margin],
            [margin, margin, PW / 2 - margin, PH / 2 - margin],
            [PW / 2, margin, PW / 2 - margin, PH / 2 - margin],
          ];
  for (let i = 0; i < cards.length; i += layout) {
    const page = doc.addPage(A4);
    if (layout > 1) {
      // Dashed cut lines.
      const dash = { dashArray: [4, 4], thickness: 0.5, color: rgb(0.7, 0.72, 0.76) };
      page.drawLine({ start: { x: margin, y: PH / 2 }, end: { x: PW - margin, y: PH / 2 }, ...dash });
      if (layout === 4) page.drawLine({ start: { x: PW / 2, y: margin }, end: { x: PW / 2, y: PH - margin }, ...dash });
    }
    cards.slice(i, i + layout).forEach((c, k) => drawCard(page, c, ...cells[k], bold, regular));
  }
  return Buffer.from(await doc.save());
}
