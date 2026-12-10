import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { api, type MediaState, type Stroke } from '../api';
import { Button, ConfirmModal, HelpTip, Modal, useToast } from '../components/ui';
import { PageThumb, Stage, type Tool } from './Stage';
import { MediaLayer, type MediaPatch } from './MediaLayer';
import { SearchPopover } from './Search';
import { PairPhoneModal } from './PairPhone';
import { TeacherQuestionPanel } from './TeacherQuestionPanel';
import type { TeacherRun } from './questionTypes';
import { QuestionEditor } from '../questions/QuestionEditor';
import { BankPicker } from '../questions/BankPages';
import { TYPE_LABEL, formatSeconds, type QuestionDraft, type QuestionType } from '../questions/model';
import type { useLiveSession } from './useLiveSession';
import { HelpQueue } from './HelpQueue';
import { Icon } from '../components/Icon';
import { RichText } from '../questions/RichText';
import { usePublicOrigin } from '../auth';
import { ToolScreen, ToolsMenu, type ToolId } from '../tools/ClassTools';

const OpenActivityModal = lazy(() => import('../work/LiveWork').then((m) => ({ default: m.OpenActivityModal })));

const COLORS = ['#e11d48', '#2563eb', '#059669', '#f59e0b', '#111827', '#ffffff'];
const WIDTHS = [2, 4, 8];

type Live = ReturnType<typeof useLiveSession>;

export function Presenter({ live }: { live: Live }) {
  const { state, setState, presence, connected, emit, sendLaser, mediaStates, setMediaStates, serverOffset, teacherRun, setTeacherRun, placements, setPlacements } = live;
  const s = state!;
  const pub = usePublicOrigin();
  const [classTool, setClassTool] = useState<ToolId | null>(null);
  const nav = useNavigate();
  const toast = useToast();
  const [tool, setTool] = useState<Tool>('cursor');
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1]);
  const [sideOpen, setSideOpen] = useState(() => window.innerWidth > 900);
  const [thumbsOpen, setThumbsOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | 'end' | 'clear'>(null);
  const [bigJoin, setBigJoin] = useState(false);
  const [laserLocal, setLaserLocal] = useState<{ x: number; y: number } | null>(null);
  const [sideTab, setSideTab] = useState<'class' | 'notes'>(() => (s.notes.some(Boolean) ? 'notes' : 'class'));
  const [searching, setSearching] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [activityPicker, setActivityPicker] = useState(false);
  const help = live.help;
  const resolveHelp = (id: number) => {
    live.setHelp((h) => h.filter((x) => x.id !== id));
    void emit('help:resolve', { id });
  };
  const openWorkspace = async (assignmentId: number) => {
    const r = await emit('workspace:open', { assignmentId });
    if (!r.ok) return r.error;
    setState((st) => st && { ...st, workspace: r.workspace as typeof st.workspace });
    toast('Students are now working on the activity');
    return null;
  };
  const closeWorkspace = async () => {
    const r = await emit('workspace:close', {});
    if (!r.ok) return toast(r.error, 'error');
    setState((st) => st && { ...st, workspace: null });
  };
  // Open the side panel when a hand goes up, so it is not missed.
  const helpCount = help.length;
  const prevHelp = useRef(helpCount);
  useEffect(() => {
    if (helpCount > prevHelp.current) {
      setSideOpen(true);
      setSideTab('class');
    }
    prevHelp.current = helpCount;
  }, [helpCount]);
  const connectedPhones = live.devices.filter((d) => d.connected).length;
  /** Per-page undo/redo stacks of strokes this teacher drew in this browser. */
  const history = useRef<Record<number, { undo: Stroke[]; redo: Stroke[] }>>({});
  const [, force] = useState(0);
  const page = s.currentPage;
  const strokes = s.strokes[page] ?? [];
  const joinUrl = `${pub.origin}/join/${s.pin}`;
  const hist = (history.current[page] ??= { undo: [], redo: [] });

  const report = (res: { ok: boolean; error?: string }) => {
    if (!res.ok) toast(res.error ?? 'That did not work.', 'error');
    return res.ok;
  };

  const [gate, setGate] = useState<number | null>(null);
  const goTo = useCallback(
    async (p: number, force = false) => {
      const target = Math.max(1, Math.min(s.pageCount, p));
      if (target === s.currentPage) return;
      // A required question is still open and some students have not answered.
      if (!force && target > s.currentPage && teacherRun?.required && teacherRun.status === 'open' && teacherRun.notAnswered.length > 0) {
        setGate(target);
        return;
      }
      setState((st) => st && { ...st, currentPage: target });
      const res = await emit('page:set', { page: target });
      if (!res.ok) {
        toast(res.error, 'error');
        setState((st) => st && { ...st, currentPage: s.currentPage });
      }
    },
    [emit, s.currentPage, s.pageCount, setState, toast, teacherRun],
  );

  /* ───────── Questions ───────── */
  const [trayOpen, setTrayOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const mediaEls = useRef(new Map<number, HTMLMediaElement>());
  const registerEl = useCallback((id: number, el: HTMLMediaElement | null) => {
    if (el) mediaEls.current.set(id, el);
    else mediaEls.current.delete(id);
  }, []);
  const launchedPlacements = useRef(new Set<number>(placements.filter((p) => p.lastRunId).map((p) => p.id)));

  const launch = useCallback(
    async (payload: { placementId?: number; questionId?: number; inline?: QuestionDraft }) => {
      const res = await emit('question:launch', payload);
      if (!res.ok) {
        toast(res.error, 'error');
        return false;
      }
      const run = res.run as TeacherRun;
      setTeacherRun(run);
      if (payload.placementId) {
        launchedPlacements.current.add(payload.placementId);
        setPlacements((ps) => ps.map((p) => (p.id === payload.placementId ? { ...p, lastRunId: run.runId } : p)));
      }
      return true;
    },
    [emit, toast, setTeacherRun, setPlacements],
  );

  const runAction = async (event: string, extra: Record<string, unknown> = {}) => {
    if (!teacherRun) return;
    const res = await emit(event, { runId: teacherRun.runId, ...extra });
    if (!res.ok) return toast(res.error, 'error');
    if (event === 'question:dismiss') setTeacherRun(null);
    else setTeacherRun(res.run as TeacherRun);
  };

  // Show questions placed on a page automatically when the teacher first arrives there.
  useEffect(() => {
    const due = placements.find((p) => p.page === s.currentPage && !p.mediaId && p.autoLaunch && !launchedPlacements.current.has(p.id));
    if (!due) return;
    if (teacherRun && teacherRun.status === 'open') return;
    launchedPlacements.current.add(due.id);
    const t = setTimeout(() => launch({ placementId: due.id }), 400);
    return () => clearTimeout(t);
  }, [s.currentPage, placements, teacherRun, launch]);

  // Video questions with "continue automatically": resume the clip when the question closes.
  const resumeFor = useRef<number | null>(null);
  useEffect(() => {
    if (!teacherRun) return;
    if (teacherRun.status === 'open' && teacherRun.mediaId && teacherRun.autoResume) resumeFor.current = teacherRun.runId;
    if (teacherRun.status === 'closed' && resumeFor.current === teacherRun.runId) {
      resumeFor.current = null;
      const el = teacherRun.mediaId ? mediaEls.current.get(teacherRun.mediaId) : undefined;
      const t = setTimeout(async () => {
        await runAction('question:dismiss');
        el?.play().catch(() => {});
      }, 1500);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teacherRun?.status, teacherRun?.runId]);

  const pagePlacements = placements.filter((p) => p.page === s.currentPage);

  const setZoom = async (z: number) => {
    const zoom = Math.max(0.5, Math.min(3, Math.round(z * 100) / 100));
    setState((st) => st && { ...st, zoom });
    report(await emit('zoom:set', { zoom }));
  };

  const addStroke = async (stroke: Stroke, record = true) => {
    setState((st) => st && { ...st, strokes: { ...st.strokes, [page]: [...(st.strokes[page] ?? []), stroke] } });
    if (record) {
      hist.undo.push(stroke);
      hist.redo = [];
      force((n) => n + 1);
    }
    if (!report(await emit('stroke:add', { page, stroke }))) {
      setState((st) => st && { ...st, strokes: { ...st.strokes, [page]: (st.strokes[page] ?? []).filter((x) => x.id !== stroke.id) } });
    }
  };

  const undo = async () => {
    const last = hist.undo.pop();
    if (!last) return;
    hist.redo.push(last);
    force((n) => n + 1);
    setState((st) => st && { ...st, strokes: { ...st.strokes, [page]: (st.strokes[page] ?? []).filter((x) => x.id !== last.id) } });
    report(await emit('stroke:remove', { page, id: last.id }));
  };
  const redo = async () => {
    const next = hist.redo.pop();
    if (!next) return;
    hist.undo.push(next);
    force((n) => n + 1);
    await addStroke(next, false);
  };

  // Keyboard shortcuts for presenting with a clicker or keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, video, audio, [role="dialog"]') || document.querySelector('.ct')) return;
      if (['ArrowRight', 'PageDown', ' ', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        goTo(s.currentPage + 1);
      } else if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        goTo(s.currentPage - 1);
      } else if (e.key === 'Home') goTo(1);
      else if (e.key === 'End') goTo(s.pageCount);
      else if (e.key === 'Escape') setTool('cursor');
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key.toLowerCase() === 'p') setTool('pen');
      else if (e.key.toLowerCase() === 'h') setTool('highlighter');
      else if (e.key.toLowerCase() === 'l') setTool('laser');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (tool !== 'laser') {
      sendLaser(null);
      setLaserLocal(null);
    }
  }, [tool, sendLaser]);

  const controlMedia = async (mediaId: number, patch: MediaPatch) => {
    const res = await emit('media:control', { mediaId, ...patch });
    if (res.ok) {
      const st = res.state as MediaState;
      setMediaStates((all) => ({ ...all, [mediaId]: { ...st, local: true } }));
    } else toast(res.error, 'error');
  };
  const pageMedia = s.media.filter((m) => m.page === page);
  const isDocumentLike = !!s.document && s.document.kind === 'pdf' && !s.document.sourceFormat.startsWith('ppt');
  const notes = s.notes[page - 1] ?? '';

  const pages = useMemo(() => Array.from({ length: s.pageCount }, (_, i) => i + 1), [s.pageCount]);

  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => toast('Full screen is not available in this browser.', 'error'));
  };

  return (
    <div className="live">
      <header className="live-top">
        <Button size="sm" icon="chevronLeft" onClick={() => nav('/teacher/live')} title="Back to dashboard (the session keeps running)">
          Exit
        </Button>
        <span className="badge badge-live">Live</span>
        <h1 title={s.title}>{s.title}</h1>
        <span className="small" style={{ color: '#cda7f8' }}>
          {s.class.name}
        </span>
        <span className={`conn ${connected ? 'ok' : ''}`}>
          <span className="dot" /> {connected ? 'Connected' : 'Reconnecting…'}
        </span>
        <span className="spacer" />
        <div className="row" style={{ gap: 6 }}>
          <div className="segmented" role="radiogroup" aria-label="Student view">
            <button
              className={s.viewMode === 'follow' ? 'on' : ''}
              role="radio"
              aria-checked={s.viewMode === 'follow'}
              onClick={async () => {
                setState((st) => st && { ...st, viewMode: 'follow' });
                report(await emit('mode:set', { mode: 'follow' }));
              }}
            >
              Follow me
            </button>
            <button
              className={s.viewMode === 'independent' ? 'on' : ''}
              role="radio"
              aria-checked={s.viewMode === 'independent'}
              onClick={async () => {
                setState((st) => st && { ...st, viewMode: 'independent' });
                report(await emit('mode:set', { mode: 'independent' }));
              }}
            >
              Free browsing
            </button>
          </div>
          <HelpTip
            title="Student view mode"
            what="Controls whether students' screens follow yours."
            when="Use Follow me while teaching. Use Free browsing when students should read or review pages at their own pace."
            how="Click a mode. Students switch straight away. In Free browsing they can jump back to your page with one tap."
            example="Switch to Free browsing for a reading task, then back to Follow me for the discussion."
            manual="presenting"
          />
        </div>
        {isDocumentLike && (
          <div className="row" style={{ gap: 6 }}>
            <div className="segmented" role="radiogroup" aria-label="Page display">
              {(['document', 'presentation'] as const).map((m) => (
                <button
                  key={m}
                  className={s.displayMode === m ? 'on' : ''}
                  role="radio"
                  aria-checked={s.displayMode === m}
                  onClick={async () => {
                    setState((st) => st && { ...st, displayMode: m });
                    report(await emit('display:set', { mode: m }));
                  }}
                >
                  {m === 'document' ? 'Document' : 'Presentation'}
                </button>
              ))}
            </div>
            <HelpTip
              title="Document and Presentation mode"
              what="Document mode shows whole pages exactly as laid out. Presentation mode hides the margins so the text and pictures are larger on the projector."
              when="Use Presentation mode when students at the back cannot read the page. Switch back to Document mode to show the full layout."
              how="Click a mode. Students' screens switch too. Annotations stay in place in both modes."
              manual="presenting"
            />
          </div>
        )}
        {s.document?.kind === 'pdf' && (
          <Button size="sm" icon="search" onClick={() => setSearching((x) => !x)} aria-label="Find in document" title="Find text in the document" />
        )}
        <Button size="sm" icon="qr" onClick={() => setBigJoin(true)} aria-label="Show join code" title="Show the join code large on screen" />
        <ToolsMenu hasClass onPick={setClassTool} />
        {s.workspace ? (
          <Button size="sm" icon="library" className="on" onClick={closeWorkspace} title="Bring everyone back to your slides">
            Back to slides
          </Button>
        ) : (
          <Button size="sm" icon="clipboard" onClick={() => setActivityPicker(true)} title="Students work on their own copy of an activity">
            Student work
          </Button>
        )}
        <Button
          size="sm"
          icon="phone"
          className={connectedPhones ? 'on' : ''}
          onClick={() => setPairing(true)}
          title={connectedPhones ? `${connectedPhones} phone${connectedPhones === 1 ? '' : 's'} connected as remote` : 'Use your phone as a remote'}
        >
          {connectedPhones ? (
            <span className="remote-indicator">
              Remote <span className="count">{connectedPhones}</span>
            </span>
          ) : (
            'Pair phone'
          )}
        </Button>
        <Button size="sm" icon="fullscreen" onClick={fullscreen} aria-label="Full screen" title="Full screen" />
        <Button size="sm" icon="sidebar" className={`${sideOpen ? 'on' : ''} has-count`} onClick={() => setSideOpen((o) => !o)} aria-label="Toggle side panel" title="Students & join info">
          {helpCount > 0 && (
            <span className="hand-count" aria-label={`${helpCount} raised hand${helpCount === 1 ? '' : 's'}`}>
              {helpCount}
            </span>
          )}
        </Button>
        <Button size="sm" variant="danger" onClick={() => setConfirm('end')}>
          End session
        </Button>
      </header>
      {classTool && (
        <ToolScreen
          tool={classTool}
          classId={s.class.id}
          className={s.class.name}
          students={(presence?.students ?? []).map((st) => ({ id: st.id, name: st.name, online: st.online }))}
          onClose={() => setClassTool(null)}
          onSwitch={setClassTool}
        />
      )}

      <div className="live-body" style={{ gridTemplateColumns: thumbsOpen ? '170px 1fr auto' : '1fr auto', position: 'relative' }}>
        {s.workspace && (
          <div className="workspace-banner" style={{ right: sideOpen ? 296 : 16 }}>
            <Icon name="clipboard" size={18} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>Student work time: {s.workspace.title}</strong>
              <div className="tiny">Students see their own copy of the activity instead of your slides.</div>
            </div>
            <a className="btn btn-sm" href={`/teacher/activities/${s.workspace.assignmentId}`} target="_blank" rel="noreferrer">
              <Icon name="eye" size={14} /> Watch their work
            </a>
            <Button size="sm" variant="primary" onClick={closeWorkspace}>
              Back to slides
            </Button>
          </div>
        )}
        {teacherRun && (
          <div style={{ position: 'absolute', inset: 0, right: sideOpen ? 280 : 0, pointerEvents: 'none', zIndex: 25 }}>
            <div style={{ pointerEvents: 'auto' }}>
              <TeacherQuestionPanel run={teacherRun} onlineCount={presence?.onlineCount ?? 0} serverOffset={serverOffset} act={(ev, extra) => runAction(ev, extra)} />
            </div>
          </div>
        )}
        {thumbsOpen && s.document && (
          <nav className="live-side" style={{ width: 170, borderLeft: 0, borderRight: '1px solid #3d2459' }} aria-label="Pages">
            <div className="scroll thumbs">
              {pages.map((p) => (
                <button key={p} className={`thumb ${p === page ? 'on' : ''}`} onClick={() => goTo(p)} aria-label={`Go to page ${p}`} aria-current={p === page}>
                  <PageThumb document={s.document!} page={p} />
                  <span>{p}</span>
                </button>
              ))}
            </div>
          </nav>
        )}
        <Stage
          document={s.document}
          page={page}
          zoom={s.zoom}
          strokes={strokes}
          tool={tool}
          color={color}
          width={width}
          laser={tool === 'laser' ? laserLocal : live.laser && live.laser.page === page ? live.laser : null}
          crop={isDocumentLike && s.displayMode === 'presentation'}
          onInternalLink={(p) => goTo(p)}
          pageOverlay={
            pageMedia.length > 0 && (
              <MediaLayer
                part="placed"
                media={pageMedia}
                states={mediaStates}
                role="teacher"
                serverOffset={serverOffset}
                onControl={controlMedia}
                checkpoints={pagePlacements}
                onCheckpoint={(id) => launch({ placementId: id })}
                registerEl={registerEl}
              />
            )
          }
          onStroke={(st) => addStroke(st)}
          onLaser={(p) => {
            setLaserLocal(p);
            sendLaser(p ? { ...p, page } : null);
          }}
          overlay={
            <>
              {pageMedia.length > 0 && (
                <MediaLayer
                  part="floating"
                  media={pageMedia}
                  states={mediaStates}
                  role="teacher"
                  serverOffset={serverOffset}
                  onControl={controlMedia}
                  checkpoints={pagePlacements}
                  onCheckpoint={(id) => launch({ placementId: id })}
                  registerEl={registerEl}
                />
              )}
              {!sideOpen && (
                <div className="projector-pin">
                  Join at <b>{pub.host}/join</b> · PIN <b>{s.pin}</b>
                </div>
              )}
            </>
          }
        />
        <aside className={`live-side ${sideOpen ? '' : 'closed'}`} aria-label="Session information">
          <div className="side-tabs" role="tablist">
            <button role="tab" aria-selected={sideTab === 'class'} className={sideTab === 'class' ? 'on' : ''} onClick={() => setSideTab('class')}>
              Join &amp; students
            </button>
            <button role="tab" aria-selected={sideTab === 'notes'} className={sideTab === 'notes' ? 'on' : ''} onClick={() => setSideTab('notes')}>
              Speaker notes
            </button>
          </div>
          {sideTab === 'notes' ? (
            <div className="scroll" style={{ padding: 16 }}>
              <p className="tiny" style={{ color: '#b48ae3', marginBottom: 8 }}>
                PAGE {page} · ONLY YOU CAN SEE THIS
              </p>
              {notes ? (
                <div className="notes-text">{notes}</div>
              ) : (
                <p className="small" style={{ color: '#b48ae3' }}>
                  {s.document?.sourceFormat.startsWith('ppt') ? 'No speaker notes on this slide.' : 'Speaker notes come from PowerPoint files.'}
                </p>
              )}
              {page < s.pageCount && s.document && (
                <div style={{ marginTop: 20 }}>
                  <p className="tiny" style={{ color: '#b48ae3', marginBottom: 6 }}>
                    NEXT · PAGE {page + 1}
                  </p>
                  <button className="next-preview thumb" onClick={() => goTo(page + 1)} aria-label={`Go to page ${page + 1}`}>
                    <PageThumb key={page + 1} document={s.document} page={page + 1} />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <HelpQueue help={help} onResolve={resolveHelp} assignmentId={s.workspace?.assignmentId} />
              <section className="join-box">
                <p className="small" style={{ color: '#cda7f8' }}>
                  Students join at <b style={{ color: '#fff' }}>{pub.host}/join</b>
                </p>
                <div className="pin" aria-label={`Session PIN ${(s.pin ?? "").split('').join(' ')}`}>
                  {s.pin}
                </div>
                <div className="qr">
                  <QRCodeSVG value={joinUrl} size={150} marginSize={0} title="QR code to join this lesson" />
                </div>
                <p className="tiny" style={{ color: '#b48ae3', marginTop: 6 }}>
                  Scan to join with a phone or tablet
                </p>
              </section>
              <section style={{ paddingBottom: 8 }}>
                <div className="row">
                  <h3 style={{ flex: 1 }}>Students</h3>
                  <span className="badge badge-brand">
                    {presence?.onlineCount ?? 0} / {presence?.enrolledCount ?? 0} online
                  </span>
                </div>
              </section>
              <div className="scroll" style={{ padding: '0 16px 16px' }}>
                {presence && presence.students.length === 0 && (
                  <p className="small" style={{ color: '#b48ae3' }}>
                    This class has no students yet. Add them from My Classes.
                  </p>
                )}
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
              </div>
            </>
          )}
        </aside>
      </div>

      <footer className="live-bottom">
        {s.document && s.pageCount > 1 && (
          <Button size="sm" icon="library" className={thumbsOpen ? 'on' : ''} onClick={() => setThumbsOpen((o) => !o)}>
            Pages
          </Button>
        )}
        <div className="row" style={{ gap: 4 }}>
          <Button icon="chevronLeft" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label="Previous page" title="Previous (←)" />
          <span className="page-indicator" aria-live="polite">
            {page} / {s.pageCount}
          </span>
          <Button icon="chevronRight" onClick={() => goTo(page + 1)} disabled={page >= s.pageCount} aria-label="Next page" title="Next (→)" />
        </div>
        <div style={{ position: 'relative' }}>
          <Button size="sm" icon="question" className={trayOpen ? 'on' : ''} onClick={() => setTrayOpen((o) => !o)} aria-expanded={trayOpen}>
            Ask a question
            {pagePlacements.length > 0 && <span className="tray-count">{pagePlacements.length}</span>}
          </Button>
        </div>
        <span className="spacer" />
        <div className="toolgroup" role="toolbar" aria-label="Annotation tools">
          {(
            [
              ['cursor', 'cursor', 'Select (Esc)'],
              ['pen', 'pen', 'Pen (P)'],
              ['highlighter', 'highlighter', 'Highlighter (H)'],
              ['laser', 'laser', 'Laser pointer (L)'],
            ] as const
          ).map(([t, icon, label]) => (
            <Button key={t} size="sm" icon={icon} className={tool === t ? 'on' : ''} onClick={() => setTool(t)} aria-label={label} title={label} aria-pressed={tool === t} />
          ))}
        </div>
        {(tool === 'pen' || tool === 'highlighter') && (
          <div className="toolgroup" style={{ padding: '3px 8px', gap: 8 }}>
            {COLORS.map((c) => (
              <button
                key={c}
                className={`swatch ${color === c ? 'on' : ''}`}
                style={{ background: c, borderColor: c === '#ffffff' && color !== c ? '#475569' : undefined }}
                onClick={() => setColor(c)}
                aria-label={`Colour ${c}`}
                aria-pressed={color === c}
              />
            ))}
            {WIDTHS.map((wd) => (
              <Button key={wd} size="sm" className={width === wd ? 'on' : ''} onClick={() => setWidth(wd)} aria-label={`Line width ${wd}`} title="Line width">
                <span style={{ display: 'block', width: 14, height: wd, background: 'currentColor', borderRadius: 4 }} />
              </Button>
            ))}
          </div>
        )}
        <div className="toolgroup">
          <Button size="sm" icon="undo" onClick={undo} disabled={!hist.undo.length} aria-label="Undo" title="Undo (Ctrl+Z)" />
          <Button size="sm" icon="redo" onClick={redo} disabled={!hist.redo.length} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" />
          <Button size="sm" icon="trash" onClick={() => setConfirm('clear')} disabled={!strokes.length} aria-label="Clear page annotations" title="Clear this page" />
        </div>
        <div className="toolgroup">
          <Button size="sm" icon="zoomOut" onClick={() => setZoom(s.zoom - 0.25)} disabled={s.zoom <= 0.5} aria-label="Zoom out" title="Zoom out" />
          <Button size="sm" onClick={() => setZoom(1)} title="Reset zoom">
            {Math.round(s.zoom * 100)}%
          </Button>
          <Button size="sm" icon="zoomIn" onClick={() => setZoom(s.zoom + 0.25)} disabled={s.zoom >= 3} aria-label="Zoom in" title="Zoom in" />
        </div>
      </footer>

      {trayOpen && (
        <div className="q-tray" role="dialog" aria-label="Ask a question">
          <div className="row">
            <strong style={{ flex: 1 }}>Questions for page {page}</strong>
            <Button size="sm" variant="ghost" icon="x" aria-label="Close" onClick={() => setTrayOpen(false)} />
          </div>
          {pagePlacements.length === 0 ? (
            <p className="small muted" style={{ margin: '6px 0 10px' }}>
              No questions are placed on this page. Ask a quick question or one from your bank.
            </p>
          ) : (
            <ul>
              {pagePlacements.map((p) => (
                <li key={p.id}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="tiny muted">
                      {p.type ? TYPE_LABEL[p.type] : ''}
                      {p.mediaId !== null && p.atSeconds !== null && ` · in video at ${formatSeconds(p.atSeconds)}`}
                      {p.required && ' · must answer'}
                      {p.lastRunId && ' · asked'}
                    </div>
                    <div className="small" style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <RichText text={p.prompt} />
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={async () => {
                      if (await launch({ placementId: p.id })) setTrayOpen(false);
                    }}
                  >
                    {p.lastRunId ? 'Ask again' : 'Ask'}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="row" style={{ gap: 8 }}>
            <Button size="sm" icon="plus" onClick={() => setQuickOpen(true)}>
              Quick question
            </Button>
            <Button size="sm" icon="question" onClick={() => setBankOpen(true)}>
              From question bank
            </Button>
          </div>
        </div>
      )}
      {quickOpen && (
        <QuestionEditor
          onClose={() => setQuickOpen(false)}
          submitLabel="Ask now"
          allowedTypes={['poll', 'mc', 'tf', 'wordcloud', 'short', 'numeric', 'open', 'exit', 'ms', 'ranking', 'math', 'drawing', 'photo'] as QuestionType[]}
          onSubmit={async (draft) => {
            const ok = await launch({ inline: draft });
            if (!ok) throw new Error('The question could not be started.');
            setTrayOpen(false);
          }}
        />
      )}
      {bankOpen && (
        <BankPicker
          title="Ask a question from your bank"
          actionLabel="Ask now"
          onClose={() => setBankOpen(false)}
          onPick={async (q) => {
            if (await launch({ questionId: q.id })) setTrayOpen(false);
          }}
        />
      )}
      {gate !== null && teacherRun && (
        <ConfirmModal
          title="Some students have not answered"
          message={
            <>
              This question must be answered before moving on. <b>{teacherRun.notAnswered.length}</b> student{teacherRun.notAnswered.length === 1 ? ' has' : 's have'} not answered yet
              {teacherRun.notAnswered.length <= 6 ? `: ${teacherRun.notAnswered.map((x) => x.name).join(', ')}` : ''}. Continue anyway?
            </>
          }
          confirmLabel="Continue anyway"
          onClose={() => setGate(null)}
          onConfirm={() => {
            const target = gate;
            setGate(null);
            goTo(target, true);
          }}
        />
      )}
      {activityPicker && (
        <Suspense fallback={null}>
          <OpenActivityModal classId={s.class.id} onOpen={openWorkspace} onClose={() => setActivityPicker(false)} />
        </Suspense>
      )}
      {pairing && <PairPhoneModal sessionId={s.id} devices={live.devices} onClose={() => setPairing(false)} />}
      {searching && s.document && <SearchPopover fileUrl={s.document.fileUrl} onGo={(p) => goTo(p)} onClose={() => setSearching(false)} />}
      {bigJoin && (
        <Modal title="Join this session" onClose={() => setBigJoin(false)} wide>
          <div style={{ textAlign: 'center', padding: '10px 0 20px' }}>
            <p style={{ fontSize: 20 }}>
              Go to <b>{pub.host}/join</b> and enter
            </p>
            <div className="mono" style={{ fontSize: 72, fontWeight: 800, letterSpacing: '0.12em', color: 'var(--ink-900)', margin: '6px 0 14px' }}>
              {s.pin}
            </div>
            <QRCodeSVG value={joinUrl} size={260} marginSize={1} title="QR code to join this lesson" />
            <p className="muted" style={{ marginTop: 10 }}>
              or scan the QR code with a phone or tablet camera
            </p>
          </div>
        </Modal>
      )}
      {confirm === 'clear' && (
        <ConfirmModal
          title="Clear this page?"
          message="All annotations on this page are removed for everyone. This cannot be undone."
          confirmLabel="Clear page"
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            if (report(await emit('page:clear', { page }))) {
              setState((st) => st && { ...st, strokes: { ...st.strokes, [page]: [] } });
              history.current[page] = { undo: [], redo: [] };
            }
          }}
        />
      )}
      {confirm === 'end' && (
        <ConfirmModal
          title="End this session?"
          message="Students are disconnected and the PIN stops working. Your annotations are saved with the session record."
          confirmLabel="End session"
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            try {
              await api.post(`/api/sessions/${s.id}/end`);
              toast('Session ended');
              nav('/teacher/live');
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        />
      )}
    </div>
  );
}
