/**
 * Builds a fake camera video (.y4m, for Chrome's --use-file-for-fake-video-capture) and a PNG photo
 * of a classroom holding up response cards. Usage: tsx test/make-scene.ts <cards.json> <out-dir>
 * cards.json: [{ "code": "ABC123", "letter": "B" }, ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { blur, renderScene, type CardPlacement } from './scene';

const [, , cardsFile, outDir] = process.argv;
const specs = JSON.parse(fs.readFileSync(cardsFile, 'utf8')) as { code: string; letter: CardPlacement['letter'] }[];
const W = 1280;
const H = 720;
const placements: CardPlacement[] = specs.map((s, i) => ({
  code: s.code,
  letter: s.letter,
  cx: 200 + (i % 4) * 290,
  cy: 220 + Math.floor(i / 4) * 300,
  size: 190 - Math.floor(i / 4) * 20,
  tilt: ((i * 11) % 17) - 8,
  keystone: (i % 3) * 0.05,
}));

function rgbaFrame(seed: number) {
  return blur(renderScene(W, H, placements.map((p) => ({ ...p, cx: p.cx + Math.sin(seed / 3) * 6, cy: p.cy + Math.cos(seed / 4) * 4 })), seed));
}

// Y4M (4:2:0)
const frames = 12;
const fd = fs.openSync(path.join(outDir, 'classroom.y4m'), 'w');
fs.writeSync(fd, `YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`);
for (let f = 0; f < frames; f++) {
  const { data } = rgbaFrame(f + 1);
  const Y = Buffer.alloc(W * H);
  const U = Buffer.alloc((W / 2) * (H / 2));
  const V = Buffer.alloc((W / 2) * (H / 2));
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    Y[i] = Math.max(0, Math.min(255, 0.299 * r + 0.587 * g + 0.114 * b));
  }
  for (let y = 0; y < H / 2; y++)
    for (let x = 0; x < W / 2; x++) {
      const i = (y * 2 * W + x * 2) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      U[y * (W / 2) + x] = Math.max(0, Math.min(255, 128 - 0.168736 * r - 0.331264 * g + 0.5 * b));
      V[y * (W / 2) + x] = Math.max(0, Math.min(255, 128 + 0.5 * r - 0.418688 * g - 0.081312 * b));
    }
  fs.writeSync(fd, 'FRAME\n');
  fs.writeSync(fd, Y);
  fs.writeSync(fd, U);
  fs.writeSync(fd, V);
}
fs.closeSync(fd);

// PNG photo (same scene)
const { data } = rgbaFrame(1);
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0;
  Buffer.from(data.buffer, y * W * 4, W * 4).copy(raw, y * (W * 4 + 1) + 1);
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, body: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type), body]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(tb));
  return Buffer.concat([len, tb, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8;
ihdr[9] = 6;
fs.writeFileSync(
  path.join(outDir, 'classroom.png'),
  Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]),
);
console.log('scene written');
