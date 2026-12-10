/**
 * Question text with equations. Teachers write maths between dollar signs, e.g. "Solve $x^2-4=0$",
 * usually with the Equation button in the editor. A real dollar sign is written as \$.
 * The maths renderer loads only when a text actually contains an equation.
 */
import { lazy, Suspense, useRef, useState } from 'react';
import { Button, Modal } from '../components/ui';

const LazyMathView = lazy(() => import('../work/math').then((m) => ({ default: m.MathView })));
const LazyMathInput = lazy(() => import('../work/math').then((m) => ({ default: m.MathInput })));

export type Part = { math: boolean; text: string };

/** Splits "a $x^2$ b" into text and maths parts. */
export function splitMath(text: string): Part[] {
  const out: Part[] = [];
  const re = /(?<!\\)\$((?:[^$\\]|\\.)+?)(?<!\\)\$/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ math: false, text: text.slice(last, m.index) });
    out.push({ math: true, text: m[1].trim() });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ math: false, text: text.slice(last) });
  return out.map((p) => (p.math ? p : { ...p, text: p.text.replace(/\\\$/g, '$') }));
}

export const hasMath = (text: string | null | undefined) => !!text && splitMath(text).some((p) => p.math);

/** For places that can only show plain text (titles, labels, exports): equations stay as typed. */
export function plainText(text: string | null | undefined) {
  if (!text) return '';
  return splitMath(text)
    .map((p) => p.text)
    .join('');
}

export function RichText({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  if (!text.includes('$')) return <>{text}</>;
  return (
    <>
      {splitMath(text).map((p, i) =>
        p.math ? (
          <Suspense key={i} fallback={<code>{p.text}</code>}>
            <LazyMathView latex={p.text} className="inline-math" />
          </Suspense>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/**
 * "Equation" button for a text field: opens the formula editor (with the on-screen maths keyboard)
 * and puts $…$ into the field where the cursor was.
 */
export function EquationButton({ fieldId, value, onChange, small }: { fieldId: string; value: string; onChange(v: string): void; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const [latex, setLatex] = useState('');
  const at = useRef<[number, number]>([value.length, value.length]);
  const begin = () => {
    const el = document.getElementById(fieldId) as HTMLInputElement | HTMLTextAreaElement | null;
    at.current = el && el.selectionStart !== null ? [el.selectionStart, el.selectionEnd ?? el.selectionStart] : [value.length, value.length];
    setLatex('');
    setOpen(true);
  };
  const insert = () => {
    const tex = latex.trim();
    if (tex) {
      const [a, b] = at.current;
      const before = value.slice(0, a);
      const after = value.slice(b);
      const snippet = `${before && !/\s$/.test(before) ? ' ' : ''}$${tex}$${after && !/^\s/.test(after) ? ' ' : ''}`;
      onChange(before + snippet + after);
      setTimeout(() => {
        const el = document.getElementById(fieldId) as HTMLInputElement | null;
        el?.focus();
        const pos = (before + snippet).length;
        el?.setSelectionRange(pos, pos);
      }, 0);
    }
    setOpen(false);
  };
  return (
    <>
      <Button type="button" size="sm" variant="ghost" icon="sigma" onClick={begin} aria-label="Insert an equation" title="Insert an equation">
        {small ? undefined : 'Equation'}
      </Button>
      {open && (
        <Modal
          title="Insert an equation"
          description="Type with the keyboard or the on-screen maths keys. Fractions: /, powers: ^, square root: sqrt."
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={insert} disabled={!latex.trim()}>
                Insert
              </Button>
            </>
          }
        >
          <Suspense fallback={<p className="muted">Loading the formula editor…</p>}>
            <LazyMathInput value={latex} onChange={setLatex} autoFocus label="Equation" />
          </Suspense>
          {latex.trim() && (
            <p className="small muted" style={{ marginTop: 10 }}>
              In the text it appears as <code>${latex.trim()}$</code>
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
