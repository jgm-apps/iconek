/**
 * Recognition of QR response cards, using the same decoder (zxing-wasm) the phone uses,
 * on synthetic classroom images with many cards at different angles, sizes and perspectives.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { cardCode, letterFromCorners, recognize, StableReader, type Letter } from '../src/cards/recognize';
import { blur, renderScene, type CardPlacement } from './scene';

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const wasm = path.join(path.dirname(require.resolve('zxing-wasm/reader')), '..', '..', 'reader', 'zxing_reader.wasm');
  const binary = fs.readFileSync(fs.existsSync(wasm) ? wasm : path.resolve('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'));
  await prepareZXingModule({ overrides: { wasmBinary: binary.buffer.slice(binary.byteOffset, binary.byteOffset + binary.byteLength) as ArrayBuffer }, fireImmediately: true });
});

const scan = async (img: { data: Uint8ClampedArray; width: number; height: number }) =>
  recognize(
    (await readBarcodes({ ...img, colorSpace: 'srgb' } as ImageData, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 255 })) as never,
  );

const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = (i: number) => Array.from({ length: 6 }, (_, k) => ALPH[(i * 7 + k * 13 + i * k) % ALPH.length]).join('');
const LET: Letter[] = ['A', 'B', 'C', 'D'];

describe('card text and orientation', () => {
  it('recognises only our card codes', () => {
    expect(cardCode('IBK7MP3X')).toBe('K7MP3X');
    expect(cardCode('ib k7mp3x')).toBeNull();
    expect(cardCode('https://example.com')).toBeNull();
  });

  it('maps every turn of the card to its letter, and rejects diagonals', () => {
    // An upright card: top-left corner is up and to the left.
    const square = (rot: number) => {
      const r = (rot * Math.PI) / 180;
      const p = (x: number, y: number) => ({ x: x * Math.cos(r) - y * Math.sin(r), y: x * Math.sin(r) + y * Math.cos(r) });
      return { topLeft: p(-1, -1), topRight: p(1, -1), bottomRight: p(1, 1), bottomLeft: p(-1, 1) };
    };
    expect(letterFromCorners(square(0))?.letter).toBe('A');
    expect(letterFromCorners(square(90))?.letter).toBe('D'); // turned clockwise: D edge on top
    expect(letterFromCorners(square(180))?.letter).toBe('C');
    expect(letterFromCorners(square(270))?.letter).toBe('B');
    expect(letterFromCorners(square(20))?.letter).toBe('A');
    expect(letterFromCorners(square(45))).toBeNull();
  });
});

describe('scanning a classroom', () => {
  it('reads 24 cards in one 1080p frame with tilt, perspective and blur', async () => {
    const cards: CardPlacement[] = [];
    for (let i = 0; i < 24; i++) {
      const col = i % 6;
      const row = Math.floor(i / 6);
      cards.push({
        code: code(i),
        cx: 170 + col * 315 + ((i * 37) % 40) - 20,
        cy: 150 + row * 260 + ((i * 53) % 30) - 15,
        size: 150 - row * 14 + (i % 3) * 6, // back rows are smaller
        letter: LET[(i * 3 + 1) % 4],
        tilt: ((i * 17) % 25) - 12,
        keystone: (i % 4) * 0.06,
      });
    }
    const img = blur(renderScene(1920, 1080, cards, 7));
    const t0 = performance.now();
    const found = await scan(img);
    const ms = performance.now() - t0;
    const byCode = new Map(found.map((d) => [d.code, d.letter]));
    const correct = cards.filter((c) => byCode.get(c.code) === c.letter).length;
    const wrong = cards.filter((c) => byCode.has(c.code) && byCode.get(c.code) !== c.letter).length;
    console.log(`read ${byCode.size}/24 cards, ${correct} correct, ${wrong} wrong, in ${Math.round(ms)} ms`);
    expect(wrong).toBe(0); // a misread answer is worse than a missed card
    expect(correct).toBeGreaterThanOrEqual(23);
  });

  it('never counts a card held diagonally, and ignores other QR codes', async () => {
    const img = renderScene(
      1200,
      600,
      [
        { code: code(1), cx: 250, cy: 300, size: 260, letter: 'B', tilt: 45 },
        { code: code(2), cx: 850, cy: 300, size: 260, letter: 'C', tilt: 5 },
      ],
      3,
    );
    const found = await scan(img);
    expect(found.map((d) => [d.code, d.letter])).toEqual([[code(2), 'C']]);
  });

  it('confirms an answer only after it is seen twice the same way', () => {
    const r = new StableReader(2);
    const det = (letter: Letter) => [{ code: 'AAAAAA', letter, corners: {} as never, size: 100, skew: 0 }];
    expect(r.push(det('A'))).toEqual([]);
    expect(r.push(det('A'))).toEqual([{ code: 'AAAAAA', letter: 'A' }]);
    expect(r.push(det('A'))).toEqual([]);
    expect(r.push(det('B'))).toEqual([]); // turning the card: not yet
    expect(r.push(det('B'))).toEqual([{ code: 'AAAAAA', letter: 'B' }]);
  });
});
