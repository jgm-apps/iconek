import { EquationButton, RichText } from './RichText';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { Button, ErrorAlert, HelpTip, Modal, useToast } from '../components/ui';
import { MathField } from './ExtraAnswers';
import { AnswerForm, finalizeAnswer } from './AnswerForm';
import { cleanDraft, defaultData, LETTERS, newDraft, TYPE_LABEL, TYPES, uid, UNGRADED, type Answer, type Choice, type Question, type QuestionDraft, type QuestionType, type StudentView } from './model';

const TIME_LIMITS = [0, 10, 20, 30, 45, 60, 90, 120, 180, 300];

async function uploadImage(file: File) {
  const form = new FormData();
  form.append('file', file);
  return api.upload<{ name: string; url: string }>('/api/questions/images', form);
}

function ImagePicker({ name, url, onChange, label = 'Add picture', small }: { name: string | null | undefined; url?: string | null; onChange(n: string | null, url: string | null): void; label?: string; small?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const src = url ?? (name ? `/api/question-images/${name}` : null);
  return (
    <span className="row" style={{ gap: 6 }}>
      {src && <img src={src} alt="" style={{ height: small ? 32 : 56, borderRadius: 6, border: '1px solid var(--border)' }} />}
      <Button type="button" size="sm" variant="ghost" icon="image" loading={busy} onClick={() => input.current?.click()} aria-label={src ? 'Change picture' : label} title={src ? 'Change picture' : label}>
        {small ? undefined : src ? 'Change' : label}
      </Button>
      {src && (
        <Button type="button" size="sm" variant="ghost" icon="x" aria-label="Remove picture" title="Remove picture" onClick={() => onChange(null, null)} />
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setBusy(true);
          try {
            const r = await uploadImage(f);
            onChange(r.name, r.url);
          } catch (err) {
            toast((err as Error).message, 'error');
          } finally {
            setBusy(false);
          }
        }}
      />
    </span>
  );
}

function ListEditor<T extends { id: string }>({
  items,
  onChange,
  render,
  make,
  addLabel,
  min = 2,
  max = 10,
  reorder,
}: {
  items: T[];
  onChange(items: T[]): void;
  render(item: T, i: number, set: (patch: Partial<T>) => void): ReactNode;
  make(): T;
  addLabel: string;
  min?: number;
  max?: number;
  reorder?: boolean;
}) {
  const move = (i: number, j: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(j, 0, x);
    onChange(next);
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      {items.map((it, i) => (
        <div key={it.id} className="row editor-row">
          {render(it, i, (patch) => onChange(items.map((x) => (x.id === it.id ? { ...x, ...patch } : x))))}
          {reorder && (
            <>
              <Button type="button" size="sm" variant="ghost" icon="up" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)} />
              <Button type="button" size="sm" variant="ghost" icon="down" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, i + 1)} />
            </>
          )}
          <Button type="button" size="sm" variant="ghost" icon="trash" aria-label="Remove" disabled={items.length <= min} onClick={() => onChange(items.filter((x) => x.id !== it.id))} />
        </div>
      ))}
      {items.length < max && (
        <div>
          <Button type="button" size="sm" icon="plus" onClick={() => onChange([...items, make()])}>
            {addLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

function TypeDetails({ draft, set }: { draft: QuestionDraft; set(data: Record<string, any>): void }) {
  const d = draft.data;
  switch (draft.type) {
    case 'mc':
    case 'ms':
    case 'poll': {
      const correct: string[] = d.correct ?? [];
      return (
        <div className="stack" style={{ gap: 10 }}>
          <p className="label">
            Choices{' '}
            {draft.type !== 'poll' && <span className="muted" style={{ fontWeight: 400 }}>({draft.type === 'mc' ? 'tick the correct answer' : 'tick every correct answer'})</span>}
          </p>
          <ListEditor<Choice>
            items={d.choices}
            onChange={(choices) => set({ ...d, choices, correct: correct.filter((c) => choices.some((x) => x.id === c)) })}
            make={() => ({ id: uid('c'), text: '' })}
            addLabel="Add choice"
            render={(c, i, patch) => (
              <>
                {draft.type !== 'poll' && (
                  <input
                    type={draft.type === 'mc' ? 'radio' : 'checkbox'}
                    name="correct"
                    className="correct-toggle"
                    aria-label={`${LETTERS[i]} is correct`}
                    checked={correct.includes(c.id)}
                    onChange={(e) =>
                      set({ ...d, correct: draft.type === 'mc' ? [c.id] : e.target.checked ? [...correct, c.id] : correct.filter((x) => x !== c.id) })
                    }
                  />
                )}
                <span className={`bar-letter c${i % 4}`} style={{ width: 26, height: 26, fontSize: 13 }}>
                  {LETTERS[i]}
                </span>
                <input id={`choice-${c.id}`} className="input" value={c.text} placeholder={`Choice ${LETTERS[i]}`} maxLength={500} aria-label={`Choice ${LETTERS[i]}`} onChange={(e) => patch({ text: e.target.value } as Partial<Choice>)} />
                <EquationButton small fieldId={`choice-${c.id}`} value={c.text} onChange={(text) => patch({ text } as Partial<Choice>)} />
                <ImagePicker small name={c.image} url={c.imageUrl} onChange={(image, imageUrl) => patch({ image, imageUrl } as Partial<Choice>)} />
              </>
            )}
          />
          {draft.type === 'poll' && (
            <label className="checkbox">
              <input type="checkbox" checked={!!d.multiple} onChange={(e) => set({ ...d, multiple: e.target.checked })} /> Students may choose more than one
            </label>
          )}
        </div>
      );
    }
    case 'tf':
      return (
        <div>
          <p className="label" style={{ marginBottom: 6 }}>
            Correct answer
          </p>
          <div className="segmented">
            {[true, false].map((v) => (
              <button type="button" key={String(v)} className={d.correct === v ? 'on' : ''} onClick={() => set({ correct: v })}>
                {v ? 'True' : 'False'}
              </button>
            ))}
          </div>
        </div>
      );
    case 'short':
      return (
        <div className="stack" style={{ gap: 8 }}>
          <p className="label">Accepted answers</p>
          <ListEditor<{ id: string; v: string }>
            items={(d.accepted as string[]).map((v, i) => ({ id: String(i), v }))}
            onChange={(items) => set({ ...d, accepted: items.map((x) => x.v) })}
            make={() => ({ id: String(Date.now()), v: '' })}
            min={1}
            max={20}
            addLabel="Add another accepted answer"
            render={(x, i, patch) => <input className="input" value={x.v} aria-label={`Accepted answer ${i + 1}`} placeholder="e.g. photosynthesis" onChange={(e) => patch({ v: e.target.value })} />}
          />
          <span className="hint small muted">Extra spaces are ignored. Add spelling variants you want to accept.</span>
          <label className="checkbox">
            <input type="checkbox" checked={!!d.caseSensitive} onChange={(e) => set({ ...d, caseSensitive: e.target.checked })} /> Capital letters must match
          </label>
        </div>
      );
    case 'numeric':
      return (
        <div className="grid grid-3">
          <div className="field">
            <label htmlFor="nv">Correct value</label>
            <input id="nv" className="input" type="number" step="any" value={d.value} onChange={(e) => set({ ...d, value: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label htmlFor="nt">Allowed difference (±)</label>
            <input id="nt" className="input" type="number" min={0} step="any" value={d.tolerance} onChange={(e) => set({ ...d, tolerance: Math.max(0, Number(e.target.value)) })} />
          </div>
          <div className="field">
            <label htmlFor="nu">Unit (optional)</label>
            <input id="nu" className="input" value={d.unit} maxLength={20} placeholder="e.g. cm" onChange={(e) => set({ ...d, unit: e.target.value })} />
          </div>
        </div>
      );
    case 'fill':
      return (
        <div className="field">
          <label htmlFor="ft">Text with blanks</label>
          <textarea id="ft" className="input" rows={4} value={d.text} onChange={(e) => set({ text: e.target.value })} placeholder="Water [[evaporates]] when it is heated and forms [[clouds|cloud]] in the sky." />
          <span className="hint">
            Put each answer in double square brackets: <code>[[answer]]</code>. Accept more than one answer with a bar: <code>[[colour|color]]</code>. Capital letters are
            ignored. Each blank earns part of the points.
          </span>
        </div>
      );
    case 'matching':
      return (
        <div className="stack" style={{ gap: 8 }}>
          <p className="label">Pairs (students see the right-hand column shuffled)</p>
          <ListEditor<{ id: string; left: string; right: string }>
            items={d.pairs}
            onChange={(pairs) => set({ pairs })}
            make={() => ({ id: uid('p'), left: '', right: '' })}
            addLabel="Add pair"
            render={(p, i, patch) => (
              <>
                <input className="input" value={p.left} aria-label={`Item ${i + 1}`} placeholder="e.g. H₂O" onChange={(e) => patch({ left: e.target.value })} />
                <span aria-hidden="true">↔</span>
                <input className="input" value={p.right} aria-label={`Match ${i + 1}`} placeholder="e.g. Water" onChange={(e) => patch({ right: e.target.value })} />
              </>
            )}
          />
        </div>
      );
    case 'ordering':
    case 'ranking':
      return (
        <div className="stack" style={{ gap: 8 }}>
          <p className="label">{draft.type === 'ordering' ? 'Items in the correct order (students see them shuffled)' : 'Items to rank'}</p>
          <ListEditor<{ id: string; text: string }>
            items={d.items}
            onChange={(items) => set({ items })}
            make={() => ({ id: uid('i'), text: '' })}
            addLabel="Add item"
            reorder={draft.type === 'ordering'}
            render={(it, i, patch) => (
              <>
                <span className="order-num">{i + 1}</span>
                <input id={`item-${it.id}`} className="input" value={it.text} aria-label={`Item ${i + 1}`} onChange={(e) => patch({ text: e.target.value })} />
                <EquationButton small fieldId={`item-${it.id}`} value={it.text} onChange={(text) => patch({ text })} />
              </>
            )}
          />
        </div>
      );
    case 'categorize':
      return (
        <div className="stack" style={{ gap: 12 }}>
          <p className="label">Groups</p>
          <ListEditor<{ id: string; name: string }>
            items={d.categories}
            onChange={(categories) => set({ ...d, categories, items: d.items.map((it: any) => (categories.some((c) => c.id === it.category) ? it : { ...it, category: categories[0].id })) })}
            make={() => ({ id: uid('g'), name: '' })}
            max={6}
            addLabel="Add group"
            render={(c, i, patch) => <input className="input" value={c.name} aria-label={`Group ${i + 1}`} placeholder={`Group ${i + 1}, e.g. Living`} onChange={(e) => patch({ name: e.target.value })} />}
          />
          <p className="label">Items and their correct group</p>
          <ListEditor<{ id: string; text: string; category: string }>
            items={d.items}
            onChange={(items) => set({ ...d, items })}
            make={() => ({ id: uid('i'), text: '', category: d.categories[0].id })}
            max={20}
            addLabel="Add item"
            render={(it, i, patch) => (
              <>
                <input className="input" value={it.text} aria-label={`Item ${i + 1}`} onChange={(e) => patch({ text: e.target.value })} />
                <select className="input" style={{ maxWidth: 200 }} value={it.category} aria-label={`Group for item ${i + 1}`} onChange={(e) => patch({ category: e.target.value })}>
                  {d.categories.map((c: { id: string; name: string }, ci: number) => (
                    <option key={c.id} value={c.id}>
                      {c.name || `Group ${ci + 1}`}
                    </option>
                  ))}
                </select>
              </>
            )}
          />
        </div>
      );
    case 'open':
      return (
        <div className="field">
          <label htmlFor="os">Model answer (optional, only you see it)</label>
          <textarea id="os" className="input" rows={3} value={d.sample} onChange={(e) => set({ sample: e.target.value })} />
          <span className="hint">You mark open answers yourself during or after the lesson.</span>
        </div>
      );
    case 'drawing':
      return (
        <div className="stack" style={{ gap: 12 }}>
          <div className="field" style={{ maxWidth: 260 }}>
            <label htmlFor="dbg">Drawing paper</label>
            <select id="dbg" className="input" value={d.background} onChange={(e) => set({ ...d, background: e.target.value })}>
              <option value="plain">Plain</option>
              <option value="lined">Lined</option>
              <option value="grid">Squares</option>
              <option value="graph">Graph paper</option>
              <option value="dots">Dots</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="ds">What a good answer shows (optional, only you see it)</label>
            <textarea id="ds" className="input" rows={2} value={d.sample} onChange={(e) => set({ ...d, sample: e.target.value })} />
            <span className="hint">You mark drawings yourself. Students see your feedback after you reveal or mark.</span>
          </div>
        </div>
      );
    case 'photo':
      return (
        <div className="field">
          <label htmlFor="ps">What the photo should show (optional, only you see it)</label>
          <textarea id="ps" className="input" rows={2} value={d.sample} onChange={(e) => set({ sample: e.target.value })} />
          <span className="hint">Students take a photo with their device camera or choose a picture. You mark photos yourself.</span>
        </div>
      );
    case 'math':
      return (
        <div className="stack" style={{ gap: 8 }}>
          <p className="label">Accepted answers (optional)</p>
          <ListEditor<{ id: string; v: string }>
            items={(d.accepted as string[]).map((v, i) => ({ id: String(i), v }))}
            onChange={(items) => set({ ...d, accepted: items.map((x) => x.v) })}
            make={() => ({ id: String(Date.now()), v: '' })}
            min={0}
            max={20}
            addLabel="Add an accepted answer"
            render={(x, i, patch) => <MathField value={x.v} onChange={(v) => patch({ v })} label={`Accepted answer ${i + 1}`} />}
          />
          <span className="hint small muted">
            Answers are compared exactly, ignoring spacing and how fractions or powers were typed. Add each form you accept (for example x+2 and 2+x). Leave empty to mark answers yourself.
          </span>
        </div>
      );
    case 'exit':
      return (
        <label className="checkbox">
          <input type="checkbox" checked={d.askConfidence} onChange={(e) => set({ askConfidence: e.target.checked })} /> Also ask how confident students feel (4-point scale)
        </label>
      );
    case 'wordcloud':
      return (
        <div className="field" style={{ maxWidth: 260 }}>
          <label htmlFor="mw">Words per student</label>
          <select id="mw" className="input" value={d.maxWords} onChange={(e) => set({ maxWords: Number(e.target.value) })}>
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      );
  }
}

export function TypePicker({ onPick, allowed }: { onPick(t: QuestionType): void; allowed?: QuestionType[] }) {
  const groups = ['Check understanding', 'Gather views', 'Open responses'] as const;
  return (
    <div className="stack" style={{ gap: 16 }}>
      {groups.map((g) => {
        const types = TYPES.filter((t) => t.group === g && (!allowed || allowed.includes(t.type)));
        if (!types.length) return null;
        return (
          <div key={g}>
            <p className="label" style={{ marginBottom: 8 }}>
              {g}
            </p>
            <div className="type-grid">
              {types.map((t) => (
                <button key={t.type} type="button" className="type-card" onClick={() => onPick(t.type)}>
                  <span className="tile-icon" style={{ width: 34, height: 34 }}>
                    <Icon name={t.icon} size={17} />
                  </span>
                  <span>
                    <b>{t.label}</b>
                    <span className="small muted" style={{ display: 'block' }}>
                      {t.help}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Live preview of exactly what students will see, with a "Try it" check. */
function Preview({ draft }: { draft: QuestionDraft }) {
  const [view, setView] = useState<StudentView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [value, setValue] = useState<Answer | null>(null);
  const [result, setResult] = useState<{ text: string; ok: boolean | null; key?: Answer | null } | null>(null);
  const clean = cleanDraft(draft);
  const key = JSON.stringify(clean);
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const r = await api.post<{ view: StudentView }>('/api/questions/preview', clean);
        setView(r.view);
        setProblem(null);
      } catch (e) {
        setProblem((e as Error).message.replace(/^[\w.]+: /, ''));
      }
      setValue(null);
      setResult(null);
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <div className="question-preview">
      <p className="tiny" style={{ fontWeight: 700, letterSpacing: '0.06em', color: 'var(--ink-500)', marginBottom: 8 }}>
        STUDENT PREVIEW
      </p>
      {problem ? (
        <div className="alert alert-info small">{problem}</div>
      ) : !view ? (
        <p className="muted small">…</p>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          <QuestionHeader view={view} />
          <AnswerForm view={view} value={value} onChange={setValue} answerKey={result?.key ?? null} />
          <div className="row">
            <Button
              size="sm"
              onClick={async () => {
                const f = finalizeAnswer(view, value);
                if ('error' in f) return setResult({ text: f.error, ok: null });
                const r = await api.post<{ ok: boolean; error?: string; result: { correct: boolean; fraction: number; score: number } | null; key: Answer | null }>(
                  '/api/questions/check',
                  { question: clean, answer: f.answer },
                );
                if (!r.ok) return setResult({ text: r.error ?? '', ok: null });
                if (!r.result) setResult({ text: UNGRADED.has(clean.type) ? 'No right answer: this answer would be counted in the results.' : 'You will mark this answer yourself.', ok: null });
                else
                  setResult({
                    text: r.result.correct ? `Correct: ${r.result.score} point${r.result.score === 1 ? '' : 's'}` : `${Math.round(r.result.fraction * 100)}% correct: ${r.result.score} point${r.result.score === 1 ? '' : 's'}`,
                    ok: r.result.correct,
                    key: r.key,
                  });
              }}
            >
              Try it
            </Button>
            {result && (
              <span className="small" style={{ fontWeight: 600, color: result.ok === null ? 'var(--ink-600)' : result.ok ? 'var(--green-700)' : 'var(--red-700)' }}>
                {result.text}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function QuestionHeader({ view, dark }: { view: { prompt: string; imageUrl?: string | null; points?: number; type: QuestionType }; dark?: boolean }) {
  return (
    <div>
      <p className="tiny" style={{ fontWeight: 700, color: dark ? '#cda7f8' : 'var(--brand-700)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
        {TYPE_LABEL[view.type]}
        {view.points ? ` · ${view.points} point${view.points === 1 ? '' : 's'}` : ''}
      </p>
      <h2 className="question-prompt">
        <RichText text={view.prompt} />
      </h2>
      {view.imageUrl && <img className="question-image" src={view.imageUrl} alt="Question picture" />}
    </div>
  );
}

/**
 * Create or edit a question. Saves to the question bank, or (with onSubmit) hands the question back
 * to the caller, e.g. to launch it immediately.
 */
export function QuestionEditor({
  initial,
  onClose,
  onSaved,
  onSubmit,
  submitLabel,
  showBankOption,
  allowedTypes,
}: {
  initial?: Question | QuestionDraft;
  onClose(): void;
  onSaved?(q: Question): void;
  onSubmit?(draft: QuestionDraft): Promise<void>;
  submitLabel?: string;
  showBankOption?: boolean;
  allowedTypes?: QuestionType[];
}) {
  const [draft, setDraft] = useState<QuestionDraft | null>(initial ? structuredClone(initial) : null);
  const [tagText, setTagText] = useState((initial?.tags ?? []).join(', '));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const existingId = initial && 'id' in initial ? initial.id : null;

  if (!draft)
    return (
      <Modal title="Choose a question type" onClose={onClose} wide>
        <TypePicker allowed={allowedTypes} onPick={(t) => setDraft(newDraft(t))} />
      </Modal>
    );

  const set = (patch: Partial<QuestionDraft>) => setDraft({ ...draft, ...patch });
  const graded = !UNGRADED.has(draft.type);
  const choiceType = ['mc', 'ms', 'poll'].includes(draft.type);

  async function save() {
    setBusy(true);
    setError(null);
    const body = { ...cleanDraft(draft!), tags: tagText.split(',').map((t) => t.trim()).filter(Boolean) };
    try {
      if (onSubmit) await onSubmit(body);
      else {
        const { question } = existingId ? await api.put<{ question: Question }>(`/api/questions/${existingId}`, body) : await api.post<{ question: Question }>('/api/questions', body);
        toast(existingId ? 'Question saved' : 'Question created');
        onSaved?.(question);
      }
      onClose();
    } catch (e) {
      setError((e as Error).message.replace(/^[\w.]+: /, ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={existingId ? 'Edit question' : `New ${TYPE_LABEL[draft.type].toLowerCase()} question`}
      onClose={onClose}
      xl
      footer={
        <>
          {existingId && (initial as Question).usedIn > 0 && <span className="small muted spacer">Used in {(initial as Question).usedIn} lesson place(s). Changes apply there too.</span>}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            {submitLabel ?? (existingId ? 'Save question' : 'Create question')}
          </Button>
        </>
      }
    >
      <div className="editor-grid">
        <div className="stack">
          <ErrorAlert error={error} />
          <div className="row wrap">
            <select
              className="input"
              style={{ maxWidth: 260 }}
              aria-label="Question type"
              value={draft.type}
              onChange={(e) => {
                const t = e.target.value as QuestionType;
                setDraft({ ...draft, type: t, data: defaultData(t), points: UNGRADED.has(t) ? 0 : draft.points || 1 });
              }}
            >
              {TYPES.filter((t) => !allowedTypes || allowedTypes.includes(t.type)).map((t) => (
                <option key={t.type} value={t.type}>
                  {t.label}
                </option>
              ))}
            </select>
            <span className="small muted">{TYPES.find((t) => t.type === draft.type)?.help}</span>
          </div>
          <div className="field">
            <label htmlFor="qp">Question</label>
            <textarea id="qp" className="input" rows={3} maxLength={2000} value={draft.prompt} onChange={(e) => set({ prompt: e.target.value })} placeholder="Type the question students will see" />
            <div className="row wrap" style={{ gap: 6 }}>
              <ImagePicker name={draft.image} url={draft.imageUrl} label="Add a picture or diagram" onChange={(image, imageUrl) => set({ image, imageUrl })} />
              <EquationButton fieldId="qp" value={draft.prompt} onChange={(prompt) => set({ prompt })} />
            </div>

          </div>
          <TypeDetails draft={draft} set={(data) => set({ data })} />
          <details className="more-settings" open={!!existingId}>
            <summary>Points, timer and settings</summary>
            <div className="stack" style={{ marginTop: 12 }}>
              <div className="grid grid-2">
                {graded && (
                  <div className="field">
                    <label htmlFor="pts">Points</label>
                    <input id="pts" className="input" type="number" min={0} max={100} step="any" value={draft.points} onChange={(e) => set({ points: Math.max(0, Number(e.target.value)) })} />
                  </div>
                )}
                <div className="field">
                  <label htmlFor="tl">Time limit</label>
                  <select id="tl" className="input" value={draft.timeLimit} onChange={(e) => set({ timeLimit: Number(e.target.value) })}>
                    {TIME_LIMITS.map((t) => (
                      <option key={t} value={t}>
                        {t === 0 ? 'No time limit' : t < 60 ? `${t} seconds` : `${t / 60} minute${t === 60 ? '' : 's'}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {graded && (
                <div className="field">
                  <label htmlFor="ex">Explanation (shown when you reveal the answer)</label>
                  <textarea id="ex" className="input" rows={2} value={draft.explanation} onChange={(e) => set({ explanation: e.target.value })} />
                  <div>
                    <EquationButton fieldId="ex" value={draft.explanation} onChange={(explanation) => set({ explanation })} />
                  </div>
                </div>
              )}
              {choiceType && (
                <label className="checkbox">
                  <input type="checkbox" checked={draft.settings.randomize} onChange={(e) => set({ settings: { ...draft.settings, randomize: e.target.checked } })} /> Shuffle the choices for each student
                </label>
              )}
              <label className="checkbox">
                <input type="checkbox" checked={draft.settings.allowRevise} onChange={(e) => set({ settings: { ...draft.settings, allowRevise: e.target.checked } })} />
                <span>
                  Students can change their answer until you close the question
                  <br />
                  <span className="small muted">Turn off to accept only the first answer.</span>
                </span>
              </label>
              <div className="row">
                <label className="checkbox" style={{ flex: 1 }}>
                  <input
                    type="checkbox"
                    checked={draft.settings.showResults === 'on_reveal'}
                    onChange={(e) => set({ settings: { ...draft.settings, showResults: e.target.checked ? 'on_reveal' : 'never' } })}
                  />
                  Show students the class results when you reveal the answer
                </label>
                <HelpTip
                  title="Response visibility"
                  what="Controls whether students see how the class answered."
                  when="Turn it off for sensitive questions, or when results might discourage some students."
                  how="Students always see their own result when you reveal. This setting adds the anonymous class chart. Names are never shown to students."
                  manual="questions"
                />
              </div>
              <div className="field">
                <label htmlFor="tags">Tags (optional, comma-separated)</label>
                <input id="tags" className="input" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="e.g. science, grade 8, forces" />
              </div>
              {showBankOption && (
                <label className="checkbox">
                  <input type="checkbox" checked={draft.inBank !== false} onChange={(e) => set({ inBank: e.target.checked })} /> Also save to my question bank
                </label>
              )}
            </div>
          </details>
        </div>
        <Preview draft={draft} />
      </div>
    </Modal>
  );
}
