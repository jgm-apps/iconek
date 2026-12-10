import { useEffect, useMemo, useState } from 'react';
import { ARTICLES, type Audience } from '../help/articles';
import { Icon } from '../components/Icon';
import { TutorialList } from '../tours/TourPanels';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { PageHead } from '../components/ui';

const MANUAL_NAMES = { teacher: 'Teacher manual', student: 'Student manual', admin: 'Administrator manual', all: 'Complete manual' } as const;

const TABS: { id: Audience; label: string }[] = [
  { id: 'teacher', label: 'Teacher manual' },
  { id: 'student', label: 'Student manual' },
  { id: 'admin', label: 'Administrator manual' },
];

export function HelpPage() {
  const { user } = useAuth();
  const loc = useLocation();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<Audience>(user?.role ?? 'teacher');
  const visibleTabs = TABS.filter((t) => user?.role === 'admin' || t.id !== 'admin');

  useEffect(() => {
    const id = loc.hash.slice(1);
    const art = ARTICLES.find((a) => a.id === id);
    if (art) {
      setTab(art.audience);
      setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 50);
    }
  }, [loc.hash]);

  const results = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const pool = ARTICLES.filter((a) => visibleTabs.some((t) => t.id === a.audience));
    if (!terms.length) return pool.filter((a) => a.audience === tab);
    return pool.filter((a) => terms.every((t) => `${a.title} ${a.keywords}`.toLowerCase().includes(t)));
  }, [q, tab, visibleTabs]);

  return (
    <>
      <PageHead
        title="Help & User Manual"
        subtitle="Step-by-step guides for everything in this release."
        actions={
          <button className="btn no-print" onClick={() => window.print()}>
            Print this page
          </button>
        }
      />
      {user && !q && (
        <section className="help-top no-print" aria-label="Tutorials and downloads">
          <div className="card card-pad">
            <h2 className="help-top-h">Interactive tutorials</h2>
            <p className="small muted">Short guided tours that point at each part of the app. Nothing is created or changed.</p>
            <TutorialList />
          </div>
          <div className="card card-pad">
            <h2 className="help-top-h">Download the manual (PDF)</h2>
            <p className="small muted">With contents, bookmarks and page numbers. Good for printing or sharing with colleagues.</p>
            <div className="manual-downloads">
              {(user.role === 'student' ? (['student'] as const) : user.role === 'teacher' ? (['teacher', 'student'] as const) : (['all', 'admin', 'teacher', 'student'] as const)).map((a) => (
                <a key={a} className="btn" href={`/api/manual/${a}.pdf`} target="_blank" rel="noreferrer">
                  <Icon name="file" size={16} /> {MANUAL_NAMES[a]}
                </a>
              ))}
            </div>
          </div>
        </section>
      )}
      <div className="row wrap no-print" style={{ marginBottom: 18 }}>
        <input className="input" style={{ maxWidth: 360 }} placeholder="Search the manual, e.g. “reset password”" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the manual" />
        {!q && (
          <div className="segmented">
            {visibleTabs.map((t) => (
              <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid split-help">
        <nav className="card card-pad no-print" style={{ position: 'sticky', top: 16 }} aria-label="Manual contents">
          <p className="label" style={{ marginBottom: 8 }}>
            {q ? `${results.length} result${results.length === 1 ? '' : 's'}` : 'Contents'}
          </p>
          <div className="stack small" style={{ gap: 8 }}>
            {results.map((a) => (
              <a key={a.id} href={`#${a.id}`}>
                {a.title}
              </a>
            ))}
          </div>
        </nav>
        <div className="card card-pad manual">
          {results.length === 0 && <p className="muted">Nothing matches “{q}”. Try another word, or ask your school administrator.</p>}
          {results.map((a) => (
            <article key={a.id} id={a.id}>
              <h2>{a.title}</h2>
              {a.body}
            </article>
          ))}
        </div>
      </div>
    </>
  );
}
