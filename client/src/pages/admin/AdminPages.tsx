import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatBytes, timeAgo, type ClassSummary, type Role, type User } from '../../api';
import { useAuth } from '../../auth';
import { Icon } from '../../components/Icon';
import { ClassFormModal } from '../../components/TeacherModals';
import { Button, ConfirmModal, EmptyState, ErrorAlert, Modal, PageHead, Spinner, useAsync, useToast } from '../../components/ui';
import { TourPrompt } from '../../tours/TourPanels';

type AdminUser = User & { classCount: number };

export function AdminOverview() {
  const data = useAsync(
    () =>
      Promise.all([
        api.get<{ stats: Record<string, number> }>('/api/admin/overview'),
        api.get<{ activity: ActivityRow[] }>('/api/admin/activity?limit=8'),
      ]),
    [],
  );
  if (data.loading && !data.data) return <Spinner />;
  if (data.error) return <ErrorAlert error={data.error} />;
  const [{ stats }, { activity }] = data.data!;
  const tiles: [string, number, string][] = [
    ['Active teachers', stats.teachers, '/admin/users?role=teacher'],
    ['Active students', stats.students, '/admin/users?role=student'],
    ['Classes', stats.classes, '/admin/classes'],
    ['Live sessions now', stats.activeSessions, ''],
    ['Sessions (last 7 days)', stats.sessionsLast7Days, ''],
    ['Users signed in (last 7 days)', stats.activeUsersLast7Days, ''],
    ['Uploaded documents', stats.documents, ''],
  ];
  return (
    <>
      <PageHead title="School overview" subtitle="Platform usage across your school." />
      <TourPrompt />
      <div className="grid grid-4" style={{ marginBottom: 22 }}>
        {tiles.map(([label, value, to]) => {
          const body = (
            <>
              <div className="value">{value}</div>
              <div className="label">{label}</div>
            </>
          );
          return to ? (
            <Link key={label} to={to} className="card stat tile" style={{ gap: 0 }}>
              {body}
            </Link>
          ) : (
            <div key={label} className="card stat">
              {body}
            </div>
          );
        })}
      </div>
      <section className="card">
        <div className="card-head">
          <h2>Recent activity</h2>
          <Link to="/admin/activity" className="small">
            View all
          </Link>
        </div>
        <ActivityList rows={activity} />
      </section>
    </>
  );
}

interface ActivityRow {
  id: number;
  action: string;
  detail: string;
  createdAt: string;
  userName: string | null;
  userLogin: string | null;
  userRole: string | null;
}

const ACTION_LABELS: Record<string, string> = {
  login: 'Signed in',
  logout: 'Signed out',
  register: 'Created an account',
  password_change: 'Changed their password',
  password_reset: 'Reset a password',
  class_create: 'Created a class',
  class_update: 'Updated a class',
  class_join: 'Joined a class',
  students_add: 'Added students',
  student_remove: 'Removed a student',
  document_upload: 'Uploaded a document',
  document_delete: 'Deleted a document',
  session_start: 'Started a live session',
  session_end: 'Ended a live session',
  user_create: 'Created a user',
  user_update: 'Updated a user',
  settings_update: 'Changed school settings',
};

function ActivityList({ rows }: { rows: ActivityRow[] }) {
  if (!rows.length) return <p className="card-body muted">No activity yet.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>Action</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td className="small muted" style={{ whiteSpace: 'nowrap' }}>
                {timeAgo(a.createdAt)}
              </td>
              <td>
                {a.userName ?? <span className="muted">Deleted user</span>}{' '}
                {a.userRole && <span className="badge" style={{ textTransform: 'capitalize' }}>{a.userRole}</span>}
              </td>
              <td>{ACTION_LABELS[a.action] ?? a.action}</td>
              <td className="small muted">{a.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminActivity() {
  const data = useAsync(() => api.get<{ activity: ActivityRow[] }>('/api/admin/activity?limit=300'), []);
  return (
    <>
      <PageHead title="Activity log" subtitle="The 300 most recent account and classroom events." actions={<Button icon="refresh" onClick={data.reload}>Refresh</Button>} />
      <ErrorAlert error={data.error} />
      {data.loading && !data.data ? <Spinner /> : <section className="card"><ActivityList rows={data.data!.activity} /></section>}
    </>
  );
}

export function AdminUsers() {
  const params = new URLSearchParams(location.search);
  const [role, setRole] = useState<string>(params.get('role') ?? '');
  const [q, setQ] = useState('');
  const data = useAsync(() => api.get<{ users: AdminUser[] }>(`/api/admin/users?role=${role}&q=${encodeURIComponent(q)}`), [role, q]);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [created, setCreated] = useState<{ user: User; tempPassword: string } | null>(null);
  return (
    <>
      <PageHead
        title="Users"
        subtitle="Create and manage teacher, student and administrator accounts."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
            Create user
          </Button>
        }
      />
      <div className="row wrap" style={{ marginBottom: 14 }}>
        <div className="segmented">
          {[
            ['', 'All'],
            ['teacher', 'Teachers'],
            ['student', 'Students'],
            ['admin', 'Administrators'],
          ].map(([v, l]) => (
            <button key={v} className={role === v ? 'on' : ''} onClick={() => setRole(v)}>
              {l}
            </button>
          ))}
        </div>
        <input className="input" style={{ maxWidth: 280 }} placeholder="Search name or username" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
      </div>
      <ErrorAlert error={data.error} />
      <section className="card">
        {data.loading && !data.data ? (
          <Spinner />
        ) : data.data!.users.length === 0 ? (
          <EmptyState icon="users" title="No users found" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Username</th>
                  <th>Role</th>
                  <th>Classes</th>
                  <th>Last sign-in</th>
                  <th>Status</th>
                  <th className="actions">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.data!.users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.name}</strong>
                    </td>
                    <td className="mono small">{u.login}</td>
                    <td style={{ textTransform: 'capitalize' }}>{u.role}</td>
                    <td>{u.role === 'admin' ? '—' : u.classCount}</td>
                    <td className="small muted">{timeAgo(u.lastLoginAt)}</td>
                    <td>{u.active ? <span className="badge badge-green">Active</span> : <span className="badge">Deactivated</span>}</td>
                    <td className="actions">
                      <Button size="sm" onClick={() => setEditing(u)}>
                        Manage
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {creating && (
        <CreateUserModal
          onClose={() => setCreating(false)}
          onCreated={(r) => {
            setCreating(false);
            setCreated(r);
            data.reload();
          }}
        />
      )}
      {created && (
        <Modal title="Account created" onClose={() => setCreated(null)} footer={<Button variant="primary" onClick={() => setCreated(null)}>Done</Button>}>
          <p>Share these sign-in details. The temporary password is shown only once and must be changed at first sign-in.</p>
          <div className="card card-pad" style={{ marginTop: 12 }}>
            <div>
              Username: <b className="mono">{created.user.login}</b>
            </div>
            <div>
              Temporary password: <b className="mono">{created.tempPassword}</b>
            </div>
          </div>
        </Modal>
      )}
      {editing && <EditUserModal user={editing} onClose={() => setEditing(null)} onSaved={() => data.reload()} />}
    </>
  );
}

function CreateUserModal({ onClose, onCreated }: { onClose(): void; onCreated(r: { user: User; tempPassword: string }): void }) {
  const [form, setForm] = useState({ name: '', login: '', role: 'teacher' as Role });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onCreated(await api.post('/api/admin/users', { name: form.name, role: form.role, ...(form.login ? { login: form.login } : {}) }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Create a user"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save} disabled={!form.name.trim()}>
            Create
          </Button>
        </>
      }
    >
      <div className="stack">
        <ErrorAlert error={error} />
        <div className="field">
          <label htmlFor="ur">Role</label>
          <select id="ur" className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            <option value="teacher">Teacher</option>
            <option value="student">Student</option>
            <option value="admin">Administrator</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="un">Full name</label>
          <input id="un" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="ul">Email or username (optional)</label>
          <input id="ul" className="input" value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} />
          <span className="hint">Leave empty to create one from the name, e.g. “maria.lopez”.</span>
        </div>
      </div>
    </Modal>
  );
}

function EditUserModal({ user, onClose, onSaved }: { user: AdminUser; onClose(): void; onSaved(): void }) {
  const [form, setForm] = useState({ name: user.name, role: user.role, active: user.active });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetPw, setResetPw] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const toast = useToast();
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/api/admin/users/${user.id}`, form);
      toast('User updated');
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (confirmReset)
    return (
      <ConfirmModal
        title={`Reset ${user.name}'s password?`}
        message="Their current password stops working. You will get a temporary password to give them."
        confirmLabel="Reset password"
        onClose={() => setConfirmReset(false)}
        onConfirm={async () => {
          const { tempPassword } = await api.post<{ tempPassword: string }>(`/api/admin/users/${user.id}/reset-password`);
          setResetPw(tempPassword);
        }}
      />
    );
  return (
    <Modal
      title={`Manage ${user.name}`}
      description={<span className="mono">{user.login}</span>}
      onClose={onClose}
      footer={
        <>
          <Button icon="key" onClick={() => setConfirmReset(true)}>
            Reset password
          </Button>
          <span className="spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="stack">
        <ErrorAlert error={error} />
        {resetPw && (
          <div className="alert alert-success">
            <div>
              New temporary password: <b className="mono">{resetPw}</b>
            </div>
          </div>
        )}
        <div className="field">
          <label htmlFor="en">Full name</label>
          <input id="en" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="er">Role</label>
          <select id="er" className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            <option value="teacher">Teacher</option>
            <option value="student">Student</option>
            <option value="admin">Administrator</option>
          </select>
          {form.role !== user.role && user.role === 'student' && <span className="hint">The student will be removed from all their classes.</span>}
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
          <span>
            <b>Account active</b>
            <br />
            <span className="small muted">Deactivated users cannot sign in and are signed out straight away. Nothing is deleted.</span>
          </span>
        </label>
      </div>
    </Modal>
  );
}

export function AdminClasses() {
  const data = useAsync(
    () =>
      Promise.all([
        api.get<{ classes: ClassSummary[] }>('/api/classes?archived=1'),
        api.get<{ users: AdminUser[] }>('/api/admin/users?role=teacher'),
      ]),
    [],
  );
  const [creating, setCreating] = useState(false);
  if (data.loading && !data.data) return <Spinner />;
  if (data.error) return <ErrorAlert error={data.error} />;
  const [{ classes }, { users: teachers }] = data.data!;
  const activeTeachers = teachers.filter((t) => t.active);
  return (
    <>
      <PageHead
        title="Classes"
        subtitle="All classes in your school. Open a class to assign or remove students."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)} disabled={!activeTeachers.length} title={activeTeachers.length ? '' : 'Create a teacher first'}>
            Create class
          </Button>
        }
      />
      <section className="card">
        {classes.length === 0 ? (
          <EmptyState icon="classes" title="No classes yet">
            {activeTeachers.length ? 'Create a class and assign a teacher.' : 'Create a teacher account first, then create classes for them.'}
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Teacher</th>
                  <th>Students</th>
                  <th>Code</th>
                  <th>Status</th>
                  <th className="actions">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {classes.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>
                      <div className="small muted">{[c.subject, c.grade].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td>{c.teacherName}</td>
                    <td>{c.studentCount}</td>
                    <td className="mono">{c.joinCode}</td>
                    <td>
                      {c.activeSession ? <span className="badge badge-live">Live</span> : c.archived ? <span className="badge">Archived</span> : <span className="badge badge-green">Active</span>}
                    </td>
                    <td className="actions">
                      <Link className="btn btn-sm" to={`/admin/classes/${c.id}`}>
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {creating && <ClassFormModal teachers={activeTeachers} onClose={() => setCreating(false)} onSaved={() => data.reload()} />}
    </>
  );
}

export function AdminSettings() {
  const { refresh } = useAuth();
  const data = useAsync(() => api.get<{ settings: Record<string, string> }>('/api/admin/settings'), []);
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  if (data.loading && !data.data) return <Spinner />;
  const values = form ?? data.data!.settings;
  const set = (k: string, v: string) => setForm({ ...values, [k]: v });
  return (
    <>
      <PageHead title="School settings" subtitle="Settings that apply to everyone at your school." />
      <section className="card card-pad stack" style={{ maxWidth: 640 }}>
        <ErrorAlert error={error ?? data.error} />
        <div className="field">
          <label htmlFor="sn">School name</label>
          <input id="sn" className="input" value={values.school_name} onChange={(e) => set('school_name', e.target.value)} />
          <span className="hint">Shown on the sign-in page and in the sidebar.</span>
        </div>
        <h3 style={{ marginTop: 6 }}>Permissions</h3>
        <label className="checkbox">
          <input type="checkbox" checked={values.allow_teacher_signup === 'true'} onChange={(e) => set('allow_teacher_signup', String(e.target.checked))} />
          <span>
            <b>Teachers can create their own accounts</b>
            <br />
            <span className="small muted">Turn off to create all teacher accounts yourself from Users.</span>
          </span>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={values.allow_student_signup === 'true'} onChange={(e) => set('allow_student_signup', String(e.target.checked))} />
          <span>
            <b>Students can sign up with a class code</b>
            <br />
            <span className="small muted">Turn off if teachers or administrators should create every student account.</span>
          </span>
        </label>
        <div className="row">
          <Button
            variant="primary"
            loading={busy}
            disabled={!form}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await api.put('/api/admin/settings', values);
                toast('Settings saved');
                setForm(null);
                data.reload();
                refresh();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Save settings
          </Button>
          {form && (
            <Button variant="ghost" onClick={() => setForm(null)}>
              Discard changes
            </Button>
          )}
        </div>
      </section>
      <BackupsCard />
      <ServerCapabilities />
      <p className="small muted" style={{ marginTop: 14 }}>
        <Icon name="shield" size={14} /> No AI features are used anywhere in this platform.
      </p>
    </>
  );
}

function ServerCapabilities() {
  const caps = useAsync(() => api.get<{ office: boolean; mediaConversion: boolean; maxUploadBytes: number }>('/api/documents/capabilities'), []);
  if (!caps.data) return null;
  const row = (ok: boolean, label: string, help: string) => (
    <li>
      <span className={`badge ${ok ? 'badge-green' : 'badge-amber'}`}>{ok ? 'Available' : 'Not installed'}</span>
      <div className="grow">
        <div className="title">{label}</div>
        <div className="small muted">{help}</div>
      </div>
    </li>
  );
  return (
    <section className="card" style={{ maxWidth: 640, marginTop: 18 }}>
      <div className="card-head">
        <h2>Server capabilities</h2>
      </div>
      <ul className="list">
        {row(caps.data.office, 'PowerPoint and Word conversion (LibreOffice)', caps.data.office ? 'Teachers can upload .pptx, .ppt, .docx and .doc files.' : 'Install LibreOffice on the server so teachers can present PowerPoint and Word files.')}
        {row(caps.data.mediaConversion, 'Video and audio conversion (FFmpeg)', caps.data.mediaConversion ? 'Older clip formats such as .wmv, .avi and .mov are converted for browsers.' : 'Optional. Install FFmpeg to convert .wmv, .avi and .mov clips. MP4 and MP3 work without it.')}
        <li>
          <span className="badge">{Math.round(caps.data.maxUploadBytes / 1024 / 1024)} MB</span>
          <div className="grow">
            <div className="title">Upload size limit</div>
            <div className="small muted">Change it with the MAX_UPLOAD_MB setting on the server.</div>
          </div>
        </li>
      </ul>
    </section>
  );
}

interface BackupStatus {
  automatic: { keep: number; hour: number; files: { file: string; size: number; createdAt: string }[] } | null;
}

/** Download a backup, and see the nightly ones if the server makes them. */
function BackupsCard() {
  const data = useAsync(() => api.get<BackupStatus>('/api/admin/backups'), []);
  const auto = data.data?.automatic;
  return (
    <section className="card card-pad stack" style={{ maxWidth: 640, marginTop: 18 }} aria-labelledby="backup-h">
      <div>
        <h2 id="backup-h">Backups</h2>
        <p className="small muted" style={{ margin: 0 }}>
          A backup is one file with every account, class, lesson result, activity, quiz and uploaded file. Keep copies somewhere other than this server. Restoring
          one is described in the DEPLOY.md guide.
        </p>
      </div>
      <div>
        <a className="btn btn-primary" href="/api/admin/backup" download>
          <Icon name="download" size={16} /> Download a backup now
        </a>
        <p className="small muted" style={{ margin: "6px 0 0" }}>
          Large schools: this can take a few minutes and be several gigabytes, mostly videos and presentations.
        </p>
      </div>
      {data.data &&
        (auto ? (
          <div>
            <h3>Nightly backups</h3>
            <p className="small muted" style={{ marginTop: 0 }}>
              The server saves a backup every night at {auto.hour}:00 and keeps the last {auto.keep}.
            </p>
            {auto.files.length ? (
              <ul className="device-list">
                {auto.files.map((f) => (
                  <li key={f.file}>
                    <b className="mono small">{f.file}</b>
                    <span className="small muted">
                      {formatBytes(f.size)} · {timeAgo(f.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">None yet: the first one is made tonight.</p>
            )}
          </div>
        ) : (
          <p className="small muted">
            Nightly backups are off. Your IT team can turn them on with the <span className="mono">BACKUP_DIR</span> setting (see DEPLOY.md).
          </p>
        ))}
    </section>
  );
}
