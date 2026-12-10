import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, FORMAT_LABEL, formatBytes, timeAgo, type ClassSummary, type DocumentInfo, type SessionListItem, type StudentRow } from '../../api';
import { useAuth } from '../../auth';
import { Icon } from '../../components/Icon';
import {
  AddStudentsModal,
  ClassFormModal,
  CredentialsModal,
  MediaModal,
  ReportModal,
  StartSessionModal,
  UploadModal,
  type Credential,
} from '../../components/TeacherModals';
import { SessionResultsModal } from '../../questions/SessionResults';
import { Button, ConfirmModal, CopyButton, DocThumb, EmptyState, ErrorAlert, HelpTip, Modal, PageHead, Spinner, useAsync, useToast } from '../../components/ui';
import { TourPrompt } from '../../tours/TourPanels';

/* ───────────── Dashboard ───────────── */
export function TeacherDashboard() {
  const { user, setUser } = useAuth();
  const nav = useNavigate();
  const data = useAsync(
    () =>
      Promise.all([
        api.get<{ classes: ClassSummary[] }>('/api/classes'),
        api.get<{ documents: DocumentInfo[] }>('/api/documents'),
        api.get<{ sessions: SessionListItem[] }>('/api/sessions'),
      ]),
    [],
  );
  const [modal, setModal] = useState<null | 'class' | 'upload' | 'start'>(null);
  if (data.loading && !data.data) return <Spinner />;
  if (data.error) return <ErrorAlert error={data.error} />;
  const [{ classes }, { documents }, { sessions }] = data.data!;
  const active = sessions.filter((s) => s.status === 'active');
  const steps = [
    { label: 'Create your first class', done: classes.length > 0, action: () => setModal('class') },
    {
      label: 'Add students to a class',
      done: classes.some((c) => c.studentCount > 0),
      action: () => (classes[0] ? nav(`/teacher/classes/${classes[0].id}`) : setModal('class')),
    },
    { label: 'Upload a presentation', done: documents.length > 0, action: () => setModal('upload') },
    { label: 'Start your first live session', done: sessions.length > 0, action: () => setModal('start') },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const showOnboarding = !user!.onboardingDismissed && doneCount < steps.length;

  return (
    <>
      <PageHead title={`Welcome, ${user!.name}`} subtitle="Here is what is happening in your classes." />
      <TourPrompt />

      {active.length > 0 && (
        <div className="card card-pad" style={{ marginBottom: 20, borderColor: '#fca5a5', background: '#fffafa' }}>
          {active.map((s) => (
            <div className="row wrap" key={s.id}>
              <span className="badge badge-live">Live now</span>
              <div style={{ flex: 1, minWidth: 200 }}>
                <strong>{s.title}</strong> <span className="muted">· {s.className} · PIN</span> <b className="mono">{s.pin}</b>
              </div>
              <Button variant="primary" icon="play" onClick={() => nav(`/session/${s.id}`)}>
                Return to session
              </Button>
            </div>
          ))}
        </div>
      )}

      {showOnboarding && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="card-head">
            <div>
              <h2>Get started</h2>
              <p className="small muted">Four steps to your first interactive lesson. It takes about five minutes.</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                const { user: u } = await api.patch<{ user: typeof user }>('/api/auth/me', { onboardingDismissed: true });
                setUser(u);
              }}
            >
              Hide
            </Button>
          </div>
          <div className="card-body">
            <div className="progress" style={{ marginBottom: 10 }}>
              <div style={{ width: `${(doneCount / steps.length) * 100}%` }} />
            </div>
            <div className="checklist">
              {steps.map((s, i) => (
                <div key={s.label} className={`check-item ${s.done ? 'done' : ''}`}>
                  <span className="check-circle">{s.done && <Icon name="check" size={13} />}</span>
                  <span className="check-text" style={{ flex: 1 }}>
                    {i + 1}. {s.label}
                  </span>
                  {!s.done && (
                    <Button size="sm" onClick={s.action}>
                      Do it now
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <h2 style={{ marginBottom: 12 }}>Quick actions</h2>
      <div className="quick-actions" style={{ marginBottom: 26 }}>
        <button className="quick" onClick={() => setModal('start')}>
          <span className="tile-icon">
            <Icon name="play" />
          </span>
          Start a Live Session
        </button>
        <button className="quick" onClick={() => setModal('upload')}>
          <span className="tile-icon">
            <Icon name="upload" />
          </span>
          Upload a Presentation
        </button>
        <button className="quick" onClick={() => setModal('class')}>
          <span className="tile-icon">
            <Icon name="plus" />
          </span>
          Create a Class
        </button>
        <Link className="quick" to="/help">
          <span className="tile-icon">
            <Icon name="help" />
          </span>
          Open the User Manual
        </Link>
      </div>

      <div className="grid grid-2">
        <section className="card">
          <div className="card-head">
            <h2>My classes</h2>
            <Link to="/teacher/classes" className="small">
              View all
            </Link>
          </div>
          {classes.length === 0 ? (
            <EmptyState icon="classes" title="No classes yet" action={<Button variant="primary" icon="plus" onClick={() => setModal('class')}>Create a class</Button>}>
              Create a class, then add your students.
            </EmptyState>
          ) : (
            <ul className="list">
              {classes.slice(0, 6).map((c) => (
                <li key={c.id}>
                  <div className="grow">
                    <Link to={`/teacher/classes/${c.id}`} className="title" style={{ display: 'block' }}>
                      {c.name}
                    </Link>
                    <div className="small muted">
                      {[c.subject, c.grade].filter(Boolean).join(' · ') || 'No subject set'} · {c.studentCount} student{c.studentCount === 1 ? '' : 's'}
                    </div>
                  </div>
                  {c.activeSession && <span className="badge badge-live">Live</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Recent presentations</h2>
            <Link to="/teacher/library" className="small">
              View all
            </Link>
          </div>
          {documents.length === 0 ? (
            <EmptyState icon="library" title="No presentations yet" action={<Button variant="primary" icon="upload" onClick={() => setModal('upload')}>Upload a file</Button>}>
              Upload a PowerPoint, Word, PDF or image file to present.
            </EmptyState>
          ) : (
            <ul className="list">
              {documents.slice(0, 6).map((d) => (
                <li key={d.id}>
                  <DocThumb format={d.sourceFormat} />
                  <div className="grow">
                    <div className="title">{d.title}</div>
                    <div className="small muted">
                      {d.pageCount} page{d.pageCount === 1 ? '' : 's'} · {timeAgo(d.createdAt)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {modal === 'class' && (
        <ClassFormModal onClose={() => setModal(null)} onSaved={(c) => nav(`/teacher/classes/${c.id}`)} />
      )}
      {modal === 'upload' && <UploadModal onClose={() => setModal(null)} onUploaded={() => data.reload()} />}
      {modal === 'start' && <StartSessionModal onClose={() => setModal(null)} />}
    </>
  );
}

/* ───────────── Classes list ───────────── */
export function TeacherClasses() {
  const [showArchived, setShowArchived] = useState(false);
  const data = useAsync(() => api.get<{ classes: ClassSummary[] }>(`/api/classes${showArchived ? '?archived=1' : ''}`), [showArchived]);
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();
  return (
    <>
      <PageHead
        title="My Classes"
        subtitle="Create classes, add students and share class codes."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
            Create a class
          </Button>
        }
      />
      <ErrorAlert error={data.error} />
      {data.loading && !data.data ? (
        <Spinner />
      ) : data.data!.classes.length === 0 ? (
        <div className="card">
          <EmptyState icon="classes" title="You have no classes yet" action={<Button variant="primary" icon="plus" onClick={() => setCreating(true)}>Create your first class</Button>}>
            A class groups your students so they can join your live sessions.
          </EmptyState>
        </div>
      ) : (
        <div className="grid grid-3">
          {data.data!.classes.map((c) => (
            <Link key={c.id} to={`/teacher/classes/${c.id}`} className="card tile">
              <div className="row">
                <span className="tile-icon">
                  <Icon name="classes" />
                </span>
                <span className="spacer" />
                {c.archived && <span className="badge">Archived</span>}
                {c.activeSession && <span className="badge badge-live">Live</span>}
              </div>
              <div>
                <h3>{c.name}</h3>
                <p className="small muted">{[c.subject, c.grade].filter(Boolean).join(' · ') || 'No subject set'}</p>
              </div>
              <div className="row small muted">
                <Icon name="users" size={15} /> {c.studentCount} student{c.studentCount === 1 ? '' : 's'}
                <span className="spacer" />
                Code <b className="mono" style={{ color: 'var(--ink-800)' }}>{c.joinCode}</b>
              </div>
            </Link>
          ))}
        </div>
      )}
      <label className="checkbox small" style={{ marginTop: 18 }}>
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived classes
      </label>
      {creating && <ClassFormModal onClose={() => setCreating(false)} onSaved={(c) => nav(`/teacher/classes/${c.id}`)} />}
    </>
  );
}

/* ───────────── Class detail ───────────── */
interface ClassDetailData {
  class: ClassSummary;
  students: StudentRow[];
  sessions: { id: number; title: string; status: string; started_at: string; ended_at: string | null; participants: number }[];
}

export function ClassDetail({ basePath = '/teacher/classes' }: { basePath?: string }) {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const data = useAsync(() => api.get<ClassDetailData>(`/api/classes/${id}`), [id]);
  const [modal, setModal] = useState<null | 'add' | 'edit' | 'start' | 'archive'>(null);
  const [creds, setCreds] = useState<Credential[] | null>(null);
  const [removing, setRemoving] = useState<StudentRow | null>(null);
  const [resetFor, setResetFor] = useState<{ student: StudentRow; password?: string } | null>(null);
  if (data.loading && !data.data) return <Spinner />;
  if (data.error) return <ErrorAlert error={data.error} />;
  const { class: c, students, sessions } = data.data!;
  const isTeacher = user!.role === 'teacher';

  return (
    <>
      <PageHead
        crumb={{ to: basePath, label: isTeacher ? 'My Classes' : 'Classes' }}
        title={c.name}
        subtitle={[c.subject, c.grade, !isTeacher && `Teacher: ${c.teacherName}`].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            <Button icon="settings" onClick={() => setModal('edit')}>
              Edit
            </Button>
            {isTeacher && (
              <Link className="btn" to={`/teacher/classes/${c.id}/cards`}>
                <Icon name="qr" size={16} /> Response cards
              </Link>
            )}
            {isTeacher && !c.archived &&
              (c.activeSession ? (
                <Button variant="primary" icon="play" onClick={() => nav(`/session/${c.activeSession!.id}`)}>
                  Return to live session
                </Button>
              ) : (
                <Button variant="primary" icon="play" onClick={() => setModal('start')}>
                  Start live session
                </Button>
              ))}
          </>
        }
      />
      {c.archived && (
        <div className="alert alert-warn" style={{ marginBottom: 16 }}>
          This class is archived. Students cannot see it and you cannot start sessions.
          <span className="spacer" />
          <Button
            size="sm"
            onClick={async () => {
              await api.patch(`/api/classes/${c.id}`, { archived: false });
              toast('Class restored');
              data.reload();
            }}
          >
            Restore class
          </Button>
        </div>
      )}

      <div className="grid split">
        <section className="card">
          <div className="card-head">
            <h2>
              Students <span className="muted">({students.length})</span>
            </h2>
            <Button variant="primary" size="sm" icon="plus" onClick={() => setModal('add')}>
              Add students
            </Button>
          </div>
          {students.length === 0 ? (
            <EmptyState icon="users" title="No students yet" action={<Button variant="primary" icon="plus" onClick={() => setModal('add')}>Add students</Button>}>
              Paste a list of names to create accounts, or share the class code so students can sign up themselves.
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Username</th>
                    <th>Last sign-in</th>
                    <th className="actions">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <strong>{s.name}</strong> {!s.active && <span className="badge">Deactivated</span>}
                      </td>
                      <td className="mono small">{s.login}</td>
                      <td className="small muted">{timeAgo(s.lastLoginAt)}</td>
                      <td className="actions">
                        <Button size="sm" variant="ghost" icon="key" onClick={() => setResetFor({ student: s })}>
                          Reset password
                        </Button>
                        <Button size="sm" variant="ghost" icon="x" aria-label={`Remove ${s.name}`} title="Remove from class" onClick={() => setRemoving(s)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="stack">
          <section className="card card-pad">
            <div className="row" style={{ marginBottom: 6 }}>
              <h3>Class code</h3>
              <HelpTip
                title="Class code"
                what="A short code students use to create their own account and join this class."
                when="Use it when you'd rather not type every student's name yourself."
                how="Students go to the sign-in page, choose “Create your student account” and enter this code."
                example="Write the code on the board on the first day of term."
                manual="students"
              />
            </div>
            <div className="mono" style={{ fontSize: 30, fontWeight: 700, letterSpacing: '0.15em', color: 'var(--ink-900)' }}>
              {c.joinCode}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <CopyButton text={c.joinCode!} />
              <Button
                size="sm"
                icon="refresh"
                onClick={async () => {
                  await api.post(`/api/classes/${c.id}/regenerate-code`);
                  toast('New class code created. The old code no longer works.');
                  data.reload();
                }}
              >
                New code
              </Button>
            </div>
          </section>
          <section className="card">
            <div className="card-head">
              <h3>Recent sessions</h3>
            </div>
            {sessions.length === 0 ? (
              <p className="card-body small muted">No sessions yet.</p>
            ) : (
              <ul className="list">
                {sessions.map((s) => (
                  <li key={s.id}>
                    <div className="grow">
                      <div className="title small">{s.title}</div>
                      <div className="tiny muted">
                        {timeAgo(s.started_at)} · {s.participants} joined
                      </div>
                    </div>
                    {s.status === 'active' ? <span className="badge badge-live">Live</span> : <span className="badge">Ended</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {!c.archived && (
            <Button variant="ghost" size="sm" onClick={() => setModal('archive')}>
              Archive this class
            </Button>
          )}
        </div>
      </div>

      {modal === 'add' && (
        <AddStudentsModal
          classId={c.id}
          className={c.name}
          onClose={() => setModal(null)}
          onAdded={(added) => {
            setModal(null);
            data.reload();
            if (added.some((a) => a.tempPassword)) setCreds(added);
            else toast(`${added.length} student${added.length === 1 ? '' : 's'} added`);
          }}
        />
      )}
      {creds && <CredentialsModal credentials={creds} className={c.name} onClose={() => setCreds(null)} />}
      {modal === 'edit' && <ClassFormModal initial={c} onClose={() => setModal(null)} onSaved={() => data.reload()} />}
      {modal === 'start' && <StartSessionModal presetClassId={c.id} onClose={() => setModal(null)} />}
      {modal === 'archive' && (
        <ConfirmModal
          title="Archive this class?"
          message="Students will no longer see the class. Nothing is deleted, and you can restore it at any time from My Classes → Show archived classes."
          confirmLabel="Archive class"
          onClose={() => setModal(null)}
          onConfirm={async () => {
            await api.patch(`/api/classes/${c.id}`, { archived: true });
            toast('Class archived');
            data.reload();
          }}
        />
      )}
      {removing && (
        <ConfirmModal
          title={`Remove ${removing.name}?`}
          message="The student is removed from this class only. Their account and other classes are not affected."
          confirmLabel="Remove from class"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.del(`/api/classes/${c.id}/students/${removing.id}`);
            toast(`${removing.name} removed from ${c.name}`);
            data.reload();
          }}
        />
      )}
      {resetFor &&
        (resetFor.password ? (
          <Modal title="New temporary password" onClose={() => setResetFor(null)} footer={<Button variant="primary" onClick={() => setResetFor(null)}>Done</Button>}>
            <p>
              Give these details to <b>{resetFor.student.name}</b>. They will choose a new password when they sign in.
            </p>
            <div className="card card-pad" style={{ marginTop: 12 }}>
              <div>
                Username: <b className="mono">{resetFor.student.login}</b>
              </div>
              <div>
                Temporary password: <b className="mono">{resetFor.password}</b>
              </div>
            </div>
          </Modal>
        ) : (
          <ConfirmModal
            title={`Reset ${resetFor.student.name}'s password?`}
            message="Their current password will stop working. You will get a temporary password to give them."
            confirmLabel="Reset password"
            onClose={() => setResetFor(null)}
            onConfirm={async () => {
              const { tempPassword } = await api.post<{ tempPassword: string }>(`/api/classes/${c.id}/students/${resetFor.student.id}/reset-password`);
              setTimeout(() => setResetFor({ student: resetFor.student, password: tempPassword }));
            }}
          />
        ))}
    </>
  );
}

/* ───────────── Library ───────────── */
export function TeacherLibrary() {
  const data = useAsync(() => api.get<{ documents: DocumentInfo[] }>('/api/documents'), []);
  const [uploading, setUploading] = useState(false);
  const [starting, setStarting] = useState<number | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<DocumentInfo | null>(null);
  const [renaming, setRenaming] = useState<DocumentInfo | null>(null);
  const [preview, setPreview] = useState<DocumentInfo | null>(null);
  const [reportFor, setReportFor] = useState<number | null>(null);
  const [mediaFor, setMediaFor] = useState<DocumentInfo | null>(null);
  const toast = useToast();
  const docs = data.data?.documents ?? [];
  const converting = docs.some((d) => d.status === 'processing');

  // Check conversion progress every 2 seconds while a file is being converted.
  useEffect(() => {
    if (!converting) return;
    const t = setInterval(async () => {
      try {
        const fresh = await api.get<{ documents: DocumentInfo[] }>('/api/documents');
        for (const d of fresh.documents) {
          const before = docs.find((x) => x.id === d.id);
          if (before?.status === 'processing' && d.status === 'ready')
            toast(d.warnings || d.problems ? `“${d.title}” is ready. Check the compatibility report.` : `“${d.title}” is ready to present`);
          if (before?.status === 'processing' && d.status === 'failed') toast(`“${d.title}” could not be converted`, 'error');
        }
        data.setData(fresh);
      } catch {
        /* try again next tick */
      }
    }, 2000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [converting, docs]);

  return (
    <>
      <PageHead
        title="Presentations"
        subtitle="Upload PowerPoint, Word, PDF or image files, then present them in a live session."
        actions={
          <Button variant="primary" icon="upload" onClick={() => setUploading(true)}>
            Upload a presentation
          </Button>
        }
      />
      <ErrorAlert error={data.error} />
      {data.loading && !data.data ? (
        <Spinner />
      ) : (
        <section className="card">
          {docs.length === 0 ? (
            <EmptyState icon="library" title="Your library is empty" action={<Button variant="primary" icon="upload" onClick={() => setUploading(true)}>Upload your first file</Button>}>
              Upload a PowerPoint or Word file, a PDF, or an image such as a diagram or worksheet.
            </EmptyState>
          ) : (
            <ul className="list">
              {docs.map((d) => (
                <li key={d.id} className="doc-row">
                  <DocThumb format={d.sourceFormat} />
                  <div className="grow">
                    <div className="row" style={{ gap: 8 }}>
                      <span className="title">{d.title}</span>
                      {d.status === 'processing' && (
                        <span className="badge badge-brand">
                          <span className="spinner" style={{ width: 11, height: 11, borderWidth: 2 }} /> Converting…
                        </span>
                      )}
                      {d.status === 'failed' && <span className="badge badge-red">Not converted</span>}
                      {d.status === 'ready' && d.problems > 0 && (
                        <button className="badge badge-red linkish" onClick={() => setReportFor(d.id)}>
                          {d.problems} problem{d.problems === 1 ? '' : 's'}
                        </button>
                      )}
                      {d.status === 'ready' && d.warnings > 0 && (
                        <button className="badge badge-amber linkish" onClick={() => setReportFor(d.id)}>
                          {d.warnings} to check
                        </button>
                      )}
                    </div>
                    <div className="small muted">
                      {FORMAT_LABEL[d.sourceFormat] ?? d.sourceFormat} · {d.status === 'ready' ? `${d.pageCount} page${d.pageCount === 1 ? '' : 's'} · ` : ''}
                      {formatBytes(d.sizeBytes)}
                      {d.mediaCount ? ` · ${d.mediaCount} video/audio` : ''}
                      {d.questionCount ? ` · ${d.questionCount} question${d.questionCount === 1 ? '' : 's'}` : ''} · uploaded {timeAgo(d.createdAt)}
                    </div>
                    {d.status === 'failed' && d.error && <div className="small" style={{ color: 'var(--red-700)', marginTop: 2 }}>{d.error}</div>}
                  </div>
                  <div className="row wrap doc-actions" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    {d.status === 'failed' && (
                      <Button
                        size="sm"
                        icon="refresh"
                        onClick={async () => {
                          await api.post(`/api/documents/${d.id}/retry`);
                          data.reload();
                        }}
                      >
                        Try again
                      </Button>
                    )}
                    {d.hasReport && (
                      <Button size="sm" icon="alert" onClick={() => setReportFor(d.id)}>
                        Report
                      </Button>
                    )}
                    {d.status === 'ready' && (
                      <>
                        <Link className="btn btn-sm" to={`/teacher/library/${d.id}/questions`} title="Add questions to pages and videos">
                          <Icon name="question" size={16} /> Questions{d.questionCount ? ` (${d.questionCount})` : ''}
                        </Link>
                        <Button size="sm" icon="volume" onClick={() => setMediaFor(d)} title="Add video and audio to pages">
                          Video &amp; audio
                        </Button>
                        <Button size="sm" icon="eye" onClick={() => setPreview(d)}>
                          Preview
                        </Button>
                        <Button size="sm" variant="primary" icon="play" onClick={() => setStarting(d.id)}>
                          Present
                        </Button>
                      </>
                    )}
                    <a className="btn btn-sm btn-ghost icon-btn" href={`/api/documents/${d.id}/original`} aria-label={`Download original ${d.originalName}`} title="Download original file">
                      <Icon name="download" size={16} />
                    </a>
                    <Button size="sm" variant="ghost" icon="pen" aria-label={`Rename ${d.title}`} title="Rename" onClick={() => setRenaming(d)} />
                    <Button size="sm" variant="ghost" icon="trash" aria-label={`Delete ${d.title}`} title="Delete" onClick={() => setDeleting(d)} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <p className="small muted" style={{ marginTop: 14 }}>
        PowerPoint and Word files are converted on the server for presenting. Your original file is always kept. Each converted file has a compatibility report.{' '}
        <Link to="/help#uploading">How conversion works</Link>
      </p>
      {uploading && <UploadModal onClose={() => setUploading(false)} onUploaded={() => data.reload()} />}
      {starting !== undefined && <StartSessionModal presetDocumentId={starting} onClose={() => setStarting(undefined)} />}
      {reportFor !== null && <ReportModal documentId={reportFor} onClose={() => setReportFor(null)} />}
      {mediaFor && <MediaModal doc={mediaFor} onClose={() => setMediaFor(null)} onChanged={() => data.reload()} />}
      {preview && (
        <Modal title={preview.title} onClose={() => setPreview(null)} wide>
          {preview.kind === 'pdf' ? (
            <iframe title={preview.title} src={preview.fileUrl} style={{ width: '100%', height: '65vh', border: 0, borderRadius: 8 }} />
          ) : (
            <img src={preview.fileUrl} alt={preview.title} style={{ maxWidth: '100%', borderRadius: 8 }} />
          )}
          {preview.sourceFormat.startsWith('ppt') && (
            <p className="small muted" style={{ marginTop: 8 }}>
              Videos, audio and links on the slides work in the live session. This preview shows the slides only.
            </p>
          )}
        </Modal>
      )}
      {renaming && <RenameModal doc={renaming} onClose={() => setRenaming(null)} onSaved={() => data.reload()} />}
      {deleting && (
        <ConfirmModal
          title={`Delete “${deleting.title}”?`}
          message="The file, its converted version and any video or audio you added are removed from your library. Past session records are kept. This cannot be undone."
          confirmLabel="Delete"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            try {
              await api.del(`/api/documents/${deleting.id}`);
              toast('Presentation deleted');
              data.reload();
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        />
      )}
    </>
  );
}

function RenameModal({ doc, onClose, onSaved }: { doc: DocumentInfo; onClose(): void; onSaved(): void }) {
  const [title, setTitle] = useState(doc.title);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    try {
      await api.patch(`/api/documents/${doc.id}`, { title });
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Modal
      title="Rename presentation"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!title.trim()}>
            Save
          </Button>
        </>
      }
    >
      <ErrorAlert error={error} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" />
      </form>
    </Modal>
  );
}

/* ───────────── Live classroom hub ───────────── */
export function TeacherLive() {
  const data = useAsync(() => api.get<{ sessions: SessionListItem[] }>('/api/sessions'), []);
  const [starting, setStarting] = useState(false);
  const [resultsFor, setResultsFor] = useState<number | null>(null);
  const nav = useNavigate();
  const sessions = data.data?.sessions ?? [];
  const active = sessions.filter((s) => s.status === 'active');
  const past = sessions.filter((s) => s.status === 'ended');
  return (
    <>
      <PageHead
        title="Live Classroom"
        subtitle="Present to your class in real time. Students join with a PIN or by scanning a QR code."
        actions={
          <Button variant="primary" icon="play" onClick={() => setStarting(true)}>
            Start a live session
          </Button>
        }
      />
      <ErrorAlert error={data.error} />
      {data.loading && !data.data ? (
        <Spinner />
      ) : (
        <div className="stack" style={{ gap: 20 }}>
          <section className="card">
            <div className="card-head">
              <h2>Live now</h2>
            </div>
            {active.length === 0 ? (
              <EmptyState icon="live" title="No live sessions" action={<Button variant="primary" icon="play" onClick={() => setStarting(true)}>Start a live session</Button>}>
                Choose a class and a presentation. You get a PIN and QR code for students to join.
              </EmptyState>
            ) : (
              <ul className="list">
                {active.map((s) => (
                  <li key={s.id}>
                    <span className="badge badge-live">Live</span>
                    <div className="grow">
                      <div className="title">{s.title}</div>
                      <div className="small muted">
                        {s.className} · started {timeAgo(s.startedAt)} · PIN <b className="mono">{s.pin}</b>
                      </div>
                    </div>
                    <Button variant="primary" size="sm" icon="play" onClick={() => nav(`/session/${s.id}`)}>
                      Open
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {past.length > 0 && (
            <section className="card">
              <div className="card-head">
                <h2>Past sessions</h2>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Session</th>
                      <th>Class</th>
                      <th>Started</th>
                      <th>Students joined</th>
                      <th>Questions</th>
                      <th className="actions">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {past.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.title}</strong>
                        </td>
                        <td>{s.className}</td>
                        <td className="small muted">{timeAgo(s.startedAt)}</td>
                        <td>{s.participants}</td>
                        <td>{s.questionCount ?? 0}</td>
                        <td className="actions">
                          {(s.questionCount ?? 0) > 0 && (
                            <Button size="sm" icon="bars" onClick={() => setResultsFor(s.id)}>
                              Results
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
      {starting && <StartSessionModal onClose={() => setStarting(false)} />}
      {resultsFor !== null && <SessionResultsModal sessionId={resultsFor} onClose={() => setResultsFor(null)} />}
    </>
  );
}
