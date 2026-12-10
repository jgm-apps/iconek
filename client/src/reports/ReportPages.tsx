import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, parseDate, type ClassSummary } from '../api';
import { EmptyState, ErrorAlert, HelpTip, PageHead, Spinner, useAsync } from '../components/ui';
import { ColumnChart, ShareBar } from './Charts';
import { ExportMenu, userTimeZone } from './ExportMenu';
import { SessionResultsModal } from '../questions/SessionResults';
import { RichText } from '../questions/RichText';

/* ───────────── Shared pieces ───────────── */

type Preset = '7' | '30' | '90' | '365' | 'all' | 'custom';

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const daysAgo = (n: number) => {
  const d = new Date(Date.now() - (n - 1) * 86400e3);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

/** Date range kept in the address bar, so a report can be bookmarked or shared with a colleague who has access. */
function useRange() {
  const [params, setParams] = useSearchParams();
  const preset = (params.get('range') as Preset) || '30';
  const from = preset === 'custom' ? params.get('from') || daysAgo(30) : preset === 'all' ? null : daysAgo(Number(preset));
  const to = preset === 'custom' ? params.get('to') || today() : preset === 'all' ? null : today();
  const set = (p: Preset, f?: string, t?: string) => {
    const next = new URLSearchParams(params);
    next.set('range', p);
    if (p === 'custom') {
      next.set('from', f ?? from ?? daysAgo(30));
      next.set('to', t ?? to ?? today());
    } else {
      next.delete('from');
      next.delete('to');
    }
    setParams(next, { replace: true });
  };
  const query = { from, to, tz: userTimeZone() };
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v) as [string, string][]).toString();
  return { preset, from, to, set, query, qs, params, setParams };
}

function RangePicker({ r }: { r: ReturnType<typeof useRange> }) {
  return (
    <div className="range-picker">
      <label className="sr-only" htmlFor="range">
        Period
      </label>
      <select id="range" className="input" value={r.preset} onChange={(e) => r.set(e.target.value as Preset)}>
        <option value="7">Last 7 days</option>
        <option value="30">Last 30 days</option>
        <option value="90">Last 90 days</option>
        <option value="365">Last 12 months</option>
        <option value="all">All time</option>
        <option value="custom">Choose dates…</option>
      </select>
      {r.preset === 'custom' && (
        <>
          <input className="input" type="date" aria-label="From" value={r.from ?? ''} max={r.to ?? undefined} onChange={(e) => r.set('custom', e.target.value, r.to ?? undefined)} />
          <span className="muted">to</span>
          <input className="input" type="date" aria-label="To" value={r.to ?? ''} min={r.from ?? undefined} onChange={(e) => r.set('custom', r.from ?? undefined, e.target.value)} />
        </>
      )}
    </div>
  );
}

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
const shortDate = (s: string) => parseDate(s)?.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) ?? '';
const fullDate = (s: string | null) => (s ? parseDate(s)?.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) ?? '' : '');

function Tiles({ items }: { items: { label: string; value: string; hint?: string }[] }) {
  return (
    <div className="stat-row report-tiles">
      {items.map((t) => (
        <div key={t.label} className="card card-pad" title={t.hint}>
          <div className="small muted">{t.label}</div>
          <b>{t.value}</b>
          {t.hint && <div className="tiny muted">{t.hint}</div>}
        </div>
      ))}
    </div>
  );
}

interface Col<T> {
  key: string;
  label: string;
  num?: boolean;
  sort?: (r: T) => number | string | null;
  render: (r: T) => ReactNode;
}

/** A table that sorts by any column (click a heading). */
function SortTable<T>({ rows, cols, initial, empty, rowKey, onRow }: { rows: T[]; cols: Col<T>[]; initial?: string; empty: string; rowKey(r: T): string | number; onRow?(r: T): void }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(initial ? { key: initial, dir: 1 } : null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const c = cols.find((x) => x.key === sort.key);
    if (!c?.sort) return rows;
    return [...rows].sort((a, b) => {
      const x = c.sort!(a),
        y = c.sort!(b);
      // Blanks always last.
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number)) * sort.dir;
    });
  }, [rows, cols, sort]);
  if (!rows.length) return <p className="muted card card-pad">{empty}</p>;
  return (
    <div className="card table-wrap">
      <table className="table report-table">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} className={c.num ? 'num' : ''} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                {c.sort ? (
                  <button type="button" className="th-sort" onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: c.num ? -1 : 1 }))}>
                    {c.label}
                    {sort?.key === c.key && <span aria-hidden="true">{sort.dir === 1 ? ' ▲' : ' ▼'}</span>}
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={rowKey(r)} className={onRow ? 'clickable' : ''} onClick={onRow ? () => onRow(r) : undefined}>
              {cols.map((c) => (
                <td key={c.key} className={c.num ? 'num' : ''}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const DEF = {
  what: 'Attendance is lessons joined out of the class’s live lessons. Answer rate is questions answered out of those asked while the student was present. Accuracy is the average mark on marked answers, counting partly right answers in part; polls and unmarked answers are left out.',
  when: 'Use the figures to plan what to reteach and whom to check in with. They are counts and averages of what happened: they do not predict anything or judge students.',
  how: 'Choose a class and a period. Click a column heading to sort, a student for their record, and Export for Excel, PDF or CSV.',
};

/* ───────────── Teacher: class report ───────────── */

interface ClassData {
  class: { id: number; name: string; subject: string; grade: string; teacher: string };
  totals: Record<string, number | null>;
  students: {
    id: number;
    name: string;
    login: string;
    lessonsAttended: number;
    lessons: number;
    attendance: number | null;
    answered: number;
    askedWhilePresent: number;
    responseRate: number | null;
    accuracy: number | null;
    markedAnswers: number;
    activitiesHandedIn: number;
    activities: number;
    activitiesLate: number;
    quizzesPlayed: number;
    quizAccuracy: number | null;
    helpRequests: number;
  }[];
  lessons: { id: number; date: string; title: string; attended: number; classSize: number; attendance: number | null; questions: number; answers: number; responseRate: number | null; accuracy: number | null }[];
  questions: {
    runId: number;
    sessionId: number;
    date: string;
    lesson: string;
    prompt: string;
    typeLabel: string;
    graded: boolean;
    answered: number;
    present: number;
    accuracy: number | null;
    marked: number;
    commonWrong: string;
    medianSeconds: number | null;
  }[];
  activities: { id: number; date: string; title: string; due: string | null; started: number; handedIn: number; late: number; students: number; handInRate: number | null; status: string }[];
  quizzes: { id: number; date: string; title: string; mode: string; players: number; participation: number | null; accuracy: number | null; topScore: number | null }[];
}

type Tab = 'overview' | 'students' | 'lessons' | 'questions' | 'activities' | 'quizzes';
const TAB_TABLE: Record<Tab, string> = { overview: 'Students', students: 'Students', lessons: 'Lessons', questions: 'Questions', activities: 'Activities', quizzes: 'Quizzes' };

export function ClassReportPage() {
  const classes = useAsync(() => api.get<{ classes: ClassSummary[] }>('/api/classes'), []);
  const r = useRange();
  const nav = useNavigate();
  const list = classes.data?.classes ?? [];
  const classId = Number(r.params.get('class')) || list.find((c) => !c.archived)?.id || list[0]?.id || 0;
  const tab = (r.params.get('tab') as Tab) || 'overview';
  const [threshold, setThreshold] = useState(60);
  const [lesson, setLesson] = useState<number | null>(null);
  const data = useAsync(() => (classId ? api.get<ClassData>(`/api/reports/classes/${classId}?${r.qs}`) : Promise.resolve(null)), [classId, r.qs]);
  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(r.params);
    next.set(k, v);
    r.setParams(next, { replace: true });
  };

  if (classes.loading && !classes.data) return <Spinner />;
  if (!list.length)
    return (
      <>
        <PageHead title="Reports" />
        <div className="card">
          <EmptyState icon="report" title="No classes yet">
            Reports appear once you have a class and have taught a lesson, set an activity or played a quiz.
          </EmptyState>
        </div>
      </>
    );
  const d = data.data;
  const t = d?.totals ?? {};
  return (
    <>
      <PageHead
        title="Reports"
        subtitle="What happened in your lessons, activities and quizzes: attendance, answers and accuracy, by class, student and question."
        actions={<ExportMenu base={`/api/reports/classes/${classId}`} params={{ from: r.from, to: r.to }} csvTable={TAB_TABLE[tab]} csvLabel={TAB_TABLE[tab]} />}
      />
      <div className="report-filters">
        <label className="sr-only" htmlFor="rep-class">
          Class
        </label>
        <select id="rep-class" className="input" value={classId} onChange={(e) => setParam('class', e.target.value)}>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.archived ? ' (archived)' : ''}
            </option>
          ))}
        </select>
        <RangePicker r={r} />
        <HelpTip title="How these figures are worked out" {...DEF} manual="reports" />
      </div>
      <ErrorAlert error={data.error} />
      <div className="segmented report-tabs" role="tablist">
        {(['overview', 'students', 'lessons', 'questions', 'activities', 'quizzes'] as Tab[]).map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} className={tab === x ? 'on' : ''} onClick={() => setParam('tab', x)}>
            {x[0].toUpperCase() + x.slice(1)}
            {d && x !== 'overview' && <span className="count">{(d as unknown as Record<string, unknown[]>)[x].length}</span>}
          </button>
        ))}
      </div>
      {!d ? (
        <Spinner />
      ) : tab === 'overview' ? (
        <div className="stack">
          <Tiles
            items={[
              { label: 'Live lessons', value: String(t.lessons) },
              { label: 'Average attendance', value: pct(t.attendance) },
              { label: 'Questions asked', value: String(t.questions) },
              { label: 'Answer rate', value: pct(t.responseRate) },
              { label: 'Class accuracy', value: pct(t.accuracy) },
              { label: 'Activities handed in', value: pct(t.handInRate), hint: `${t.activities} set` },
              { label: 'Quiz accuracy', value: pct(t.quizAccuracy), hint: `${t.quizzes} game${t.quizzes === 1 ? '' : 's'}` },
              { label: 'Help requests', value: String(t.helpRequests) },
            ]}
          />
          <div className="report-charts">
            <div className="card card-pad">
              <ColumnChart
                title="Accuracy by lesson"
                points={d.lessons.map((l) => ({ label: shortDate(l.date), value: l.accuracy, detail: `${l.title} · ${l.questions} questions` }))}
                emptyText="No marked answers in this period."
              />
            </div>
            <div className="card card-pad">
              <ColumnChart title="Attendance by lesson" points={d.lessons.map((l) => ({ label: shortDate(l.date), value: l.attendance, detail: `${l.title} · ${l.attended} of ${l.classSize}` }))} emptyText="No live lessons in this period." />
            </div>
          </div>
          <LowQuestions d={d} threshold={threshold} setThreshold={setThreshold} onAll={() => setParam('tab', 'questions')} />
        </div>
      ) : tab === 'students' ? (
        <SortTable
          rows={d.students}
          rowKey={(s) => s.id}
          initial="name"
          empty="No students in this class."
          onRow={(s) => nav(`/teacher/reports/classes/${classId}/students/${s.id}?${r.params}`)}
          cols={[
            { key: 'name', label: 'Student', sort: (s) => s.name, render: (s) => <Link to={`/teacher/reports/classes/${classId}/students/${s.id}?${r.params}`} onClick={(e) => e.stopPropagation()}>{s.name}</Link> },
            { key: 'att', label: 'Attendance', num: true, sort: (s) => s.attendance, render: (s) => <span title={`${s.lessonsAttended} of ${s.lessons} lessons`}>{s.lessonsAttended}/{s.lessons}</span> },
            { key: 'rr', label: 'Answered', num: true, sort: (s) => s.responseRate, render: (s) => <span title={`${s.answered} of ${s.askedWhilePresent} questions asked while present`}><ShareBar value={s.responseRate} /></span> },
            { key: 'acc', label: 'Accuracy', num: true, sort: (s) => s.accuracy, render: (s) => <span title={`${s.markedAnswers} marked answers`}><ShareBar value={s.accuracy} /></span> },
            { key: 'act', label: 'Activities', num: true, sort: (s) => (s.activities ? s.activitiesHandedIn / s.activities : null), render: (s) => (s.activities ? <>{s.activitiesHandedIn}/{s.activities}{s.activitiesLate > 0 && <span className="badge badge-amber" style={{ marginLeft: 6 }}>{s.activitiesLate} late</span>}</> : '—') },
            { key: 'quiz', label: 'Quiz accuracy', num: true, sort: (s) => s.quizAccuracy, render: (s) => (s.quizzesPlayed ? <span title={`${s.quizzesPlayed} games`}>{pct(s.quizAccuracy)}</span> : '—') },
            { key: 'help', label: 'Help requests', num: true, sort: (s) => s.helpRequests, render: (s) => s.helpRequests || '—' },
          ]}
        />
      ) : tab === 'lessons' ? (
        <SortTable
          rows={d.lessons}
          rowKey={(l) => l.id}
          empty="No live lessons in this period."
          onRow={(l) => setLesson(l.id)}
          cols={[
            { key: 'date', label: 'Date', sort: (l) => l.date, render: (l) => fullDate(l.date) },
            { key: 'title', label: 'Lesson', sort: (l) => l.title, render: (l) => <button type="button" className="link-btn">{l.title}</button> },
            { key: 'att', label: 'Present', num: true, sort: (l) => l.attendance, render: (l) => `${l.attended}/${l.classSize}` },
            { key: 'q', label: 'Questions', num: true, sort: (l) => l.questions, render: (l) => l.questions },
            { key: 'rr', label: 'Answer rate', num: true, sort: (l) => l.responseRate, render: (l) => <ShareBar value={l.responseRate} /> },
            { key: 'acc', label: 'Accuracy', num: true, sort: (l) => l.accuracy, render: (l) => <ShareBar value={l.accuracy} /> },
          ]}
        />
      ) : tab === 'questions' ? (
        <QuestionTable d={d} threshold={threshold} setThreshold={setThreshold} />
      ) : tab === 'activities' ? (
        <SortTable
          rows={d.activities}
          rowKey={(a) => a.id}
          empty="No activities set in this period."
          onRow={(a) => nav(`/teacher/activities/${a.id}`)}
          cols={[
            { key: 'date', label: 'Set on', sort: (a) => a.date, render: (a) => shortDate(a.date) },
            { key: 'title', label: 'Activity', sort: (a) => a.title, render: (a) => <Link to={`/teacher/activities/${a.id}`} onClick={(e) => e.stopPropagation()}>{a.title}</Link> },
            { key: 'due', label: 'Due', sort: (a) => a.due, render: (a) => fullDate(a.due) || '—' },
            { key: 'started', label: 'Started', num: true, sort: (a) => a.started, render: (a) => `${a.started}/${a.students}` },
            { key: 'hi', label: 'Handed in', num: true, sort: (a) => a.handInRate, render: (a) => <ShareBar value={a.handInRate} /> },
            { key: 'late', label: 'Late', num: true, sort: (a) => a.late, render: (a) => a.late || '—' },
            { key: 'status', label: 'Status', sort: (a) => a.status, render: (a) => a.status },
          ]}
        />
      ) : (
        <SortTable
          rows={d.quizzes}
          rowKey={(q) => q.id}
          empty="No finished quiz games in this period."
          onRow={(q) => nav(`/teacher/games/${q.id}/results`)}
          cols={[
            { key: 'date', label: 'Date', sort: (q) => q.date, render: (q) => shortDate(q.date) },
            { key: 'title', label: 'Quiz', sort: (q) => q.title, render: (q) => <Link to={`/teacher/games/${q.id}/results`} onClick={(e) => e.stopPropagation()}>{q.title}</Link> },
            { key: 'mode', label: 'Type', sort: (q) => q.mode, render: (q) => q.mode },
            { key: 'players', label: 'Players', num: true, sort: (q) => q.players, render: (q) => q.players },
            { key: 'part', label: 'Took part', num: true, sort: (q) => q.participation, render: (q) => <ShareBar value={q.participation} /> },
            { key: 'acc', label: 'Accuracy', num: true, sort: (q) => q.accuracy, render: (q) => <ShareBar value={q.accuracy} /> },
          ]}
        />
      )}
      {lesson !== null && <SessionResultsModal sessionId={lesson} onClose={() => setLesson(null)} />}
    </>
  );
}

function ThresholdPicker({ threshold, setThreshold }: { threshold: number; setThreshold(n: number): void }) {
  return (
    <label className="small muted row" style={{ gap: 6 }}>
      Highlight questions below
      <select className="input" style={{ width: 84, height: 32 }} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>
        {[40, 50, 60, 70, 80].map((n) => (
          <option key={n} value={n}>
            {n}%
          </option>
        ))}
      </select>
      accuracy
    </label>
  );
}

function LowQuestions({ d, threshold, setThreshold, onAll }: { d: ClassData; threshold: number; setThreshold(n: number): void; onAll(): void }) {
  const low = d.questions.filter((q) => q.accuracy !== null && q.accuracy < threshold / 100).sort((a, b) => (a.accuracy ?? 0) - (b.accuracy ?? 0));
  return (
    <div className="card card-pad">
      <div className="row wrap" style={{ marginBottom: 10 }}>
        <h3 style={{ flex: 1, margin: 0 }}>Questions to revisit</h3>
        <ThresholdPicker threshold={threshold} setThreshold={setThreshold} />
      </div>
      {low.length === 0 ? (
        <p className="muted small">{d.questions.some((q) => q.accuracy !== null) ? `Every marked question was answered with at least ${threshold}% accuracy.` : 'No marked questions in this period.'}</p>
      ) : (
        <ul className="low-list">
          {low.slice(0, 6).map((q) => (
            <li key={q.runId}>
              <ShareBar value={q.accuracy} />
              <div>
                <strong>
                  <RichText text={q.prompt} />
                </strong>
                <div className="small muted">
                  {q.lesson} · {shortDate(q.date)}
                  {q.commonWrong && <> · most common wrong answer: <b>{q.commonWrong}</b></>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {d.questions.length > 0 && (
        <button type="button" className="link-btn small" onClick={onAll}>
          All {d.questions.length} questions →
        </button>
      )}
    </div>
  );
}

function QuestionTable({ d, threshold, setThreshold }: { d: ClassData; threshold: number; setThreshold(n: number): void }) {
  return (
    <div className="stack">
      <div className="row wrap">
        <p className="small muted" style={{ flex: 1, margin: 0 }}>
          Every question asked in a live lesson. Rows below the chosen accuracy are highlighted.
        </p>
        <ThresholdPicker threshold={threshold} setThreshold={setThreshold} />
      </div>
      <SortTable
        rows={d.questions}
        rowKey={(q) => q.runId}
        empty="No questions were asked in this period."
        cols={[
          { key: 'date', label: 'Date', sort: (q) => q.date, render: (q) => shortDate(q.date) },
          {
            key: 'prompt',
            label: 'Question',
            sort: (q) => q.prompt,
            render: (q) => (
              <span className={q.accuracy !== null && q.accuracy < threshold / 100 ? 'q-low' : ''}>
                <RichText text={q.prompt} />
                <span className="tiny muted" style={{ display: 'block' }}>
                  {q.typeLabel} · {q.lesson}
                </span>
              </span>
            ),
          },
          { key: 'ans', label: 'Answers', num: true, sort: (q) => q.answered, render: (q) => `${q.answered}/${q.present}` },
          { key: 'acc', label: 'Accuracy', num: true, sort: (q) => q.accuracy, render: (q) => (q.graded ? <ShareBar value={q.accuracy} /> : <span className="muted small">No right answer</span>) },
          { key: 'wrong', label: 'Most common wrong answer', sort: (q) => q.commonWrong || null, render: (q) => q.commonWrong || '—' },
          { key: 'time', label: 'Median time', num: true, sort: (q) => q.medianSeconds, render: (q) => (q.medianSeconds === null ? '—' : `${Math.round(q.medianSeconds)} s`) },
        ]}
      />
    </div>
  );
}

/* ───────────── One student (teacher view, and the student's own) ───────────── */

interface StudentData {
  student: { id: number; name: string; login: string };
  classes: { id: number; name: string }[];
  totals: Record<string, number | null>;
  lessons: { id: number; date: string; className: string; title: string; attended: boolean; questions: number; answered: number; accuracy: number | null }[];
  answers: { date: string; lesson: string; className: string; prompt: string; typeLabel: string; answer: string; result: string; score: number | null; feedback: string }[];
  activities: { id: number; date: string; className: string; title: string; due: string | null; status: string; handedIn: boolean; submittedAt: string | null; late: string; teacherMarks: number; feedback: string }[];
  quizzes: { id: number; date: string; className: string; title: string; mode: string; score: number; rank: number; players: number; correctText: string; accuracy: number | null }[];
}

function StudentView({ d, own, base, params }: { d: StudentData; own: boolean; base: string; params: Record<string, string | null> }) {
  const t = d.totals;
  const multi = d.classes.length > 1;
  const [section, setSection] = useState<'lessons' | 'answers' | 'activities' | 'quizzes'>('lessons');
  return (
    <div className="stack">
      <Tiles
        items={[
          { label: 'Lessons attended', value: `${t.attended} of ${t.lessons}` },
          { label: 'Questions answered', value: String(t.answered) },
          { label: own ? 'My accuracy' : 'Accuracy', value: pct(t.accuracy) },
          { label: 'Activities handed in', value: `${t.handedIn} of ${t.activities}`, hint: t.late ? `${t.late} late` : undefined },
          { label: 'Quiz games', value: String(t.quizzes), hint: t.quizzes ? `${pct(t.quizAccuracy)} correct` : undefined },
        ]}
      />
      <div className="card card-pad">
        <ColumnChart
          title={own ? 'My accuracy by lesson' : 'Accuracy by lesson'}
          points={d.lessons.filter((l) => l.attended).map((l) => ({ label: shortDate(l.date), value: l.accuracy, detail: `${l.title}${multi ? ` · ${l.className}` : ''} · answered ${l.answered} of ${l.questions}` }))}
          emptyText="No marked answers in this period."
        />
      </div>
      <div className="row wrap">
        <div className="segmented" role="tablist">
          {(['lessons', 'answers', 'activities', 'quizzes'] as const).map((x) => (
            <button key={x} role="tab" aria-selected={section === x} className={section === x ? 'on' : ''} onClick={() => setSection(x)}>
              {x[0].toUpperCase() + x.slice(1)} <span className="count">{d[x].length}</span>
            </button>
          ))}
        </div>
        <span className="spacer" />
        <ExportMenu base={base} params={params} csvTable={section[0].toUpperCase() + section.slice(1)} csvLabel={section} />
      </div>
      {section === 'lessons' ? (
        <SortTable
          rows={d.lessons}
          rowKey={(l) => l.id}
          empty="No live lessons in this period."
          cols={[
            { key: 'date', label: 'Date', sort: (l) => l.date, render: (l) => <span title={fullDate(l.date)}>{shortDate(l.date)}</span> },
            ...(multi ? [{ key: 'class', label: 'Class', sort: (l: StudentData['lessons'][0]) => l.className, render: (l: StudentData['lessons'][0]) => l.className }] : []),
            { key: 'title', label: 'Lesson', sort: (l) => l.title, render: (l) => l.title },
            { key: 'here', label: 'Present', render: (l) => (l.attended ? 'Yes' : <span className="muted">No</span>) },
            { key: 'ans', label: 'Answered', num: true, sort: (l) => l.answered, render: (l) => `${l.answered}/${l.questions}` },
            { key: 'acc', label: 'Accuracy', num: true, sort: (l) => l.accuracy, render: (l) => <ShareBar value={l.accuracy} /> },
          ]}
        />
      ) : section === 'answers' ? (
        <SortTable
          rows={d.answers}
          rowKey={(a) => `${a.date}-${a.prompt}`}
          empty="No questions in this period."
          cols={[
            { key: 'date', label: 'Date', sort: (a) => a.date, render: (a) => shortDate(a.date) },
            { key: 'q', label: 'Question', sort: (a) => a.prompt, render: (a) => <><RichText text={a.prompt} /><span className="tiny muted" style={{ display: 'block' }}>{a.lesson}</span></> },
            { key: 'a', label: own ? 'My answer' : 'Answer', render: (a) => a.answer || <span className="muted">—</span> },
            { key: 'r', label: 'Result', sort: (a) => a.score, render: (a) => <span className={`result-tag ${a.result.startsWith('Correct') ? 'right' : a.result.startsWith('Not correct') ? 'wrong' : a.result.startsWith('Partly') ? 'partial' : ''}`}>{a.result}</span> },
            { key: 'f', label: 'Teacher feedback', render: (a) => a.feedback || '' },
          ]}
        />
      ) : section === 'activities' ? (
        <SortTable
          rows={d.activities}
          rowKey={(a) => a.id}
          empty="No activities set in this period."
          cols={[
            { key: 'date', label: 'Set on', sort: (a) => a.date, render: (a) => shortDate(a.date) },
            { key: 'title', label: 'Activity', sort: (a) => a.title, render: (a) => (own ? <Link to={`/student/activities/${a.id}`}>{a.title}</Link> : a.title) },
            { key: 'status', label: 'Status', sort: (a) => a.status, render: (a) => <>{a.status}{a.late && <span className="badge badge-amber" style={{ marginLeft: 6 }}>Late</span>}</> },
            { key: 'sub', label: 'Handed in', sort: (a) => a.submittedAt, render: (a) => fullDate(a.submittedAt) || '—' },
            { key: 'fb', label: 'Feedback', render: (a) => <>{a.feedback}{a.teacherMarks > 0 && <span className="tiny muted" style={{ display: 'block' }}>{a.teacherMarks} mark{a.teacherMarks === 1 ? '' : 's'} on the pages</span>}</> },
          ]}
        />
      ) : (
        <SortTable
          rows={d.quizzes}
          rowKey={(q) => q.id}
          empty="No quiz games in this period."
          cols={[
            { key: 'date', label: 'Date', sort: (q) => q.date, render: (q) => shortDate(q.date) },
            { key: 'title', label: 'Quiz', sort: (q) => q.title, render: (q) => q.title },
            { key: 'mode', label: 'Type', render: (q) => q.mode },
            { key: 'score', label: 'Score', num: true, sort: (q) => q.score, render: (q) => q.score },
            { key: 'rank', label: 'Place', num: true, sort: (q) => q.rank, render: (q) => `${q.rank} of ${q.players}` },
            { key: 'acc', label: 'Correct', num: true, sort: (q) => q.accuracy, render: (q) => q.correctText },
          ]}
        />
      )}
    </div>
  );
}

export function StudentReportPage() {
  const p = useParams();
  const cid = Number(p.cid);
  const sid = Number(p.sid);
  const r = useRange();
  const data = useAsync(() => api.get<StudentData>(`/api/reports/classes/${cid}/students/${sid}?${r.qs}`), [cid, sid, r.qs]);
  const back = new URLSearchParams(r.params);
  back.set('class', String(cid));
  back.set('tab', 'students');
  if (data.loading && !data.data) return <Spinner />;
  if (!data.data) return <ErrorAlert error={data.error} />;
  const d = data.data;
  return (
    <>
      <PageHead crumb={{ to: `/teacher/reports?${back}`, label: `Reports: ${d.classes[0]?.name ?? ''}` }} title={d.student.name} subtitle={`${d.student.login} · ${d.classes.map((c) => c.name).join(', ')}`} />
      <div className="report-filters">
        <RangePicker r={r} />
        <HelpTip title="How these figures are worked out" {...DEF} manual="reports" />
      </div>
      <StudentView d={d} own={false} base={`/api/reports/classes/${cid}/students/${sid}`} params={{ from: r.from, to: r.to }} />
    </>
  );
}

/** Student: their own progress across their classes. */
export function MyProgressPage() {
  const r = useRange();
  const data = useAsync(() => api.get<StudentData>(`/api/reports/me?${r.qs}`), [r.qs]);
  return (
    <>
      <PageHead title="My Progress" subtitle="Your lessons, answers, activities and quizzes. Only you and your teachers can see this." />
      <div className="report-filters">
        <RangePicker r={r} />
      </div>
      <ErrorAlert error={data.error} />
      {data.loading && !data.data ? <Spinner /> : data.data && <StudentView d={data.data} own base="/api/reports/me" params={{ from: r.from, to: r.to }} />}
    </>
  );
}

/* ───────────── Administrators: school usage ───────────── */

interface SchoolData {
  totals: Record<string, number>;
  teachers: { id: number; name: string; login: string; active: string; classes: number; students: number; lessons: number; questions: number; answers: number; activities: number; quizzes: number; files: number; lastLogin: string | null }[];
  weeks: { label: string; value: number }[];
}

export function SchoolReportPage() {
  const r = useRange();
  const data = useAsync(() => api.get<SchoolData>(`/api/reports/school?${r.qs}`), [r.qs]);
  useEffect(() => {
    if (!r.params.get('range')) r.set('90');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const d = data.data;
  return (
    <>
      <PageHead title="Usage report" subtitle="How the platform is being used across the school. Counts only: no student answers are shown here." actions={<ExportMenu base="/api/reports/school" params={{ from: r.from, to: r.to }} csvTable="Teachers" csvLabel="teachers" />} />
      <div className="report-filters">
        <RangePicker r={r} />
      </div>
      <ErrorAlert error={data.error} />
      {!d ? (
        <Spinner />
      ) : (
        <div className="stack">
          <Tiles
            items={[
              { label: 'Active teachers', value: String(d.totals.teachers) },
              { label: 'Students', value: String(d.totals.students), hint: `${d.totals.studentsActive} took part in this period` },
              { label: 'Classes', value: String(d.totals.classes) },
              { label: 'Live lessons', value: String(d.totals.lessons) },
              { label: 'Questions asked', value: String(d.totals.questions) },
              { label: 'Answers', value: String(d.totals.answers) },
              { label: 'Activities set', value: String(d.totals.activities) },
              { label: 'Quiz games', value: String(d.totals.quizzes) },
            ]}
          />
          <div className="card card-pad">
            <ColumnChart title="Live lessons per week" unit="count" points={d.weeks.map((w) => ({ label: w.label, value: w.value, detail: `Week starting ${w.label}` }))} />
          </div>
          <SortTable
            rows={d.teachers}
            rowKey={(t) => t.id}
            initial="name"
            empty="No teachers yet."
            cols={[
              { key: 'name', label: 'Teacher', sort: (t) => t.name, render: (t) => <>{t.name}{t.active !== 'Active' && <span className="badge" style={{ marginLeft: 6 }}>Deactivated</span>}<span className="tiny muted" style={{ display: 'block' }}>{t.login}</span></> },
              { key: 'classes', label: 'Classes', num: true, sort: (t) => t.classes, render: (t) => t.classes },
              { key: 'students', label: 'Students', num: true, sort: (t) => t.students, render: (t) => t.students },
              { key: 'lessons', label: 'Lessons', num: true, sort: (t) => t.lessons, render: (t) => t.lessons },
              { key: 'questions', label: 'Questions', num: true, sort: (t) => t.questions, render: (t) => t.questions },
              { key: 'activities', label: 'Activities', num: true, sort: (t) => t.activities, render: (t) => t.activities },
              { key: 'quizzes', label: 'Quizzes', num: true, sort: (t) => t.quizzes, render: (t) => t.quizzes },
              { key: 'login', label: 'Last sign-in', sort: (t) => t.lastLogin, render: (t) => (t.lastLogin ? fullDate(t.lastLogin) : <span className="muted">Never</span>) },
            ]}
          />
        </div>
      )}
    </>
  );
}

