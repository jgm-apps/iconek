import { ExportMenu } from '../reports/ExportMenu';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, parseDate, timeAgo, type ClassSummary, type DocumentInfo } from '../api';
import { Icon } from '../components/Icon';
import { Button, ConfirmModal, EmptyState, ErrorAlert, Modal, PageHead, Spinner, useAsync, useToast } from '../components/ui';
import { STATUS_LABEL, type Assignment, type Background, type StudentAssignment, type SubmissionSummary, type TeacherAssignment, type WorkItem } from './model';
import { useMonitor } from './useWork';
import { WorkPage } from './WorkPage';
import { HelpButton, SubmitButton, Workspace } from './Workspace';

const BACKGROUNDS: { id: Background; label: string }[] = [
  { id: 'plain', label: 'Plain' },
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Squares' },
  { id: 'graph', label: 'Graph paper' },
  { id: 'dots', label: 'Dots' },
];

function dueText(dueAt: string | null) {
  const d = parseDate(dueAt);
  if (!d) return null;
  const late = d.getTime() < Date.now();
  return { text: `${late ? 'Was due' : 'Due'} ${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`, late };
}

/* ═════════════ Teacher ═════════════ */

export function CreateActivityModal({ classId, onClose, onCreated }: { classId?: number; onClose(): void; onCreated(a: Assignment): void }) {
  const data = useAsync(() => Promise.all([api.get<{ classes: ClassSummary[] }>('/api/classes'), api.get<{ documents: DocumentInfo[] }>('/api/documents')]), []);
  const [cls, setCls] = useState<number | ''>(classId ?? '');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [source, setSource] = useState<'file' | 'blank'>('file');
  const [docId, setDocId] = useState<number | ''>('');
  const [pages, setPages] = useState(1);
  const [background, setBackground] = useState<Background>('lined');
  const [due, setDue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const classes = (data.data?.[0].classes ?? []).filter((c) => !c.archived);
  const docs = (data.data?.[1].documents ?? []).filter((d) => d.status === 'ready');

  useEffect(() => {
    if (data.data && !docs.length) setSource('blank');
    if (data.data && cls === '' && classes.length === 1) setCls(classes[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.data]);

  const submit = async () => {
    setError(null);
    if (!cls) return setError('Choose a class.');
    if (source === 'file' && !docId) return setError('Choose a file from your library.');
    setBusy(true);
    try {
      const { assignment } = await api.post<{ assignment: Assignment }>('/api/assignments', {
        classId: cls,
        title: title.trim() || (source === 'file' ? docs.find((d) => d.id === docId)?.title : 'Activity'),
        instructions,
        documentId: source === 'file' ? docId : null,
        blankPages: source === 'blank' ? pages : 0,
        background,
        dueAt: due ? new Date(due).toISOString() : null,
      });
      onCreated(assignment);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal
      wide
      title="New student activity"
      description="Students work on their own copy of the pages: they can write, draw, type, add formulas, graphs, pictures and voice recordings."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Create activity
          </Button>
        </>
      }
    >
      {data.loading && !data.data ? (
        <Spinner />
      ) : (
        <div className="stack">
          <ErrorAlert error={error ?? data.error} />
          <div className="field">
            <label htmlFor="act-class">Class</label>
            <select id="act-class" className="input" value={cls} onChange={(e) => setCls(Number(e.target.value) || '')}>
              <option value="">Choose a class…</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="act-title">Title</label>
            <input id="act-title" className="input" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: Forces worksheet" />
          </div>
          <div className="field">
            <label htmlFor="act-instr">Instructions for students (optional)</label>
            <textarea id="act-instr" className="input" rows={2} maxLength={2000} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
          </div>
          <div className="field">
            <label>Pages</label>
            <div className="segmented" role="radiogroup">
              <button type="button" role="radio" aria-checked={source === 'file'} className={source === 'file' ? 'on' : ''} disabled={!docs.length} onClick={() => setSource('file')}>
                From my library
              </button>
              <button type="button" role="radio" aria-checked={source === 'blank'} className={source === 'blank' ? 'on' : ''} onClick={() => setSource('blank')}>
                Blank pages
              </button>
            </div>
          </div>
          {source === 'file' ? (
            <div className="field">
              <label htmlFor="act-doc">File</label>
              <select id="act-doc" className="input" value={docId} onChange={(e) => setDocId(Number(e.target.value) || '')}>
                <option value="">Choose a file…</option>
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} ({d.pageCount} page{d.pageCount === 1 ? '' : 's'})
                  </option>
                ))}
              </select>
              <div className="hint">Worksheets, slides and pictures you uploaded to Presentations.</div>
            </div>
          ) : (
            <div className="row wrap" style={{ alignItems: 'flex-start' }}>
              <div className="field" style={{ width: 140 }}>
                <label htmlFor="act-pages">Number of pages</label>
                <input id="act-pages" className="input" type="number" min={1} max={20} value={pages} onChange={(e) => setPages(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>Paper</label>
                <div className="paper-picker">
                  {BACKGROUNDS.map((b) => (
                    <button key={b.id} type="button" className={`paper ${b.id} ${background === b.id ? 'on' : ''}`} aria-pressed={background === b.id} onClick={() => setBackground(b.id)}>
                      <span className={`paper-swatch bg-${b.id}`} />
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          <div className="field" style={{ maxWidth: 260 }}>
            <label htmlFor="act-due">Due (optional)</label>
            <input id="act-due" className="input" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
        </div>
      )}
    </Modal>
  );
}

export function TeacherActivities() {
  const [params] = useSearchParams();
  const classId = Number(params.get('class')) || undefined;
  const data = useAsync(() => api.get<{ assignments: TeacherAssignment[] }>(`/api/assignments${classId ? `?classId=${classId}` : ''}`), [classId]);
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();
  const list = data.data?.assignments ?? [];

  useEffect(() => {
    const t = setInterval(() => data.reload(), 20000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId]);

  return (
    <>
      <PageHead
        title="Student Activities"
        subtitle="Worksheets and blank pages students complete on their own devices. Watch their work live, help, and send feedback."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
            New activity
          </Button>
        }
      />
      <ErrorAlert error={data.error} />
      {data.loading && !data.data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState icon="clipboard" title="No activities yet" action={<Button variant="primary" onClick={() => setCreating(true)}>Create your first activity</Button>}>
            Turn a worksheet from your library into an activity, or give students blank, lined or graph paper.
          </EmptyState>
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Activity</th>
                <th>Class</th>
                <th>Progress</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {list.map((a) => {
                const due = dueText(a.dueAt);
                return (
                  <tr key={a.id}>
                    <td>
                      <Link to={`/teacher/activities/${a.id}`}>
                        <strong>{a.title}</strong>
                      </Link>
                      <div className="small muted">
                        {a.pageCount} page{a.pageCount === 1 ? '' : 's'}
                        {due && <span className={due.late ? 'text-red' : ''}> · {due.text}</span>}
                      </div>
                    </td>
                    <td>{a.className}</td>
                    <td>
                      <div className="progress-line" title={`${a.submitted} of ${a.students} handed in`}>
                        <span style={{ width: `${a.students ? ((a.submitted + a.returned) / a.students) * 100 : 0}%` }} />
                      </div>
                      <div className="small muted">
                        {a.submitted} handed in · {a.working} working · {a.returned} returned
                      </div>
                    </td>
                    <td>
                      {a.help > 0 && (
                        <span className="badge badge-amber" style={{ marginRight: 6 }}>
                          <Icon name="hand" size={12} /> {a.help}
                        </span>
                      )}
                      <span className={`badge ${a.status === 'open' ? 'badge-green' : ''}`}>{a.status === 'open' ? 'Open' : 'Closed'}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <Button size="sm" icon="eye" onClick={() => nav(`/teacher/activities/${a.id}`)}>
                        Monitor
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {creating && <CreateActivityModal classId={classId} onClose={() => setCreating(false)} onCreated={(a) => nav(`/teacher/activities/${a.id}`)} />}
    </>
  );
}

interface MonitorStudent {
  id: number;
  name: string;
  submission: SubmissionSummary | null;
  items: WorkItem[];
}
interface MonitorData {
  assignment: Assignment;
  students: MonitorStudent[];
}

type Filter = 'all' | 'help' | 'working' | 'submitted' | 'not_started';

/** Live grid of every student's work (Workflow D/E), with the help queue alongside. */
export function ActivityMonitor() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const toast = useToast();
  const data = useAsync(() => api.get<MonitorData>(`/api/assignments/${id}/monitor`), [id]);
  const [students, setStudents] = useState<MonitorStudent[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (data.data) setStudents(data.data.students);
  }, [data.data]);

  const onItem = useCallback((subId: number, it: WorkItem | { id: string; deleted: true }) => {
    setStudents((all) =>
      all.map((s) => {
        if (s.submission?.submissionId !== subId) return s;
        const rest = s.items.filter((x) => x.id !== it.id);
        return { ...s, items: 'deleted' in it ? rest : [...rest, it] };
      }),
    );
  }, []);
  const onSummary = useCallback(
    (sum: SubmissionSummary) => {
      setStudents((all) => {
        if (!all.some((s) => s.id === sum.studentId)) return all;
        return all.map((s) => (s.id === sum.studentId ? { ...s, submission: sum } : s));
      });
    },
    [],
  );
  const mon = useMonitor(id, onItem, onSummary);

  const a = data.data?.assignment;
  const counts = useMemo(
    () => ({
      all: students.length,
      help: students.filter((s) => s.submission?.help).length,
      working: students.filter((s) => s.submission && s.submission.status !== 'submitted').length,
      submitted: students.filter((s) => s.submission?.status === 'submitted').length,
      not_started: students.filter((s) => !s.submission).length,
    }),
    [students],
  );
  if (data.loading && !data.data) return <Spinner />;
  if (!a) return <ErrorAlert error={data.error} />;

  const shown = students.filter((s) =>
    filter === 'all'
      ? true
      : filter === 'help'
        ? !!s.submission?.help
        : filter === 'working'
          ? s.submission && s.submission.status !== 'submitted'
          : filter === 'submitted'
            ? s.submission?.status === 'submitted'
            : !s.submission,
  );

  const setStatus = async (status: 'open' | 'closed') => {
    try {
      await api.patch(`/api/assignments/${a.id}`, { status });
      data.setData({ ...data.data!, assignment: { ...a, status } });
      toast(status === 'closed' ? 'Activity closed. Students can no longer change their work.' : 'Activity reopened.');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const due = dueText(a.dueAt);
  return (
    <>
      <PageHead
        crumb={{ to: '/teacher/activities', label: 'Student Activities' }}
        title={a.title}
        subtitle={
          <>
            {a.className} · {a.pageCount} page{a.pageCount === 1 ? '' : 's'}
            {due && ` · ${due.text}`} · <span className={mon.connected ? 'text-green' : 'text-red'}>{mon.connected ? 'Live' : 'Reconnecting…'}</span>
          </>
        }
        actions={
          <>
            <ExportMenu base={`/api/reports/assignments/${a.id}`} csvLabel="students" />
            <Button icon="settings" onClick={() => setEditing(true)}>
              Edit
            </Button>
            {a.status === 'open' ? (
              <Button icon="minimize" onClick={() => setStatus('closed')}>
                Close activity
              </Button>
            ) : (
              <Button icon="play" onClick={() => setStatus('open')}>
                Reopen
              </Button>
            )}
            <Button variant="danger" icon="trash" onClick={() => setDeleting(true)} aria-label="Delete activity" />
          </>
        }
      />
      {a.instructions && <p className="muted" style={{ marginTop: -8, marginBottom: 16 }}>{a.instructions}</p>}
      <div className="monitor">
        <div className="monitor-main">
          <div className="segmented" role="tablist" aria-label="Show">
            {(
              [
                ['all', 'Everyone'],
                ['help', 'Need help'],
                ['working', 'Working'],
                ['submitted', 'Handed in'],
                ['not_started', 'Not started'],
              ] as [Filter, string][]
            ).map(([f, label]) => (
              <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                {label} <span className="count">{counts[f]}</span>
              </button>
            ))}
          </div>
          {students.length === 0 ? (
            <div className="card" style={{ marginTop: 16 }}>
              <EmptyState icon="users" title="No students in this class yet">
                Add students to {a.className} and they will see this activity.
              </EmptyState>
            </div>
          ) : (
            <div className="monitor-grid">
              {shown.map((s) => (
                <StudentTile key={s.id} a={a} s={s} onOpen={() => s.submission && nav(`/teacher/activities/${a.id}/work/${s.submission.submissionId}`)} />
              ))}
            </div>
          )}
        </div>
        <aside className="monitor-side card">
          <div className="card-head">
            <h3>
              <Icon name="hand" size={16} /> Help requests
            </h3>
            {mon.help.length > 0 && <span className="badge badge-amber">{mon.help.length}</span>}
          </div>
          <div className="card-body">
            {mon.help.length === 0 ? (
              <p className="small muted">When a student taps “Ask for help”, they appear here.</p>
            ) : (
              <ul className="help-list">
                {mon.help.map((h) => (
                  <li key={h.id}>
                    <div>
                      <strong>{h.name}</strong>
                      <div className="small muted">
                        {h.note || 'No note'} · {timeAgo(h.createdAt)}
                      </div>
                    </div>
                    <div className="row" style={{ gap: 4 }}>
                      {h.submissionId && (
                        <Button size="sm" onClick={() => nav(`/teacher/activities/${a.id}/work/${h.submissionId}`)}>
                          Open
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" icon="check" aria-label={`Mark ${h.name}'s request as done`} onClick={() => mon.resolveHelp(h.id)} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
      {editing && (
        <EditActivityModal
          a={a}
          onClose={() => setEditing(false)}
          onSaved={(fresh) => {
            data.setData({ ...data.data!, assignment: fresh });
            setEditing(false);
          }}
        />
      )}
      {deleting && (
        <ConfirmModal
          danger
          title="Delete this activity?"
          message={`All students’ work on “${a.title}” and your feedback on it will be permanently deleted.`}
          confirmLabel="Delete activity"
          onConfirm={async () => {
            await api.del(`/api/assignments/${a.id}`);
            toast('Activity deleted');
            nav('/teacher/activities');
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  );
}

function EditActivityModal({ a, onClose, onSaved }: { a: Assignment; onClose(): void; onSaved(a: Assignment): void }) {
  const toLocal = (s: string | null) => {
    const d = parseDate(s);
    if (!d) return '';
    const off = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - off).toISOString().slice(0, 16);
  };
  const [title, setTitle] = useState(a.title);
  const [instructions, setInstructions] = useState(a.instructions);
  const [due, setDue] = useState(toLocal(a.dueAt));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Edit activity"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.patch<{ assignment: Assignment }>(`/api/assignments/${a.id}`, { title, instructions, dueAt: due ? new Date(due).toISOString() : null });
                onSaved(r.assignment);
              } catch (e) {
                setError((e as Error).message);
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <ErrorAlert error={error} />
      <div className="field">
        <label htmlFor="ea-title">Title</label>
        <input id="ea-title" className="input" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="ea-instr">Instructions</label>
        <textarea id="ea-instr" className="input" rows={3} value={instructions} maxLength={2000} onChange={(e) => setInstructions(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="ea-due">Due</label>
        <input id="ea-due" className="input" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
    </Modal>
  );
}

function StudentTile({ a, s, onOpen }: { a: Assignment; s: MonitorStudent; onOpen(): void }) {
  const sub = s.submission;
  const page = sub?.lastPage ?? 1;
  const src = { document: a.document, page, background: a.background };
  return (
    <div className={`student-tile card ${sub?.help ? 'needs-help' : ''}`}>
      <button type="button" className="student-tile-preview" onClick={onOpen} disabled={!sub} aria-label={sub ? `Open ${s.name}'s work` : `${s.name} has not started`}>
        {sub ? <WorkPage src={src} width={236} items={s.items.filter((i) => i.page === page)} me={null} readOnly /> : <div className="student-tile-empty">Not started</div>}
      </button>
      <div className="student-tile-foot">
        <div style={{ minWidth: 0 }}>
          <strong className="truncate">{s.name}</strong>
          <div className="small muted">
            {sub ? (
              <>
                {a.pageCount > 1 && `Page ${page} · `}
                {timeAgo(sub.updatedAt)}
              </>
            ) : (
              'Not opened yet'
            )}
          </div>
        </div>
        {sub?.help && (
          <span className="badge badge-amber" title={sub.help.note || 'Needs help'}>
            <Icon name="hand" size={12} />
          </span>
        )}
        {sub && <span className={`badge ${sub.status === 'submitted' ? 'badge-green' : sub.status === 'returned' ? 'badge-brand' : ''}`}>{STATUS_LABEL[sub.status]}</span>}
      </div>
    </div>
  );
}

/** One student's work, with the teacher's feedback layer (stamps, comments, pen) and written feedback. */
export function ReviewWork() {
  const params = useParams();
  const aid = Number(params.id);
  const sid = Number(params.sid);
  const nav = useNavigate();
  const toast = useToast();
  const data = useAsync(() => api.get<MonitorData>(`/api/assignments/${aid}/monitor`), [aid]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState<'save' | 'return' | null>(null);
  if (data.loading && !data.data) return <Spinner />;
  if (!data.data) return <ErrorAlert error={data.error} />;
  const { assignment: a, students } = data.data;
  const withWork = students.filter((s) => s.submission);
  const idx = withWork.findIndex((s) => s.submission!.submissionId === sid);
  const st = withWork[idx];
  if (!st) return <ErrorAlert error="This work was not found." />;
  const prev = withWork[idx - 1];
  const next = withWork[idx + 1];

  const send = async (returnToStudent: boolean, text: string, setSummary: (fn: (s: SubmissionSummary | null) => SubmissionSummary | null) => void) => {
    setSaving(returnToStudent ? 'return' : 'save');
    try {
      const r = await api.post<{ submission: SubmissionSummary }>(`/api/assignments/${aid}/submissions/${sid}/feedback`, { feedback: text, returnToStudent });
      setSummary(() => r.submission);
      toast(returnToStudent ? `Returned to ${st.name} with your feedback` : 'Feedback saved');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="review-page">
      <div className="review-head">
        <Link to={`/teacher/activities/${aid}`} className="btn btn-ghost btn-sm">
          <Icon name="chevronLeft" size={16} /> All students
        </Link>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="truncate" style={{ fontSize: 20 }}>
            {st.name}
          </h1>
          <div className="small muted truncate">{a.title}</div>
        </div>
        <Button size="sm" icon="chevronLeft" disabled={!prev} onClick={() => prev && nav(`/teacher/activities/${aid}/work/${prev.submission!.submissionId}`)}>
          Previous
        </Button>
        <Button size="sm" disabled={!next} onClick={() => next && nav(`/teacher/activities/${aid}/work/${next.submission!.submissionId}`)}>
          Next <Icon name="chevronRight" size={16} />
        </Button>
      </div>
      <Workspace
        key={sid}
        assignment={a}
        submissionId={sid}
        as="teacher"
        side={(w) => {
          const sum = w.summary;
          const text = feedback ?? sum?.feedback ?? '';
          return (
            <div className="stack">
              <div>
                <div className="small muted">Status</div>
                <div className="row" style={{ gap: 6 }}>
                  {sum && <span className={`badge ${sum.status === 'submitted' ? 'badge-green' : sum.status === 'returned' ? 'badge-brand' : ''}`}>{STATUS_LABEL[sum.status]}</span>}
                  {sum && <span className="small muted">Last change {timeAgo(sum.updatedAt)}</span>}
                </div>
              </div>
              {sum?.help && (
                <div className="help-callout">
                  <Icon name="hand" size={16} />
                  <div style={{ flex: 1 }}>
                    <strong>Asked for help</strong>
                    <div className="small">{sum.help.note || 'No note'}</div>
                  </div>
                  <Button size="sm" onClick={() => w.lowerHand(sum.help!.id)}>
                    Done
                  </Button>
                </div>
              )}
              <div className="small muted">
                Use the stamp, comment and pen tools to mark the pages. Your marks are kept separate from the student’s work, and the student sees them straight away.
              </div>
              <div className="field">
                <label htmlFor="fb-text">Written feedback</label>
                <textarea id="fb-text" className="input" rows={6} maxLength={4000} value={text} onChange={(e) => setFeedback(e.target.value)} placeholder="What went well, and what to improve" />
              </div>
              <div className="row wrap" style={{ gap: 8 }}>
                <Button loading={saving === 'save'} onClick={() => send(false, text, w.setSummary)}>
                  Save feedback
                </Button>
                <Button variant="primary" icon="refresh" loading={saving === 'return'} onClick={() => send(true, text, w.setSummary)}>
                  Return to student
                </Button>
              </div>
              <div className="small muted">“Return to student” lets them see your feedback, make changes and hand it in again.</div>
            </div>
          );
        }}
      />
    </div>
  );
}

/* ═════════════ Student ═════════════ */

export function StudentActivities() {
  const data = useAsync(() => api.get<{ assignments: StudentAssignment[] }>('/api/my/assignments'), []);
  const nav = useNavigate();
  if (data.loading && !data.data) return <Spinner />;
  const list = data.data?.assignments ?? [];
  const todo = list.filter((a) => a.status === 'open' && (!a.submission || a.submission.status !== 'submitted'));
  const done = list.filter((a) => !todo.includes(a));
  const Tile = ({ a }: { a: StudentAssignment }) => {
    const due = dueText(a.dueAt);
    const s = a.submission;
    return (
      <button type="button" className="card tile activity-tile" onClick={() => nav(`/student/activities/${a.id}`)}>
        <div className="row">
          <span className="tile-icon">
            <Icon name="clipboard" />
          </span>
          <span className="spacer" />
          {s?.feedbackUnread && <span className="badge badge-brand">New feedback</span>}
          {s ? <span className={`badge ${s.status === 'submitted' ? 'badge-green' : ''}`}>{STATUS_LABEL[s.status]}</span> : <span className="badge badge-amber">To do</span>}
        </div>
        <div>
          <h3>{a.title}</h3>
          <p className="small muted">
            {a.className}
            {due && <span className={due.late && s?.status !== 'submitted' ? 'text-red' : ''}> · {due.text}</span>}
            {a.status === 'closed' && ' · Closed'}
          </p>
        </div>
      </button>
    );
  };
  return (
    <>
      <PageHead title="My Activities" subtitle="Worksheets and tasks from your teachers. Your work saves as you go." />
      <ErrorAlert error={data.error} />
      {list.length === 0 ? (
        <div className="card">
          <EmptyState icon="clipboard" title="Nothing to do yet">
            When your teacher sets an activity, it appears here.
          </EmptyState>
        </div>
      ) : (
        <>
          <h2 style={{ marginBottom: 12 }}>To do</h2>
          {todo.length ? (
            <div className="grid grid-3">{todo.map((a) => <Tile key={a.id} a={a} />)}</div>
          ) : (
            <p className="muted">You are all caught up.</p>
          )}
          {done.length > 0 && (
            <>
              <h2 style={{ margin: '28px 0 12px' }}>Handed in and closed</h2>
              <div className="grid grid-3">{done.map((a) => <Tile key={a.id} a={a} />)}</div>
            </>
          )}
        </>
      )}
    </>
  );
}

export function StudentActivity() {
  const id = Number(useParams().id);
  const toast = useToast();
  const data = useAsync(() => api.post<{ assignment: Assignment; submission: SubmissionSummary }>(`/api/my/assignments/${id}/open`), [id]);
  if (data.loading && !data.data) return <Spinner label="Opening your work…" />;
  if (!data.data) return <ErrorAlert error={data.error} />;
  const { assignment: a, submission } = data.data;
  const due = dueText(a.dueAt);
  return (
    <div className="review-page">
      <div className="review-head">
        <Link to="/student/activities" className="btn btn-ghost btn-sm">
          <Icon name="chevronLeft" size={16} /> My Activities
        </Link>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="truncate" style={{ fontSize: 20 }}>
            {a.title}
          </h1>
          <div className="small muted truncate">
            {a.className}
            {due && ` · ${due.text}`}
            {a.instructions && ` · ${a.instructions}`}
          </div>
        </div>
      </div>
      <Workspace
        assignment={a}
        submissionId={submission.submissionId}
        as="student"
        toolbarEnd={(w) => (
          <>
            <HelpButton work={w} />
            <SubmitButton
              work={w}
              onSubmit={async () => {
                try {
                  const r = await api.post<{ submission: SubmissionSummary }>(`/api/my/assignments/${a.id}/submit`);
                  w.setSummary(r.submission);
                  toast('Handed in. Well done!');
                } catch (e) {
                  toast((e as Error).message, 'error');
                }
              }}
            />
          </>
        )}
      />
    </div>
  );
}

interface FeedbackData {
  work: { assignmentId: number; title: string; className: string; status: string; feedback: string; marks: number; returnedAt: string | null; unread: boolean }[];
  answers: { feedback: string; correct: boolean | null; score: number | null; prompt: string; sessionTitle: string; at: string }[];
}

export function StudentFeedback() {
  const data = useAsync(() => api.get<FeedbackData>('/api/my/feedback'), []);
  const nav = useNavigate();
  if (data.loading && !data.data) return <Spinner />;
  const d = data.data;
  const empty = d && !d.work.length && !d.answers.length;
  return (
    <>
      <PageHead title="My Feedback" subtitle="Comments and marks from your teachers." />
      <ErrorAlert error={data.error} />
      {empty && (
        <div className="card">
          <EmptyState icon="inbox" title="No feedback yet">
            When your teacher marks your work or comments on an answer, you will find it here.
          </EmptyState>
        </div>
      )}
      {d && d.work.length > 0 && (
        <section style={{ marginBottom: 28 }}>
          <h2 style={{ marginBottom: 12 }}>Activities</h2>
          <div className="stack" style={{ gap: 10 }}>
            {d.work.map((w) => (
              <button key={w.assignmentId} type="button" className={`card card-pad feedback-row ${w.unread ? 'unread' : ''}`} onClick={() => nav(`/student/activities/${w.assignmentId}`)}>
                <div className="row">
                  <strong>{w.title}</strong>
                  <span className="small muted">{w.className}</span>
                  <span className="spacer" />
                  {w.unread && <span className="badge badge-brand">New</span>}
                  {w.marks > 0 && (
                    <span className="small muted">
                      {w.marks} mark{w.marks === 1 ? '' : 's'} on your pages
                    </span>
                  )}
                </div>
                {w.feedback && <p className="feedback-text">{w.feedback}</p>}
                <span className="small link-like">Open your work →</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {d && d.answers.length > 0 && (
        <section>
          <h2 style={{ marginBottom: 12 }}>Answers in lessons</h2>
          <div className="stack" style={{ gap: 10 }}>
            {d.answers.map((x, i) => (
              <div key={i} className="card card-pad">
                <div className="row">
                  <strong className="truncate" style={{ flex: 1 }}>
                    {x.prompt || 'Question'}
                  </strong>
                  {x.correct !== null && <span className={`badge ${x.correct ? 'badge-green' : 'badge-red'}`}>{x.correct ? 'Correct' : 'Not correct'}</span>}
                </div>
                <div className="small muted">
                  {x.sessionTitle} · {parseDate(x.at)?.toLocaleDateString()}
                </div>
                {x.feedback && <p className="feedback-text">{x.feedback}</p>}
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
