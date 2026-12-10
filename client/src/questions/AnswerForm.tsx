import { Icon } from '../components/Icon';
import { LETTERS, type Answer, type Choice, type StudentView } from './model';
import { DrawingPad, MathField, MathText, PhotoAnswer } from './ExtraAnswers';
import { RichText, plainText } from './RichText';

interface Props {
  view: StudentView;
  value: Answer | null;
  onChange(a: Answer): void;
  disabled?: boolean;
  /** The correct answer, once revealed. Highlights right and wrong parts. */
  answerKey?: Answer | null;
  /** Live lesson the answer belongs to (photos are stored with it). */
  sessionId?: number;
}

/** The answer area for every question type. Large touch targets; works with keyboard and screen readers. */
export function AnswerForm({ view, value, onChange, disabled, answerKey, sessionId }: Props) {
  const d = view.data;
  switch (view.type) {
    case 'mc':
    case 'ms':
    case 'poll': {
      const multiple = !!d.multiple;
      const selected: string[] = multiple ? value?.choices ?? [] : value?.choice ? [value.choice] : value?.choices ?? [];
      const keyIds: string[] | null = answerKey ? (answerKey.choice ? [answerKey.choice] : answerKey.choices ?? null) : null;
      const toggle = (id: string) => {
        if (view.type === 'mc') return onChange({ choice: id });
        if (!multiple) return onChange({ choices: [id] });
        onChange({ choices: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id] });
      };
      const hasImages = (d.choices as Choice[]).some((c) => c.imageUrl);
      return (
        <div className={`answer-choices ${hasImages ? 'with-images' : ''}`} role={multiple ? 'group' : 'radiogroup'} aria-label="Answer choices">
          {(d.choices as Choice[]).map((c, i) => {
            const on = selected.includes(c.id);
            const state = keyIds ? (keyIds.includes(c.id) ? 'right' : on ? 'wrong' : '') : '';
            return (
              <button
                key={c.id}
                type="button"
                className={`answer-choice c${i % 4} ${on ? 'on' : ''} ${state}`}
                role={multiple ? 'checkbox' : 'radio'}
                aria-checked={on}
                disabled={disabled}
                onClick={() => toggle(c.id)}
              >
                <span className="letter">{LETTERS[i]}</span>
                {c.imageUrl && <img src={c.imageUrl} alt={plainText(c.text) || `Picture ${LETTERS[i]}`} />}
                {c.text && <span className="txt"><RichText text={c.text} /></span>}
                {state === 'right' && <Icon name="check" size={18} />}
              </button>
            );
          })}
          {multiple && <p className="tiny muted">Choose all that apply.</p>}
        </div>
      );
    }
    case 'tf': {
      const keyVal = answerKey ? answerKey.value : undefined;
      return (
        <div className="answer-choices tf" role="radiogroup">
          {[true, false].map((v, i) => {
            const on = value?.value === v;
            const state = keyVal === undefined ? '' : keyVal === v ? 'right' : on ? 'wrong' : '';
            return (
              <button key={String(v)} type="button" role="radio" aria-checked={on} disabled={disabled} className={`answer-choice c${i} ${on ? 'on' : ''} ${state}`} onClick={() => onChange({ value: v })}>
                <span className="txt" style={{ fontSize: 18 }}>
                  {v ? 'True' : 'False'}
                </span>
              </button>
            );
          })}
        </div>
      );
    }
    case 'short':
      return (
        <>
          <input className="input answer-input" aria-label="Your answer" value={value?.text ?? ''} disabled={disabled} maxLength={300} onChange={(e) => onChange({ text: e.target.value })} placeholder="Type your answer" />
          {answerKey?.accepted && <KeyNote>Accepted: {(answerKey.accepted as string[]).join(' / ')}</KeyNote>}
        </>
      );
    case 'numeric':
      return (
        <>
          <div className="row">
            <input
              className="input answer-input"
              aria-label="Your number"
              inputMode="decimal"
              disabled={disabled}
              value={value?.raw ?? (value?.value ?? '')}
              onChange={(e) => {
                const raw = e.target.value.replace(',', '.');
                const n = Number(raw);
                onChange(raw.trim() !== '' && Number.isFinite(n) ? { value: n, raw: e.target.value } : { raw: e.target.value });
              }}
              placeholder="0"
              style={{ maxWidth: 220 }}
            />
            {d.unit && <span style={{ fontSize: 18, fontWeight: 600 }}>{d.unit}</span>}
          </div>
          {answerKey && (
            <KeyNote>
              Answer: {answerKey.value}
              {answerKey.tolerance ? ` ± ${answerKey.tolerance}` : ''} {answerKey.unit}
            </KeyNote>
          )}
        </>
      );
    case 'fill': {
      const blanks: string[] = value?.blanks ?? Array.from({ length: d.blanks }, () => '');
      const keyB: string[][] | null = answerKey?.blanks ?? null;
      return (
        <p className="fill-text">
          {(d.parts as string[]).map((part, i) => (
            <span key={i}>
              {part}
              {i < d.blanks && (
                <span className="fill-slot">
                  <input
                    className={`input fill-input ${keyB ? (keyB[i].some((k) => k.trim().toLowerCase() === (blanks[i] ?? '').trim().toLowerCase()) ? 'right' : 'wrong') : ''}`}
                    aria-label={`Blank ${i + 1}`}
                    disabled={disabled}
                    value={blanks[i] ?? ''}
                    size={Math.max(6, (blanks[i] ?? '').length + 2)}
                    onChange={(e) => {
                      const next = [...blanks];
                      next[i] = e.target.value;
                      onChange({ blanks: next });
                    }}
                  />
                  {keyB && <span className="fill-key">{keyB[i][0]}</span>}
                </span>
              )}
            </span>
          ))}
        </p>
      );
    }
    case 'matching': {
      const pairs: Record<string, string> = value?.pairs ?? {};
      return (
        <div className="stack" style={{ gap: 8 }}>
          {(d.left as { id: string; text: string }[]).map((l) => {
            const state = answerKey ? (pairs[l.id] === l.id ? 'right' : 'wrong') : '';
            return (
              <div key={l.id} className={`match-row ${state}`}>
                <span className="match-left"><RichText text={l.text} /></span>
                <span aria-hidden="true">→</span>
                <select
                  className="input"
                  aria-label={`Match for ${plainText(l.text)}`}
                  disabled={disabled}
                  value={pairs[l.id] ?? ''}
                  onChange={(e) => onChange({ pairs: { ...pairs, [l.id]: e.target.value } })}
                >
                  <option value="">Choose…</option>
                  {(d.right as { id: string; text: string }[]).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.text}
                    </option>
                  ))}
                </select>
                {answerKey && pairs[l.id] !== l.id && <span className="tiny" style={{ color: 'var(--green-700)' }}>✓ {(d.right as { id: string; text: string }[]).find((r) => r.id === l.id)?.text}</span>}
              </div>
            );
          })}
        </div>
      );
    }
    case 'ordering':
    case 'ranking': {
      const items = d.items as { id: string; text: string }[];
      const order: string[] = value?.order ?? items.map((i) => i.id);
      const move = (from: number, to: number) => {
        if (to < 0 || to >= order.length) return;
        const next = [...order];
        const [x] = next.splice(from, 1);
        next.splice(to, 0, x);
        onChange({ order: next });
      };
      const keyOrder: string[] | null = answerKey?.order ?? null;
      return (
        <ol className="order-list">
          {order.map((id, i) => {
            const it = items.find((x) => x.id === id)!;
            const state = keyOrder ? (keyOrder[i] === id ? 'right' : 'wrong') : '';
            return (
              <li key={id} className={state}>
                <span className="order-num">{i + 1}</span>
                <span style={{ flex: 1 }}><RichText text={it?.text} /></span>
                {keyOrder && state === 'wrong' && <span className="tiny" style={{ color: 'var(--green-700)' }}>should be #{keyOrder.indexOf(id) + 1}</span>}
                {!disabled && (
                  <>
                    <button type="button" className="btn btn-sm btn-ghost icon-btn" aria-label={`Move ${plainText(it?.text)} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                      <Icon name="up" size={16} />
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost icon-btn" aria-label={`Move ${plainText(it?.text)} down`} disabled={i === order.length - 1} onClick={() => move(i, i + 1)}>
                      <Icon name="down" size={16} />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      );
    }
    case 'categorize': {
      const placement: Record<string, string> = value?.placement ?? {};
      const cats = d.categories as { id: string; name: string }[];
      return (
        <div className="stack" style={{ gap: 8 }}>
          {(d.items as { id: string; text: string }[]).map((it) => {
            const state = answerKey ? (placement[it.id] === answerKey.placement[it.id] ? 'right' : 'wrong') : '';
            return (
              <div key={it.id} className={`cat-row ${state}`}>
                <span className="cat-item"><RichText text={it.text} /></span>
                <div className="segmented" role="radiogroup" aria-label={`Group for ${plainText(it.text)}`}>
                  {cats.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={placement[it.id] === c.id}
                      className={placement[it.id] === c.id ? 'on' : ''}
                      disabled={disabled}
                      onClick={() => onChange({ placement: { ...placement, [it.id]: c.id } })}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
                {answerKey && state === 'wrong' && <span className="tiny" style={{ color: 'var(--green-700)' }}>✓ {cats.find((c) => c.id === answerKey.placement[it.id])?.name}</span>}
              </div>
            );
          })}
        </div>
      );
    }
    case 'open':
      return (
        <textarea className="input" aria-label="Your answer" rows={5} maxLength={5000} disabled={disabled} value={value?.text ?? ''} onChange={(e) => onChange({ text: e.target.value })} placeholder="Write your answer" />
      );
    case 'exit':
      return (
        <div className="stack" style={{ gap: 10 }}>
          <textarea className="input" aria-label="Your answer" rows={4} maxLength={3000} disabled={disabled} value={value?.text ?? ''} onChange={(e) => onChange({ ...value, text: e.target.value })} placeholder="Write your answer" />
          {d.askConfidence && (
            <div>
              <p className="label" style={{ marginBottom: 6 }}>
                How confident do you feel about today's topic?
              </p>
              <div className="segmented" role="radiogroup" aria-label="Confidence">
                {['Not yet', 'A little', 'Mostly', 'Very'].map((l, i) => (
                  <button key={l} type="button" role="radio" aria-checked={value?.confidence === i + 1} className={value?.confidence === i + 1 ? 'on' : ''} disabled={disabled} onClick={() => onChange({ ...value, text: value?.text ?? '', confidence: i + 1 })}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    case 'wordcloud': {
      const words: string[] = value?.words ?? Array.from({ length: d.maxWords }, () => '');
      return (
        <div className="row wrap">
          {Array.from({ length: d.maxWords }, (_, i) => (
            <input
              key={i}
              className="input answer-input"
              style={{ maxWidth: 220 }}
              aria-label={`Word ${i + 1}`}
              maxLength={40}
              disabled={disabled}
              value={words[i] ?? ''}
              onChange={(e) => {
                const next = [...words];
                next[i] = e.target.value;
                onChange({ words: next });
              }}
              placeholder={d.maxWords > 1 ? `Word ${i + 1}` : 'One word'}
            />
          ))}
        </div>
      );
    }
    case 'drawing':
      return <DrawingPad strokes={value?.strokes ?? []} onChange={(strokes) => onChange({ strokes })} background={d.background} disabled={disabled} />;
    case 'math':
      return (
        <div className="stack" style={{ gap: 8 }}>
          {disabled ? (
            <div className="math-answer">{value?.latex ? <MathText latex={value.latex} /> : <span className="muted">No answer</span>}</div>
          ) : (
            <MathField value={value?.latex ?? ''} onChange={(latex) => onChange({ latex })} label="Your answer" />
          )}
          {answerKey?.accepted && (
            <KeyNote>
              Accepted:{' '}
              {(answerKey.accepted as string[]).map((x, i) => (
                <span key={i} style={{ marginRight: 12 }}>
                  <MathText latex={x} />
                </span>
              ))}
            </KeyNote>
          )}
        </div>
      );
    case 'photo':
      return <PhotoAnswer file={value?.file} onChange={(file) => onChange({ file })} sessionId={sessionId} disabled={disabled} />;
  }
}

function KeyNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="small" style={{ marginTop: 8, color: 'var(--green-700)', fontWeight: 600 }}>
      ✓ {children}
    </p>
  );
}

/** Converts the form value into what the server expects, or returns a message about what is missing. */
export function finalizeAnswer(view: StudentView, value: Answer | null): { answer: Answer } | { error: string } {
  const d = view.data;
  const v = value ?? {};
  switch (view.type) {
    case 'mc':
      return v.choice ? { answer: { choice: v.choice } } : { error: 'Choose an answer.' };
    case 'ms':
    case 'poll':
      return v.choices?.length ? { answer: { choices: v.choices } } : { error: 'Choose an answer.' };
    case 'tf':
      return typeof v.value === 'boolean' ? { answer: { value: v.value } } : { error: 'Choose True or False.' };
    case 'short':
    case 'open':
      return v.text?.trim() ? { answer: { text: v.text.trim() } } : { error: 'Write an answer.' };
    case 'exit':
      return v.text?.trim() ? { answer: { text: v.text.trim(), ...(v.confidence ? { confidence: v.confidence } : {}) } } : { error: 'Write an answer.' };
    case 'numeric':
      return typeof v.value === 'number' ? { answer: { value: v.value } } : { error: 'Type a number.' };
    case 'fill': {
      const blanks: string[] = v.blanks ?? [];
      return blanks.filter((b) => b?.trim()).length === d.blanks ? { answer: { blanks: blanks.map((b) => b.trim()) } } : { error: 'Fill in every blank.' };
    }
    case 'matching': {
      const pairs = v.pairs ?? {};
      return Object.values(pairs).filter(Boolean).length === d.left.length ? { answer: { pairs } } : { error: 'Match every item.' };
    }
    case 'ordering':
    case 'ranking':
      return { answer: { order: v.order ?? d.items.map((i: { id: string }) => i.id) } };
    case 'categorize': {
      const placement = v.placement ?? {};
      return Object.keys(placement).length === d.items.length ? { answer: { placement } } : { error: 'Put every item in a group.' };
    }
    case 'wordcloud': {
      const words = (v.words ?? []).map((w: string) => w.trim()).filter(Boolean);
      return words.length ? { answer: { words } } : { error: 'Type a word.' };
    }
    case 'drawing':
      return v.strokes?.length ? { answer: { strokes: v.strokes } } : { error: 'Draw your answer first.' };
    case 'math':
      return v.latex?.trim() ? { answer: { latex: v.latex.trim() } } : { error: 'Type your answer.' };
    case 'photo':
      return v.file ? { answer: { file: v.file } } : { error: 'Add a photo first.' };
  }
}
