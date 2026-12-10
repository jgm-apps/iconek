import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api, type User } from '../api';
import { homeFor, useAuth } from '../auth';
import { Button, ErrorAlert, Spinner } from '../components/ui';
import { FullLogo } from '../components/Brand';

function AuthFrame({ children }: { children: ReactNode }) {
  const { settings } = useAuth();
  return (
    <div className="auth-wrap">
      <section className="auth-side">
        <div>
          <FullLogo width={280} />
          {settings?.schoolName && <p className="auth-school">{settings.schoolName}</p>}
          <h1 style={{ marginTop: 28 }}>One classroom for presenting, interacting and seeing what students think.</h1>
          <div className="feature-list">
            <div>
              <span>①</span>
              <p>
                <b>Present any lesson</b>Upload PowerPoint, Word or PDF files and present them full-screen, with video and speaker notes.
              </p>
            </div>
            <div>
              <span>②</span>
              <p>
                <b>Students follow live</b>Students join with a 6-digit PIN or QR code and see every page turn and annotation.
              </p>
            </div>
            <div>
              <span>③</span>
              <p>
                <b>You stay in control</b>No AI. Every instructional decision and judgement is yours.
              </p>
            </div>
          </div>
        </div>
        <p className="small" style={{ color: '#b48ae3' }}>
          Need help? Ask your school administrator, or open the user manual after signing in.
        </p>
      </section>
      <main className="auth-main">
        <div className="auth-card">{children}</div>
      </main>
    </div>
  );
}

function useAuthSubmit() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { setUser } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  async function run(fn: () => Promise<{ user: User }>) {
    setBusy(true);
    setError(null);
    try {
      const { user } = await fn();
      setUser(user);
      const next = params.get('next');
      const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : null;
      if (user.mustChangePassword) nav(`/change-password${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ''}`, { replace: true });
      else nav(safeNext ?? homeFor(user.role), { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { error, busy, run, params };
}

export function LoginPage() {
  const { user, loading, settings } = useAuth();
  const { error, busy, run, params } = useAuthSubmit();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  if (loading) return <Spinner />;
  if (user) return <Navigate to={params.get('next') ?? homeFor(user.role)} replace />;
  const next = params.get('next');
  const qs = next ? `?next=${encodeURIComponent(next)}` : '';
  return (
    <AuthFrame>
      <h2>Sign in</h2>
      <p className="muted" style={{ marginBottom: 22 }}>
        {next?.startsWith('/join') ? 'Sign in to join the live session.' : 'Welcome back. Sign in to your account.'}
      </p>
      <form
        className="stack"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          run(() => api.post('/api/auth/login', { login, password }));
        }}
      >
        <ErrorAlert error={error} />
        <div className="field">
          <label htmlFor="login">Email or username</label>
          <input id="login" className="input" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} autoFocus required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <span className="hint">Forgot your password? Your teacher or school administrator can reset it for you.</span>
        </div>
        <Button variant="primary" size="lg" block loading={busy} type="submit">
          Sign in
        </Button>
      </form>
      <div className="stack small" style={{ marginTop: 24, gap: 8 }}>
        {settings?.allowStudentSignup && (
          <p>
            Student with a class code? <Link to={`/signup/student${qs}`}>Create your student account</Link>
          </p>
        )}
        {settings?.allowTeacherSignup && (
          <p>
            New teacher? <Link to="/signup/teacher">Create a teacher account</Link>
          </p>
        )}
      </div>
    </AuthFrame>
  );
}

export function SignupPage({ role }: { role: 'teacher' | 'student' }) {
  const { user, loading, settings } = useAuth();
  const { error, busy, run, params } = useAuthSubmit();
  const [form, setForm] = useState({ name: '', login: '', password: '', confirm: '', classCode: '' });
  const [localError, setLocalError] = useState<string | null>(null);
  if (loading) return <Spinner />;
  if (user) return <Navigate to={homeFor(user.role)} replace />;
  const allowed = role === 'teacher' ? settings?.allowTeacherSignup : settings?.allowStudentSignup;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const next = params.get('next');
  return (
    <AuthFrame>
      <h2>{role === 'teacher' ? 'Create a teacher account' : 'Create your student account'}</h2>
      <p className="muted" style={{ marginBottom: 22 }}>
        {role === 'teacher'
          ? 'Set up your account, then follow the short getting-started checklist.'
          : 'Your teacher will give you a class code. It looks like K7MP3X.'}
      </p>
      {!allowed ? (
        <div className="alert alert-info">
          {role === 'teacher'
            ? 'Teacher sign-up is turned off at your school. Ask your school administrator to create your account.'
            : 'Student sign-up is turned off at your school. Ask your teacher for your login details.'}
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (form.password !== form.confirm) return setLocalError('The two passwords do not match.');
            setLocalError(null);
            const { confirm: _c, classCode, ...rest } = form;
            run(() =>
              role === 'teacher'
                ? api.post('/api/auth/register/teacher', rest)
                : api.post('/api/auth/register/student', { ...rest, classCode }),
            );
          }}
        >
          <ErrorAlert error={localError ?? error} />
          {role === 'student' && (
            <div className="field">
              <label htmlFor="code">Class code</label>
              <input
                id="code"
                className="input mono"
                style={{ textTransform: 'uppercase', letterSpacing: '0.15em' }}
                value={form.classCode}
                onChange={set('classCode')}
                maxLength={8}
                required
                autoFocus
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="name">Full name</label>
            <input id="name" className="input" value={form.name} onChange={set('name')} required autoFocus={role === 'teacher'} />
          </div>
          <div className="field">
            <label htmlFor="login">{role === 'teacher' ? 'Email' : 'Username or email'}</label>
            <input id="login" className="input" autoComplete="username" value={form.login} onChange={set('login')} required />
            <span className="hint">You will use this to sign in.</span>
          </div>
          <div className="grid grid-2">
            <div className="field">
              <label htmlFor="pw">Password</label>
              <input id="pw" className="input" type="password" autoComplete="new-password" value={form.password} onChange={set('password')} minLength={8} required />
            </div>
            <div className="field">
              <label htmlFor="pw2">Repeat password</label>
              <input id="pw2" className="input" type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} required />
            </div>
          </div>
          <span className="hint small muted">At least 8 characters.</span>
          <Button variant="primary" size="lg" block loading={busy} type="submit">
            Create account
          </Button>
        </form>
      )}
      <p className="small" style={{ marginTop: 22 }}>
        Already have an account? <Link to={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Sign in</Link>
      </p>
    </AuthFrame>
  );
}

export function ChangePasswordPage() {
  const { user, setUser } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user) return <Navigate to="/login" replace />;
  return (
    <AuthFrame>
      <h2>Choose a new password</h2>
      <p className="muted" style={{ marginBottom: 22 }}>
        You signed in with a temporary password. Choose your own password to continue.
      </p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (form.newPassword !== form.confirm) return setError('The two new passwords do not match.');
          setBusy(true);
          setError(null);
          try {
            await api.post('/api/auth/change-password', form);
            setUser({ ...user, mustChangePassword: false });
            const next = params.get('next');
            nav(next && next.startsWith('/') && !next.startsWith('//') ? next : homeFor(user.role), { replace: true });
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <ErrorAlert error={error} />
        <div className="field">
          <label htmlFor="cur">Temporary password</label>
          <input id="cur" className="input" type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} required autoFocus />
        </div>
        <div className="field">
          <label htmlFor="np">New password</label>
          <input id="np" className="input" type="password" autoComplete="new-password" minLength={8} value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} required />
          <span className="hint">At least 8 characters.</span>
        </div>
        <div className="field">
          <label htmlFor="np2">Repeat new password</label>
          <input id="np2" className="input" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} required />
        </div>
        <Button variant="primary" size="lg" block loading={busy} type="submit">
          Save password and continue
        </Button>
      </form>
    </AuthFrame>
  );
}
