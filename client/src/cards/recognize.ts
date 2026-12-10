/**
 * QR response cards: turning detected QR codes into "which student, which answer".
 *
 * Each card holds one QR code with the text "IB" + a 6-character card code. Answer letters are
 * printed on the four edges: A on top, B on the right, C at the bottom, D on the left. A student
 * answers by turning the card so their letter is at the top. The QR decoder reports the code's
 * corners in the code's own orientation (its top-left finder pattern is always "topLeft"), so the
 * direction of the code's "up" in the camera image tells us which edge is currently on top.
 */

export type Letter = 'A' | 'B' | 'C' | 'D';
export const LETTERS: Letter[] = ['A', 'B', 'C', 'D'];

export interface Point {
  x: number;
  y: number;
}
export interface Corners {
  topLeft: Point;
  topRight: Point;
  bottomRight: Point;
  bottomLeft: Point;
}

export interface Detection {
  code: string;
  letter: Letter;
  corners: Corners;
  /** Size of the code in the image (pixels), used to prefer the clearest view of a card. */
  size: number;
  /** How far the card is turned from upright for its letter, in degrees (0 = perfectly straight). */
  skew: number;
}

const CARD_TEXT = /^IB([0-9A-Z]{6})$/;

/** Returns the card code from a QR text, or null if it is not one of our cards. */
export function cardCode(text: string): string | null {
  const m = text.trim().toUpperCase().match(CARD_TEXT);
  return m ? m[1] : null;
}

/**
 * Which letter is at the top. The "up" vector runs from the code's bottom-left to its top-left corner.
 * Image y grows downwards. Up pointing up → A; pointing left → B (card turned anticlockwise);
 * pointing down → C; pointing right → D (card turned clockwise).
 * Returns null when the card is held diagonally (more than `maxSkew` degrees from any letter), so an
 * ambiguous tilt never counts as an answer.
 */
export function letterFromCorners(c: Corners, maxSkew = 30): { letter: Letter; skew: number } | null {
  const ux = c.topLeft.x - c.bottomLeft.x + (c.topRight.x - c.bottomRight.x);
  const uy = c.topLeft.y - c.bottomLeft.y + (c.topRight.y - c.bottomRight.y);
  if (!ux && !uy) return null;
  // Angle of "up" measured clockwise from image-up, 0..360.
  const angle = ((Math.atan2(ux, -uy) * 180) / Math.PI + 360) % 360;
  const index = Math.round(angle / 90) % 4; // 0 up, 1 right, 2 down, 3 left
  const skew = Math.abs(angle - Math.round(angle / 90) * 90);
  if (skew > maxSkew) return null;
  const byDirection: Letter[] = ['A', 'D', 'C', 'B'];
  return { letter: byDirection[index], skew };
}

function sizeOf(c: Corners) {
  const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  return (d(c.topLeft, c.topRight) + d(c.topRight, c.bottomRight) + d(c.bottomRight, c.bottomLeft) + d(c.bottomLeft, c.topLeft)) / 4;
}

/** Converts decoder results into card detections: one per card, ignoring other QR codes and diagonal cards. */
export function recognize(results: { text: string; isValid?: boolean; position: Corners }[], maxSkew = 30): Detection[] {
  const best = new Map<string, Detection>();
  for (const r of results) {
    if (r.isValid === false) continue;
    const code = cardCode(r.text);
    if (!code) continue;
    const l = letterFromCorners(r.position, maxSkew);
    if (!l) continue;
    const d: Detection = { code, letter: l.letter, corners: r.position, size: sizeOf(r.position), skew: l.skew };
    const prev = best.get(code);
    if (!prev || d.size > prev.size) best.set(code, d);
  }
  return [...best.values()];
}

/**
 * Keeps answers steady while scanning a moving classroom: a card's answer is accepted after it has
 * been read the same way in `confirmFrames` frames, so a card caught mid-turn does not count.
 */
export class StableReader {
  private pending = new Map<string, { letter: Letter; count: number }>();
  readonly accepted = new Map<string, Letter>();
  constructor(private confirmFrames = 2) {}

  /** Feeds one frame; returns the cards whose accepted answer is new or changed. */
  push(detections: Detection[]): { code: string; letter: Letter }[] {
    const changed: { code: string; letter: Letter }[] = [];
    for (const d of detections) {
      const p = this.pending.get(d.code);
      const count = p && p.letter === d.letter ? p.count + 1 : 1;
      this.pending.set(d.code, { letter: d.letter, count });
      if (count >= this.confirmFrames && this.accepted.get(d.code) !== d.letter) {
        this.accepted.set(d.code, d.letter);
        changed.push({ code: d.code, letter: d.letter });
      }
    }
    return changed;
  }

  /** For a single photo: accept everything immediately. */
  acceptAll(detections: Detection[]) {
    const changed: { code: string; letter: Letter }[] = [];
    for (const d of detections)
      if (this.accepted.get(d.code) !== d.letter) {
        this.accepted.set(d.code, d.letter);
        changed.push({ code: d.code, letter: d.letter });
      }
    return changed;
  }

  reset() {
    this.pending.clear();
    this.accepted.clear();
  }
}
