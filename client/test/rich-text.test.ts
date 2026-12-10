import { describe, expect, it } from 'vitest';
import { hasMath, plainText, splitMath } from '../src/questions/RichText';

describe('equations in question text', () => {
  it('splits text and $…$ maths', () => {
    expect(splitMath('Solve $x^2-4=0$ for $x$.')).toEqual([
      { math: false, text: 'Solve ' },
      { math: true, text: 'x^2-4=0' },
      { math: false, text: ' for ' },
      { math: true, text: 'x' },
      { math: false, text: '.' },
    ]);
  });
  it('keeps escaped and unmatched dollar signs as text', () => {
    expect(hasMath('It costs \\$5 and \\$7')).toBe(false);
    expect(plainText('It costs \\$5')).toBe('It costs $5');
    expect(hasMath('Only one $ sign')).toBe(false);
    expect(hasMath('$\\frac{1}{2}$')).toBe(true);
  });
  it('gives plain text for labels', () => {
    expect(plainText('Is $\\frac{1}{2}$ bigger?')).toBe('Is \\frac{1}{2} bigger?');
  });
});
