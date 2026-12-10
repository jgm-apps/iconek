import { safeLatex } from './latex';
import 'mathlive/fonts.css';
import 'mathlive/static.css';
import { convertLatexToMarkup, convertLatexToSpeakableText, MathfieldElement } from 'mathlive';
import { useEffect, useMemo, useRef } from 'react';

// Fonts are bundled with the app (no outside requests) and typing makes no sounds.
MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

// Let the rest of the page make room for the on-screen maths keyboard (see --mlk-height in styles.css).
if (typeof window !== 'undefined' && window.mathVirtualKeyboard) {
  const kb = window.mathVirtualKeyboard;
  const update = () => document.documentElement.style.setProperty('--mlk-height', `${kb.visible ? Math.round(kb.boundingRect.height) : 0}px`);
  kb.addEventListener('geometrychange', update);
  kb.addEventListener('virtual-keyboard-toggle', update);
}

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'math-field': DetailedHTMLProps<HTMLAttributes<MathfieldElement>, MathfieldElement>;
    }
  }
}

/** Shows a formula (read only). */
export function MathView({ latex, className, style }: { latex: string; className?: string; style?: React.CSSProperties }) {
  const html = useMemo(() => {
    try {
      return convertLatexToMarkup(safeLatex(latex) || '\\square', { defaultMode: 'math' } as never);
    } catch {
      return '';
    }
  }, [latex]);
  const spoken = useMemo(() => {
    try {
      // MathLive's speech has SSML pauses and quotes around letters; screen readers want plain words.
      return convertLatexToSpeakableText(safeLatex(latex))
        .replace(/<[^>]+>/g, ' ')
        .replace(/'([A-Za-z])'/g, '$1')
        .replace(/\s+([,.])/g, '$1')
        .replace(/\s+/g, ' ')
        .replace(/[\s,]+$/, '')
        .trim();
    } catch {
      return latex;
    }
  }, [latex]);
  // Screen readers get the formula in words; the drawn version is hidden from them.
  return <span className={className} style={style} role="img" aria-label={spoken} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** A formula editor with the on-screen maths keyboard. */
export function MathInput({ value, onChange, autoFocus, label }: { value: string; onChange(v: string): void; autoFocus?: boolean; label?: string }) {
  const ref = useRef<MathfieldElement>(null);
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    const mf = ref.current!;
    if (mf.value !== value) mf.value = value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  useEffect(() => {
    const mf = ref.current!;
    mf.smartFence = true;
    mf.mathVirtualKeyboardPolicy = 'auto';
    // The context menu offers computation features that are not part of this app.
    mf.menuItems = [];
    const onInput = () => cb.current(mf.value);
    mf.addEventListener('input', onInput);
    if (autoFocus) setTimeout(() => mf.focus(), 50);
    return () => {
      mf.removeEventListener('input', onInput);
      // Close the on-screen keyboard together with the editor.
      window.mathVirtualKeyboard?.hide();
    };
  }, [autoFocus]);
  return <math-field ref={ref} className="math-input" aria-label={label ?? 'Formula'} />;
}
