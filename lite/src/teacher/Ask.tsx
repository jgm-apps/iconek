/**
 * Asking questions in Conek Lite: quick checks and full questions answered on students' devices,
 * with a show-of-hands tally for classes without devices, and live quiz games.
 * Results are saved as reports in this browser.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Modal } from '../../../client/src/components/ui';
import { chime, fanfare, tick, unlockAudio } from '../../../client/src/games/sounds';
import { LETTERS, mark, points, questionTemplate, streakBonus, tally, validQuestion } from '../live/marking';
import type { Joined } from '../live/peer';
import { newId, store, uid, type ClassRec, type Question, type QType, type Quiz, type Report } from '../store';
import type { Live } from './useLive';

export const COLORS = ['#2dd4bf', '#fb7185', '#a3e635', '#7dd3fc', '#f0abfc', '#fcd34d'];
const TIMES = [0, 10, 20, 30, 45, 60, 90, 120];
const TYPES: { id: QType; label: string }[] = [
  { id: 'mc', label: 'Multiple choice' },
  { id: 'tf', label: 'True / false' },
  { id: 'poll', label: 'Poll' },
  { id: 'short', label: 'Short answer' },
];

export function blankQuestion(type: QType = 'mc', time = 0): Question {
  return { id: uid('q'), type, prompt: '', time, ...questionTemplate(type) };
}
const strip = (q: Question) => ({ id: q.id, type: q.type, prompt: q.prompt, choices: q.choices, time: q.time });

/* ───────────── Editing one question ───────────── */

export function QuestionEditor({ q, onChange, allowNoCorrect }: { q: Question; onChange(q: Question): void; allowNoCorrect?: boolean }) {
  const set = (p: Partial<Question>) => onChange({ ...q, ...p });
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="segmented" role="radiogroup" aria-label="Question type">
        {TYPES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={q.type === t.id} className={q.type === t.id ? 'on' : ''} onClick={() => set({ type: t.id, ...questionTemplate(t.id) })}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="field">
        <label htmlFor={`p-${q.id}`}>Question</label>
        <textarea id={`p-${q.id}`} className="input" rows={2} maxLength={300} value={q.prompt} onChange={(e) => set({ prompt: e.target.value })} placeholder="Type the question, or “Look at the board”" />
      </div>
      {(q.type === 'mc' || q.type === 'poll' || q.type === 'tf') && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="label">{q.type === 'poll' ? 'Choices' : `Choices (tick the correct answer${allowNoCorrect ? ', or leave it for later' : ''})`}</span>
          {q.choices.map((c, i) => (
            <div key={i} className="row" style={{ gap: 8 }}>
              {q.type !== 'poll' && (
                <input
                  type="checkbox"
                  aria-label={`${LETTERS[i]} is correct`}
                  checked={q.correct.includes(i)}
                  onChange={(e) => set({ correct: e.target.checked ? [...q.correct, i] : q.correct.filter((x) => x !== i) })}
                />
              )}
              <span className="lite-letter" style={{ background: COLORS[i] }}>
                {LETTERS[i]}
              </span>
              <input
                className="input"
                value={c}
                maxLength={120}
                disabled={q.type === 'tf'}
                aria-label={`Choice ${LETTERS[i]}`}
                placeholder={`Choice ${LETTERS[i]}`}
                onChange={(e) => set({ choices: q.choices.map((x, k) => (k === i ? e.target.value : x)) })}
              />
              {q.type !== 'tf' && q.choices.length > 2 && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon="trash"
                  aria-label={`Remove choice ${LETTERS[i]}`}
                  onClick={() => set({ choices: q.choices.filter((_, k) => k !== i), correct: q.correct.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)) })}
                />
              )}
            </div>
          ))}
          {q.type !== 'tf' && q.choices.length < 6 && (
            <div>
              <Button size="sm" icon="plus" onClick={() => set({ choices: [...q.choices, ''] })}>
                Add choice
              </Button>
            </div>
          )}
        </div>
      )}
      {q.type === 'short' && (
        <div className="field">
          <label htmlFor={`a-${q.id}`}>Accepted answers (optional, separated by commas)</label>
          <input id={`a-${q.id}`} className="input" value={(q.accept ?? []).join(', ')} onChange={(e) => set({ accept: e.target.value.split(',').map((x) => x.trim()) })} placeholder="e.g. evaporation, evaporating" />
          <span className="hint">Without accepted answers you read the answers yourself.</span>
        </div>
      )}
      <div className="field" style={{ maxWidth: 220 }}>
        <label htmlFor={`t-${q.id}`}>Time limit</label>
        <select id={`t-${q.id}`} className="input" value={q.time} onChange={(e) => set({ time: Number(e.target.value) })}>
          {TIMES.map((t) => (
            <option key={t} value={t}>
              {t === 0 ? 'No time limit' : t < 60 ? `${t} seconds` : `${t / 60} minute${t === 60 ? '' : 's'}`}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/* ───────────── Quick question: choose, then run ───────────── */

const QUICK: { label: string; make(): Question }[] = [
  { label: 'A B C D', make: () => ({ ...blankQuestion('mc'), prompt: 'Look at the board and choose', choices: ['A', 'B', 'C', 'D'], correct: [] }) },
  { label: 'True / false', make: () => ({ ...blankQuestion('tf'), prompt: 'True or false?', correct: [] }) },
  { label: 'Yes / no', make: () => ({ ...blankQuestion('poll'), prompt: 'Yes or no?', choices: ['Yes', 'No'] }) },
  { label: 'How sure are you?', make: () => ({ ...blankQuestion('poll'), prompt: 'How sure are you?', choices: ['I’ve got it', 'Nearly', 'Not yet'] }) },
  { label: 'One word', make: () => ({ ...blankQuestion('short'), prompt: 'Sum it up in one word' }) },
];

export function AskModal({ onAsk, onClose }: { onAsk(q: Question): void; onClose(): void }) {
  const [q, setQ] = useState<Question | null>(null);
  const problem = q ? (q.type === 'mc' && !q.correct.length ? (q.choices.filter((c) => c.trim()).length < 2 ? 'Write at least two choices.' : null) : validQuestion(q)) : null;
  return (
    <Modal
      title="Ask the class"
      description="Students answer on their devices. With no devices, count hands on the results screen."
      wide
      onClose={onClose}
      footer={
        q ? (
          <>
            <Button onClick={() => setQ(null)}>Back</Button>
            <Button variant="primary" icon="play" disabled={!!problem} title={problem ?? ''} onClick={() => onAsk({ ...q, choices: q.choices.map((c) => c.trim()) })}>
              Ask now
            </Button>
          </>
        ) : undefined
      }
    >
      {!q ? (
        <div className="stack">
          <span className="label">Quick check (write the question on the board)</span>
          <div className="quick-grid">
            {QUICK.map((x) => (
              <button key={x.label} type="button" className="quick-card" onClick={() => onAsk(x.make())}>
                {x.label}
              </button>
            ))}
          </div>
          <span className="label">Or write a question</span>
          <div className="row wrap">
            {TYPES.map((t) => (
              <Button key={t.id} onClick={() => setQ({ ...blankQuestion(t.id), correct: t.id === 'mc' ? [] : questionTemplate(t.id).correct })}>
                {t.label}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <QuestionEditor q={q} onChange={setQ} allowNoCorrect />
          {problem && <p className="hint">{problem}</p>}
        </>
      )}
    </Modal>
  );
}

interface Got {
  name: string;
  value: string;
  ms: number;
  studentId: number | null;
}

function answerText(q: Question, v: string) {
  if (q.type === 'short') return v;
  return v
    .split(',')
    .map((n) => `${LETTERS[Number(n)]}${q.choices[Number(n)] && q.choices[Number(n)] !== LETTERS[Number(n)] ? ` ${q.choices[Number(n)]}` : ''}`)
    .join(', ');
}

/** Shared by the single question and the quiz: collects answers from devices. */
function useAnswers(live: Live, q: Question | null, open: boolean) {
  const [got, setGot] = useState<Map<string, Got>>(new Map());
  const started = useRef(Date.now());
  const qRef = useRef(q);
  const openRef = useRef(open);
  qRef.current = q;
  openRef.current = open;
  useEffect(() => {
    setGot(new Map());
    started.current = Date.now();
  }, [q?.id]);
  useEffect(() => {
    live.onAnswer((s: Joined, qid, value) => {
      if (!qRef.current || qid !== qRef.current.id || !openRef.current) return;
      setGot((m) => {
        const n = new Map(m);
        n.set(s.key, { name: s.name, value, ms: Date.now() - started.current, studentId: s.studentId });
        return n;
      });
      live.sendTo(s.key, { t: 'ack', what: 'answer' });
    });
  });
  return { got, setGot, started };
}

function useCountdown(endsAt: number | null, onEnd: () => void) {
  const [now, setNow] = useState(Date.now());
  const fired = useRef(false);
  useEffect(() => {
    fired.current = false;
  }, [endsAt]);
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => {
      const n = Date.now();
      setNow(n);
      const left = (endsAt - n) / 1000;
      if (left <= 5 && left > 0 && Math.abs(left - Math.round(left)) < 0.13) tick(true);
      if (n >= endsAt && !fired.current) {
        fired.current = true;
        onEnd();
      }
    }, 200);
    return () => clearInterval(id);
  });
  return endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : null;
}

/* ───────────── Running one question (results on the board) ───────────── */

export function QuestionRun({ question, live, cls, onDone }: { question: Question; live: Live; cls: ClassRec | null; onDone(): void }) {
  const [q, setQ] = useState(question);
  const [open, setOpen] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [endsAt, setEndsAt] = useState<number | null>(question.time ? Date.now() + question.time * 1000 : null);
  const [hands, setHands] = useState<number[]>(() => question.choices.map(() => 0));
  const [showNames, setShowNames] = useState(false);
  const { got } = useAnswers(live, q, open);
  const reportId = useRef(newId());
  const now = useRef({ q, open, endsAt });
  now.current = { q, open, endsAt };

  useEffect(() => {
    unlockAudio();
    live.broadcast({ t: 'question', q: strip(question), endsAt });
    // Students who join while it is open get it too.
    live.onGreet((s) => now.current.open && live.sendTo(s.key, { t: 'question', q: strip(now.current.q), endsAt: now.current.endsAt }));
    return () => {
      live.onGreet(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const close = () => {
    setOpen(false);
    setEndsAt(null);
    live.broadcast({ t: 'closed' });
  };
  const left = useCountdown(endsAt, () => {
    chime(true);
    close();
  });

  const values = [...got.values()].map((g) => g.value);
  const counts = tally(q, values);
  const total = counts.map((c, i) => c + (hands[i] ?? 0));
  const max = Math.max(1, ...total);
  const answered = got.size;
  const missing = live.students.filter((s) => !got.has(s.key));
  const needsKey = (q.type === 'mc' || q.type === 'tf') && !q.correct.length;

  const reveal = () => {
    if (open) close();
    setRevealed(true);
    for (const [key, g] of got) live.sendTo(key, { t: 'reveal', correct: q.correct, accept: q.accept, counts: total, mine: { correct: mark(q, g.value) } });
    for (const s of live.students) if (!got.has(s.key)) live.sendTo(s.key, { t: 'reveal', correct: q.correct, accept: q.accept, counts: total });
  };
  const finish = async () => {
    const report: Report = {
      id: reportId.current,
      at: Date.now(),
      kind: 'question',
      title: q.prompt || 'Question',
      classId: cls?.id ?? null,
      className: cls?.name ?? null,
      questions: [q],
      answers: [...got.entries()].map(([key, g]) => ({ key, name: g.name, q: 0, answer: answerText(q, g.value), correct: mark(q, g.value), ms: g.ms })),
      hands: hands.some((h) => h) ? { 0: hands } : undefined,
    };
    if (report.answers.length || report.hands) await store.addReport(report);
    live.broadcast({ t: 'clearq' });
    onDone();
  };

  return (
    <div className="game host lite-run" role="dialog" aria-modal="true" aria-label="Question results">
      <header className="game-top">
        <img src="./conek-lockup-dark.png" height={26} alt="conek" />
        <span className="game-pill">{open ? 'Answers open' : revealed ? 'Answer shown' : 'Answers closed'}</span>
        {live.code && <span className="game-pill">Code {live.code}</span>}
        <span className="spacer" style={{ flex: 1 }} />
        <Button size="sm" onClick={() => setShowNames((x) => !x)} aria-pressed={showNames}>
          {showNames ? 'Hide names' : 'Show names'}
        </Button>
      </header>
      <main className="game-stage">
        <div className="gq split">
          <div className="gq-left">
            <div className="gq-head">
              <div className="gq-count">{TYPES.find((t) => t.id === q.type)?.label}</div>
              <h2 className="gq-prompt">{q.prompt}</h2>
            </div>
            <div className="gq-meta">
              {left !== null && <div className="lite-timer">{left}</div>}
              <div className="gq-answered">
                <b>{answered}</b>
                <span>
                  answer{answered === 1 ? '' : 's'}
                  {live.students.length ? ` of ${live.students.length}` : ''}
                </span>
              </div>
            </div>
            {showNames && missing.length > 0 && open && <p className="gq-hint">Not answered yet: {missing.map((m) => m.name).join(', ')}</p>}
            {needsKey && !revealed && <p className="gq-hint">Tap the correct answer on the right before you show it.</p>}
          </div>
          <div className="gq-right">
            {q.type === 'short' ? (
              <ul className="lite-words">
                {[...got.values()].map((g, i) => (
                  <li key={i} className={revealed && mark(q, g.value) === true ? 'right' : ''}>
                    {g.value}
                    {showNames && <small> · {g.name}</small>}
                  </li>
                ))}
                {!got.size && <li className="muted-li">Answers appear here.</li>}
              </ul>
            ) : (
              <ol className={`g-choices results n${q.choices.length}`}>
                {q.choices.map((c, i) => {
                  const right = q.correct.includes(i);
                  return (
                    <li key={i} className={`g-choice ${revealed && q.correct.length && !right ? 'dim' : ''} ${revealed && right ? 'right' : ''}`} style={{ ['--c' as string]: COLORS[i] }}>
                      <span className="g-choice-fill" style={{ width: `${(total[i] / max) * 100}%` }} aria-hidden="true" />
                      <span className="g-letter lg" aria-hidden="true">
                        {LETTERS[i]}
                      </span>
                      <span className="g-choice-text">{c !== LETTERS[i] ? c : ''}</span>
                      {needsKey && !revealed && q.type !== 'poll' && (
                        <button type="button" className="lite-mark" onClick={() => setQ({ ...q, correct: [i] })}>
                          Correct
                        </button>
                      )}
                      {revealed && right && <span className="g-right-badge">✓ Correct</span>}
                      <span className="lite-hands" aria-label={`Hands for ${LETTERS[i]}`}>
                        <button type="button" aria-label={`One less hand for ${LETTERS[i]}`} onClick={() => setHands((h) => h.map((x, k) => (k === i ? Math.max(0, x - 1) : x)))}>
                          −
                        </button>
                        <button type="button" aria-label={`One more hand for ${LETTERS[i]}`} onClick={() => setHands((h) => h.map((x, k) => (k === i ? x + 1 : x)))}>
                          ✋+
                        </button>
                      </span>
                      <span className="g-choice-n">{total[i]}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      </main>
      <footer className="game-bottom">
        <span className="ct-hint">No devices? Ask for a show of hands and count with ✋+.</span>
        <span style={{ flex: 1 }} />
        {open ? (
          <Button onClick={close}>Close answers</Button>
        ) : (
          !revealed && (
            <Button
              onClick={() => {
                setOpen(true);
                setEndsAt(null);
                live.broadcast({ t: 'question', q: strip(q), endsAt: null });
              }}
            >
              Reopen
            </Button>
          )
        )}
        {!revealed && q.type !== 'poll' && (
          <Button variant="primary" onClick={reveal} disabled={needsKey}>
            Show answer
          </Button>
        )}
        <Button variant={revealed || q.type === 'poll' ? 'primary' : undefined} icon="check" onClick={finish}>
          Done
        </Button>
      </footer>
    </div>
  );
}

/* ───────────── Quizzes ───────────── */

export function QuizList({ onPlay, onClose }: { onPlay(q: Quiz): void; onClose(): void }) {
  const [quizzes, setQuizzes] = useState<Quiz[] | null>(null);
  const [edit, setEdit] = useState<Quiz | null>(null);
  useEffect(() => void store.quizzes().then(setQuizzes), []);
  const save = async (list: Quiz[]) => {
    setQuizzes(list);
    await store.saveQuizzes(list);
  };
  if (edit) {
    const problems = edit.questions.map(validQuestion);
    const ok = edit.title.trim() && edit.questions.length && problems.every((p) => !p);
    return (
      <Modal
        title={edit.title || 'New quiz'}
        xl
        onClose={() => setEdit(null)}
        footer={
          <>
            <Button onClick={() => setEdit(null)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!ok}
              title={!edit.questions.length ? 'Add a question.' : problems.find(Boolean) ?? ''}
              onClick={async () => {
                const list = (quizzes ?? []).filter((x) => x.id !== edit.id);
                await save([edit, ...list]);
                setEdit(null);
              }}
            >
              Save quiz
            </Button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="qz-title">Quiz title</label>
          <input id="qz-title" className="input" value={edit.title} maxLength={80} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
        </div>
        <ol className="lite-qlist">
          {edit.questions.map((q, i) => (
            <li key={q.id} className="card card-pad">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b>Question {i + 1}</b>
                <span className="row" style={{ gap: 4 }}>
                  <Button size="sm" variant="ghost" icon="up" aria-label="Move up" disabled={!i} onClick={() => setEdit({ ...edit, questions: swap(edit.questions, i, i - 1) })} />
                  <Button size="sm" variant="ghost" icon="down" aria-label="Move down" disabled={i === edit.questions.length - 1} onClick={() => setEdit({ ...edit, questions: swap(edit.questions, i, i + 1) })} />
                  <Button size="sm" variant="ghost" icon="trash" aria-label="Delete question" onClick={() => setEdit({ ...edit, questions: edit.questions.filter((x) => x.id !== q.id) })} />
                </span>
              </div>
              <QuestionEditor q={q} onChange={(nq) => setEdit({ ...edit, questions: edit.questions.map((x) => (x.id === q.id ? nq : x)) })} />
              {problems[i] && <p className="hint" style={{ color: 'var(--red-700)' }}>{problems[i]}</p>}
            </li>
          ))}
        </ol>
        <Button icon="plus" onClick={() => setEdit({ ...edit, questions: [...edit.questions, blankQuestion('mc', 20)] })}>
          Add a question
        </Button>
      </Modal>
    );
  }
  return (
    <Modal title="Quizzes" description="Students answer on their devices; the fastest right answers score most." wide onClose={onClose}>
      <div className="stack">
        <div>
          <Button variant="primary" icon="plus" onClick={() => setEdit({ id: newId(), title: '', questions: [blankQuestion('mc', 20)] })}>
            New quiz
          </Button>
        </div>
        {quizzes && !quizzes.length && <p className="muted">No quizzes yet.</p>}
        <ul className="lite-list">
          {(quizzes ?? []).map((qz) => (
            <li key={qz.id}>
              <span className="grow">
                <b>{qz.title}</b>
                <small>
                  {qz.questions.length} question{qz.questions.length === 1 ? '' : 's'}
                </small>
              </span>
              <Button size="sm" icon="play" variant="primary" onClick={() => onPlay(qz)}>
                Play
              </Button>
              <Button size="sm" onClick={() => setEdit(structuredClone(qz))}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" icon="trash" aria-label={`Delete ${qz.title}`} onClick={() => save((quizzes ?? []).filter((x) => x.id !== qz.id))} />
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
const swap = <T,>(a: T[], i: number, j: number) => {
  const b = [...a];
  [b[i], b[j]] = [b[j], b[i]];
  return b;
};

interface Score {
  name: string;
  score: number;
  streak: number;
  gained: number;
}

export function QuizRun({ quiz, live, cls, onDone }: { quiz: Quiz; live: Live; cls: ClassRec | null; onDone(): void }) {
  const [phase, setPhase] = useState<'lobby' | 'question' | 'reveal' | 'board' | 'end'>('lobby');
  const [i, setI] = useState(0);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const q = quiz.questions[i];
  const { got } = useAnswers(live, phase === 'question' ? q : null, phase === 'question');
  const scores = useRef(new Map<string, Score>());
  const allAnswers = useRef<Report['answers']>([]);
  const reportId = useRef(newId());

  const ask = (k: number) => {
    const qq = quiz.questions[k];
    const ends = Date.now() + (qq.time || 20) * 1000;
    setI(k);
    setEndsAt(ends);
    setPhase('question');
    live.broadcast({ t: 'question', q: strip(qq), endsAt: ends, quiz: { index: k, total: quiz.questions.length } });
  };
  const ranked = () => [...scores.current.entries()].sort((a, b) => b[1].score - a[1].score);
  const reveal = () => {
    setPhase('reveal');
    setEndsAt(null);
    live.broadcast({ t: 'closed' });
    // Everyone who joined has a score row, even with no answer.
    for (const s of live.students) if (!scores.current.has(s.key)) scores.current.set(s.key, { name: s.name, score: 0, streak: 0, gained: 0 });
    for (const [key, sc] of scores.current) {
      const g = got.get(key);
      const ok = g ? mark(q, g.value) : false;
      sc.streak = ok ? sc.streak + 1 : 0;
      sc.gained = g ? points(ok, g.ms, q.time || 20) + (ok ? streakBonus(sc.streak) : 0) : 0;
      sc.score += sc.gained;
      if (g) allAnswers.current.push({ key, name: g.name, q: i, answer: answerText(q, g.value), correct: ok, ms: g.ms, points: sc.gained });
    }
    const counts = tally(q, [...got.values()].map((g) => g.value));
    const order = ranked();
    for (const [key, sc] of scores.current) {
      const g = got.get(key);
      live.sendTo(key, { t: 'reveal', correct: q.correct, accept: q.accept, counts, mine: { correct: g ? mark(q, g.value) : false, points: sc.gained, total: sc.score, rank: order.findIndex(([k]) => k === key) + 1 } });
    }
    chime(true);
  };
  const left = useCountdown(phase === 'question' ? endsAt : null, reveal);
  // Reveal as soon as every connected student has answered.
  useEffect(() => {
    if (phase === 'question' && live.students.length && live.students.every((s) => got.has(s.key))) reveal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [got, phase]);

  const finish = async () => {
    setPhase('end');
    fanfare();
    const order = ranked();
    const top = order.slice(0, 5).map(([, s]) => ({ name: s.name, score: s.score }));
    for (const [key, s] of scores.current) live.sendTo(key, { t: 'quizEnd', rank: order.findIndex(([k]) => k === key) + 1, score: s.score, top });
    await store.addReport({
      id: reportId.current,
      at: Date.now(),
      kind: 'quiz',
      title: quiz.title,
      classId: cls?.id ?? null,
      className: cls?.name ?? null,
      questions: quiz.questions,
      answers: allAnswers.current,
    });
  };

  const counts = useMemo(() => tally(q, [...got.values()].map((g) => g.value)), [q, got]);
  const max = Math.max(1, ...counts);
  const order = ranked();

  return (
    <div className="game host lite-run" role="dialog" aria-modal="true" aria-label={quiz.title}>
      <header className="game-top">
        <img src="./conek-lockup-dark.png" height={26} alt="conek" />
        <h1 className="truncate">{quiz.title}</h1>
        {phase !== 'lobby' && phase !== 'end' && (
          <span className="game-pill">
            Question {i + 1} of {quiz.questions.length}
          </span>
        )}
        {live.code && <span className="game-pill">Code {live.code}</span>}
        <span style={{ flex: 1 }} />
        <Button size="sm" variant="danger" onClick={() => (phase === 'end' ? onDone() : finish())}>
          {phase === 'end' ? 'Close' : 'End quiz'}
        </Button>
      </header>
      <main className="game-stage">
        {phase === 'lobby' && (
          <div className="lobby">
            <p className="ct-msg">{live.code ? `Students join with code ${live.code}. ${live.students.length} joined.` : 'Start the live class first so students can join on their devices.'}</p>
            <div className="lobby-players">
              {live.students.map((s) => (
                <span key={s.peerId} className="lobby-chip">
                  {s.name}
                </span>
              ))}
            </div>
          </div>
        )}
        {(phase === 'question' || phase === 'reveal') && (
          <div className="gq split">
            <div className="gq-left">
              <div className="gq-head">
                <div className="gq-count">
                  Question {i + 1} of {quiz.questions.length}
                </div>
                <h2 className="gq-prompt">{q.prompt}</h2>
              </div>
              <div className="gq-meta">
                {phase === 'question' && left !== null && <div className="lite-timer">{left}</div>}
                <div className="gq-answered">
                  <b>{got.size}</b>
                  <span>of {live.students.length} answered</span>
                </div>
              </div>
            </div>
            <div className="gq-right">
              {q.type === 'short' ? (
                <ul className="lite-words">
                  {phase === 'reveal' ? [...got.values()].map((g, k) => <li key={k} className={mark(q, g.value) ? 'right' : ''}>{g.value}</li>) : <li className="muted-li">Students type their answer.</li>}
                </ul>
              ) : (
                <ol className={`g-choices ${phase === 'reveal' ? 'results' : ''} n${q.choices.length}`}>
                  {q.choices.map((c, k) => {
                    const right = q.correct.includes(k);
                    return (
                      <li key={k} className={`g-choice ${phase === 'reveal' && !right && q.type !== 'poll' ? 'dim' : ''} ${phase === 'reveal' && right ? 'right' : ''}`} style={{ ['--c' as string]: COLORS[k] }}>
                        {phase === 'reveal' && <span className="g-choice-fill" style={{ width: `${(counts[k] / max) * 100}%` }} aria-hidden="true" />}
                        <span className="g-letter lg" aria-hidden="true">
                          {LETTERS[k]}
                        </span>
                        <span className="g-choice-text">{c}</span>
                        {phase === 'reveal' && right && <span className="g-right-badge">✓ Correct</span>}
                        {phase === 'reveal' && <span className="g-choice-n">{counts[k]}</span>}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        )}
        {phase === 'board' && (
          <div className="board">
            <h2>Leaderboard</h2>
            <ol className="board-list">
              {order.slice(0, 8).map(([key, s], k) => (
                <li key={key}>
                  <span className="board-rank">{k + 1}</span>
                  <span className="board-name truncate">{s.name}</span>
                  {s.streak >= 2 && <span className="board-streak">🔥 {s.streak}</span>}
                  {s.gained > 0 && <span className="board-gained">+{s.gained}</span>}
                  <span className="board-score">{s.score}</span>
                </li>
              ))}
            </ol>
            {!order.length && <p className="ct-msg">No players yet.</p>}
          </div>
        )}
        {phase === 'end' && (
          <div className="finale">
            <p className="finale-kicker">Final standings</p>
            <ol className="finale-top">
              {order.slice(0, 3).map(([key, s], k) => (
                <li key={key} className={`finale-card ${['gold', 'silver', 'bronze'][k]}`}>
                  <span className="finale-rank">{['1st', '2nd', '3rd'][k]}</span>
                  <span className="finale-name">{s.name}</span>
                  <span className="finale-score">{s.score.toLocaleString()} pts</span>
                </li>
              ))}
            </ol>
            {order.length > 3 && (
              <ol className="board-list compact" start={4}>
                {order.slice(3).map(([key, s], k) => (
                  <li key={key}>
                    <span className="board-rank">{k + 4}</span>
                    <span className="board-name truncate">{s.name}</span>
                    <span className="board-score">{s.score}</span>
                  </li>
                ))}
              </ol>
            )}
            <p className="ct-hint">Saved in Reports.</p>
          </div>
        )}
      </main>
      <footer className="game-bottom">
        <span style={{ flex: 1 }} />
        {phase === 'lobby' && (
          <Button variant="primary" icon="play" disabled={!live.code} onClick={() => ask(0)}>
            Start quiz
          </Button>
        )}
        {phase === 'question' && <Button onClick={reveal}>Show answer</Button>}
        {phase === 'reveal' && (
          <Button variant="primary" onClick={() => setPhase('board')}>
            Leaderboard
          </Button>
        )}
        {phase === 'board' &&
          (i + 1 < quiz.questions.length ? (
            <Button variant="primary" onClick={() => ask(i + 1)}>
              Next question
            </Button>
          ) : (
            <Button variant="primary" icon="trophy" onClick={finish}>
              Final standings
            </Button>
          ))}
      </footer>
    </div>
  );
}

