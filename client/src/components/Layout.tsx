import { useEffect, useState, type ReactNode } from 'react';
import { TourProvider } from '../tours/TourProvider';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { homeFor, useAuth } from '../auth';
import type { Role } from '../api';
import { Icon, type IconName } from './Icon';
import { Spinner } from './ui';
import { Brand } from './Brand';

const NAV: Record<Role, { to: string; label: string; icon: IconName; end?: boolean }[]> = {
  teacher: [
    { to: '/teacher', label: 'Dashboard', icon: 'home', end: true },
    { to: '/teacher/classes', label: 'My Classes', icon: 'classes' },
    { to: '/teacher/library', label: 'Presentations', icon: 'library' },
    { to: '/teacher/questions', label: 'Question Bank', icon: 'question' },
    { to: '/teacher/activities', label: 'Student Activities', icon: 'clipboard' },
    { to: '/teacher/quizzes', label: 'Quizzes', icon: 'trophy' },
    { to: '/teacher/reports', label: 'Reports', icon: 'report' },
    { to: '/teacher/tools', label: 'Classroom Tools', icon: 'tools' },
    { to: '/teacher/live', label: 'Live Classroom', icon: 'live' },
    { to: '/teacher/cards', label: 'Response Cards', icon: 'qr' },
  ],
  student: [
    { to: '/student', label: 'My Classes', icon: 'classes', end: true },
    { to: '/student/activities', label: 'My Activities', icon: 'clipboard' },
    { to: '/student/feedback', label: 'My Feedback', icon: 'inbox' },
    { to: '/student/progress', label: 'My Progress', icon: 'report' },
    { to: '/join', label: 'Join a Session', icon: 'qr' },
  ],
  admin: [
    { to: '/admin', label: 'Overview', icon: 'home', end: true },
    { to: '/admin/users', label: 'Users', icon: 'users' },
    { to: '/admin/classes', label: 'Classes', icon: 'classes' },
    { to: '/admin/reports', label: 'Usage Report', icon: 'report' },
    { to: '/admin/activity', label: 'Activity Log', icon: 'activity' },
    { to: '/admin/settings', label: 'School Settings', icon: 'shield' },
  ],
};

export function Layout() {
  const { user, logout, settings } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => setOpen(false), [loc.pathname]);
  if (!user) return null;
  return (
    <TourProvider>
    <div className="shell">
      <a className="skip-link" href="#main" onClick={(e) => {
        e.preventDefault();
        document.getElementById('main')?.focus();
      }}>
        Skip to main content
      </a>
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Main navigation">
        <Brand school={settings?.schoolName} />
        <nav className="nav">
          {NAV[user.role].map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              <Icon name={n.icon} /> {n.label}
            </NavLink>
          ))}
          <div className="nav-section">Support</div>
          <NavLink to="/help">
            <Icon name="help" /> Help &amp; User Manual
          </NavLink>
          <NavLink to="/account">
            <Icon name="settings" /> Account Settings
          </NavLink>
        </nav>
        <div className="sidebar-foot">
          <div className="who">
            <strong title={user.name}>{user.name}</strong>
            <span>{user.role}</span>
          </div>
          <AppButtons />
          <button
            className="btn btn-ghost btn-sm icon-btn"
            style={{ color: '#dfc7fb' }}
            title="Sign out"
            aria-label="Sign out"
            onClick={async () => {
              await logout();
              nav('/login');
            }}
          >
            <Icon name="logout" />
          </button>
        </div>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <div className="main">
        <div className="topbar">
          <button className="btn btn-ghost btn-sm icon-btn" style={{ color: '#fff' }} onClick={() => setOpen(true)} aria-label="Open menu">
            <Icon name="menu" />
          </button>
          <img src="/conek-lockup-dark.png" height={26} style={{ width: 'auto' }} alt="conek" />
        </div>
        <main className="page" id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
    </TourProvider>
  );
}

/** Route guard: requires sign-in (and optionally a role), and forces a password change when required. */
export function RequireAuth({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (user.mustChangePassword && loc.pathname !== '/change-password')
    return <Navigate to={`/change-password?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <>{children}</>;
}

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };

/**
 * Full screen (for classroom boards and projectors) and, where the browser offers it, Install:
 * the installed app opens in its own full-screen window without browser bars.
 */
function AppButtons() {
  const [full, setFull] = useState(!!document.fullscreenElement);
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  useEffect(() => {
    const onFs = () => setFull(!!document.fullscreenElement);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallPrompt);
    };
    const onInstalled = () => setInstall(null);
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  return (
    <>
      {install && (
        <button
          className="btn btn-ghost btn-sm icon-btn"
          style={{ color: '#fed54a' }}
          title="Install Conek as an app"
          aria-label="Install Conek as an app"
          onClick={async () => {
            await install.prompt();
            setInstall(null);
          }}
        >
          <Icon name="download" />
        </button>
      )}
      {document.fullscreenEnabled && (
        <button
          className="btn btn-ghost btn-sm icon-btn"
          style={{ color: '#dfc7fb' }}
          title={full ? 'Exit full screen' : 'Full screen'}
          aria-label={full ? 'Exit full screen' : 'Full screen'}
          aria-pressed={full}
          onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}))}
        >
          <Icon name={full ? 'minimize' : 'fullscreen'} />
        </button>
      )}
    </>
  );
}
