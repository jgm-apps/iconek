/** Side panels: classes (rosters), lessons, reports, backup, and what Lite can and cannot do. */
import { useEffect, useMemo, useState } from 'react';
import { Button, ConfirmModal, Modal, useToast } from '../../../client/src/components/ui';
import { LETTERS } from '../live/marking';
import { exportAll, importAll, newId, store, type ClassRec, type Deck, type Report } from '../store';

export function Drawer({ title, onClose, children }: { title: string; onClose(): void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.modal') && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <aside className="lite-drawer" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <Button size="sm" variant="ghost" icon="x" aria-label="Close" onClick={onClose} />
      </header>
      <div className="lite-drawer-body">{children}</div>
    </aside>
  );
}

/* ───────────── Classes ───────────── */

export function ClassesPanel({ classes, setClasses, currentId, setCurrentId }: { classes: ClassRec[]; setClasses(c: ClassRec[]): void; currentId: number | null; setCurrentId(id: number | null): void }) {
  const [editing, setEditing] = useState<ClassRec | null>(null);
  const [names, setNames] = useState('');
  const [confirm, setConfirm] = useState<ClassRec | null>(null);
  const save = async (list: ClassRec[]) => {
    setClasses(list);
    await store.saveClasses(list);
  };
  return (
    <div className="stack">
      <p className="small muted">
        Class lists stay on this computer. When students join a live class they tap their name, so answers and points go to the right person. No student accounts or
        passwords are needed.
      </p>
      <ul className="lite-list">
        {classes.map((c) => (
          <li key={c.id} className={c.id === currentId ? 'on' : ''}>
            <span className="grow">
              <b>{c.name}</b>
              <small>
                {c.students.length} student{c.students.length === 1 ? '' : 's'}
              </small>
            </span>
            <Button size="sm" variant={c.id === currentId ? 'primary' : undefined} onClick={() => setCurrentId(c.id === currentId ? null : c.id)} aria-pressed={c.id === currentId}>
              {c.id === currentId ? 'In use' : 'Use'}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setEditing(structuredClone(c));
                setNames('');
              }}
            >
              Edit
            </Button>
          </li>
        ))}
      </ul>
      <div>
        <Button
          variant="primary"
          icon="plus"
          onClick={() => {
            setEditing({ id: newId(), name: '', students: [] });
            setNames('');
          }}
        >
          New class
        </Button>
      </div>
      {editing && (
        <Modal
          title={editing.name || 'New class'}
          wide
          onClose={() => setEditing(null)}
          footer={
            <>
              {classes.some((c) => c.id === editing.id) && (
                <Button variant="danger" onClick={() => setConfirm(editing)}>
                  Delete class
                </Button>
              )}
              <span style={{ flex: 1 }} />
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={!editing.name.trim()}
                onClick={async () => {
                  const added = names
                    .split(/\n|,/)
                    .map((n) => n.trim())
                    .filter(Boolean)
                    .map((name) => ({ id: newId(), name }));
                  const rec = { ...editing, name: editing.name.trim(), students: [...editing.students, ...added] };
                  const exists = classes.some((c) => c.id === rec.id);
                  await save(exists ? classes.map((c) => (c.id === rec.id ? rec : c)) : [...classes, rec]);
                  if (!exists) setCurrentId(rec.id);
                  setEditing(null);
                }}
              >
                Save
              </Button>
            </>
          }
        >
          <div className="field">
            <label htmlFor="cls-name">Class name</label>
            <input id="cls-name" className="input" value={editing.name} maxLength={60} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Grade 5 Science" />
          </div>
          {editing.students.length > 0 && (
            <ul className="lite-roster">
              {editing.students.map((s) => (
                <li key={s.id}>
                  <input className="input" value={s.name} aria-label="Student name" onChange={(e) => setEditing({ ...editing, students: editing.students.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)) })} />
                  <Button size="sm" variant="ghost" icon="trash" aria-label={`Remove ${s.name}`} onClick={() => setEditing({ ...editing, students: editing.students.filter((x) => x.id !== s.id) })} />
                </li>
              ))}
            </ul>
          )}
          <div className="field">
            <label htmlFor="cls-add">Add students: one name per line (or paste a column from a spreadsheet)</label>
            <textarea id="cls-add" className="input" rows={5} value={names} onChange={(e) => setNames(e.target.value)} />
          </div>
        </Modal>
      )}
      {confirm && (
        <ConfirmModal
          title={`Delete ${confirm.name}?`}
          message="The class list and its points are removed from this computer. Reports are kept."
          confirmLabel="Delete class"
          danger
          onConfirm={async () => {
            await save(classes.filter((c) => c.id !== confirm.id));
            await store.saveAwards(confirm.id, []);
            if (currentId === confirm.id) setCurrentId(null);
            setConfirm(null);
            setEditing(null);
          }}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

/* ───────────── Lessons (boards) ───────────── */

export function LessonsPanel({ currentId, onOpen, onNew }: { currentId: number; onOpen(d: Deck): void; onNew(): void }) {
  const [list, setList] = useState<{ id: number; title: string; updatedAt: number; count: number }[]>([]);
  const [confirm, setConfirm] = useState<number | null>(null);
  useEffect(() => void store.decks().then(setList), [currentId]);
  return (
    <div className="stack">
      <div>
        <Button variant="primary" icon="plus" onClick={onNew}>
          New lesson
        </Button>
      </div>
      <ul className="lite-list">
        {list.map((d) => (
          <li key={d.id} className={d.id === currentId ? 'on' : ''}>
            <span className="grow">
              <b>{d.title || 'Untitled lesson'}</b>
              <small>
                {d.count} sheet{d.count === 1 ? '' : 's'} · {new Date(d.updatedAt).toLocaleDateString()}
              </small>
            </span>
            <Button size="sm" disabled={d.id === currentId} onClick={async () => {
              const deck = await store.deck(d.id);
              if (deck) onOpen(deck);
            }}>
              {d.id === currentId ? 'Open' : 'Open'}
            </Button>
            <Button size="sm" variant="ghost" icon="trash" aria-label={`Delete ${d.title}`} disabled={d.id === currentId} onClick={() => setConfirm(d.id)} />
          </li>
        ))}
      </ul>
      {confirm && (
        <ConfirmModal
          title="Delete this lesson?"
          message="Its sheets and writing are removed from this computer."
          confirmLabel="Delete"
          danger
          onConfirm={async () => {
            await store.deleteDeck(confirm);
            setList(await store.decks());
            setConfirm(null);
          }}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

/* ───────────── Reports ───────────── */

function csv(rows: (string | number)[][]) {
  return (
    '﻿' +
    rows
      .map((r) =>
        r
          .map((v) => {
            let s = String(v ?? '');
            if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never a spreadsheet formula
            return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(','),
      )
      .join('\r\n')
  );
}
function download(name: string, text: string | Blob) {
  const blob = typeof text === 'string' ? new Blob([text], { type: 'text/csv;charset=utf-8' }) : text;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const safe = (s: string) => s.replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 60) || 'report';

export function ReportsPanel({ classes }: { classes: ClassRec[] }) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [open, setOpen] = useState<Report | null>(null);
  const [view, setView] = useState<'list' | 'students'>('list');
  const [classFilter, setClassFilter] = useState<number | 'all'>('all');
  useEffect(() => void store.reports().then(setReports), []);
  const list = (reports ?? []).filter((r) => classFilter === 'all' || r.classId === classFilter);

  const summary = useMemo(() => {
    const m = new Map<string, { name: string; answered: number; right: number; marked: number; quizPts: number }>();
    for (const r of list)
      for (const a of r.answers) {
        const k = a.name.toLowerCase();
        const row = m.get(k) ?? { name: a.name, answered: 0, right: 0, marked: 0, quizPts: 0 };
        row.answered++;
        if (a.correct !== null) {
          row.marked++;
          if (a.correct) row.right++;
        }
        row.quizPts += a.points ?? 0;
        m.set(k, row);
      }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [list]);

  const exportReport = (r: Report) => {
    const rows: (string | number)[][] = [['Student', ...r.questions.map((q, i) => `Q${i + 1}: ${q.prompt}`), 'Correct', 'Points']];
    const names = [...new Set(r.answers.map((a) => a.name))];
    for (const n of names) {
      const mine = r.answers.filter((a) => a.name === n);
      rows.push([
        n,
        ...r.questions.map((_, i) => {
          const a = mine.find((x) => x.q === i);
          return a ? `${a.answer}${a.correct === true ? ' ✓' : a.correct === false ? ' ✗' : ''}` : '';
        }),
        mine.filter((a) => a.correct).length,
        mine.reduce((s, a) => s + (a.points ?? 0), 0),
      ]);
    }
    if (r.hands) for (const [qi, h] of Object.entries(r.hands)) rows.push([`Show of hands (Q${Number(qi) + 1})`, ...h.map((n, i) => `${LETTERS[i]}: ${n}`)]);
    download(`Conek Lite - ${safe(r.title)} - ${new Date(r.at).toISOString().slice(0, 10)}.csv`, csv(rows));
  };

  if (open)
    return (
      <div className="stack">
        <Button size="sm" variant="ghost" icon="up" onClick={() => setOpen(null)}>
          All reports
        </Button>
        <h3 style={{ margin: 0 }}>{open.title}</h3>
        <p className="small muted" style={{ margin: 0 }}>
          {new Date(open.at).toLocaleString()} · {open.className ?? 'No class'} · {open.kind === 'quiz' ? 'Quiz' : 'Question'}
        </p>
        {open.questions.map((q, i) => {
          const as = open.answers.filter((a) => a.q === i);
          const marked = as.filter((a) => a.correct !== null);
          return (
            <div key={q.id} className="card card-pad">
              <b>
                {open.questions.length > 1 ? `${i + 1}. ` : ''}
                {q.prompt}
              </b>
              <p className="small muted" style={{ margin: '2px 0 8px' }}>
                {as.length} answer{as.length === 1 ? '' : 's'}
                {marked.length ? ` · ${Math.round((marked.filter((a) => a.correct).length / marked.length) * 100)}% correct` : ''}
                {open.hands?.[i] ? ` · show of hands ${open.hands[i].map((n, k) => `${LETTERS[k]} ${n}`).join(', ')}` : ''}
              </p>
              <table className="table">
                <tbody>
                  {as.map((a, k) => (
                    <tr key={k}>
                      <td>{a.name}</td>
                      <td>{a.answer}</td>
                      <td>{a.correct === true ? '✓' : a.correct === false ? '✗' : '–'}</td>
                      {open.kind === 'quiz' && <td className="num">{a.points ?? 0}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
        <div className="row">
          <Button icon="download" onClick={() => exportReport(open)}>
            Download (Excel / CSV)
          </Button>
          <Button
            variant="ghost"
            icon="trash"
            onClick={async () => {
              await store.deleteReport(open.id);
              setReports(await store.reports());
              setOpen(null);
            }}
          >
            Delete
          </Button>
        </div>
      </div>
    );
  return (
    <div className="stack">
      <p className="small muted">Every question and quiz is saved here, on this computer. Download a report to open it in Excel or Google Sheets.</p>
      <div className="row wrap">
        <select className="input" style={{ maxWidth: 220 }} aria-label="Class" value={classFilter} onChange={(e) => setClassFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
          <option value="all">All classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="segmented" role="radiogroup" aria-label="View">
          {(['list', 'students'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
              {v === 'list' ? 'Lessons' : 'Students'}
            </button>
          ))}
        </div>
      </div>
      {reports && !list.length && <p className="muted">Nothing yet. Ask a question or play a quiz during a lesson.</p>}
      {view === 'list' ? (
        <ul className="lite-list">
          {list.map((r) => {
            const marked = r.answers.filter((a) => a.correct !== null);
            return (
              <li key={r.id}>
                <button type="button" className="grow lite-link" onClick={() => setOpen(r)}>
                  <b>{r.title}</b>
                  <small>
                    {new Date(r.at).toLocaleString()} · {r.className ?? 'No class'} · {new Set(r.answers.map((a) => a.name)).size} students
                    {marked.length ? ` · ${Math.round((marked.filter((a) => a.correct).length / marked.length) * 100)}% correct` : ''}
                  </small>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>Student</th>
                <th className="num">Answers</th>
                <th className="num">Accuracy</th>
                <th className="num">Quiz points</th>
              </tr>
            </thead>
            <tbody>
              {summary.map((s) => (
                <tr key={s.name}>
                  <td>{s.name}</td>
                  <td className="num">{s.answered}</td>
                  <td className="num">{s.marked ? `${Math.round((s.right / s.marked) * 100)}%` : '–'}</td>
                  <td className="num">{s.quizPts}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {summary.length > 0 && (
            <div>
              <Button icon="download" onClick={() => download('Conek Lite - students.csv', csv([['Student', 'Answers', 'Accuracy %', 'Quiz points'], ...summary.map((s) => [s.name, s.answered, s.marked ? Math.round((s.right / s.marked) * 100) : '', s.quizPts])]))}>
                Download (Excel / CSV)
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ───────────── Backup ───────────── */

export function BackupPanel() {
  const toast = useToast();
  const [confirm, setConfirm] = useState<File | null>(null);
  return (
    <div className="stack">
      <p className="small muted">
        Conek Lite keeps everything in this browser on this computer. Download a backup now and then, to keep your work safe or to move it to another computer (open
        Conek Lite there and restore it).
      </p>
      <div>
        <Button variant="primary" icon="download" onClick={async () => download(`Conek Lite backup ${new Date().toISOString().slice(0, 10)}.json`, await exportAll())}>
          Download a backup
        </Button>
      </div>
      <label className="btn" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
        Restore from a backup…
        <input type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && setConfirm(e.target.files[0])} />
      </label>
      {confirm && (
        <ConfirmModal
          title="Restore this backup?"
          message="Everything Conek Lite has saved in this browser is replaced by the backup."
          confirmLabel="Restore"
          danger
          onConfirm={async () => {
            try {
              await importAll(confirm);
              location.reload();
            } catch (e) {
              toast((e as Error).message, 'error');
              setConfirm(null);
            }
          }}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

/* ───────────── About: what Lite does instead ───────────── */

export function AboutPanel() {
  return (
    <div className="stack lite-about">
      <p>
        <b>Conek Lite</b> runs entirely in your browser, so it can be shared as a free link (GitHub Pages). Full Conek needs a server; Lite does those jobs another way:
      </p>
      <table className="table">
        <thead>
          <tr>
            <th>In full Conek</th>
            <th>In Conek Lite</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Student accounts and passwords</td>
            <td>Class lists on your computer. Students join with a code and tap their name.</td>
          </tr>
          <tr>
            <td>Live lessons on students’ devices</td>
            <td>Devices connect directly to your browser (peer to peer). A free public service only introduces them. Works best on the same Wi-Fi.</td>
          </tr>
          <tr>
            <td>Quizzes and questions on phones</td>
            <td>The same direct connection. No devices? Count a show of hands on the results screen.</td>
          </tr>
          <tr>
            <td>Reports on the server</td>
            <td>Reports saved in this browser, by lesson and by student, with Excel/CSV downloads.</td>
          </tr>
          <tr>
            <td>PowerPoint and Word files</td>
            <td>Save them as PDF first (File → Save As → PDF), then import. PDFs and pictures import directly.</td>
          </tr>
          <tr>
            <td>Accounts on any device</td>
            <td>Download a backup and restore it on another computer.</td>
          </tr>
          <tr>
            <td>Student worksheets, phone remote, response cards</td>
            <td>Not in Lite. Use full Conek for these.</td>
          </tr>
        </tbody>
      </table>
      <p className="small muted">
        Privacy: nothing is uploaded. Names and answers travel only between your browser and your students’ browsers; the introduction service sees only random
        connection ids.
      </p>
    </div>
  );
}
