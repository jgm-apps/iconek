import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type ClassSummary, type SessionListItem } from '../../api';
import { useAuth } from '../../auth';
import { Icon } from '../../components/Icon';
import { Button, EmptyState, ErrorAlert, Modal, PageHead, Spinner, useAsync, useToast } from '../../components/ui';
import { TourPrompt } from '../../tours/TourPanels';

const StudentQuizzes = lazy(() => import('../../games/QuizPages').then((m) => ({ default: m.StudentQuizzes })));

export function StudentHome() {
  const { user } = useAuth();
  const nav = useNavigate();
  const data = useAsync(
    () => Promise.all([api.get<{ classes: ClassSummary[] }>('/api/classes'), api.get<{ sessions: SessionListItem[] }>('/api/sessions')]),
    [],
  );
  const [joining, setJoining] = useState(false);

  // Refresh every 15 s so a newly started session appears without reloading.
  useEffect(() => {
    const t = setInterval(() => data.reload(), 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (data.loading && !data.data) return <Spinner />;
  if (data.error && !data.data) return <ErrorAlert error={data.error} />;
  const [{ classes }, { sessions }] = data.data!;
  return (
    <>
      <PageHead
        title={`Hi, ${user!.name.split(' ')[0]}`}
        subtitle="Your classes and live lessons."
        actions={
          <>
            <Button icon="plus" onClick={() => setJoining(true)}>
              Join a class
            </Button>
            <Button variant="primary" icon="qr" onClick={() => nav('/join')}>
              Join a session
            </Button>
          </>
        }
      />
      <TourPrompt />
      <Suspense fallback={null}>
        <StudentQuizzes />
      </Suspense>
      {sessions.length > 0 && (
        <section className="stack" style={{ marginBottom: 24, gap: 10 }}>
          {sessions.map((s) => (
            <div key={s.id} className="card card-pad row wrap" style={{ borderColor: '#fca5a5', background: '#fffafa' }}>
              <span className="badge badge-live">Live now</span>
              <div style={{ flex: 1, minWidth: 180 }}>
                <strong>{s.title}</strong>
                <div className="small muted">{s.className}</div>
              </div>
              <Button variant="primary" size="lg" icon="play" onClick={() => nav(`/session/${s.id}`)}>
                Join now
              </Button>
            </div>
          ))}
        </section>
      )}
      <h2 style={{ marginBottom: 12 }}>My classes</h2>
      {classes.length === 0 ? (
        <div className="card">
          <EmptyState icon="classes" title="You are not in any classes yet" action={<Button variant="primary" onClick={() => setJoining(true)}>Enter a class code</Button>}>
            Ask your teacher for the class code, or wait for them to add you.
          </EmptyState>
        </div>
      ) : (
        <div className="grid grid-3">
          {classes.map((c) => (
            <div key={c.id} className="card tile">
              <div className="row">
                <span className="tile-icon">
                  <Icon name="classes" />
                </span>
                <span className="spacer" />
                {c.activeSession && <span className="badge badge-live">Live</span>}
              </div>
              <div>
                <h3>{c.name}</h3>
                <p className="small muted">
                  {[c.subject, c.grade].filter(Boolean).join(' · ')}
                  {c.teacherName && ` · ${c.teacherName}`}
                </p>
              </div>
              {c.activeSession && (
                <Button variant="primary" size="sm" icon="play" onClick={() => nav(`/session/${c.activeSession!.id}`)}>
                  Join live lesson
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {joining && <JoinClassModal onClose={() => setJoining(false)} onJoined={() => data.reload()} />}
    </>
  );
}

function JoinClassModal({ onClose, onJoined }: { onClose(): void; onJoined(): void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { class: c } = await api.post<{ class: ClassSummary }>('/api/classes/join', { code });
      toast(`You joined ${c.name}`);
      onJoined();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Join a class"
      description="Enter the class code your teacher gave you."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={submit} disabled={code.trim().length < 4}>
            Join class
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <ErrorAlert error={error} />
        <input
          className="input pin-input"
          style={{ textTransform: 'uppercase' }}
          aria-label="Class code"
          maxLength={8}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
        />
      </form>
    </Modal>
  );
}

/** Join a live session by PIN. Also handles /join/:pin links from QR codes. */
export function JoinSessionPage() {
  const { pin: pinParam } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const [pin, setPin] = useState(pinParam ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tried = useRef(false);

  const join = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ sessionId?: number; gameId?: number }>('/api/sessions/join', { pin: value });
      nav(r.gameId ? `/game/${r.gameId}` : `/session/${r.sessionId}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (pinParam && /^\d{6}$/.test(pinParam) && user?.role === 'student' && !tried.current) {
      tried.current = true;
      join(pinParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinParam, user]);

  if (user && user.role !== 'student')
    return (
      <div className="card card-pad" style={{ maxWidth: 520 }}>
        <h2>Joining is for students</h2>
        <p className="muted" style={{ margin: '6px 0 14px' }}>
          You are signed in as a {user.role}. To see what students see, sign in with a student account in another browser or a private window.
        </p>
        <Link to="/" className="btn">
          Back to dashboard
        </Link>
      </div>
    );

  return (
    <div style={{ maxWidth: 460, margin: '4vh auto 0' }}>
      <div className="card card-pad" style={{ padding: 28 }}>
        <div className="tile-icon" style={{ marginBottom: 14 }}>
          <Icon name="qr" />
        </div>
        <h1 style={{ fontSize: 24 }}>Join a live session</h1>
        <p className="muted" style={{ margin: '6px 0 20px' }}>
          Enter the 6-digit PIN shown on your teacher's screen.
        </p>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            join(pin);
          }}
        >
          <ErrorAlert error={error} />
          <input
            className="input pin-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="Session PIN"
            placeholder="••••••"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            autoFocus
          />
          <Button variant="primary" size="lg" block loading={busy} type="submit" disabled={pin.length !== 6}>
            Join
          </Button>
        </form>
        <p className="small muted" style={{ marginTop: 16 }}>
          Tip: you can also scan the QR code on the board with your camera app.
        </p>
      </div>
    </div>
  );
}
