/**
 * Formulas come from students, and MathLive's HTML commands can add classes, ids and inline styles
 * (for example a full-screen overlay on the teacher's monitor). Those commands are removed before
 * showing a formula; their arguments then show as plain text.
 */
export function safeLatex(latex: string) {
  return latex.replace(/\\(htmlStyle|htmlData|htmlId|cssId|class|style|href|url|includegraphics)(?![A-Za-z])/g, '');
}
