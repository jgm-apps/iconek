import { ExportMenu } from '../reports/ExportMenu';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, parseDate, timeAgo, type ClassSummary } from '../api';
import { Icon } from '../components/Icon';
import { Button, ConfirmModal, EmptyState, ErrorAlert, HelpTip, Modal, PageHead, Spinner, useAsync, useToast } from '../components/ui';
import { BankPicker } from '../questions/BankPages';
import { QuestionEditor } from '../questions/QuestionEditor';
import { TYPE_LABEL, type Question } from '../questions/model';
import { DEFAULT_SETTINGS, GAME_TYPES, POINTS_LABEL, TIME_LIMITS, keyText, type GameSettings, type GameSummary, type PointsMode, type Quiz, type QuizItem } from './model';
import { RichText, plainText } from '../questions/RichText';

const STATUS: Record<GameSummary['status'], string> = { lobby: 'Waiting to start', running: 'In progress', finished: 'Finished' };

/* ═════════════ Quizzes list ═════════════ */

export function QuizzesPage() {
  const data = useAsync(() => Promise.all([api.get<{ quizzes: Quiz[] }>('/api/quizzes'), api.get<{ games: GameSummary[] }>('/api/games')]), []);
  const nav = useNavigate();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [playing, setPlaying] = useState<Quiz | null>(null);
  const [deleting, setDeleting] = useState<Quiz | null>(null);
  if (data.loading && !data.data) return <Spinner />;
  const [{ quizzes }, { games }] = data.data ?? [{ quizzes: [] }, { games: [] }];
  const active = games.filter((g) => g.status !== 'finished');
  return (
    <>
      <PageHead
        title="Quizzes"
        subtitle="Quiz games with points for speed and accuracy, leaderboards and teams. Play live in class, or set a self-paced challenge."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
            New quiz
          </Button>
        }
      />
      <ErrorAlert error={data.error} />
      {active.length > 0 && (
        <section className="stack" style={{ gap: 10, marginBottom: 24 }}>
          {active.map((g) => (
            <div key={g.id} className="card card-pad row wrap" style={{ borderColor: '#e1c6ff', background: '#fbf8ff' }}>
              <span className={`badge ${g.mode === 'live' ? 'badge-live' : 'badge-brand'}`}>{g.mode === 'live' ? 'Live game' : 'Challenge'}</span>
              <div style={{ flex: 1, minWidth: 180 }}>
                <strong>{g.title}</strong>
                <div className="small muted">
                  {g.className} · {STATUS[g.status]} · {g.players} player{g.players === 1 ? '' : 's'}
                  {g.mode === 'self' && g.deadline && ` · until ${parseDate(g.deadline)?.toLocaleString()}`}
                </div>
              </div>
              <Button variant="primary" icon="play" onClick={() => nav(`/game/${g.id}`)}>
                {g.mode === 'live' ? 'Open game' : 'Watch progress'}
              </Button>
            </div>
          ))}
        </section>
      )}
      {quizzes.length === 0 ? (
        <div className="card">
          <EmptyState icon="trophy" title="No quizzes yet" action={<Button variant="primary" onClick={() => setCreating(true)}>Create your first quiz</Button>}>
            Build a quiz from questions in your bank (or write new ones), then play it as a live game or set it as a challenge.
          </EmptyState>
        </div>
      ) : (
        <div className="grid grid-3">
          {quizzes.map((q) => (
            <div key={q.id} className="card tile quiz-tile">
              <div className="row">
                <span className="tile-icon">
                  <Icon name="trophy" />
                </span>
                <span className="spacer" />
                <span className="small muted">{q.gamesPlayed ? `Played ${q.gamesPlayed}×` : 'Not played yet'}</span>
              </div>
              <div>
                <h3>
                  <Link to={`/teacher/quizzes/${q.id}`}>{q.title}</Link>
                </h3>
                <p className="small muted">
                  {q.questionCount} question{q.questionCount === 1 ? '' : 's'} · edited {timeAgo(q.updatedAt)}
                </p>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <Button size="sm" variant="primary" icon="play" disabled={!q.questionCount} onClick={() => setPlaying(q)}>
                  Play
                </Button>
                <Button size="sm" icon="pen" onClick={() => nav(`/teacher/quizzes/${q.id}`)}>
                  Edit
                </Button>
                <span className="spacer" />
                <Button
                  size="sm"
                  variant="ghost"
                  icon="copy"
                  aria-label={`Duplicate ${q.title}`}
                  title="Duplicate"
                  onClick={async () => {
                    await api.post(`/api/quizzes/${q.id}/duplicate`);
                    toast('Quiz duplicated');
                    data.reload();
                  }}
                />
                <Button size="sm" variant="ghost" icon="trash" aria-label={`Delete ${q.title}`} title="Delete" onClick={() => setDeleting(q)} />
              </div>
            </div>
          ))}
        </div>
      )}
      {games.some((g) => g.status === 'finished') && (
        <section style={{ marginTop: 28 }}>
          <h2 style={{ marginBottom: 12 }}>Past games</h2>
          <div className="card table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Quiz</th>
                  <th>Class</th>
                  <th>Type</th>
                  <th>Players</th>
                  <th>Played</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {games
                  .filter((g) => g.status === 'finished')
                  .map((g) => (
                    <tr key={g.id}>
                      <td>
                        <strong>{g.title}</strong>
                      </td>
                      <td>{g.className}</td>
                      <td>{g.mode === 'live' ? 'Live game' : 'Challenge'}</td>
                      <td>{g.players}</td>
                      <td>{timeAgo(g.endedAt ?? g.createdAt)}</td>
                      <td className="actions">
                        <Button size="sm" icon="bars" onClick={() => nav(`/teacher/games/${g.id}/results`)}>
                          Results
                        </Button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {creating && <NewQuizModal onClose={() => setCreating(false)} onCreated={(q) => nav(`/teacher/quizzes/${q.id}`)} />}
      {playing && <StartGameModal quiz={playing} onClose={() => setPlaying(null)} />}
      {deleting && (
        <ConfirmModal
          danger
          title="Delete this quiz?"
          message="The questions stay in your question bank, and results of past games are kept."
          confirmLabel="Delete quiz"
          onConfirm={async () => {
            await api.del(`/api/quizzes/${deleting.id}`);
            setDeleting(null);
            data.reload();
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

function NewQuizModal({ onClose, onCreated }: { onClose(): void; onCreated(q: Quiz): void }) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const { quiz } = await api.post<{ quiz: Quiz }>('/api/quizzes', { title });
      onCreated(quiz);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title="New quiz"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Create
          </Button>
        </>
      }
    >
      <ErrorAlert error={error} />
      <div className="field">
        <label htmlFor="qt">Title</label>
        <input id="qt" className="input" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} placeholder="For example: Solar system review" />
      </div>
    </Modal>
  );
}

/* ═════════════ Quiz editor ═════════════ */

export function QuizEditorPage() {
  const id = Number(useParams().id);
  const data = useAsync(() => api.get<{ quiz: Quiz }>(`/api/quizzes/${id}`), [id]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState<QuizItem[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [writing, setWriting] = useState<Question | true | null>(null);
  const [playing, setPlaying] = useState(false);
  const [defaultTime, setDefaultTime] = useState(20);
  const toast = useToast();

  useEffect(() => {
    const q = data.data?.quiz;
    if (!q) return;
    setTitle(q.title);
    setDescription(q.description);
    setItems(q.items ?? []);
    setDirty(false);
  }, [data.data]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const change = (next: QuizItem[]) => {
    setItems(next);
    setDirty(true);
  };
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const { quiz } = await api.put<{ quiz: Quiz }>(`/api/quizzes/${id}`, {
        title,
        description,
        items: items.map((it) => ({ questionId: it.question.id, timeLimit: it.timeLimit, pointsMode: it.pointsMode })),
      });
      data.setData({ quiz });
      toast('Quiz saved');
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const totalSeconds = useMemo(() => items.reduce((n, it) => n + it.timeLimit, 0), [items]);
  if (data.loading && !data.data) return <Spinner />;
  if (!data.data) return <ErrorAlert error={data.error} />;

  const add = (q: Question) => {
    if (!GAME_TYPES.includes(q.type)) return toast(`${TYPE_LABEL[q.type]} questions cannot be used in quizzes.`, 'error');
    change([...items, { question: q, timeLimit: defaultTime, pointsMode: q.type === 'poll' ? 'none' : 'standard' }]);
  };
  const move = (i: number, d: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    change(next);
  };

  return (
    <>
      <PageHead
        crumb={{ to: '/teacher/quizzes', label: 'Quizzes' }}
        title={title || 'Untitled quiz'}
        subtitle={`${items.length} question${items.length === 1 ? '' : 's'} · about ${Math.ceil((totalSeconds + items.length * 12) / 60)} minutes to play`}
        actions={
          <>
            <Button variant={dirty ? 'primary' : 'default'} icon="check" loading={saving} onClick={save} disabled={!dirty}>
              {dirty ? 'Save' : 'Saved'}
            </Button>
            <Button
              variant="primary"
              icon="play"
              disabled={!items.length}
              onClick={async () => {
                if (dirty && !(await save())) return;
                setPlaying(true);
              }}
            >
              Play
            </Button>
          </>
        }
      />
      <ErrorAlert error={error} />
      <div className="card card-pad stack" style={{ marginBottom: 16 }}>
        <div className="row wrap" style={{ alignItems: 'flex-start' }}>
          <div className="field" style={{ flex: 2, minWidth: 240 }}>
            <label htmlFor="qz-title">Title</label>
            <input
              id="qz-title"
              className="input"
              maxLength={160}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
            />
          </div>
          <div className="field" style={{ flex: 3, minWidth: 240 }}>
            <label htmlFor="qz-desc">Description (optional)</label>
            <input
              id="qz-desc"
              className="input"
              maxLength={1000}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setDirty(true);
              }}
            />
          </div>
        </div>
      </div>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <h2 style={{ flex: 1 }}>Questions</h2>
        <label className="small muted row" style={{ gap: 6 }}>
          Time for new questions
          <select className="input" style={{ width: 90, height: 34 }} value={defaultTime} onChange={(e) => setDefaultTime(Number(e.target.value))}>
            {TIME_LIMITS.map((t) => (
              <option key={t} value={t}>
                {t} s
              </option>
            ))}
          </select>
        </label>
        <Button icon="question" onClick={() => setPicking(true)}>
          Add from question bank
        </Button>
        <Button variant="primary" icon="plus" onClick={() => setWriting(true)}>
          New question
        </Button>
        <HelpTip
          title="Points and timing"
          what="Students score up to 1000 points per question (2000 for double points). Answering straight away keeps all the points; answering as time runs out keeps half. Wrong answers score 0. Partly right answers (blanks, ordering) score part of the points."
          when="Use double points for a final question, and No points for warm-ups and polls."
          how="With the streak bonus on, students get +100 for 2 right in a row, up to +500."
          manual="quizzes"
        />
      </div>
      {items.length === 0 ? (
        <div className="card">
          <EmptyState icon="question" title="No questions yet">
            Add multiple choice, true/false, multiple select, short answer, numerical, fill in the blanks, ordering or poll questions.
          </EmptyState>
        </div>
      ) : (
        <ol className="quiz-items">
          {items.map((it, i) => (
            <li key={`${it.question.id}-${i}`} className="card">
              <span className="quiz-num">{i + 1}</span>
              <div className="quiz-q">
                <div className="small muted">{TYPE_LABEL[it.question.type]}</div>
                <strong>
                  <RichText text={it.question.prompt} />
                </strong>
                {it.question.type !== 'poll' && (
                  <div className="small muted truncate">
                    Answer: <RichText text={keyText({ ...it.question, imageUrl: null }, keyOf(it.question))} />
                  </div>
                )}
              </div>
              <select
                className="input"
                aria-label={`Time for question ${i + 1}`}
                value={it.timeLimit}
                onChange={(e) => change(items.map((x, j) => (j === i ? { ...x, timeLimit: Number(e.target.value) } : x)))}
              >
                {TIME_LIMITS.map((t) => (
                  <option key={t} value={t}>
                    {t} s
                  </option>
                ))}
              </select>
              <select
                className="input"
                aria-label={`Points for question ${i + 1}`}
                value={it.pointsMode}
                onChange={(e) => change(items.map((x, j) => (j === i ? { ...x, pointsMode: e.target.value as PointsMode } : x)))}
              >
                {(Object.keys(POINTS_LABEL) as PointsMode[]).map((m) => (
                  <option key={m} value={m}>
                    {POINTS_LABEL[m]}
                  </option>
                ))}
              </select>
              <div className="row" style={{ gap: 2 }}>
                <Button size="sm" variant="ghost" icon="up" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
                <Button size="sm" variant="ghost" icon="down" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)} />
                <Button size="sm" variant="ghost" icon="pen" aria-label="Edit question" onClick={() => setWriting(it.question)} />
                <Button size="sm" variant="ghost" icon="trash" aria-label="Remove from quiz" onClick={() => change(items.filter((_, j) => j !== i))} />
              </div>
            </li>
          ))}
        </ol>
      )}
      {picking && <BankPicker title="Add a question to the quiz" actionLabel="Add" allowedTypes={GAME_TYPES} onClose={() => setPicking(false)} onPick={add} />}
      {writing && (
        <QuestionEditor
          initial={writing === true ? undefined : writing}
          allowedTypes={GAME_TYPES}
          onClose={() => setWriting(null)}
          onSaved={(q) => {
            if (writing === true) add(q);
            else change(items.map((x) => (x.question.id === q.id ? { ...x, question: q } : x)));
            setWriting(null);
          }}
        />
      )}
      {playing && data.data && <StartGameModal quiz={data.data.quiz} onClose={() => setPlaying(false)} />}
    </>
  );
}

/** The answer key as the editor stores it (for the one-line preview). */
function keyOf(q: Question): Record<string, any> | null {
  const d = q.data;
  switch (q.type) {
    case 'mc':
      return { choice: d.correct?.[0] };
    case 'ms':
      return { choices: d.correct };
    case 'tf':
      return { value: d.correct };
    case 'short':
      return { accepted: d.accepted };
    case 'numeric':
      return { value: d.value, tolerance: d.tolerance, unit: d.unit };
    case 'fill':
      return { blanks: [...String(d.text).matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1].split('|')) };
    case 'ordering':
      return { order: (d.items as { id: string }[]).map((x) => x.id) };
    default:
      return null;
  }
}

/* ═════════════ Starting a game ═════════════ */

export function StartGameModal({ quiz, onClose }: { quiz: Quiz; onClose(): void }) {
  const classes = useAsync(() => api.get<{ classes: ClassSummary[] }>('/api/classes'), []);
  const nav = useNavigate();
  const [classId, setClassId] = useState<number | ''>('');
  const [mode, setMode] = useState<'live' | 'self'>('live');
  const [s, setS] = useState<GameSettings>(DEFAULT_SETTINGS);
  const toLocal = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const [deadline, setDeadline] = useState(() => {
    const d = new Date(Date.now() + 7 * 86400e3);
    d.setHours(17, 0, 0, 0);
    return toLocal(d);
  });
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const list = (classes.data?.classes ?? []).filter((c) => !c.archived);
  useEffect(() => {
    if (list.length === 1 && classId === '') setClassId(list[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classes.data]);
  const set = <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => setS((x) => ({ ...x, [k]: v }));

  const start = async () => {
    if (!classId) return setError('Choose a class.');
    setBusy(true);
    setError(null);
    try {
      const { game } = await api.post<{ game: GameSummary }>(`/api/quizzes/${quiz.id}/games`, {
        classId,
        mode,
        settings: s,
        deadline: mode === 'self' ? new Date(deadline).toISOString() : null,
      });
      nav(`/game/${game.id}`);
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && typeof e.data.gameId === 'number') setExisting(e.data.gameId);
      setBusy(false);
    }
  };

  return (
    <Modal
      wide
      title={`Play “${quiz.title}”`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="play" loading={busy} onClick={start}>
            {mode === 'live' ? 'Open the game lobby' : 'Set the challenge'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <ErrorAlert error={error ?? classes.error} />
        {existing && (
          <Button size="sm" onClick={() => nav(`/game/${existing}`)}>
            Open the running game
          </Button>
        )}
        <div className="field">
          <label htmlFor="sg-class">Class</label>
          <select id="sg-class" className="input" value={classId} onChange={(e) => setClassId(Number(e.target.value) || '')}>
            <option value="">Choose a class…</option>
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.studentCount} students)
              </option>
            ))}
          </select>
        </div>
        <div className="mode-pick" role="radiogroup" aria-label="How to play">
          <button type="button" role="radio" aria-checked={mode === 'live'} className={mode === 'live' ? 'on' : ''} onClick={() => setMode('live')}>
            <Icon name="live" size={22} />
            <b>Live game</b>
            <span>Everyone plays together. You show the questions on the big screen and move on when ready.</span>
          </button>
          <button type="button" role="radio" aria-checked={mode === 'self'} className={mode === 'self' ? 'on' : ''} onClick={() => setMode('self')}>
            <Icon name="clock" size={22} />
            <b>Self-paced challenge</b>
            <span>Students play on their own devices, in class or at home, until the deadline.</span>
          </button>
        </div>
        {mode === 'self' && (
          <div className="field" style={{ maxWidth: 280 }}>
            <label htmlFor="sg-deadline">Deadline</label>
            <input id="sg-deadline" className="input" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </div>
        )}
        <div className="settings-grid">
          <div className="field">
            <label htmlFor="sg-teams">Teams</label>
            <select id="sg-teams" className="input" value={s.teams} onChange={(e) => set('teams', Number(e.target.value))}>
              <option value={0}>No teams: everyone for themselves</option>
              {[2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n} teams (picked at random, team score is the average)
                </option>
              ))}
            </select>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={s.names === 'nicknames'} onChange={(e) => set('names', e.target.checked ? 'nicknames' : 'real')} /> Show fun nicknames instead of names on the big
            screen
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={s.streakBonus} onChange={(e) => set('streakBonus', e.target.checked)} /> Streak bonus for answers right in a row
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={s.shuffleQuestions} onChange={(e) => set('shuffleQuestions', e.target.checked)} /> Shuffle the question order
          </label>
          {mode === 'live' && (
            <>
              <label className="checkbox">
                <input type="checkbox" checked={s.questionOnDevices} onChange={(e) => set('questionOnDevices', e.target.checked)} /> Show questions and answers on students' devices
                (turn off to show them only on the big screen)
              </label>
              <label className="checkbox">
                <input type="checkbox" checked={s.autoReveal} onChange={(e) => set('autoReveal', e.target.checked)} /> Show the answer as soon as everyone has answered
              </label>
              <label className="checkbox">
                <input type="checkbox" checked={s.music} onChange={(e) => set('music', e.target.checked)} /> Music and sound effects on the big screen
              </label>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ═════════════ Results ═════════════ */

interface Results {
  game: { id: number; title: string; mode: 'live' | 'self'; status: string; createdAt: string; endedAt: string | null; total: number; settings: GameSettings };
  teams: { team: number; name: string; color: string; members: number; score: number; rank: number }[];
  players: {
    id: number;
    name: string;
    nickname: string;
    team: number | null;
    rank: number;
    score: number;
    correct: number;
    answered: number;
    graded: number;
    bestStreak: number;
    averageSeconds: number | null;
    answers: ({ correct: boolean | null; fraction: number | null; points: number; seconds: number; answer: Record<string, unknown> | null } | null)[];
  }[];
  questions: { index: number; type: Question['type']; prompt: string; data: Record<string, any>; graded: boolean; answered: number; correct: number; averageSeconds: number | null; key: Record<string, any> | null; timeLimit: number }[];
}

export function GameResultsPage() {
  const id = Number(useParams().id);
  const data = useAsync(() => api.get<Results>(`/api/games/${id}/results`), [id]);
  const [tab, setTab] = useState<'players' | 'questions'>('players');
  if (data.loading && !data.data) return <Spinner />;
  if (!data.data) return <ErrorAlert error={data.error} />;
  const r = data.data;
  const n = r.players.length;
  const gradedQs = r.questions.filter((q) => q.graded);
  const accuracy = gradedQs.length && n ? Math.round((gradedQs.reduce((s, q) => s + q.correct, 0) / (gradedQs.length * n)) * 100) : null;
  return (
    <>
      <PageHead
        crumb={{ to: '/teacher/quizzes', label: 'Quizzes' }}
        title={`Results: ${r.game.title}`}
        subtitle={`${r.game.mode === 'live' ? 'Live game' : 'Self-paced challenge'} · ${parseDate(r.game.endedAt ?? r.game.createdAt)?.toLocaleString()} · ${n} player${n === 1 ? '' : 's'}`}
        actions={<ExportMenu base={`/api/reports/games/${id}`} csvTable="Players" csvLabel="players" />}
      />
      <div className="stat-row">
        <div className="card card-pad">
          <div className="small muted">Players</div>
          <b>{n}</b>
        </div>
        <div className="card card-pad">
          <div className="small muted">Class accuracy</div>
          <b>{accuracy === null ? '—' : `${accuracy}%`}</b>
        </div>
        <div className="card card-pad">
          <div className="small muted">Top score</div>
          <b>{r.players[0]?.score ?? 0}</b>
        </div>
        {r.teams.length > 0 && (
          <div className="card card-pad">
            <div className="small muted">Winning team</div>
            <b style={{ color: r.teams.find((t) => t.rank === 1)?.color }}>{r.teams.find((t) => t.rank === 1)?.name}</b>
          </div>
        )}
      </div>
      <div className="segmented" role="tablist" style={{ margin: '16px 0' }}>
        <button role="tab" aria-selected={tab === 'players'} className={tab === 'players' ? 'on' : ''} onClick={() => setTab('players')}>
          Students
        </button>
        <button role="tab" aria-selected={tab === 'questions'} className={tab === 'questions' ? 'on' : ''} onClick={() => setTab('questions')}>
          Questions
        </button>
      </div>
      {tab === 'players' ? (
        <div className="card table-wrap">
          <table className="table results-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Student</th>
                {r.teams.length > 0 && <th>Team</th>}
                <th>Score</th>
                <th>Correct</th>
                <th>Best streak</th>
                <th>Avg time</th>
                {r.questions.map((q) => (
                  <th key={q.index} title={plainText(q.prompt)}>
                    Q{q.index + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.players.map((p) => (
                <tr key={p.id}>
                  <td>{p.rank}</td>
                  <td>
                    <strong>{p.name}</strong>
                    {r.game.settings.names === 'nicknames' && <div className="tiny muted">{p.nickname}</div>}
                  </td>
                  {r.teams.length > 0 && <td style={{ color: r.teams.find((t) => t.team === p.team)?.color }}>{r.teams.find((t) => t.team === p.team)?.name}</td>}
                  <td>
                    <b>{p.score}</b>
                  </td>
                  <td>
                    {p.correct}/{p.graded}
                  </td>
                  <td>{p.bestStreak}</td>
                  <td>{p.averageSeconds === null ? '—' : `${p.averageSeconds} s`}</td>
                  {p.answers.map((a, i) => (
                    <td key={i} className={`cell-ans ${!a || !a.answer ? 'none' : a.correct === null ? 'neutral' : a.correct ? 'right' : (a.fraction ?? 0) > 0 ? 'partial' : 'wrong'}`} title={a?.answer ? `${a.points} points · ${a.seconds} s` : 'No answer'}>
                      {!a || !a.answer ? '–' : a.correct === null ? '•' : a.correct ? '✓' : (a.fraction ?? 0) > 0 ? `${Math.round((a.fraction ?? 0) * 100)}%` : '✗'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {r.questions.map((q) => (
            <div key={q.index} className="card card-pad row wrap">
              <span className="quiz-num">{q.index + 1}</span>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div className="small muted">
                  {TYPE_LABEL[q.type]} · {q.timeLimit} s
                </div>
                <strong>
                  <RichText text={q.prompt} />
                </strong>
                {q.key && <div className="small muted">Answer: <RichText text={keyText({ type: q.type, prompt: q.prompt, imageUrl: null, data: q.data }, q.key)} /></div>}
              </div>
              {q.graded ? (
                <div className="q-acc" title={`${q.correct} of ${n} correct`}>
                  <div className="progress-line" style={{ width: 160 }}>
                    <span style={{ width: `${n ? (q.correct / n) * 100 : 0}%`, background: q.correct / Math.max(1, n) < 0.5 ? 'var(--amber-700)' : undefined }} />
                  </div>
                  <span className="small">
                    {n ? Math.round((q.correct / n) * 100) : 0}% correct · {q.answered} answered{q.averageSeconds !== null && ` · ${q.averageSeconds} s avg`}
                  </span>
                </div>
              ) : (
                <span className="small muted">Poll · {q.answered} answered</span>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ═════════════ Student: quizzes on the home page ═════════════ */

export function StudentQuizzes() {
  const data = useAsync(() => api.get<{ games: GameSummary[] }>('/api/games'), []);
  const nav = useNavigate();
  useEffect(() => {
    const t = setInterval(() => data.reload(), 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const games = data.data?.games ?? [];
  if (!games.length) return null;
  return (
    <section className="stack" style={{ gap: 10, marginBottom: 24 }}>
      {games.map((g) => {
        const done = g.status === 'finished' || g.me?.finished;
        return (
          <div key={g.id} className="card card-pad row wrap quiz-banner">
            <span className={`badge ${g.mode === 'live' ? 'badge-live' : 'badge-brand'}`}>{g.mode === 'live' ? 'Live quiz' : 'Challenge'}</span>
            <div style={{ flex: 1, minWidth: 180 }}>
              <strong>{g.title}</strong>
              <div className="small muted">
                {g.className} · {g.questions} questions
                {g.mode === 'self' && g.deadline && g.status !== 'finished' && ` · until ${parseDate(g.deadline)?.toLocaleString()}`}
                {g.me && ` · ${g.me.score} points`}
              </div>
            </div>
            {g.status === 'finished' ? (
              <span className="badge">Finished</span>
            ) : done ? (
              <Button onClick={() => nav(`/game/${g.id}`)}>See my score</Button>
            ) : (
              <Button variant="primary" size="lg" icon="play" onClick={() => nav(`/game/${g.id}`)}>
                {g.mode === 'live' ? 'Join' : g.me ? 'Continue' : 'Start'}
              </Button>
            )}
          </div>
        );
      })}
    </section>
  );
}
