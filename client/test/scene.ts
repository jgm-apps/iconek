/**
 * Draws synthetic "classroom" images: response cards held at different angles, sizes and
 * perspectives on a noisy background. Used to test recognition without real photos, and to make
 * a fake camera video for browser tests.
 */
import QRCode from 'qrcode';

export interface CardPlacement {
  code: string;
  /** Centre of the card in the image. */
  cx: number;
  cy: number;
  /** Card width in pixels (the QR is about 70% of it). */
  size: number;
  /** Letter that should be on top. */
  letter: 'A' | 'B' | 'C' | 'D';
  /** Extra tilt in degrees (positive = clockwise). */
  tilt?: number;
  /** 0..0.4: how much narrower the top of the card looks (camera looking up at it). */
  keystone?: number;
}

type Mat = number[];

/** Homography mapping the unit square (0,0)(1,0)(1,1)(0,1) to the quad p0..p3. */
function squareToQuad(p: [number, number][]): Mat {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  const dx1 = x1 - x2,
    dx2 = x3 - x2,
    dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2,
    dy2 = y3 - y2,
    dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

function invert(m: Mat): Mat {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h,
    B = -(d * i - f * g),
    C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

const ROT: Record<CardPlacement['letter'], number> = { A: 0, D: 90, C: 180, B: 270 };

export function renderScene(width: number, height: number, cards: CardPlacement[], seed = 1) {
  const data = new Uint8ClampedArray(width * height * 4);
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  // Background: soft gradient with noise (a classroom wall).
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const base = 120 + 50 * (x / width) - 30 * (y / height) + (rand() - 0.5) * 30;
      data[i] = base * 0.95;
      data[i + 1] = base * 0.9;
      data[i + 2] = base * 0.8;
      data[i + 3] = 255;
    }
  for (const c of cards) {
    const q = QRCode.create(`IB${c.code}`, { errorCorrectionLevel: 'H' });
    const n = q.modules.size;
    const qrFrac = 0.7;
    const angle = ((ROT[c.letter] + (c.tilt ?? 0)) * Math.PI) / 180;
    const k = c.keystone ?? 0;
    const half = c.size / 2;
    // Card corners before rotation (TL, TR, BR, BL), with keystone narrowing the top edge.
    const local: [number, number][] = [
      [-half * (1 - k), -half],
      [half * (1 - k), -half],
      [half, half],
      [-half, half],
    ];
    const quad = local.map(([x, y]) => [c.cx + x * Math.cos(angle) - y * Math.sin(angle), c.cy + x * Math.sin(angle) + y * Math.cos(angle)] as [number, number]);
    const H = squareToQuad(quad);
    const Hi = invert(H);
    const xs = quad.map((p) => p[0]);
    const ys = quad.map((p) => p[1]);
    const light = 0.85 + rand() * 0.15;
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(height, Math.ceil(Math.max(...ys))); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(width, Math.ceil(Math.max(...xs))); x++) {
        const w = Hi[6] * x + Hi[7] * y + Hi[8];
        const u = (Hi[0] * x + Hi[1] * y + Hi[2]) / w;
        const v = (Hi[3] * x + Hi[4] * y + Hi[5]) / w;
        if (u < 0 || v < 0 || u > 1 || v > 1) continue;
        let dark = false;
        const qu = (u - (1 - qrFrac) / 2) / qrFrac;
        const qv = (v - (1 - qrFrac) / 2) / qrFrac;
        if (qu >= 0 && qv >= 0 && qu < 1 && qv < 1) {
          const mi = Math.floor(qu * n);
          const mj = Math.floor(qv * n);
          dark = q.modules.get(mj, mi) === 1 || (q.modules.get(mj, mi) as unknown) === true;
        }
        const i = (y * width + x) * 4;
        const val = (dark ? 25 : 245) * light + (rand() - 0.5) * 12;
        data[i] = data[i + 1] = data[i + 2] = val;
      }
  }
  return { data, width, height };
}

/** Light blur, like a slightly out-of-focus phone camera. */
export function blur(img: { data: Uint8ClampedArray; width: number; height: number }) {
  const { data, width, height } = img;
  const out = new Uint8ClampedArray(data);
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++)
      for (let ch = 0; ch < 3; ch++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += data[((y + dy) * width + x + dx) * 4 + ch];
        out[(y * width + x) * 4 + ch] = sum / 9;
      }
  return { data: out, width, height };
}
