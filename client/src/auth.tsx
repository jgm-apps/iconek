import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, type Preferences, type User } from './api';

const PREF_KEY = 'ib-display';

/** Applies display settings to the page (as data- attributes that styles.css responds to). */
export function applyPreferences(p: Preferences) {
  const root = document.documentElement;
  root.dataset.textSize = p.textSize ?? 'normal';
  root.dataset.contrast = p.contrast ?? 'normal';
  root.dataset.motion = p.motion ?? 'system';
  root.dataset.spacing = p.spacing ?? 'normal';
  root.dataset.links = p.links ?? 'normal';
  try {
    // Remembered on this device too, so the sign-in page looks the same.
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
}

try {
  applyPreferences(JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Preferences);
} catch {
  /* ignore */
}

interface PublicSettings {
  /** Set when this browser runs on the server itself: the address other devices should use. */
  lanOrigin?: string | null;
  schoolName: string;
  allowTeacherSignup: boolean;
  allowStudentSignup: boolean;
}

interface AuthCtx {
  user: User | null;
  loading: boolean;
  settings: PublicSettings | null;
  setUser(u: User | null): void;
  refresh(): Promise<void>;
  logout(): Promise<void>;
}

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<PublicSettings | null>(null);

  const refresh = useCallback(async () => {
    api
      .get<PublicSettings>('/api/auth/public-settings')
      .then(setSettings)
      .catch(() => {});
    try {
      const { user } = await api.get<{ user: User }>('/api/auth/me');
      setUser(user);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setUser(null);
    }
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  useEffect(() => {
    if (user) applyPreferences(user.preferences ?? {});
  }, [user]);

  useEffect(() => {
    if (settings) document.title = `Conek · ${settings.schoolName}`;
  }, [settings]);

  const logout = useCallback(async () => {
    await api.post('/api/auth/logout').catch(() => {});
    setUser(null);
  }, []);

  return <Ctx.Provider value={{ user, loading, settings, setUser, refresh, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

export function homeFor(role: User['role']) {
  return role === 'admin' ? '/admin' : role === 'teacher' ? '/teacher' : '/student';
}

/**
 * The address students and phones should open. Normally this page's own address; when the teacher
 * uses http://localhost on the computer running Conek, the computer's network address instead.
 */
export function usePublicOrigin() {
  const { settings } = useAuth();
  const local = /^(localhost|127\.|\[::1\])/.test(window.location.hostname);
  const origin = local && settings?.lanOrigin ? settings.lanOrigin : window.location.origin;
  return { origin, host: origin.replace(/^https?:\/\//, '') };
}
