import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, type DocumentDetail, type MediaInfo } from '../api';
import { Icon } from '../components/Icon';
import { Button, EmptyState, ErrorAlert, HelpTip, PageHead, Spinner, useAsync, useToast } from '../components/ui';
import { PageThumb, Stage } from '../live/Stage';
import { BankPicker } from './BankPages';
import { AnswerForm } from './AnswerForm';
import { QuestionEditor, QuestionHeader } from './QuestionEditor';
import { formatSeconds, TYPE_LABEL, type Answer, type Question, type StudentView } from './model';
import { RichText } from './RichText';

export interface Placement {
  id: number;
  page: number;
  mediaId: number | null;
  atSeconds: number | null;
  autoLaunch: boolean;
  required: boolean;
  autoResume: boolean;
  question: Question | null;
}

type Adding = { page: number; mediaId?: number; atSeconds?: number; via: 'new' | 'bank' } | null;

/** Place questions on pages of a document and at moments in its videos. */
export function LessonEditor() {
  const { id } = useParams();
  const docId = Number(id);
  const detail = useAsync(() => api.get<DocumentDetail>(`/api/documents/${docId}`), [docId]);
  const placements = useAsync(() => api.get<{ placements: Placement[] }>(`/api/documents/${docId}/placements`), [docId]);
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState<Adding>(null);
  const [editing, setEditing] = useState<Question | null>(null);
  const toast = useToast();

  if ((detail.loading && !detail.data) || (placements.loading && !placements.data)) return <Spinner />;
  if (detail.error || placements.error) return <ErrorAlert error={detail.error ?? placements.error} />;
  const { document: doc, media } = detail.data!;
  if (doc.status !== 'ready') return <ErrorAlert error="This document is not ready yet." />;
  const all = placements.data!.placements;
  const onPage = all.filter((p) => p.page === page && !p.mediaId);
  const pageMedia = media.filter((m) => m.page === page && m.kind !== 'youtube');

  const place = async (questionId: number, a: NonNullable<Adding>) => {
    try {
      await api.post(`/api/documents/${docId}/placements`, {
        questionId,
        page: a.page,
        mediaId: a.mediaId ?? null,
        atSeconds: a.atSeconds ?? null,
        autoLaunch: true,
      });
      toast(a.mediaId ? `Question added at ${formatSeconds(a.atSeconds ?? 0)}` : `Question added to page ${a.page}`);
      placements.reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const update = async (p: Placement, patch: Partial<Placement>) => {
    // Update the screen straight away; undo if the server refuses.
    placements.setData((d) => d && { placements: d.placements.map((x) => (x.id === p.id ? { ...x, ...patch } : x)) });
    try {
      await api.patch(`/api/documents/${docId}/placements/${p.id}`, patch);
    } catch (e) {
      toast((e as Error).message, 'error');
      placements.reload();
    }
  };
  const remove = async (p: Placement) => {
    await api.del(`/api/documents/${docId}/placements/${p.id}`);
    toast('Question removed from this lesson. It is still in your question bank.');
    placements.reload();
  };

  return (
    <>
      <PageHead
        crumb={{ to: '/teacher/library', label: 'Presentations' }}
        title={`Questions: ${doc.title}`}
        subtitle="Add questions to pages and to moments in videos. They appear on students' devices when you reach them in a live session."
        actions={
          <Link className="btn" to="/teacher/questions">
            <Icon name="question" size={16} /> Question bank
          </Link>
        }
      />
      <div className="lesson-grid">
        <nav className="card lesson-pages" aria-label="Pages">
          {Array.from({ length: doc.pageCount }, (_, i) => i + 1).map((p) => {
            const n = all.filter((x) => x.page === p).length;
            return (
              <button key={p} className={`lesson-page ${p === page ? 'on' : ''}`} onClick={() => setPage(p)} aria-current={p === page}>
                <span className="thumb" style={{ pointerEvents: 'none' }}>
                  <PageThumb document={doc} page={p} />
                  <span>{p}</span>
                </span>
                {n > 0 && (
                  <span className="badge badge-brand lesson-count">
                    <Icon name="question" size={12} /> {n}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="stack">
          <div className="card" style={{ height: 360, background: '#1e102f', borderRadius: 14, overflow: 'hidden' }}>
            <Stage document={doc} page={page} zoom={1} strokes={[]} />
          </div>

          <section className="card">
            <div className="card-head">
              <h2>Questions on page {page}</h2>
              <div className="row">
                <Button size="sm" icon="question" onClick={() => setAdding({ page, via: 'bank' })}>
                  From question bank
                </Button>
                <Button size="sm" variant="primary" icon="plus" onClick={() => setAdding({ page, via: 'new' })}>
                  New question
                </Button>
              </div>
            </div>
            {onPage.length === 0 ? (
              <p className="card-body small muted">No questions on this page yet.</p>
            ) : (
              <ul className="list">
                {onPage.map((p) => (
                  <PlacementRow key={p.id} p={p} onEdit={() => p.question && setEditing(p.question)} onRemove={() => remove(p)}>
                    <label className="checkbox small">
                      <input type="checkbox" checked={p.autoLaunch} onChange={(e) => update(p, { autoLaunch: e.target.checked })} /> Show automatically when I reach this page
                    </label>
                    <label className="checkbox small">
                      <input type="checkbox" checked={p.required} onChange={(e) => update(p, { required: e.target.checked })} /> Students must answer before moving on
                    </label>
                  </PlacementRow>
                ))}
              </ul>
            )}
          </section>

          {pageMedia.map((m) => (
            <VideoCheckpoints
              key={m.id}
              media={m}
              checkpoints={all.filter((p) => p.mediaId === m.id)}
              onAdd={(t, via) => setAdding({ page: m.page, mediaId: m.id, atSeconds: Math.round(t * 10) / 10, via })}
              onUpdate={update}
              onRemove={remove}
              onEdit={(q) => setEditing(q)}
            />
          ))}
          {media.filter((m) => m.page === page && m.kind === 'youtube').length > 0 && (
            <p className="small muted">YouTube videos cannot pause automatically, so they cannot have video questions. Add questions to the page instead.</p>
          )}
        </div>
      </div>

      {adding?.via === 'new' && (
        <QuestionEditor
          showBankOption
          onClose={() => setAdding(null)}
          onSaved={(q) => place(q.id, adding)}
          submitLabel={adding.mediaId ? `Add at ${formatSeconds(adding.atSeconds ?? 0)}` : `Add to page ${adding.page}`}
        />
      )}
      {adding?.via === 'bank' && <BankPicker onClose={() => setAdding(null)} actionLabel="Add" onPick={(q) => place(q.id, adding)} />}
      {editing && <QuestionEditor initial={editing} onClose={() => setEditing(null)} onSaved={() => placements.reload()} />}
    </>
  );
}

function PlacementRow({ p, onEdit, onRemove, children, lead }: { p: Placement; onEdit(): void; onRemove(): void; children?: React.ReactNode; lead?: React.ReactNode }) {
  return (
    <li style={{ alignItems: 'flex-start' }}>
      {lead}
      <div className="grow">
        <div className="small muted">{p.question ? TYPE_LABEL[p.question.type] : 'Deleted question'}</div>
        <div className="title" style={{ whiteSpace: 'normal' }}>
          <RichText text={p.question?.prompt} />
        </div>
        <div className="stack" style={{ gap: 4, marginTop: 6 }}>
          {children}
        </div>
      </div>
      <Button size="sm" icon="pen" onClick={onEdit} disabled={!p.question}>
        Edit
      </Button>
      <Button size="sm" variant="ghost" icon="trash" aria-label="Remove from lesson" title="Remove from lesson" onClick={onRemove} />
    </li>
  );
}

function VideoCheckpoints({
  media,
  checkpoints,
  onAdd,
  onUpdate,
  onRemove,
  onEdit,
}: {
  media: MediaInfo;
  checkpoints: Placement[];
  onAdd(t: number, via: 'new' | 'bank'): void;
  onUpdate(p: Placement, patch: Partial<Placement>): void;
  onRemove(p: Placement): void;
  onEdit(q: Question): void;
}) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const [paused, setPaused] = useState<Placement | null>(null);
  const fired = useRef(new Set<number>());
  const last = useRef(0);

  // Preview mode: pause at each checkpoint and show the question as students will see it.
  const onTime = () => {
    const el = ref.current!;
    const t = el.currentTime;
    if (previewing && !el.paused) {
      for (const c of checkpoints) {
        if (c.atSeconds !== null && last.current < c.atSeconds && t >= c.atSeconds && !fired.current.has(c.id)) {
          fired.current.add(c.id);
          el.pause();
          setPaused(c);
          break;
        }
      }
    }
    if (t < last.current - 0.5) for (const c of checkpoints) if ((c.atSeconds ?? 0) > t) fired.current.delete(c.id);
    last.current = t;
    setTime(t);
  };

  const sorted = [...checkpoints].sort((a, b) => (a.atSeconds ?? 0) - (b.atSeconds ?? 0));
  const El = media.kind === 'audio' ? 'audio' : 'video';
  return (
    <section className="card">
      <div className="card-head">
        <div className="row">
          <Icon name={media.kind === 'audio' ? 'volume' : 'play'} />
          <h2>
            {media.kind === 'audio' ? 'Audio' : 'Video'} questions: {media.title}
          </h2>
          <HelpTip
            title="Video questions"
            what="The video pauses at the time you choose and the question appears on every student's device."
            when="Use it to check understanding during a video instead of only at the end."
            how="Play or drag the video to the moment you want, then click “Add question here”. Choose whether the video continues automatically when the question closes."
            example="Pause at 0:45 and ask students to predict what happens next."
            manual="video-questions"
          />
        </div>
        <label className="checkbox small">
          <input
            type="checkbox"
            checked={previewing}
            onChange={(e) => {
              setPreviewing(e.target.checked);
              fired.current.clear();
            }}
          />{' '}
          Preview with questions
        </label>
      </div>
      <div className="card-body stack">
        <div className="checkpoint-player">
          <El
            ref={ref}
            src={media.src!}
            poster={media.kind === 'video' ? media.poster ?? undefined : undefined}
            controls
            preload="metadata"
            onTimeUpdate={onTime}
            onSeeked={onTime}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            style={media.kind === 'video' ? { width: '100%', maxHeight: 320, background: '#000', borderRadius: 8 } : { width: '100%' }}
          />
          {paused?.question && <CheckpointPreview q={paused.question} onContinue={() => { setPaused(null); ref.current?.play(); }} />}
        </div>
        {duration > 0 && (
          <div className="timeline" aria-label="Question times">
            <div className="timeline-progress" style={{ width: `${(time / duration) * 100}%` }} />
            {sorted.map((c) => (
              <button
                key={c.id}
                className="timeline-marker"
                style={{ left: `${((c.atSeconds ?? 0) / duration) * 100}%` }}
                title={`${formatSeconds(c.atSeconds ?? 0)}: ${c.question?.prompt ?? ''}`}
                aria-label={`Go to question at ${formatSeconds(c.atSeconds ?? 0)}`}
                onClick={() => {
                  if (ref.current) ref.current.currentTime = Math.max(0, (c.atSeconds ?? 0) - 2);
                }}
              />
            ))}
          </div>
        )}
        <div className="row wrap">
          <Button variant="primary" size="sm" icon="plus" onClick={() => onAdd(ref.current?.currentTime ?? 0, 'new')}>
            Add question here ({formatSeconds(time)})
          </Button>
          <Button size="sm" icon="question" onClick={() => onAdd(ref.current?.currentTime ?? 0, 'bank')}>
            From question bank at {formatSeconds(time)}
          </Button>
        </div>
        {sorted.length > 0 && (
          <ul className="list" style={{ border: '1px solid var(--border)', borderRadius: 10 }}>
            {sorted.map((c) => (
              <PlacementRow
                key={c.id}
                p={c}
                onEdit={() => c.question && onEdit(c.question)}
                onRemove={() => onRemove(c)}
                lead={<TimeInput value={c.atSeconds ?? 0} max={duration || undefined} onChange={(t) => onUpdate(c, { atSeconds: t })} />}
              >
                <label className="checkbox small">
                  <input type="checkbox" checked={c.autoResume} onChange={(e) => onUpdate(c, { autoResume: e.target.checked })} />
                  Continue the video automatically when the question closes
                </label>
              </PlacementRow>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function TimeInput({ value, onChange, max }: { value: number; onChange(t: number): void; max?: number }) {
  const [text, setText] = useState(formatSeconds(value));
  useEffect(() => setText(formatSeconds(value)), [value]);
  const commit = () => {
    const m = text.trim().match(/^(?:(\d+):)?(\d{1,2}(?:\.\d+)?)$/);
    if (!m) return setText(formatSeconds(value));
    const t = Number(m[1] ?? 0) * 60 + Number(m[2]);
    if (max && t > max) return setText(formatSeconds(value));
    if (t !== value) onChange(t);
  };
  return (
    <input
      className="input mono"
      style={{ width: 76, height: 32, textAlign: 'center' }}
      aria-label="Time in the video (minutes:seconds)"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}

function CheckpointPreview({ q, onContinue }: { q: Question; onContinue(): void }) {
  const [view, setView] = useState<StudentView | null>(null);
  const [value, setValue] = useState<Answer | null>(null);
  useEffect(() => {
    api.post<{ view: StudentView }>('/api/questions/preview', q).then((r) => setView(r.view)).catch(() => {});
  }, [q]);
  return (
    <div className="checkpoint-overlay" role="dialog" aria-label="Question preview">
      <div className="checkpoint-card">
        <p className="tiny muted" style={{ fontWeight: 700 }}>
          PREVIEW: the video pauses here for students
        </p>
        {view && (
          <div className="stack" style={{ gap: 10 }}>
            <QuestionHeader view={view} />
            <AnswerForm view={view} value={value} onChange={setValue} />
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <Button variant="primary" icon="play" onClick={onContinue}>
            Continue video
          </Button>
        </div>
      </div>
    </div>
  );
}

export function NoQuestionsYet() {
  return <EmptyState icon="question" title="No questions yet" />;
}
