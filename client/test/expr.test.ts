import { describe, expect, it } from 'vitest';
import { compile, sample } from '../src/work/expr';

const f = (s: string) => {
  const c = compile(s);
  if (!c.ok) throw new Error(c.error);
  return c.f;
};

describe('graph expressions', () => {
  it('follows the usual order of operations', () => {
    expect(f('1 + 2 * 3')(0)).toBe(7);
    expect(f('2^3^2')(0)).toBe(512);
    expect(f('-x^2')(3)).toBe(-9);
    expect(f('(x + 1)(x - 1)')(3)).toBe(8);
    expect(f('10 / 4 / 5')(0)).toBe(0.5);
  });
  it('reads the way students write', () => {
    expect(f('y = 2x + 3')(2)).toBe(7);
    expect(f('f(x) = 3(x-1)')(2)).toBe(3);
    expect(f('x²')(4)).toBe(16);
    expect(f('2 × x − 1')(2)).toBe(3);
    expect(f('sin x')(Math.PI / 2)).toBeCloseTo(1);
    expect(f('2sin(x)')(Math.PI / 2)).toBeCloseTo(2);
    expect(f('2pi')(0)).toBeCloseTo(2 * Math.PI);
    expect(f('xsinx')(Math.PI / 2)).toBeCloseTo(Math.PI / 2);
    expect(f('sqrt(x) + abs(-2)')(9)).toBe(5);
    expect(f('e^x')(1)).toBeCloseTo(Math.E);
  });
  it('rejects anything that is not maths', () => {
    for (const bad of ['', 'alert(1)', 'x +', '(x + 1', 'constructor', 'x; y', '2 $ 3', 'a + b'])
      expect(compile(bad).ok, bad).toBe(false);
  });
  it('breaks the curve at asymptotes', () => {
    const segs = sample(f('1/x'), -5, 5, -5, 5, 200);
    expect(segs.length).toBe(2);
    expect(segs.every((s) => s.every(([x]) => x !== 0))).toBe(true);
  });
});
