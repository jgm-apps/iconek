import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, FORMAT_LABEL, formatBytes, type ClassSummary, type DocumentDetail, type DocumentInfo, type MediaInfo, type ReportItem, type SessionState } from '../api';
import { Icon } from './Icon';
import { Button, DocThumb, ErrorAlert, Modal, useAsync, useToast } from './ui';
import { usePublicOrigin } from '../auth';

export function ClassFormModal({
  initial,
  onClose,
  onSaved,
  teachers,
}: {
  initial?: ClassSummary;
  onClose(): void;
  onSaved(c: ClassSummary): void;
  /** Admins pick the teacher. */
  teachers?: { id: number; name: string }[];
}) {
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    subject: initial?.subject ?? '',
    grade: initial?.grade ?? '',
    teacherId: initial?.teacherId ?? teachers?.[0]?.id,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = { name: form.name, subject: form.subject, grade: form.grade, ...(teachers ? { teacherId: form.teacherId } : {}) };
      const { class: c } = initial
        ? await api.patch<{ class: ClassSummary }>(`/api/classes/${initial.id}`, body)
        : await api.post<{ class: ClassSummary }>('/api/classes', body);
      toast(initial ? 'Class updated' : `Class “${c.name}” created`);
      onSaved(c);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={initial ? 'Edit class' : 'Create a class'}
      description={initial ? undefined : 'You can add students straight after creating the class.'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save} disabled={!form.name.trim()}>
            {initial ? 'Save changes' : 'Create class'}
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <ErrorAlert error={error} />
        <div className="field">
          <label htmlFor="cname">Class name</label>
          <input id="cname" className="input" placeholder="e.g. 8A Science" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="grid grid-2">
          <div className="field">
            <label htmlFor="csub">Subject</label>
            <input id="csub" className="input" placeholder="e.g. Science" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="cgr">Grade / year</label>
            <input id="cgr" className="input" placeholder="e.g. Grade 8" value={form.grade} onChange={(e) => setForm({ ...form, grade: e.target.value })} />
          </div>
        </div>
        {teachers && (
          <div className="field">
            <label htmlFor="ct">Teacher</label>
            <select id="ct" className="input" value={form.teacherId} onChange={(e) => setForm({ ...form, teacherId: Number(e.target.value) })}>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export interface Credential {
  name: string;
  login: string;
  tempPassword: string | null;
}

export function AddStudentsModal({ classId, className, onClose, onAdded }: { classId: number; className: string; onClose(): void; onAdded(c: Credential[]): void }) {
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const students =
        mode === 'new'
          ? lines.map((l) => {
              const [name, login] = l.split(/[,\t;]/).map((x) => x.trim());
              return { name, ...(login ? { login } : {}) };
            })
          : lines.map((login) => ({ login, existing: true }));
      const { added } = await api.post<{ added: Credential[] }>(`/api/classes/${classId}/students`, { students });
      onAdded(added);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`Add students to ${className}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save} disabled={!lines.length}>
            Add {lines.length || ''} student{lines.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="segmented" role="tablist">
          <button className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')} role="tab" aria-selected={mode === 'new'}>
            Create new accounts
          </button>
          <button className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')} role="tab" aria-selected={mode === 'existing'}>
            Add existing students
          </button>
        </div>
        <ErrorAlert error={error} />
        <div className="field">
          <label htmlFor="names">{mode === 'new' ? 'Student names, one per line' : 'Student usernames, one per line'}</label>
          <textarea
            id="names"
            className="input"
            rows={8}
            placeholder={mode === 'new' ? 'An Tran\nBao Le\nChloe Martin, chloe.m' : 'an.tran\nbao.le'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <span className="hint">
            {mode === 'new'
              ? 'You can paste a column from a spreadsheet. Usernames are created automatically; to choose one, add it after a comma. Each student gets a temporary password that you can print.'
              : 'Use this for students who already have an account, for example from another class.'}
          </span>
        </div>
      </div>
    </Modal>
  );
}

export function CredentialsModal({ credentials, className, onClose }: { credentials: Credential[]; className: string; onClose(): void }) {
  const withPw = credentials.filter((c) => c.tempPassword);
  const pub = usePublicOrigin();
  function print() {
    const w = window.open('', '_blank', 'width=800,height=900');
    if (!w) return;
    const rows = withPw
      .map(
        (c) =>
          `<div class="card"><div class="n">${escapeHtml(c.name)}</div><div>Username: <b>${escapeHtml(c.login)}</b></div><div>Temporary password: <b>${escapeHtml(
            c.tempPassword!,
          )}</b></div><div class="u">Sign in at ${escapeHtml(pub.origin)}</div></div>`,
      )
      .join('');
    w.document.write(
      `<!doctype html><title>Login cards – ${escapeHtml(className)}</title><style>body{font-family:system-ui,sans-serif;margin:24px}h1{font-size:18px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.card{border:1px dashed #94a3b8;border-radius:8px;padding:14px;font-size:14px;line-height:1.7;break-inside:avoid}.n{font-weight:700;font-size:16px}.u{color:#64748b;font-size:12px}b{font-family:ui-monospace,monospace}</style><h1>${escapeHtml(
        className,
      )} — student login cards</h1><p style="color:#64748b;font-size:13px">Cut along the dashed lines. Students choose their own password the first time they sign in.</p><div class="grid">${rows}</div><script>setTimeout(()=>print(),200)</script>`,
    );
    w.document.close();
  }
  return (
    <Modal
      title="Students added"
      description={withPw.length ? 'Share these temporary passwords now. For security they will not be shown again.' : undefined}
      onClose={onClose}
      wide
      footer={
        <>
          {withPw.length > 0 && (
            <Button icon="print" onClick={print}>
              Print login cards
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="table-wrap card">
        <table className="table credential-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Username</th>
              <th>Temporary password</th>
            </tr>
          </thead>
          <tbody>
            {credentials.map((c) => (
              <tr key={c.login}>
                <td style={{ fontFamily: 'var(--font)' }}>{c.name}</td>
                <td>{c.login}</td>
                <td>{c.tempPassword ?? <span className="muted">Existing account</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function UploadModal({ onClose, onUploaded }: { onClose(): void; onUploaded(d: DocumentInfo): void }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const caps = useAsync(() => api.get<{ office: boolean; maxUploadBytes: number }>('/api/documents/capabilities'), []);
  const office = !!file && /\.(pptx?|pps|docx?)$/i.test(file.name);
  const officeBlocked = office && caps.data && !caps.data.office;
  const maxBytes = caps.data?.maxUploadBytes ?? 200 * 1024 * 1024;
  const tooBig = !!file && file.size > maxBytes;

  function choose(f: File | undefined) {
    if (!f) return;
    setFile(f);
    setError(null);
    setTitle(f.name.replace(/\.[^.]+$/, ''));
  }
  async function upload() {
    if (!file) return;
    const form = new FormData();
    form.append('title', title);
    form.append('file', file);
    setProgress(0);
    setError(null);
    try {
      const { document } = await api.upload<{ document: DocumentInfo }>('/api/documents', form, setProgress);
      toast(document.status === 'processing' ? `Uploaded. Converting “${document.title}”…` : `“${document.title}” is ready to present`);
      onUploaded(document);
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
      setProgress(null);
    }
  }
  return (
    <Modal
      title="Upload a presentation"
      description={`PowerPoint, Word, PDF or image, up to ${formatBytes(maxBytes)}.`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="upload" onClick={upload} disabled={!file || !!officeBlocked || tooBig} loading={progress !== null}>
            {progress !== null ? (progress < 1 ? `Uploading ${Math.round(progress * 100)}%` : 'Checking file…') : 'Upload'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <ErrorAlert error={error} />
        <div
          className={`dropzone ${over ? 'over' : ''}`}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            choose(e.dataTransfer.files[0]);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
        >
          <Icon name="upload" size={26} />
          <p style={{ marginTop: 8, fontWeight: 600 }}>{file ? file.name : 'Drag a file here, or click to choose'}</p>
          <p className="small muted">{file ? formatBytes(file.size) : '.pptx .ppt .docx .doc .pdf .png .jpg .gif .webp'}</p>
          <input
            ref={input}
            type="file"
            hidden
            accept=".pptx,.ppt,.pps,.docx,.doc,.pdf,.png,.jpg,.jpeg,.gif,.webp,application/pdf,image/*"
            onChange={(e) => choose(e.target.files?.[0])}
          />
        </div>
        {tooBig && <div className="alert alert-error">This file is larger than the {formatBytes(maxBytes)} limit.</div>}
        {officeBlocked && (
          <div className="alert alert-warn">
            This server cannot convert PowerPoint or Word files yet (LibreOffice is not installed). Ask your administrator, or save the file as PDF and upload the PDF.
          </div>
        )}
        {office && !officeBlocked && (
          <div className="alert alert-info">
            <Icon name="file" />
            <div>
              After uploading, the file is converted for presenting. This usually takes a few seconds. You will get a <b>compatibility report</b> listing anything that
              looks different from {/\.pp/i.test(file!.name) ? 'PowerPoint' : 'Word'}. Your original file is kept unchanged.
            </div>
          </div>
        )}
        {file && !officeBlocked && !tooBig && (
          <div className="field">
            <label htmlFor="dtitle">Title</label>
            <input id="dtitle" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
        )}
        {progress !== null && (
          <div className="progress" aria-label="Upload progress">
            <div style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
      </div>
    </Modal>
  );
}

const LEVEL_META: Record<ReportItem['level'], { label: string; cls: string; icon: string }> = {
  error: { label: 'Needs attention', cls: 'badge-red', icon: '!' },
  warn: { label: 'Check', cls: 'badge-amber', icon: '!' },
  info: { label: 'Note', cls: 'badge-brand', icon: 'i' },
  ok: { label: 'Supported', cls: 'badge-green', icon: '✓' },
};

export function ReportModal({ documentId, onClose }: { documentId: number; onClose(): void }) {
  const data = useAsync(() => api.get<DocumentDetail>(`/api/documents/${documentId}`), [documentId]);
  const d = data.data;
  const order: ReportItem['level'][] = ['error', 'warn', 'info', 'ok'];
  const items = d?.report ? [...d.report.items].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level)) : [];
  return (
    <Modal
      title="Compatibility report"
      description={d ? `${d.document.title} · ${FORMAT_LABEL[d.document.sourceFormat] ?? d.document.sourceFormat} file` : undefined}
      onClose={onClose}
      wide
      footer={
        <>
          {d && (
            <a className="btn" href={`/api/documents/${documentId}/original`}>
              <Icon name="download" size={16} /> Download original
            </a>
          )}
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {data.loading && !d ? (
        <p className="muted">Loading…</p>
      ) : !d?.report ? (
        <p className="muted">There is no report for this file. PDFs and images are shown exactly as uploaded.</p>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          <p className="small muted">
            The file was converted with {d.report.converter}. Below is what will look and work as in the original, and what will not. The original file is kept
            unchanged.
          </p>
          {items.map((it, i) => (
            <div key={i} className={`report-item ${it.level}`}>
              <span className={`report-icon ${it.level}`} aria-hidden="true">
                {LEVEL_META[it.level].icon}
              </span>
              <div style={{ flex: 1 }}>
                <div className="row" style={{ gap: 8 }}>
                  <strong>{it.feature}</strong>
                  <span className={`badge ${LEVEL_META[it.level].cls}`}>{LEVEL_META[it.level].label}</span>
                </div>
                <p className="small" style={{ marginTop: 2 }}>
                  {it.message}
                </p>
                {it.pages && it.pages.length > 0 && (
                  <p className="tiny muted" style={{ marginTop: 4 }}>
                    {it.pages.length === 1 ? 'Page' : 'Pages'} {it.pages.join(', ')}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function MediaModal({ doc, onClose, onChanged }: { doc: DocumentInfo; onClose(): void; onChanged(): void }) {
  const data = useAsync(() => api.get<{ media: MediaInfo[] }>(`/api/documents/${doc.id}/media`), [doc.id]);
  const [mode, setMode] = useState<'file' | 'youtube'>('file');
  const [page, setPage] = useState(1);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const add = async () => {
    const form = new FormData();
    form.append('page', String(page));
    if (title) form.append('title', title);
    if (mode === 'file' && file) form.append('file', file);
    if (mode === 'youtube') form.append('url', url);
    setError(null);
    setProgress(0);
    try {
      await api.upload(`/api/documents/${doc.id}/media`, form, setProgress);
      toast('Added to page ' + page);
      setFile(null);
      setUrl('');
      setTitle('');
      data.reload();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  };
  const remove = async (m: MediaInfo) => {
    try {
      await api.del(`/api/documents/${doc.id}/media/${m.id}`);
      data.reload();
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const media = data.data?.media ?? [];
  return (
    <Modal
      title="Video & audio"
      description={`Add clips to pages of “${doc.title}”. During the lesson you start them from the page, and they play in sync on students’ devices.`}
      onClose={onClose}
      wide
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="stack">
        {media.length > 0 && (
          <div className="card">
            <ul className="list">
              {media.map((m) => (
                <li key={m.id}>
                  <span className="tile-icon" style={{ width: 32, height: 32 }}>
                    <Icon name={m.kind === 'audio' ? 'volume' : 'play'} size={16} />
                  </span>
                  <div className="grow">
                    <div className="title">{m.title}</div>
                    <div className="small muted">
                      Page {m.page} · {m.kind === 'youtube' ? 'YouTube (not synchronised)' : m.kind === 'video' ? 'Video' : 'Audio'} ·{' '}
                      {m.source === 'embedded' ? 'from the original file' : 'added by you'}
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" icon="trash" aria-label={`Remove ${m.title}`} title="Remove" onClick={() => remove(m)} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="card card-pad stack">
          <h3>Add a clip</h3>
          <ErrorAlert error={error} />
          <div className="segmented">
            <button className={mode === 'file' ? 'on' : ''} onClick={() => setMode('file')}>
              Video or audio file
            </button>
            <button className={mode === 'youtube' ? 'on' : ''} onClick={() => setMode('youtube')}>
              YouTube link
            </button>
          </div>
          <div className="grid grid-2">
            <div className="field">
              <label htmlFor="mpage">Show on page</label>
              <select id="mpage" className="input" value={page} onChange={(e) => setPage(Number(e.target.value))}>
                {Array.from({ length: doc.pageCount }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    Page {i + 1}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="mtitle">Title (optional)</label>
              <input id="mtitle" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
          </div>
          {mode === 'file' ? (
            <div className="field">
              <label htmlFor="mfile">File</label>
              <input id="mfile" type="file" className="input" style={{ paddingTop: 7 }} accept="video/*,audio/*,.mp4,.webm,.mp3,.m4a,.wav,.ogg,.mov,.wmv,.avi" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <span className="hint">MP4 and WebM video, or MP3, M4A, WAV and OGG audio. Other formats are converted if the server can.</span>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="murl">YouTube link</label>
              <input id="murl" className="input" placeholder="https://www.youtube.com/watch?v=…" value={url} onChange={(e) => setUrl(e.target.value)} />
              <span className="hint">YouTube videos play on each device separately. Play, pause and seeking are not synchronised.</span>
            </div>
          )}
          {progress !== null && (
            <div className="progress">
              <div style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          )}
          <div>
            <Button variant="primary" icon="plus" loading={progress !== null} disabled={mode === 'file' ? !file : !url.trim()} onClick={add}>
              Add to page {page}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function StartSessionModal({
  onClose,
  presetClassId,
  presetDocumentId,
}: {
  onClose(): void;
  presetClassId?: number;
  presetDocumentId?: number | null;
}) {
  const nav = useNavigate();
  const classes = useAsync(() => api.get<{ classes: ClassSummary[] }>('/api/classes'), []);
  const docs = useAsync(() => api.get<{ documents: DocumentInfo[] }>('/api/documents'), []);
  const [classId, setClassId] = useState<number | undefined>(presetClassId);
  const [docId, setDocId] = useState<number | null | undefined>(presetDocumentId);
  const [error, setError] = useState<{ msg: string; sessionId?: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const cls = classes.data?.classes ?? [];
  const effectiveClass = classId ?? (cls.length === 1 ? cls[0].id : undefined);
  const readyDocs = docs.data?.documents.filter((d) => d.status === 'ready') ?? [];
  const effectiveDoc = docId === undefined ? readyDocs[0]?.id ?? null : docId;

  async function start() {
    if (!effectiveClass) return;
    setBusy(true);
    setError(null);
    try {
      const { session } = await api.post<{ session: SessionState }>('/api/sessions', { classId: effectiveClass, documentId: effectiveDoc });
      nav(`/session/${session.id}`);
    } catch (e) {
      const err = e as ApiError;
      setError({ msg: err.message, sessionId: err.data.sessionId as number | undefined });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Start a live session"
      description="Students join with a PIN or QR code and follow your screen."
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="play" loading={busy} onClick={start} disabled={!effectiveClass}>
            Start session
          </Button>
        </>
      }
    >
      <div className="stack">
        {error && (
          <div className="alert alert-error" role="alert">
            <div style={{ flex: 1 }}>{error.msg}</div>
            {error.sessionId && (
              <Button size="sm" onClick={() => nav(`/session/${error.sessionId}`)}>
                Open live session
              </Button>
            )}
          </div>
        )}
        <div>
          <p className="label" style={{ marginBottom: 8 }}>
            1. Choose a class
          </p>
          {classes.loading ? (
            <p className="muted small">Loading classes…</p>
          ) : cls.length === 0 ? (
            <div className="alert alert-info">You need a class first. Go to My Classes and create one.</div>
          ) : (
            <div className="grid grid-2">
              {cls.map((c) => (
                <button key={c.id} className={`choice ${effectiveClass === c.id ? 'on' : ''}`} onClick={() => setClassId(c.id)}>
                  <Icon name="classes" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{c.name}</div>
                    <div className="small muted">
                      {c.studentCount} student{c.studentCount === 1 ? '' : 's'}
                    </div>
                  </div>
                  {c.activeSession && <span className="badge badge-live">Live</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <p className="label" style={{ marginBottom: 8 }}>
            2. Choose what to present
          </p>
          <div className="stack" style={{ gap: 8, maxHeight: 280, overflow: 'auto' }}>
            <button className={`choice ${effectiveDoc === null ? 'on' : ''}`} onClick={() => setDocId(null)}>
              <div className="doc-thumb">
                <Icon name="whiteboard" />
              </div>
              <div>
                <div style={{ fontWeight: 600 }}>Blank whiteboard</div>
                <div className="small muted">Draw and write live for the class.</div>
              </div>
            </button>
            {docs.data?.documents.map((d) => (
              <button
                key={d.id}
                className={`choice ${effectiveDoc === d.id ? 'on' : ''}`}
                onClick={() => setDocId(d.id)}
                disabled={d.status !== 'ready'}
                style={d.status !== 'ready' ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
              >
                <DocThumb format={d.sourceFormat} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{d.title}</div>
                  <div className="small muted">
                    {d.status === 'processing'
                      ? 'Converting…'
                      : d.status === 'failed'
                        ? 'Could not be converted'
                        : `${FORMAT_LABEL[d.sourceFormat] ?? ''} · ${d.pageCount} page${d.pageCount === 1 ? '' : 's'}${d.mediaCount ? ` · ${d.mediaCount} media` : ''}`}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
