import type { CSSProperties } from 'react';
import type { Background } from './model';

/** Paper backgrounds (lined, squared, graph, dots) drawn with CSS, scaled to the page width. */
export function patternStyle(bg: Background, scale: number): CSSProperties {
  const u = (n: number) => `${(n * scale).toFixed(2)}px`;
  switch (bg) {
    case 'lined':
      return {
        backgroundImage: `linear-gradient(to bottom, transparent ${u(31)}, #bfd3ea ${u(31)}, #bfd3ea ${u(32)}), linear-gradient(to right, transparent ${u(80)}, #f2b8c0 ${u(80)}, #f2b8c0 ${u(82)}, transparent ${u(82)})`,
        backgroundSize: `100% ${u(32)}, 100% 100%`,
        backgroundPosition: `0 ${u(60)}, 0 0`,
        backgroundRepeat: 'repeat-y, no-repeat',
      };
    case 'grid':
      return {
        backgroundImage: 'linear-gradient(#d5e0ec 1px, transparent 1px), linear-gradient(90deg, #d5e0ec 1px, transparent 1px)',
        backgroundSize: `${u(40)} ${u(40)}`,
      };
    case 'graph':
      return {
        backgroundImage:
          'linear-gradient(#9fbcd9 1px, transparent 1px), linear-gradient(90deg, #9fbcd9 1px, transparent 1px), linear-gradient(#dde8f3 1px, transparent 1px), linear-gradient(90deg, #dde8f3 1px, transparent 1px)',
        backgroundSize: `${u(100)} ${u(100)}, ${u(100)} ${u(100)}, ${u(20)} ${u(20)}, ${u(20)} ${u(20)}`,
      };
    case 'dots':
      return { backgroundImage: 'radial-gradient(circle, #9aa9bb 1.2px, transparent 1.4px)', backgroundSize: `${u(30)} ${u(30)}` };
    default:
      return {};
  }
}

