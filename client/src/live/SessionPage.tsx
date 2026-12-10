import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { homeFor, useAuth } from '../auth';
import { Button } from '../components/ui';
import { Presenter } from './Presenter';
import { Stage } from './Stage';
import { MediaLayer } from './MediaLayer';
import { StudentQuestion } from './StudentQuestion';
import { useLiveSession } from './useLiveSession';
import { Spinner } from '../components/ui';

const LiveWorkspace = lazy(() => import('../work/LiveWork').then((m) => ({ default: m.LiveWorkspace })));

export function SessionPage() {
  const { id } = useParams();
  const live = useLiveSession(Number(id));
  const { user } = useAuth();
  const nav = useNavigate();

  if (live.ended)
    return (
      <div className="live">
        <div />
        <div className="ended-screen">
          <div>
            <h2>This session has ended</h2>
            <p style={{ color: '#cda7f8', marginBottom: 20 }}>
              {user?.role === 'student' ? 'Thanks for taking part. Your teacher has closed the session.' : 'The session is closed.'}
            </p>
            <Button variant="primary" onClick={() => nav(homeFor(user!.role))}>
              Back to my dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  if (live.error)
    return (
      <div className="live">
        <div />
        <div className="ended-screen">
          <div>
            <h2>Cannot open this session</h2>
            <p style={{ color: '#cda7f8', marginBottom: 20 }}>{live.error}</p>
            <Button variant="primary" onClick={() => nav(homeFor(user!.role))}>
              Back to my dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  if (!live.state)
    return (
      <div className="live">
        <div />
        <div className="ended-screen">
          <div className="row" style={{ color: '#cda7f8' }}>
            <span className="spinner" /> {live.connected ? 'Joining session…' : 'Connecting…'}
          </div>
        </div>
      </div>
    );
  return live.role === 'teacher' ? <Presenter live={live} /> : <Viewer live={live} />;
}

function Viewer({ live }: { live: ReturnType<typeof useLiveSession> }) {
  const s = live.state!;
  const follow = s.viewMode === 'follow';
  const [localPage, setLocalPage] = useState(s.currentPage);
  const [localZoom, setLocalZoom] = useState(1);
  const run = live.studentRun;
  // A required question must be answered before moving past its page in free browsing.
  const gatePage = run && run.required && run.status === 'open' && !run.myAnswer && run.page ? run.page : null;
  const maxPage = gatePage ?? s.pageCount;
  const page = follow ? s.currentPage : Math.min(localPage, maxPage);
  const zoom = follow ? s.zoom : localZoom;

  // When switching back to "follow", or when the teacher changes page in follow mode, keep local state in step.
  useEffect(() => {
    if (follow) setLocalPage(s.currentPage);
  }, [follow, s.currentPage]);
  useEffect(() => {
    if (!follow) setLocalZoom(1);
  }, [follow]);

  useEffect(() => {
    if (follow) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, button, [role="dialog"]')) return;
      if (e.key === 'ArrowRight') setLocalPage((p) => Math.min(maxPage, p + 1));
      if (e.key === 'ArrowLeft') setLocalPage((p) => Math.max(1, p - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [follow, s.pageCount, maxPage]);

  return (
    <div className="live">
      <header className="live-top">
        <Link to="/student" className="btn btn-sm" title="Leave the session">
          Leave
        </Link>
        <h1 title={s.title}>{s.title}</h1>
        <span className="small" style={{ color: '#cda7f8' }}>
          {s.teacherName}
        </span>
        <span className="spacer" />
        {!s.workspace && (
          <Button
            size="sm"
            icon="hand"
            className={live.myHelp ? 'help-raised' : ''}
            aria-pressed={!!live.myHelp}
            onClick={async () => {
              if (live.myHelp) {
                const id = live.myHelp;
                live.setMyHelp(null);
                await live.emit('help:resolve', { id });
              } else {
                const r = await live.emit('help:raise', { sessionId: s.id });
                if (r.ok) live.setMyHelp(r.id as number);
              }
            }}
            title={live.myHelp ? 'Your hand is up. Tap to lower it.' : 'Let your teacher know you have a question'}
          >
            {live.myHelp ? 'Hand raised' : 'Raise hand'}
          </Button>
        )}
        {s.workspace ? (
          <span className="badge badge-green">Work time</span>
        ) : (
          <span className={`badge ${follow ? 'badge-brand' : 'badge-amber'}`}>{follow ? 'Following your teacher' : 'Free browsing'}</span>
        )}
        <span className={`conn ${live.connected ? 'ok' : ''}`}>
          <span className="dot" /> {live.connected ? 'Connected' : 'Reconnecting…'}
        </span>
      </header>
      {s.workspace ? (
        <div className="live-work-wrap">
          {run && (
            <StudentQuestion
              run={run}
              emit={live.emit}
              serverOffset={live.serverOffset}
              sessionId={s.id}
              onAnswered={(a) => live.setStudentRun((r) => (r && r.runId === run.runId ? { ...r, myAnswer: a } : r))}
            />
          )}
          <Suspense fallback={<Spinner />}>
            <LiveWorkspace key={s.workspace.assignmentId} assignmentId={s.workspace.assignmentId} />
          </Suspense>
        </div>
      ) : (
      <>
      <div className="live-body" style={{ gridTemplateColumns: '1fr', position: 'relative' }}>
        {run && (
          <StudentQuestion
            run={run}
            emit={live.emit}
            serverOffset={live.serverOffset}
            sessionId={s.id}
            onAnswered={(a) => live.setStudentRun((r) => (r && r.runId === run.runId ? { ...r, myAnswer: a } : r))}
          />
        )}
        <Stage
          document={s.document}
          page={page}
          zoom={zoom}
          strokes={s.strokes[page] ?? []}
          laser={live.laser && live.laser.page === page ? live.laser : null}
          crop={!!s.document && s.document.kind === 'pdf' && !s.document.sourceFormat.startsWith('ppt') && s.displayMode === 'presentation'}
          onInternalLink={(p) => !follow && setLocalPage(Math.max(1, Math.min(s.pageCount, p)))}
          pageOverlay={
            s.media.some((m) => m.page === page) && (
              <MediaLayer part="placed" media={s.media.filter((m) => m.page === page)} states={live.mediaStates} role="student" serverOffset={live.serverOffset} />
            )
          }
          overlay={
            s.media.some((m) => m.page === page) && (
              <MediaLayer part="floating" media={s.media.filter((m) => m.page === page)} states={live.mediaStates} role="student" serverOffset={live.serverOffset} />
            )
          }
        />
      </div>
      <footer className="live-bottom" style={{ justifyContent: 'center' }}>
        {follow ? (
          <span className="page-indicator" aria-live="polite">
            Page {page} of {s.pageCount}
          </span>
        ) : (
          <>
            <Button icon="chevronLeft" onClick={() => setLocalPage((p) => Math.max(1, p - 1))} disabled={page <= 1} aria-label="Previous page" />
            <span className="page-indicator" aria-live="polite">
              {page} / {s.pageCount}
            </span>
            <Button
              icon="chevronRight"
              onClick={() => setLocalPage((p) => Math.min(maxPage, p + 1))}
              disabled={page >= maxPage}
              aria-label="Next page"
              title={gatePage && page >= gatePage ? 'Answer the question to continue' : undefined}
            />
            {page !== s.currentPage && (
              <Button size="sm" onClick={() => setLocalPage(s.currentPage)}>
                Go to teacher's page ({s.currentPage})
              </Button>
            )}
            <div className="toolgroup">
              <Button size="sm" icon="zoomOut" onClick={() => setLocalZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Zoom out" />
              <Button size="sm" onClick={() => setLocalZoom(1)}>
                {Math.round(localZoom * 100)}%
              </Button>
              <Button size="sm" icon="zoomIn" onClick={() => setLocalZoom((z) => Math.min(3, z + 0.25))} aria-label="Zoom in" />
            </div>
          </>
        )}
      </footer>
      </>
      )}
    </div>
  );
}
