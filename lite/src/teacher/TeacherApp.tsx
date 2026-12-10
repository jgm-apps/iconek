/** Conek Lite for the teacher: a full-screen board with sheets, live class, questions, quizzes and classroom tools. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Icon, type IconName } from '../../../client/src/components/Icon';
import { Button, ConfirmModal, useToast } from '../../../client/src/components/ui';
import { PointsBackendContext, ToolScreen, ToolsMenu, type ToolId } from '../../../client/src/tools/ClassTools';
import { Board, type Tool } from '../board/Board';
import { importFiles } from '../board/importer';
import { localPoints } from '../liteTools';
import { keepStorage, newId, store, uid, type ClassRec, type Deck, type Item, type Paper, type Question, type Quiz, type Sheet } from '../store';
import { AskModal, QuestionRun, QuizList, QuizRun } from './Ask';
import { AboutPanel, BackupPanel, ClassesPanel, Drawer, LessonsPanel, ReportsPanel } from './Panels';
import { useLive } from './useLive';

const COLORS = ['#1f2937', '#e11d48', '#2563eb', '#16a34a', '#f59e0b', '#6008d7', '#ffffff'];
const WIDTHS = [3, 6, 12];
const PAPERS: { id: Paper; label: string }[] = [
  { id: 'blank', label: 'Blank' },
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Squared' },
  { id: 'dots', label: 'Dotted' },
  { id: 'dark', label: 'Chalkboard' },
];
type Panel = 'lessons' | 'classes' | 'live' | 'reports' | 'backup' | 'about' | null;
type Op = { sheet: string; add?: Item[]; remove?: Item[] };

const newSheet = (paper: Paper = 'blank'): Sheet => ({ id: uid('s'), paper, items: [] });
const newDeck = (): Deck => ({ id: newId(), title: 'My lesson', sheets: [newSheet()], updatedAt: Date.now() });
const studentLink = (code: string) => `${location.origin}${location.pathname}#/join/${code}${location.search}`;

export function TeacherApp() {
  const toast = useToast();
  const [deck, setDeck] = useState<Deck | null>(null);
  const [idx, setIdx] = useState(0);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[0]);
  const [classes, setClasses] = useState<ClassRec[]>([]);
  const [classId, setClassId] = useState<number | null>(() => Number(localStorage.getItem('lite-class')) || null);
  const [panel, setPanel] = useState<Panel>(null);
  const [asking, setAsking] = useState(false);
  const [run, setRun] = useState<Question | null>(null);
  const [quizzes, setQuizzes] = useState(false);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [classTool, setClassTool] = useState<ToolId | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [present, setPresent] = useState(false);
  const [confirm, setConfirm] = useState<'clear' | 'delete' | null>(null);
  const [bigCode, setBigCode] = useState(false);
  const undo = useRef<Op[]>([]);
  const redo = useRef<Op[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  // Load the last lesson and the classes.
  useEffect(() => {
    keepStorage();
    (async () => {
      setClasses(await store.classes());
      const last = Number(localStorage.getItem('lite-deck'));
      const d = (last && (await store.deck(last))) || (await store.decks().then((l) => (l[0] ? store.deck(l[0].id) : undefined))) || newDeck();
      setDeck(d);
    })();
  }, []);
  useEffect(() => {
    if (classId) localStorage.setItem('lite-class', String(classId));
    else localStorage.removeItem('lite-class');
  }, [classId]);
  // Save a moment after each change.
  useEffect(() => {
    if (!deck) return;
    localStorage.setItem('lite-deck', String(deck.id));
    const t = setTimeout(() => store.saveDeck(deck).catch((e) => toast(`Not saved: ${(e as Error).message}`, 'error')), 500);
    return () => clearTimeout(t);
  }, [deck, toast]);

  const cls = classes.find((c) => c.id === classId) ?? null;
  const sheet = deck?.sheets[Math.min(idx, (deck?.sheets.length ?? 1) - 1)] ?? null;
  const live = useLive({ sheet, index: idx, count: deck?.sheets.length ?? 0, title: deck?.title ?? '', cls });

  const patchSheet = useCallback((id: string, fn: (s: Sheet) => Sheet) => setDeck((d) => (d ? { ...d, sheets: d.sheets.map((s) => (s.id === id ? fn(s) : s)) } : d)), []);
  const apply = (op: Op, dir: 1 | -1) => {
    const add = dir === 1 ? op.add : op.remove;
    const remove = dir === 1 ? op.remove : op.add;
    patchSheet(op.sheet, (s) => ({ ...s, items: [...s.items.filter((it) => !remove?.some((r) => r.id === it.id)), ...(add ?? [])] }));
    if (remove?.length) live.remove(remove.map((r) => r.id));
    add?.forEach((it) => live.item(it));
  };
  const record = (op: Op) => {
    undo.current.push(op);
    if (undo.current.length > 200) undo.current.shift();
    redo.current = [];
    apply(op, 1);
  };
  const doUndo = () => {
    const op = undo.current.pop();
    if (op) {
      redo.current.push(op);
      apply(op, -1);
    }
  };
  const doRedo = () => {
    const op = redo.current.pop();
    if (op) {
      undo.current.push(op);
      apply(op, 1);
    }
  };

  const go = (n: number) => deck && setIdx(Math.max(0, Math.min(deck.sheets.length - 1, n)));
  const addSheet = () => {
    if (!deck || !sheet) return;
    const s = newSheet(sheet.paper === 'dark' ? 'dark' : sheet.image ? 'blank' : sheet.paper);
    setDeck({ ...deck, sheets: [...deck.sheets.slice(0, idx + 1), s, ...deck.sheets.slice(idx + 1)] });
    setIdx(idx + 1);
  };
  const deleteSheet = () => {
    if (!deck) return;
    const sheets = deck.sheets.filter((_, i) => i !== idx);
    setDeck({ ...deck, sheets: sheets.length ? sheets : [newSheet()] });
    setIdx(Math.max(0, idx - 1));
  };
  const onFiles = async (files: File[]) => {
    if (!deck || !files.length) return;
    setImporting('Importing…');
    try {
      const sheets = await importFiles(files, (d, t) => setImporting(`Importing page ${d} of ${t}…`));
      const keepFirst = !(deck.sheets.length === 1 && !deck.sheets[0].items.length && !deck.sheets[0].image);
      const base = keepFirst ? deck.sheets : [];
      const at = keepFirst ? idx + 1 : 0;
      setDeck({ ...deck, title: deck.title === 'My lesson' ? files[0].name.replace(/\.[^.]+$/, '') : deck.title, sheets: [...base.slice(0, at), ...sheets, ...base.slice(at)] });
      setIdx(at);
      toast(`${sheets.length} sheet${sheets.length === 1 ? '' : 's'} added`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setImporting(null);
    }
  };

  // Keyboard: arrows and clickers change sheets; letters pick tools; Ctrl+Z / Ctrl+Y.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [role="dialog"], .lite-drawer') || document.querySelector('.ct, .lite-run, .modal')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        return e.shiftKey ? doRedo() : doUndo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        return doRedo();
      }
      if (['ArrowRight', 'PageDown', 'ArrowDown', ' '].includes(e.key)) {
        e.preventDefault();
        go(idx + 1);
      } else if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        go(idx - 1);
      } else if (e.key === 'p') setTool('pen');
      else if (e.key === 'h') setTool('hl');
      else if (e.key === 'e') setTool('eraser');
      else if (e.key === 't') setTool('text');
      else if (e.key === 'l') setTool('laser');
      else if (e.key === 'Escape' && present) exitPresent();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const enterPresent = () => {
    setPresent(true);
    setPanel(null);
    document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const exitPresent = () => {
    setPresent(false);
    if (document.fullscreenElement) void document.exitFullscreen();
  };
  useEffect(() => {
    const f = () => !document.fullscreenElement && setPresent(false);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);

  const hands = live.students.filter((s) => s.hand);
  const toolStudents = useMemo(() => {
    if (cls) return cls.students.map((s) => ({ id: s.id, name: s.name, online: live.students.some((l) => l.studentId === s.id) }));
    // No class chosen: the students in the live class (ids only for this session).
    return live.students.map((s, i) => ({ id: -(i + 1), name: s.name, online: true }));
  }, [cls, live.students]);

  if (!deck || !sheet) return <div className="lite-loading">Loading…</div>;

  const RailBtn = ({ id, icon, label, keyName }: { id: Tool; icon: IconName; label: string; keyName: string }) => (
    <button type="button" className={`lite-tb ${tool === id ? 'on' : ''}`} aria-pressed={tool === id} title={`${label} (${keyName})`} aria-label={label} onClick={() => setTool(id)}>
      <Icon name={icon} size={22} />
    </button>
  );

  return (
    <PointsBackendContext.Provider value={localPoints}>
      <div className={`lite ${present ? 'present' : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
        e.preventDefault();
        void onFiles([...e.dataTransfer.files]);
      }}>
        <header className="lite-top">
          <img src="./conek-lockup-dark.png" height={30} alt="conek" className="lite-logo" />
          <span className="lite-badge">Lite</span>
          <input className="lite-title" value={deck.title} aria-label="Lesson name" maxLength={80} onChange={(e) => setDeck({ ...deck, title: e.target.value })} />
          <div className="lite-group" role="group" aria-label="Sheets">
            <button type="button" className="lite-hb" onClick={() => go(idx - 1)} disabled={idx === 0} aria-label="Previous sheet" title="Previous sheet (←)">
              ‹
            </button>
            <span className="lite-count">
              {idx + 1} / {deck.sheets.length}
            </span>
            <button type="button" className="lite-hb" onClick={() => go(idx + 1)} disabled={idx >= deck.sheets.length - 1} aria-label="Next sheet" title="Next sheet (→)">
              ›
            </button>
            <button type="button" className="lite-hb" onClick={addSheet} title="Add a sheet" aria-label="Add a sheet">
              <Icon name="plus" size={18} />
            </button>
            <button type="button" className="lite-hb" onClick={() => setConfirm('delete')} title="Delete this sheet" aria-label="Delete this sheet">
              <Icon name="trash" size={17} />
            </button>
          </div>
          <button type="button" className="lite-hb wide" onClick={() => fileInput.current?.click()} aria-label="Import" title="Import a PDF or pictures (PowerPoint: save as PDF first)">
            <Icon name="upload" size={18} /> <span>Import</span>
          </button>
          <input ref={fileInput} type="file" hidden multiple accept="application/pdf,image/*,.ppt,.pptx,.doc,.docx" onChange={(e) => {
            void onFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }} />
          <span className="lite-spacer" />
          {live.code ? (
            <button type="button" className="lite-live on" onClick={() => setPanel(panel === 'live' ? null : 'live')} title="Live class">
              <i className="dot" /> Live · {live.code} · {live.students.length}
              {hands.length > 0 && <span className="lite-hand">✋ {hands.length}</span>}
            </button>
          ) : (
            <button type="button" className="lite-live" onClick={() => setPanel('live')} aria-label="Live class" title="Students join on their devices">
              <Icon name="users" size={18} /> <span className="lite-live-label">Live class</span>
            </button>
          )}
          <button type="button" className="lite-hb wide" onClick={() => setAsking(true)} aria-label="Ask" title="Ask a question">
            <Icon name="question" size={18} /> <span>Ask</span>
          </button>
          <button type="button" className="lite-hb wide" onClick={() => setQuizzes(true)} aria-label="Quiz" title="Quizzes">
            <Icon name="trophy" size={18} /> <span>Quiz</span>
          </button>
          <ToolsMenu hasClass={!!cls} onPick={setClassTool} />
          <div className="lite-group">
            {(
              [
                ['lessons', 'library', 'Lessons'],
                ['classes', 'classes', 'Classes'],
                ['reports', 'report', 'Reports'],
                ['backup', 'download', 'Backup'],
                ['about', 'help', 'About Conek Lite'],
              ] as [Panel, IconName, string][]
            ).map(([p, icon, label]) => (
              <button key={p} type="button" className={`lite-hb ${panel === p ? 'on' : ''}`} onClick={() => setPanel(panel === p ? null : p)} title={label} aria-label={label} aria-pressed={panel === p}>
                <Icon name={icon} size={19} />
              </button>
            ))}
          </div>
          <button type="button" className="lite-hb wide accent" onClick={enterPresent} aria-label="Present" title="Present full screen">
            <Icon name="fullscreen" size={18} /> <span>Present</span>
          </button>
        </header>

        <nav className="lite-rail" aria-label="Drawing tools">
          <RailBtn id="pen" icon="pen" label="Pen" keyName="P" />
          <RailBtn id="hl" icon="highlighter" label="Highlighter" keyName="H" />
          <RailBtn id="eraser" icon="eraser" label="Eraser" keyName="E" />
          <RailBtn id="text" icon="type" label="Text" keyName="T" />
          <RailBtn id="laser" icon="laser" label="Laser pointer" keyName="L" />
          <hr />
          <button type="button" className="lite-tb" onClick={doUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
            <Icon name="undo" size={22} />
          </button>
          <button type="button" className="lite-tb" onClick={doRedo} title="Redo (Ctrl+Y)" aria-label="Redo">
            <Icon name="redo" size={22} />
          </button>
          <button type="button" className="lite-tb" onClick={() => sheet.items.length && setConfirm('clear')} title="Clear this sheet" aria-label="Clear this sheet">
            <Icon name="x" size={22} />
          </button>
          <hr />
          <select className="lite-paper" aria-label="Paper" value={sheet.paper} onChange={(e) => patchSheet(sheet.id, (s) => ({ ...s, paper: e.target.value as Paper }))}>
            {PAPERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </nav>

        <main className="lite-stage">
          <Board
            sheet={sheet}
            tool={tool}
            color={color}
            width={width}
            onAdd={(it) => record({ sheet: sheet.id, add: [it] })}
            onRemove={(ids) => record({ sheet: sheet.id, remove: sheet.items.filter((it) => ids.includes(it.id)) })}
            onLaser={live.laser}
          />
          {importing && <div className="lite-toast">{importing}</div>}
          {present && (
            <div className="lite-present-bar">
              <button type="button" onClick={() => go(idx - 1)} aria-label="Previous sheet">
                ‹
              </button>
              <span>
                {idx + 1} / {deck.sheets.length}
              </span>
              <button type="button" onClick={() => go(idx + 1)} aria-label="Next sheet">
                ›
              </button>
              {(['pen', 'hl', 'laser', 'eraser'] as Tool[]).map((t) => (
                <button key={t} type="button" className={tool === t ? 'on' : ''} onClick={() => setTool(t)} aria-label={t}>
                  <Icon name={t === 'hl' ? 'highlighter' : (t as IconName)} size={18} />
                </button>
              ))}
              <button type="button" onClick={exitPresent} aria-label="Exit full screen">
                <Icon name="minimize" size={18} />
              </button>
            </div>
          )}
          {!present && (tool === 'pen' || tool === 'hl' || tool === 'text') && (
            <div className="lite-props" role="toolbar" aria-label="Colour and size">
              {COLORS.map((c) => (
                <button key={c} type="button" className={`lite-sw ${color === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} />
              ))}
              <span className="lite-vr" />
              {WIDTHS.map((w) => (
                <button key={w} type="button" className={`lite-wb ${width === w ? 'on' : ''}`} aria-label={`Size ${w}`} aria-pressed={width === w} onClick={() => setWidth(w)}>
                  <i style={{ width: w + 4, height: w + 4 }} />
                </button>
              ))}
            </div>
          )}
        </main>

        {panel && (
          <Drawer
            title={{ lessons: 'Lessons', classes: 'Classes', live: 'Live class', reports: 'Reports', backup: 'Backup', about: 'About Conek Lite' }[panel]}
            onClose={() => setPanel(null)}
          >
            {panel === 'lessons' && (
              <LessonsPanel
                currentId={deck.id}
                onOpen={(d) => {
                  setDeck(d);
                  setIdx(0);
                  undo.current = [];
                  redo.current = [];
                }}
                onNew={() => {
                  setDeck(newDeck());
                  setIdx(0);
                }}
              />
            )}
            {panel === 'classes' && <ClassesPanel classes={classes} setClasses={setClasses} currentId={classId} setCurrentId={setClassId} />}
            {panel === 'reports' && <ReportsPanel classes={classes} />}
            {panel === 'backup' && <BackupPanel />}
            {panel === 'about' && <AboutPanel />}
            {panel === 'live' && (
              <div className="stack">
                {!live.code ? (
                  <>
                    <p className="small muted">Students open a link on their phone, tablet or laptop and follow your board, answer questions and play quizzes. Works best when everyone is on the same Wi-Fi.</p>
                    <div className="field">
                      <label htmlFor="live-class">Class</label>
                      <select id="live-class" className="input" value={classId ?? ''} onChange={(e) => setClassId(e.target.value ? Number(e.target.value) : null)}>
                        <option value="">No class (students type their name)</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button variant="primary" icon="play" loading={live.starting} onClick={live.start}>
                      Start live class
                    </Button>
                    {live.error && <p className="error-text">{live.error}</p>}
                  </>
                ) : (
                  <>
                    <div className="lite-join">
                      <QRCodeSVG value={studentLink(live.code)} size={150} marginSize={1} title="QR code to join the class" />
                      <div>
                        <span className="small muted">Code</span>
                        <div className="lite-code">{live.code}</div>
                        <Button size="sm" onClick={() => setBigCode(true)}>
                          Show on the board
                        </Button>
                      </div>
                    </div>
                    <p className="small">
                      Students scan the code, or open <b className="mono" style={{ wordBreak: 'break-all' }}>{location.host + location.pathname}</b> and tap <b>Join a class</b>.
                    </p>
                    <span className="label">
                      {live.students.length} joined{cls ? ` · ${cls.name}` : ''}
                    </span>
                    <ul className="lite-list">
                      {live.students.map((s) => (
                        <li key={s.peerId}>
                          <span className="grow">
                            {s.hand && <span aria-label="Hand raised">✋ </span>}
                            {s.name}
                          </span>
                          {s.hand && (
                            <Button size="sm" onClick={() => live.lowerHand(s.peerId)}>
                              Lower hand
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" icon="x" aria-label={`Remove ${s.name}`} onClick={() => live.kick(s.peerId)} />
                        </li>
                      ))}
                    </ul>
                    <Button variant="danger" onClick={live.stop}>
                      End live class
                    </Button>
                  </>
                )}
              </div>
            )}
          </Drawer>
        )}

        {bigCode && live.code && (
          <div className="lite-bigjoin" role="dialog" aria-modal="true" aria-label="Join code" onClick={() => setBigCode(false)}>
            <div className="lite-bigjoin-card">
              <p>Scan, or open this page and tap Join a class</p>
              <QRCodeSVG value={studentLink(live.code)} size={300} marginSize={1} title="QR code to join the class" />
              <div className="lite-code big">{live.code}</div>
              <p className="small">Click anywhere to close</p>
            </div>
          </div>
        )}

        {asking && (
          <AskModal
            onAsk={(q) => {
              setAsking(false);
              setRun(q);
            }}
            onClose={() => setAsking(false)}
          />
        )}
        {run && <QuestionRun question={run} live={live} cls={cls} onDone={() => setRun(null)} />}
        {quizzes && (
          <QuizList
            onPlay={(q) => {
              setQuizzes(false);
              setQuiz(q);
              if (!live.code) void live.start();
            }}
            onClose={() => setQuizzes(false)}
          />
        )}
        {quiz && <QuizRun quiz={quiz} live={live} cls={cls} onDone={() => setQuiz(null)} />}
        {classTool && (
          <ToolScreen tool={classTool} classId={cls?.id ?? null} className={cls?.name} students={toolStudents} onClose={() => setClassTool(null)} onSwitch={setClassTool} />
        )}
        {confirm && (
          <ConfirmModal
            title={confirm === 'clear' ? 'Clear this sheet?' : 'Delete this sheet?'}
            message={confirm === 'clear' ? 'All writing on this sheet is removed. Undo brings it back.' : 'The sheet and its writing are removed.'}
            confirmLabel={confirm === 'clear' ? 'Clear' : 'Delete'}
            danger
            onConfirm={() => {
              if (confirm === 'clear') record({ sheet: sheet.id, remove: sheet.items });
              else deleteSheet();
              setConfirm(null);
            }}
            onClose={() => setConfirm(null)}
          />
        )}
      </div>
    </PointsBackendContext.Provider>
  );
}
