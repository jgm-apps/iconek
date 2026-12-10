import { describe, expect, it } from 'vitest';
import { safeLatex } from '../src/work/latex';

describe('safeLatex', () => {
  it('removes MathLive commands that add HTML attributes or links', () => {
    expect(safeLatex('\\htmlStyle{position:fixed;inset:0}{x}')).toBe('{position:fixed;inset:0}{x}');
    expect(safeLatex('a+\\class{c}{b}+\\cssId{i}{d}+\\htmlData{k=v}{e}+\\href{https://x.y}{f}')).not.toMatch(/\\\\(class|cssId|htmlData|href)/);
  });
  it('keeps ordinary maths', () => {
    expect(safeLatex('\\frac{1}{2}+\\sqrt{x}\\cdot\\classical')).toBe('\\frac{1}{2}+\\sqrt{x}\\cdot\\classical');
  });
});
