import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { Button, ConfirmModal, ErrorAlert, Modal, useToast } from '../components/ui';
import { CommentModal, defaultGraph, GraphModal, MathModal, prepareImage, RecorderModal, uploadWorkFile } from './Editors';
import { PALETTE, newId, type Assignment, type ShapeKind, type StampKind, type WorkItem } from './model';
import { useWork } from './useWork';
import { STAMPS, WorkPage, type Guide, type PageRequest, type ToolState, type WorkTool } from './WorkPage';

const TOOL_INFO: Record<WorkTool, { icon: IconName; label: string; key?: string }> = {
  select: { icon: 'cursor', label: 'Select and move', key: 'v' },
  pen: { icon: 'pen', label: 'Pen', key: 'p' },
  highlighter: { icon: 'highlighter', label: 'Highlighter', key: 'h' },
  eraser: { icon: 'eraser', label: 'Eraser', key: 'e' },
  text: { icon: 'type', label: 'Text', key: 't' },
  shape: { icon: 'shapes', label: 'Shapes', key: 's' },
  math: { icon: 'sigma', label: 'Maths formula', key: 'm' },
  graph: { icon: 'graph', label: 'Graph', key: 'g' },
  stamp: { icon: 'star', label: 'Stamp' },
  comment: { icon: 'notes', label: 'Comment' },
};

const SHAPES: { id: ShapeKind; label: string; glyph: string }[] = [
  { id: 'line', label: 'Line', glyph: '╱' },
  { id: 'arrow', label: 'Arrow', glyph: '→' },
  { id: 'rect', label: 'Rectangle', glyph: '▭' },
  { id: 'ellipse', label: 'Circle', glyph: '◯' },
  { id: 'triangle', label: 'Triangle', glyph: '△' },
];

const WIDTHS = [2, 4, 8];

export type WorkApi = ReturnType<typeof useWork>;

/**
 * The page-by-page workspace: students write, draw, type, add formulas, graphs, pictures and
 * recordings; teachers add stamps, comments and pen marks on their own layer.
 */
export function Workspace({
  assignment,
  submissionId,
  as,
  side,
  toolbarEnd,
  compact,
}: {
  assignment: Assignment;
  submissionId: number;
  as: 'student' | 'teacher';
  /** Panel to the right of the page (teacher feedback, for example). */
  side?: (w: WorkApi, page: number) => ReactNode;
  toolbarEnd?: (w: WorkApi) => ReactNode;
  compact?: boolean;
}) {
  const work = useWork(submissionId);
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [tools, setTools] = useState<ToolState>({
    tool: 'pen',
    color: as === 'teacher' ? '#e11d48' : '#111827',
    width: 4,
    shape: 'arrow',
    stamp: 'check',
    textSize: 22,
  });
  const [zoom, setZoom] = useState(1);
  const [ruler, setRuler] = useState<Guide | null>(null);
  const [protractor, setProtractor] = useState<Guide | null>(null);
  const [request, setRequest] = useState<PageRequest | null>(null);
  const [recorder, setRecorder] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const [stageW, setStageW] = useState(800);
  const [pageAspect, setPageAspect] = useState(1 / Math.SQRT2);

  useLayoutEffect(() => {
    const el = stageRef.current!;
    const ro = new ResizeObserver(() => setStageW(el.clientWidth));
    ro.observe(el);
    setStageW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const locked =
    as === 'student' && (work.summary?.status === 'submitted' || work.assignmentClosed === true || (work.assignmentClosed === null && assignment.status === 'closed'));
  const readOnly = locked || !work.role;
  const me = work.role;

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, math-field, [contenteditable], .modal')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) work.redo();
        else work.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        work.redo();
      } else if (!mod && !e.altKey) {
        const hit = (Object.entries(TOOL_INFO) as [WorkTool, (typeof TOOL_INFO)[WorkTool]][]).find(([id, x]) => x.key === e.key && toolList.includes(id));
        if (hit) setTools((s) => ({ ...s, tool: hit[0] }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (work.error) toast(work.error, 'error');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work.error]);

  const toolList: WorkTool[] = as === 'teacher' ? ['select', 'pen', 'highlighter', 'eraser', 'text', 'stamp', 'comment'] : ['select', 'pen', 'highlighter', 'eraser', 'text', 'shape', 'math', 'graph'];
  const pageItems = work.items.filter((i) => i.page === page);
  const src = assignment.document
    ? { document: assignment.document, page, background: assignment.background }
    : { document: null, page, background: assignment.background };
  const pageW = Math.max(240, Math.min(stageW - (compact ? 8 : 32), 1100) * zoom);

  const put = (item: WorkItem) => work.put(item);

  const addImage = async (file: File | undefined) => {
    if (!file || !me) return;
    setBusy(true);
    try {
      const img = await prepareImage(file);
      const up = await uploadWorkFile(img.blob, img.name, { submissionId });
      const w = img.aspect >= 1 ? 0.5 : 0.35;
      // Height is a fraction of the page height, so convert using the page's shape.
      const h = Math.min(0.7, (w / img.aspect) * pageAspect);
      put({ id: newId(), page, author: me, kind: 'image', data: { x: 0.25, y: 0.2, w, h, file: up.file } });
      setTools((t) => ({ ...t, tool: 'select' }));
      toast('Picture added. Drag it into place.');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      if (imageInput.current) imageInput.current.value = '';
    }
  };

  const req = request;
  const reqItem = req?.item;

  return (
    <div className={`workspace ${compact ? 'compact' : ''}`}>
      <div className="ws-toolbar" role="toolbar" aria-label="Tools">
        {!readOnly && (
          <>
            <div className="ws-group">
              {toolList.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`ws-tool ${tools.tool === t ? 'on' : ''}`}
                  aria-pressed={tools.tool === t}
                  title={`${TOOL_INFO[t].label}${TOOL_INFO[t].key ? ` (${TOOL_INFO[t].key.toUpperCase()})` : ''}`}
                  aria-label={TOOL_INFO[t].label}
                  onClick={() => setTools({ ...tools, tool: t })}
                >
                  <Icon name={TOOL_INFO[t].icon} size={18} />
                </button>
              ))}
            </div>
            {as === 'student' && (
              <div className="ws-group">
                <button type="button" className="ws-tool" title="Add a picture or photo" aria-label="Add a picture or photo" disabled={busy} onClick={() => imageInput.current?.click()}>
                  <Icon name="image" size={18} />
                </button>
                <input ref={imageInput} type="file" accept="image/*" hidden onChange={(e) => addImage(e.target.files?.[0])} />
                <button type="button" className="ws-tool" title="Record your voice" aria-label="Record your voice" onClick={() => setRecorder(true)}>
                  <Icon name="mic" size={18} />
                </button>
                <button
                  type="button"
                  className={`ws-tool ${ruler ? 'on' : ''}`}
                  aria-pressed={!!ruler}
                  title="Ruler: draw along its top edge for a straight line"
                  aria-label="Ruler"
                  onClick={() => setRuler(ruler ? null : { cx: 0.5, cy: 0.5, angle: 0 })}
                >
                  <Icon name="ruler" size={18} />
                </button>
                <button
                  type="button"
                  className={`ws-tool ${protractor ? 'on' : ''}`}
                  aria-pressed={!!protractor}
                  title="Protractor"
                  aria-label="Protractor"
                  onClick={() => setProtractor(protractor ? null : { cx: 0.5, cy: 0.6, angle: 0 })}
                >
                  <Icon name="protractor" size={18} />
                </button>
              </div>
            )}
            <div className="ws-group" aria-label="Colour">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`ws-color ${tools.color === c ? 'on' : ''}`}
                  style={{ background: c }}
                  aria-label={`Colour ${c}`}
                  aria-pressed={tools.color === c}
                  onClick={() => setTools({ ...tools, color: c })}
                />
              ))}
            </div>
            {(tools.tool === 'pen' || tools.tool === 'highlighter' || tools.tool === 'shape') && (
              <div className="ws-group" aria-label="Thickness">
                {WIDTHS.map((w) => (
                  <button key={w} type="button" className={`ws-tool ${tools.width === w ? 'on' : ''}`} aria-label={`Thickness ${w}`} aria-pressed={tools.width === w} onClick={() => setTools({ ...tools, width: w })}>
                    <span className="ws-dot" style={{ width: w + 3, height: w + 3 }} />
                  </button>
                ))}
              </div>
            )}
            {tools.tool === 'shape' && (
              <div className="ws-group" aria-label="Shape">
                {SHAPES.map((s) => (
                  <button key={s.id} type="button" className={`ws-tool ${tools.shape === s.id ? 'on' : ''}`} title={s.label} aria-label={s.label} aria-pressed={tools.shape === s.id} onClick={() => setTools({ ...tools, shape: s.id })}>
                    <span className="ws-glyph">{s.glyph}</span>
                  </button>
                ))}
              </div>
            )}
            {tools.tool === 'text' && (
              <div className="ws-group" aria-label="Text size">
                {[16, 22, 32].map((s, i) => (
                  <button key={s} type="button" className={`ws-tool ${tools.textSize === s ? 'on' : ''}`} aria-label={['Small', 'Medium', 'Large'][i] + ' text'} aria-pressed={tools.textSize === s} onClick={() => setTools({ ...tools, textSize: s })}>
                    <span style={{ fontSize: 11 + i * 3, fontWeight: 600 }}>A</span>
                  </button>
                ))}
              </div>
            )}
            {tools.tool === 'stamp' && (
              <div className="ws-group" aria-label="Stamp">
                {(Object.keys(STAMPS) as StampKind[]).map((s) => (
                  <button key={s} type="button" className={`ws-tool ${tools.stamp === s ? 'on' : ''}`} title={STAMPS[s].label} aria-label={STAMPS[s].label} aria-pressed={tools.stamp === s} onClick={() => setTools({ ...tools, stamp: s })}>
                    <span className="ws-glyph">{STAMPS[s].glyph}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="ws-group">
              <button type="button" className="ws-tool" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!work.canUndo} onClick={work.undo}>
                <Icon name="undo" size={18} />
              </button>
              <button type="button" className="ws-tool" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!work.canRedo} onClick={work.redo}>
                <Icon name="redo" size={18} />
              </button>
              {tools.tool === 'select' && selected && work.items.some((i) => i.id === selected && i.author === me) && (
                <button
                  type="button"
                  className="ws-tool"
                  title="Delete selected (Delete key)"
                  aria-label="Delete selected"
                  onClick={() => {
                    work.remove(selected);
                    setSelected(null);
                  }}
                >
                  <Icon name="trash" size={18} />
                </button>
              )}
            </div>
          </>
        )}
        <div className="ws-group ws-end">
          <SaveStatus status={work.status} readOnly={readOnly} />
          <button type="button" className="ws-tool" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 0.6} onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))}>
            <Icon name="zoomOut" size={18} />
          </button>
          <button type="button" className="ws-tool" aria-label="Zoom in" title="Zoom in" disabled={zoom >= 2.4} onClick={() => setZoom((z) => Math.min(2.4, +(z + 0.2).toFixed(1)))}>
            <Icon name="zoomIn" size={18} />
          </button>
          {toolbarEnd?.(work)}
        </div>
      </div>

      {locked && (
        <div className="ws-banner">
          <Icon name="check" size={16} />
          {work.summary?.status === 'submitted'
            ? 'Handed in. Your teacher can see your work. You can make changes again if your teacher returns it.'
            : 'Your teacher has closed this activity, so it can no longer be changed.'}
        </div>
      )}
      {as === 'student' && work.summary?.status === 'returned' && work.summary.feedback && (
        <div className="ws-feedback">
          <strong>Feedback from your teacher</strong>
          <p>{work.summary.feedback}</p>
        </div>
      )}

      <div className="ws-body">
        <div className="ws-stage" ref={stageRef}>
          {assignment.pageCount > 1 && (
            <div className="ws-pages">
              <Button size="sm" variant="ghost" icon="chevronLeft" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)} />
              <span className="ws-page-tabs" role="tablist" aria-label="Pages">
              {Array.from({ length: assignment.pageCount }, (_, i) => i + 1).map((n) => {
                const has = work.items.some((it) => it.page === n && it.author === 'teacher');
                return (
                  <button key={n} type="button" role="tab" aria-selected={n === page} aria-label={`Page ${n}${has ? ', has teacher feedback' : ''}`} className={`ws-page-tab ${n === page ? 'on' : ''}`} onClick={() => setPage(n)}>
                    {n}
                    {has && <span className="ws-page-mark" title="Teacher feedback on this page" />}
                  </button>
                );
              })}
              </span>
              <Button size="sm" variant="ghost" icon="chevronRight" aria-label="Next page" disabled={page >= assignment.pageCount} onClick={() => setPage(page + 1)} />
            </div>
          )}
          <div className="ws-scroll">
            {!work.loaded && !work.error ? (
              <div className="ws-loading">
                <span className="spinner" /> Opening your work…
              </div>
            ) : (
              <WorkPage
                key={page}
                src={src}
                width={pageW}
                items={pageItems}
                me={me}
                tools={tools}
                readOnly={readOnly}
                ruler={ruler}
                setRuler={setRuler}
                protractor={protractor}
                setProtractor={setProtractor}
                onPut={put}
                onDelete={work.remove}
                onRequest={setRequest}
                selectedId={selected}
                onSelect={setSelected}
                label={`Page ${page} of ${assignment.pageCount}`}
                onAspect={setPageAspect}
              />
            )}
          </div>
        </div>
        {side && <aside className="ws-side">{side(work, page)}</aside>}
      </div>

      {req?.kind === 'math' && me && (
        <MathModal
          initial={reqItem?.kind === 'math' ? reqItem.data.latex : undefined}
          onClose={() => setRequest(null)}
          onSave={(latex) => {
            if (reqItem?.kind === 'math') put({ ...reqItem, data: { ...reqItem.data, latex } });
            else put({ id: newId(), page, author: me, kind: 'math', data: { x: req.x, y: req.y, latex, size: 24, color: tools.color } });
            setRequest(null);
          }}
        />
      )}
      {req?.kind === 'graph' && me && (
        <GraphModal
          initial={reqItem?.kind === 'graph' ? reqItem.data : defaultGraph(req.x, req.y)}
          onClose={() => setRequest(null)}
          onSave={(g) => {
            if (reqItem?.kind === 'graph') put({ ...reqItem, data: g });
            else put({ id: newId(), page, author: me, kind: 'graph', data: g });
            setRequest(null);
          }}
        />
      )}
      {req?.kind === 'comment' && me && (
        <CommentModal
          initial={reqItem?.kind === 'comment' ? reqItem.data.text : undefined}
          onClose={() => setRequest(null)}
          onDelete={
            reqItem
              ? () => {
                  work.remove(reqItem.id);
                  setRequest(null);
                }
              : undefined
          }
          onSave={(text) => {
            if (reqItem?.kind === 'comment') put({ ...reqItem, data: { ...reqItem.data, text } });
            else put({ id: newId(), page, author: me, kind: 'comment', data: { x: req.x, y: req.y, text } });
            setRequest(null);
          }}
        />
      )}
      {recorder && me && (
        <RecorderModal
          target={{ submissionId }}
          onClose={() => setRecorder(false)}
          onDone={(file, duration) => {
            put({ id: newId(), page, author: me, kind: 'audio', data: { x: 0.06, y: 0.06, file, duration } });
            setRecorder(false);
            setTools((t) => ({ ...t, tool: 'select' }));
            toast('Recording added. Drag it next to the question it answers.');
          }}
        />
      )}
    </div>
  );
}

function SaveStatus({ status, readOnly }: { status: WorkApi['status']; readOnly: boolean }) {
  if (readOnly && status === 'saved') return null;
  const text = status === 'saved' ? 'All changes saved' : status === 'saving' ? 'Saving…' : 'Offline: changes will save when you reconnect';
  return (
    <span className={`ws-save ${status}`} role="status" aria-live="polite">
      <Icon name={status === 'offline' ? 'alert' : status === 'saving' ? 'cloud' : 'check'} size={14} />
      <span className="ws-save-text">{text}</span>
    </span>
  );
}

/** “Ask for help” for a student: raises a hand the teacher sees in their monitor and presenter. */
export function HelpButton({ work }: { work: WorkApi }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => {
    if (work.helpAnswered) toast('Your teacher has seen your question.', 'info');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work.helpAnswered]);
  const help = work.summary?.help;
  if (help)
    return (
      <Button size="sm" className="help-raised" icon="hand" onClick={() => work.lowerHand(help.id)} title="Your hand is up. Click to lower it.">
        Hand raised
      </Button>
    );
  return (
    <>
      <Button size="sm" icon="hand" onClick={() => setOpen(true)}>
        Ask for help
      </Button>
      {open && (
        <Modal
          title="Ask your teacher for help"
          description="Your teacher sees your raised hand and can look at your work."
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                variant="primary"
                icon="hand"
                onClick={async () => {
                  const r = await work.raiseHand(note.trim());
                  if (!r.ok) return setError(r.error);
                  setOpen(false);
                  setNote('');
                }}
              >
                Raise my hand
              </Button>
            </>
          }
        >
          <ErrorAlert error={error} />
          <div className="field">
            <label htmlFor="help-note">What do you need help with? (optional)</label>
            <input id="help-note" className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: question 3" />
          </div>
        </Modal>
      )}
    </>
  );
}

/** Hand in, with a confirmation. */
export function SubmitButton({ work, onSubmit }: { work: WorkApi; onSubmit(): Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const s = work.summary?.status;
  if (s === 'submitted') return <span className="badge badge-green">Handed in</span>;
  return (
    <>
      <Button size="sm" variant="primary" icon="check" disabled={work.status === 'offline'} onClick={() => setConfirm(true)}>
        {s === 'returned' ? 'Hand in again' : 'Hand in'}
      </Button>
      {confirm && (
        <ConfirmModal
          title="Hand in your work?"
          message="Your teacher will see it as finished. You will not be able to change it unless your teacher returns it to you."
          confirmLabel="Hand in"
          onConfirm={async () => {
            await onSubmit();
            setConfirm(false);
          }}
          onClose={() => setConfirm(false)}
        />
      )}
    </>
  );
}
