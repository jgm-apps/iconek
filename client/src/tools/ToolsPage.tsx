/** Classroom Tools page: choose a class, then open any tool full screen on the board. */
import { useEffect, useState } from 'react';
import { api, type ClassSummary } from '../api';
import { Icon } from '../components/Icon';
import { PageHead, Spinner, useAsync } from '../components/ui';
import { ToolScreen, TOOLS, type ToolId, type ToolStudent } from './ClassTools';

export function ToolsPage() {
  const classes = useAsync(() => api.get<{ classes: ClassSummary[] }>('/api/classes'), []);
  const [classId, setClassId] = useState<number | null>(() => Number(localStorage.getItem('conek-tools-class')) || null);
  const [students, setStudents] = useState<ToolStudent[]>([]);
  const [open, setOpen] = useState<ToolId | null>(null);
  const list = (classes.data?.classes ?? []).filter((c) => !c.archived);
  const current = list.find((c) => c.id === classId) ?? null;
  useEffect(() => {
    if (!classes.data) return;
    if (!current && list[0]) setClassId(list[0].id);
  }, [classes.data, current, list]);
  useEffect(() => {
    if (!current) return;
    localStorage.setItem('conek-tools-class', String(current.id));
    api
      .get<{ students: { id: number; name: string; active: number }[] }>(`/api/classes/${current.id}`)
      .then((r) => setStudents(r.students.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }))))
      .catch(() => setStudents([]));
  }, [current]);
  if (classes.loading && !classes.data) return <Spinner />;
  return (
    <>
      <PageHead title="Classroom tools" subtitle="Timer, noise meter, brain breaks, a random picker and class points. Each opens full screen for the board." />
      <div className="field" style={{ maxWidth: 360 }}>
        <label htmlFor="tclass">Class</label>
        <select id="tclass" className="input" value={current?.id ?? ''} onChange={(e) => setClassId(Number(e.target.value))}>
          {!list.length && <option value="">No classes yet</option>}
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <span className="hint">The random picker and points use this class. In a live lesson, open the tools from the presenter's Tools button.</span>
      </div>
      <ul className="tools-grid">
        {TOOLS.map((t) => {
          const disabled = t.needsClass && !current;
          return (
            <li key={t.id}>
              <button type="button" className="tool-card" disabled={disabled} onClick={() => setOpen(t.id)}>
                <span className="tool-icon" aria-hidden="true">
                  <Icon name={t.icon} size={28} />
                </span>
                <b>{t.label}</b>
                <span>{disabled ? 'Create a class first.' : t.desc}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {open && <ToolScreen tool={open} classId={current?.id ?? null} className={current?.name} students={students} onClose={() => setOpen(null)} onSwitch={setOpen} />}
    </>
  );
}
