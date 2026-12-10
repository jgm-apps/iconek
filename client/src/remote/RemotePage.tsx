import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type MediaInfo, type MediaState, type Stroke } from '../api';
import { Icon } from '../components/Icon';
import { Button, ConfirmModal, ErrorAlert, useToast } from '../components/ui';
import { PageThumb, Stage, type Tool } from '../live/Stage';
import { useLiveSession } from '../live/useLiveSession';
import type { TeacherRun } from '../live/questionTypes';
import { useCountdown } from '../live/TeacherQuestionPanel';
import { QuestionHeader } from '../questions/QuestionEditor';
import { Results } from '../questions/Results';
import { formatSeconds, TYPE_LABEL, type QuestionDraft, type ResponseInfo } from '../questions/model';
import { CardScanner } from '../cards/Scanner';
import type { Letter } from '../cards/recognize';
import { RichText } from '../questions/RichText';

interface Me {
  deviceId: number;
  sessionId: number;
  title: string;
  className: string;
  teacherName: string;
}

/**
 * The wireless controller, opened on the teacher's phone or tablet.
 * Pairs with a QR link (/remote?pair=…) or a 6-character code, then controls that one live session.
 */
export function RemotePage() {
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setMe(await api.get<Me>('/api/remote/me'));
    } catch {
      setMe(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    document.title = 'Remote · Conek';
    const token = new URLSearchParams(location.search).get('pair');
    if (token) {
      history.replaceState(null, '', '/remote');
      api
        .post('/api/remote/pair', { token })
        .then(load)
        .catch((e: ApiError) => {
          setError(e.message);
          load();
        });
    } else load();
  }, [load]);

  if (checking)
    return (
      <div className="remote remote-center">
        <span className="spinner" />
      </div>
    );
  if (!me)
    return (
      <PairScreen
        initialError={error}
        onPaired={() => {
          setChecking(true);
          load();
        }}
      />
    );
  return <Controller me={me} onUnpaired={() => setMe(null)} />;
}

function PairScreen({ onPaired, initialError }: { onPaired(): void; initialError: string | null }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);
  return (
    <div className="remote remote-center">
      <div className="remote-pair">
        <div className="tile-icon" style={{ margin: '0 auto 14px', width: 52, height: 52 }}>
          <Icon name="phone" size={26} />
        </div>
        <h1>Pair this phone</h1>
        <p>
          On the presentation computer, click <b>Pair phone</b>. Scan the QR code with your camera, or type the code shown there.
        </p>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await api.post('/api/remote/pair', { code });
              onPaired();
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <ErrorAlert error={error} />
          <input
            className="input pin-input"
            aria-label="Pairing code"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            maxLength={7}
            placeholder="ABC 123"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            autoFocus
          />
          <Button variant="primary" size="lg" block loading={busy} disabled={code.replace(/\W/g, '').length !== 6}>
            Pair
          </Button>
        </form>
      </div>
    </div>
  );
}

type Tab = 'slide' | 'media' | 'questions' | 'scan' | 'class';

function Controller({ me, onUnpaired }: { me: Me; onUnpaired(): void }) {
  const live = useLiveSession(me.sessionId, { remote: true });
  const { state, setState, emit, teacherRun, setTeacherRun, placements, setPlacements, presence, mediaStates, setMediaStates, serverOffset } = live;
  const [tab, setTab] = useState<Tab>('slide');
  const [tool, setTool] = useState<Tool>('laser');
  const [myStrokes, setMyStrokes] = useState<{ page: number; id: string }[]>([]);
  const [gate, setGate] = useState<number | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [showNotes, setShowNotes] = useState(true);
  const toast = useToast();

  // Keep the screen awake while controlling a lesson (where the browser allows it).
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    const req = () =>
      (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock
        ?.request('screen')
        .then((l) => (lock = l))
        .catch(() => {});
    req();
    const vis = () => document.visibilityState === 'visible' && req();
    document.addEventListener('visibilitychange', vis);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      lock?.release().catch(() => {});
    };
  }, []);

  const unpair = async () => {
    await api.post('/api/remote/unpair').catch(() => {});
    onUnpaired();
  };

  if (live.revoked)
    return (
      <EndScreen title="This phone was disconnected" text="The teacher's computer disconnected this phone, or the pairing expired." action="Pair again" onAction={unpair} />
    );
  if (live.ended) return <EndScreen title="The session has ended" text="Thank you! Pair again when you start your next lesson." action="Pair with a new session" onAction={unpair} />;
  if (live.error) return <EndScreen title="Cannot control this session" text={live.error} action="Pair again" onAction={unpair} />;
  if (!state)
    return (
      <div className="remote remote-center">
        <div className="row" style={{ color: '#cda7f8' }}>
          <span className="spinner" /> Connecting to {me.title}…
        </div>
      </div>
    );

  const s = state;
  const page = s.currentPage;
  const buzz = () => navigator.vibrate?.(12);
  const report = (r: { ok: true } | { ok: false; error: string }): r is { ok: true } => {
    if (!r.ok) toast(r.error ?? 'That did not work.', 'error');
    return r.ok;
  };

  const goTo = async (p: number, force = false) => {
    const target = Math.max(1, Math.min(s.pageCount, p));
    if (target === page) return;
    if (!force && target > page && teacherRun?.required && teacherRun.status === 'open' && teacherRun.notAnswered.length > 0) return setGate(target);
    buzz();
    setState((st) => st && { ...st, currentPage: target });
    const r = await emit('page:set', { page: target });
    if (!report(r)) {
      setState((st) => st && { ...st, currentPage: page });
    }
  };

  const pageMedia = s.media.filter((m) => m.page === page);
  const pagePlacements = placements.filter((p) => p.page === page);
  const docLike = !!s.document && s.document.kind === 'pdf' && !s.document.sourceFormat.startsWith('ppt');

  const launch = async (payload: { placementId?: number; inline?: Partial<QuestionDraft> }) => {
    const r = await emit('question:launch', payload);
    if (!report(r)) return;
    setTeacherRun(r.run as TeacherRun);
    if (payload.placementId) setPlacements((ps) => ps.map((p) => (p.id === payload.placementId ? { ...p, lastRunId: (r.run as TeacherRun).runId } : p)));
    setTab((t) => (t === 'scan' ? 'scan' : 'questions'));
    buzz();
  };
  const runAct = async (event: string, extra: Record<string, unknown> = {}) => {
    if (!teacherRun) return;
    const r = await emit(event, { runId: teacherRun.runId, ...extra });
    if (!report(r)) return;
    if (event === 'question:dismiss') setTeacherRun(null);
    else setTeacherRun(r.run as TeacherRun);
  };
  const controlMedia = async (mediaId: number, patch: { open?: boolean; playing?: boolean; time?: number }) => {
    buzz();
    const r = await emit('media:control', { mediaId, ...patch });
    if (report(r)) setMediaStates((all) => ({ ...all, [mediaId]: r.state as MediaState }));
  };

  return (
    <div className="remote">
      <header className="remote-top">
        <span className="badge badge-live">Live</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="remote-title">{s.title}</div>
          <div className="tiny" style={{ color: '#cda7f8' }}>
            {s.class.name} · {presence?.onlineCount ?? 0}/{presence?.enrolledCount ?? 0} students
          </div>
        </div>
        <span className={`conn ${live.connected ? 'ok' : ''}`}>
          <span className="dot" />
        </span>
      </header>

      <nav className="remote-tabs" role="tablist">
        {(
          [
            ['slide', 'Slide', 'live'],
            ['media', `Media${pageMedia.length ? ` (${pageMedia.length})` : ''}`, 'play'],
            ['questions', 'Questions', 'question'],
            ['scan', 'Scan cards', 'qr'],
            ['class', 'Class', 'users'],
          ] as const
        ).map(([id, label, icon]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            <Icon name={icon} size={18} />
            <span>{label}</span>
            {id === 'questions' && teacherRun && teacherRun.status === 'open' && <span className="remote-dot" aria-label="Question open" />}
            {id === 'class' && live.help.length > 0 && <span className="hand-count" aria-label={`${live.help.length} raised hands`}>{live.help.length}</span>}
          </button>
        ))}
      </nav>

      <main className="remote-main">
        {tab === 'slide' && (
          <div className="stack" style={{ gap: 10 }}>
            <div className="remote-stage">
              <Stage
                document={s.document}
                page={page}
                zoom={1}
                strokes={s.strokes[page] ?? []}
                tool={tool}
                color="#e11d48"
                width={5}
                crop={docLike && s.displayMode === 'presentation'}
                onLaser={(p) => live.sendLaser(p ? { ...p, page } : null)}
                onStroke={async (st: Stroke) => {
                  setState((x) => x && { ...x, strokes: { ...x.strokes, [page]: [...(x.strokes[page] ?? []), st] } });
                  if (report(await emit('stroke:add', { page, stroke: st }))) setMyStrokes((m) => [...m, { page, id: st.id }]);
                }}
              />
            </div>
            <div className="remote-tools" role="toolbar" aria-label="Pointer tools">
              {(
                [
                  ['laser', 'laser', 'Laser'],
                  ['pen', 'pen', 'Draw'],
                  ['cursor', 'cursor', 'Off'],
                ] as const
              ).map(([t, icon, label]) => (
                <button key={t} className={tool === t ? 'on' : ''} aria-pressed={tool === t} onClick={() => setTool(t)}>
                  <Icon name={icon} size={18} /> {label}
                </button>
              ))}
              <button
                disabled={!myStrokes.some((m) => m.page === page)}
                onClick={async () => {
                  const last = [...myStrokes].reverse().find((m) => m.page === page);
                  if (!last) return;
                  setMyStrokes((m) => m.filter((x) => x !== last));
                  setState((x) => x && { ...x, strokes: { ...x.strokes, [page]: (x.strokes[page] ?? []).filter((k) => k.id !== last.id) } });
                  report(await emit('stroke:remove', { page, id: last.id }));
                }}
              >
                <Icon name="undo" size={18} /> Undo
              </button>
            </div>
            <p className="tiny" style={{ color: '#b48ae3', textAlign: 'center' }}>
              {tool === 'laser' ? 'Touch and slide on the picture to point at the big screen.' : tool === 'pen' ? 'Draw on the picture to write on the big screen.' : 'Pointer off.'}
            </p>
            {s.notes[page - 1] && (
              <section className="remote-card">
                <button className="remote-card-head" onClick={() => setShowNotes((x) => !x)} aria-expanded={showNotes}>
                  <Icon name="notes" size={16} /> Speaker notes <span className="spacer" /> {showNotes ? '▾' : '▸'}
                </button>
                {showNotes && <div className="notes-text" style={{ fontSize: 16 }}>{s.notes[page - 1]}</div>}
              </section>
            )}
            <section className="remote-card">
              <div className="remote-card-head" style={{ cursor: 'default' }}>
                <Icon name="library" size={16} /> Jump to page
              </div>
              {s.document ? (
                <div className="remote-strip">
                  {Array.from({ length: s.pageCount }, (_, i) => i + 1).map((p) => (
                    <button key={p} className={`thumb ${p === page ? 'on' : ''}`} onClick={() => goTo(p)} aria-label={`Go to page ${p}`} aria-current={p === page}>
                      <PageThumb document={s.document!} page={p} />
                      <span>{p}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="small" style={{ color: '#cda7f8' }}>
                  Whiteboard (1 page)
                </p>
              )}
            </section>
            <section className="remote-card stack" style={{ gap: 10 }}>
              <div className="remote-seg" role="radiogroup" aria-label="Student view">
                {(['follow', 'independent'] as const).map((m) => (
                  <button
                    key={m}
                    role="radio"
                    aria-checked={s.viewMode === m}
                    className={s.viewMode === m ? 'on' : ''}
                    onClick={async () => {
                      setState((x) => x && { ...x, viewMode: m });
                      report(await emit('mode:set', { mode: m }));
                    }}
                  >
                    {m === 'follow' ? 'Students follow me' : 'Free browsing'}
                  </button>
                ))}
              </div>
              {docLike && (
                <div className="remote-seg" role="radiogroup" aria-label="Page display">
                  {(['document', 'presentation'] as const).map((m) => (
                    <button
                      key={m}
                      role="radio"
                      aria-checked={s.displayMode === m}
                      className={s.displayMode === m ? 'on' : ''}
                      onClick={async () => {
                        setState((x) => x && { ...x, displayMode: m });
                        report(await emit('display:set', { mode: m }));
                      }}
                    >
                      {m === 'document' ? 'Whole page' : 'Larger text'}
                    </button>
                  ))}
                </div>
              )}
              <div className="row">
                <button
                  className="remote-btn"
                  disabled={!(s.strokes[page] ?? []).length}
                  onClick={async () => {
                    setState((x) => x && { ...x, strokes: { ...x.strokes, [page]: [] } });
                    report(await emit('page:clear', { page }));
                  }}
                >
                  <Icon name="trash" size={16} /> Clear drawings on this page
                </button>
              </div>
            </section>
          </div>
        )}

        {tab === 'media' && <MediaTab media={pageMedia} states={mediaStates} serverOffset={serverOffset} onControl={controlMedia} page={page} />}

        {tab === 'questions' &&
          (teacherRun ? (
            <RunCard run={teacherRun} serverOffset={serverOffset} act={runAct} />
          ) : (
            <div className="stack" style={{ gap: 12 }}>
              <section className="remote-card">
                <div className="remote-card-head" style={{ cursor: 'default' }}>
                  Questions on page {page}
                </div>
                {pagePlacements.length === 0 ? (
                  <p className="small" style={{ color: '#cda7f8' }}>
                    None placed on this page.
                  </p>
                ) : (
                  <ul className="remote-list">
                    {pagePlacements.map((p) => (
                      <li key={p.id}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="tiny" style={{ color: '#cda7f8' }}>
                            {p.type ? TYPE_LABEL[p.type] : ''}
                            {p.atSeconds !== null && ` · video ${formatSeconds(p.atSeconds)}`}
                            {p.lastRunId ? ' · asked' : ''}
                          </div>
                          <div style={{ fontWeight: 600 }}>
                            <RichText text={p.prompt} />
                          </div>
                        </div>
                        <button className="remote-btn primary" onClick={() => launch({ placementId: p.id })}>
                          {p.lastRunId ? 'Again' : 'Ask'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="remote-card">
                <div className="remote-card-head" style={{ cursor: 'default' }}>
                  Quick check
                </div>
                <p className="tiny" style={{ color: '#cda7f8', marginBottom: 10 }}>
                  Ask out loud or point at the board, then let students answer on their devices.
                </p>
                <div className="remote-quick">
                  {QUICK.map((q) => (
                    <button key={q.label} className="remote-btn" onClick={() => launch({ inline: q.question })}>
                      <span style={{ fontSize: 22 }}>{q.emoji}</span>
                      {q.label}
                    </button>
                  ))}
                </div>
              </section>
            </div>
          ))}

        {tab === 'scan' && <ScanTab run={teacherRun} emit={emit} expected={presence?.enrolledCount ?? 0} onAsk={(q) => launch({ inline: q })} />}

        {tab === 'class' && (
          <div className="stack" style={{ gap: 12 }}>
            {live.help.length > 0 && (
              <div className="remote-card">
                <div className="remote-card-head">
                  <Icon name="hand" size={16} /> Raised hands
                </div>
                <ul className="remote-help">
                  {live.help.map((h) => (
                    <li key={h.id}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <strong>{h.name}</strong>
                        <div className="small muted">{h.note || (h.submissionId ? 'On the activity' : 'In the lesson')}</div>
                      </div>
                      <Button
                        size="sm"
                        icon="check"
                        onClick={() => {
                          live.setHelp((x) => x.filter((y) => y.id !== h.id));
                          void emit('help:resolve', { id: h.id });
                        }}
                      >
                        Answered
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="remote-stats">
              <div>
                <b>{presence?.onlineCount ?? 0}</b>
                <span>of {presence?.enrolledCount ?? 0} connected</span>
              </div>
              <div>
                <b>
                  {page}/{s.pageCount}
                </b>
                <span>current page</span>
              </div>
              <div>
                <b>{teacherRun ? teacherRun.summary.answered : '–'}</b>
                <span>{teacherRun ? `answered${teacherRun.status === 'open' ? ' so far' : ''}` : 'no question open'}</span>
              </div>
            </div>
            {teacherRun && (
              <section className="remote-card">
                <div className="remote-card-head" style={{ cursor: 'default' }}>
                  Current question
                </div>
                <p style={{ fontWeight: 600 }}>
                  <RichText text={teacherRun.question.prompt} />
                </p>
                {teacherRun.notAnswered.length > 0 ? (
                  <p className="small" style={{ color: '#fcd34d', marginTop: 6 }}>
                    Not answered: {teacherRun.notAnswered.map((x) => x.name).join(', ')}
                  </p>
                ) : (
                  <p className="small" style={{ color: '#6ee7b7', marginTop: 6 }}>
                    Everyone has answered.
                  </p>
                )}
              </section>
            )}
            <section className="remote-card">
              <div className="remote-card-head" style={{ cursor: 'default' }}>
                Students
              </div>
              <ul className="roster">
                {[...(presence?.students ?? [])]
                  .sort((a, b) => Number(b.online) - Number(a.online))
                  .map((st) => (
                    <li key={st.id} className={st.online ? '' : 'off'}>
                      <span className={`dot ${st.online ? 'on' : ''}`} />
                      {st.name}
                    </li>
                  ))}
              </ul>
            </section>
            <section className="remote-card stack" style={{ gap: 8 }}>
              <button className="remote-btn" onClick={unpair}>
                <Icon name="logout" size={16} /> Disconnect this phone
              </button>
              <button className="remote-btn danger" onClick={() => setConfirmEnd(true)}>
                End the session for everyone
              </button>
            </section>
          </div>
        )}
      </main>

      <footer className="remote-nav">
        <button className="remote-big" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <Icon name="chevronLeft" size={28} />
          <span>Back</span>
        </button>
        <div className="remote-page" aria-live="polite">
          <b>{page}</b>
          <span>of {s.pageCount}</span>
        </div>
        <button className="remote-big primary" onClick={() => goTo(page + 1)} disabled={page >= s.pageCount} aria-label="Next page">
          <span>Next</span>
          <Icon name="chevronRight" size={28} />
        </button>
      </footer>

      {gate !== null && teacherRun && (
        <ConfirmModal
          title="Not everyone has answered"
          message={`${teacherRun.notAnswered.length} student(s) have not answered this question yet. Continue anyway?`}
          confirmLabel="Continue"
          onClose={() => setGate(null)}
          onConfirm={() => {
            const t = gate;
            setGate(null);
            goTo(t, true);
          }}
        />
      )}
      {confirmEnd && (
        <ConfirmModal
          title="End the session?"
          message="Students are disconnected and the PIN stops working."
          confirmLabel="End session"
          danger
          onClose={() => setConfirmEnd(false)}
          onConfirm={async () => {
            await api.post(`/api/sessions/${s.id}/end`);
          }}
        />
      )}
    </div>
  );
}

const choices = (labels: string[]) => labels.map((text, i) => ({ id: `q${i}`, text }));
const QUICK: { label: string; emoji: string; question: Partial<QuestionDraft> }[] = [
  { label: 'A / B / C / D', emoji: '🔤', question: { type: 'poll', prompt: 'Choose A, B, C or D', data: { choices: choices(['A', 'B', 'C', 'D']), multiple: false } } },
  { label: 'True / False', emoji: '⚖️', question: { type: 'poll', prompt: 'True or false?', data: { choices: choices(['True', 'False']), multiple: false } } },
  { label: 'Yes / No', emoji: '✋', question: { type: 'poll', prompt: 'Yes or no?', data: { choices: choices(['Yes', 'No']), multiple: false } } },
  {
    label: 'How sure are you?',
    emoji: '👍',
    question: { type: 'poll', prompt: 'How well do you understand this?', data: { choices: choices(['👍 I get it', '🤔 Not sure', '🙋 I need help']), multiple: false } },
  },
  { label: 'One word', emoji: '☁️', question: { type: 'wordcloud', prompt: 'Sum it up in one word', data: { maxWords: 1 } } },
  { label: 'Short answer', emoji: '✏️', question: { type: 'open', prompt: 'Write your answer', data: { sample: '' }, points: 0 } },
];

/** Answers that can be shown with a card: A–D. */
function cardLetters(run: TeacherRun): Partial<Record<Letter, string>> | null {
  const q = run.question;
  if (q.type === 'tf') return { A: 'True', B: 'False' };
  const choices = (q.data.choices as { text: string }[] | undefined) ?? [];
  if ((q.type === 'mc' || (q.type === 'poll' && !q.data.multiple)) && choices.length <= 4)
    return Object.fromEntries(choices.map((c, i) => ['ABCD'[i], c.text])) as Partial<Record<Letter, string>>;
  return null;
}

function ScanTab({
  run,
  emit,
  expected,
  onAsk,
}: {
  run: TeacherRun | null;
  emit: (e: string, p: unknown) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>;
  expected: number;
  onAsk(q: Partial<QuestionDraft>): void;
}) {
  const letters = run ? cardLetters(run) : null;
  if (!run || run.status !== 'open' || !letters)
    return (
      <div className="stack" style={{ gap: 12 }}>
        <section className="remote-card">
          <div className="remote-card-head" style={{ cursor: 'default' }}>
            <Icon name="qr" size={16} /> Scan response cards
          </div>
          <p className="small" style={{ color: '#cda7f8' }}>
            {!run
              ? 'Ask a question first. Students hold up their card with their answer at the top, then you scan the room.'
              : run.status !== 'open'
                ? 'This question is closed. Reopen it on the Questions tab to scan more answers.'
                : 'Cards work with multiple choice (up to 4 choices), true/false and single-choice polls. This question needs answers on devices.'}
          </p>
        </section>
        {(!run || run.status === 'open') && (
          <section className="remote-card">
            <div className="remote-card-head" style={{ cursor: 'default' }}>
              Ask a card question now
            </div>
            <div className="remote-quick">
              {QUICK.filter((q) => q.question.type === 'poll' && (q.question.data!.choices as unknown[]).length <= 4).map((q) => (
                <button key={q.label} className="remote-btn" onClick={() => onAsk(q.question)}>
                  <span style={{ fontSize: 22 }}>{q.emoji}</span>
                  {q.label}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  return (
    <div className="stack" style={{ gap: 10 }}>
      <section className="remote-card">
        <p style={{ fontWeight: 700, color: '#fff' }}>
          <RichText text={run.question.prompt} />
        </p>
        <div className="row wrap small" style={{ gap: 6, marginTop: 6, color: '#dfc7fb' }}>
          {Object.entries(letters).map(([l, t]) => (
            <span key={l} className="badge" style={{ background: '#382054', color: '#f1e5ff' }}>
              {l}: {t}
            </span>
          ))}
        </div>
      </section>
      <CardScanner runId={run.runId} choiceLabels={letters} emit={emit} expected={expected || run.summary.answered + run.notAnswered.length} notAnswered={run.notAnswered} />
    </div>
  );
}

function RunCard({ run, serverOffset, act }: { run: TeacherRun; serverOffset: React.MutableRefObject<number>; act(e: string, x?: Record<string, unknown>): void }) {
  const left = useCountdown(run.endsAt, serverOffset, run.status === 'open');
  const [names, setNames] = useState(false);
  const answered = run.summary.answered;
  const expected = answered + run.notAnswered.length;
  const openLike = ['open', 'exit', 'short', 'math', 'drawing', 'photo'].includes(run.question.type) || run.summary.kind === 'score' || run.summary.kind === 'values';
  return (
    <section className="remote-card stack" style={{ gap: 12 }}>
      <div className="row">
        <span className={`badge ${run.status === 'open' ? 'badge-live' : ''}`}>{run.status === 'open' ? 'Open' : run.revealed ? 'Revealed' : 'Closed'}</span>
        {left !== null && <span className={`tq-timer ${left <= 5 ? 'low' : ''}`}>{formatSeconds(left)}</span>}
        <span className="spacer" />
        <span style={{ fontSize: 15 }}>
          <b style={{ fontSize: 22 }}>{answered}</b> / {expected}
        </span>
      </div>
      <div className="tq-body" style={{ padding: 0 }}>
        <QuestionHeader view={run.question} dark />
        <Results
          type={run.question.type}
          data={run.question.data}
          summary={run.summary}
          answerKey={run.key ?? null}
          responses={openLike ? (run.responses as ResponseInfo[]) : undefined}
          showNames={names}
          dark
          onMark={run.manual || openLike ? (r, correct, feedback) => act('question:mark', { responseId: r.id, correct, ...(feedback !== undefined ? { feedback } : {}) }) : undefined}
        />
      </div>
      {run.graded && !run.revealed && (
        <p className="tiny" style={{ color: '#6ee7b7' }}>
          ✓ marks the correct answer. Only you can see this on your phone.
        </p>
      )}
      <label className="tq-toggle">
        <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} /> Show names
      </label>
      <div className="remote-actions">
        {run.status === 'open' ? (
          <button className="remote-btn" onClick={() => act('question:close')}>
            Close answers
          </button>
        ) : (
          <button className="remote-btn" onClick={() => act('question:reopen')}>
            Reopen
          </button>
        )}
        {!run.revealed ? (
          <button className="remote-btn primary" onClick={() => act('question:reveal')}>
            {run.graded ? 'Reveal answer' : 'Show results'}
          </button>
        ) : (
          <button className="remote-btn primary" onClick={() => act('question:dismiss')}>
            Done
          </button>
        )}
      </div>
      {!run.revealed && (
        <button className="remote-btn ghost" onClick={() => act('question:dismiss')}>
          Remove question from screens
        </button>
      )}
    </section>
  );
}

function MediaTab({
  media,
  states,
  serverOffset,
  onControl,
  page,
}: {
  media: MediaInfo[];
  states: Record<number, MediaState>;
  serverOffset: React.MutableRefObject<number>;
  onControl(id: number, patch: { open?: boolean; playing?: boolean; time?: number }): void;
  page: number;
}) {
  if (!media.length)
    return (
      <section className="remote-card">
        <p style={{ color: '#cda7f8' }}>There is no video or audio on page {page}.</p>
      </section>
    );
  return (
    <div className="stack" style={{ gap: 12 }}>
      {media.map((m) => (
        <MediaControl key={m.id} m={m} state={states[m.id]} serverOffset={serverOffset} onControl={onControl} />
      ))}
    </div>
  );
}

function MediaControl({
  m,
  state,
  serverOffset,
  onControl,
}: {
  m: MediaInfo;
  state?: MediaState;
  serverOffset: React.MutableRefObject<number>;
  onControl(id: number, patch: { open?: boolean; playing?: boolean; time?: number }): void;
}) {
  const [duration, setDuration] = useState<number | null>(null);
  const [, tick] = useState(0);
  const probe = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!state?.playing) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [state?.playing]);
  const now = state ? (state.playing ? state.time + (Date.now() + serverOffset.current - state.updatedAt) / 1000 : state.time) : 0;
  const pos = duration ? Math.min(now, duration) : now;
  const floating = !m.rect;
  const open = !floating || !!state?.open;

  if (m.kind === 'youtube')
    return (
      <section className="remote-card">
        <div className="remote-card-head" style={{ cursor: 'default' }}>
          <Icon name="play" size={16} /> {m.title}
        </div>
        <p className="small" style={{ color: '#cda7f8' }}>
          YouTube videos play separately on each device. Control this one on the computer.
        </p>
        {floating && (
          <button className="remote-btn" style={{ marginTop: 8 }} onClick={() => onControl(m.id, { open: !state?.open })}>
            {state?.open ? 'Hide from screens' : 'Show on screens'}
          </button>
        )}
      </section>
    );

  return (
    <section className="remote-card stack" style={{ gap: 12 }}>
      {m.src && <video ref={probe} src={m.src} preload="metadata" muted hidden onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)} />}
      <div className="remote-card-head" style={{ cursor: 'default' }}>
        <Icon name={m.kind === 'audio' ? 'volume' : 'play'} size={16} /> {m.title}
        <span className="spacer" />
        <span className="mono small">
          {formatSeconds(pos)}
          {duration ? ` / ${formatSeconds(duration)}` : ''}
        </span>
      </div>
      {duration ? (
        <input
          type="range"
          className="remote-range"
          min={0}
          max={duration}
          step={0.5}
          value={pos}
          aria-label="Position"
          onChange={(e) => onControl(m.id, { time: Number(e.target.value), playing: !!state?.playing })}
        />
      ) : null}
      {!open ? (
        <button className="remote-btn primary big" onClick={() => onControl(m.id, { open: true })}>
          Show on screens
        </button>
      ) : (
        <div className="remote-media-buttons">
          <button className="remote-btn" aria-label="Back 10 seconds" onClick={() => onControl(m.id, { time: Math.max(0, pos - 10), playing: !!state?.playing })}>
            −10s
          </button>
          <button className="remote-btn primary big" onClick={() => onControl(m.id, { playing: !state?.playing, time: pos, ...(floating ? { open: true } : {}) })}>
            {state?.playing ? '❚❚ Pause' : '▶ Play'}
          </button>
          <button className="remote-btn" aria-label="Forward 10 seconds" onClick={() => onControl(m.id, { time: duration ? Math.min(duration, pos + 10) : pos + 10, playing: !!state?.playing })}>
            +10s
          </button>
        </div>
      )}
      {floating && open && (
        <button className="remote-btn ghost" onClick={() => onControl(m.id, { open: false })}>
          Hide from screens
        </button>
      )}
    </section>
  );
}

function EndScreen({ title, text, action, onAction }: { title: string; text: string; action: string; onAction(): void }) {
  return (
    <div className="remote remote-center">
      <div className="remote-pair">
        <h1>{title}</h1>
        <p>{text}</p>
        <Button variant="primary" size="lg" block onClick={onAction}>
          {action}
        </Button>
      </div>
    </div>
  );
}
