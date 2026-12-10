import { useCallback, useEffect, useState } from 'react';
import { api, timeAgo, type Preferences, type User } from '../api';
import { applyPreferences, useAuth } from '../auth';
import { Button, ErrorAlert, PageHead, useToast } from '../components/ui';

export function AccountPage() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user!.name);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [errors, setErrors] = useState<{ name?: string; pw?: string }>({});
  const [busy, setBusy] = useState<string | null>(null);

  return (
    <>
      <PageHead title="Account settings" subtitle={<span>Signed in as <b className="mono">{user!.login}</b> ({user!.role})</span>} />
      <div className="grid grid-2" style={{ alignItems: 'start', maxWidth: 900 }}>
        <form
          className="card card-pad stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy('name');
            setErrors({});
            try {
              const { user: u } = await api.patch<{ user: User }>('/api/auth/me', { name });
              setUser(u);
              toast('Name updated');
            } catch (err) {
              setErrors({ name: (err as Error).message });
            } finally {
              setBusy(null);
            }
          }}
        >
          <h2>Profile</h2>
          <ErrorAlert error={errors.name} />
          <div className="field">
            <label htmlFor="an">Display name</label>
            <input id="an" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          {user!.role === 'teacher' && user!.onboardingDismissed && (
            <Button
              type="button"
              variant="ghost"
              onClick={async () => {
                const { user: u } = await api.patch<{ user: User }>('/api/auth/me', { onboardingDismissed: false });
                setUser(u);
                toast('The getting-started checklist is back on your dashboard');
              }}
            >
              Show the getting-started checklist again
            </Button>
          )}
          <div>
            <Button variant="primary" type="submit" loading={busy === 'name'} disabled={!name.trim() || name === user!.name}>
              Save
            </Button>
          </div>
        </form>
        <form
          className="card card-pad stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (pw.newPassword !== pw.confirm) return setErrors({ pw: 'The two new passwords do not match.' });
            setBusy('pw');
            setErrors({});
            try {
              await api.post('/api/auth/change-password', pw);
              setPw({ currentPassword: '', newPassword: '', confirm: '' });
              toast('Password changed');
            } catch (err) {
              setErrors({ pw: (err as Error).message });
            } finally {
              setBusy(null);
            }
          }}
        >
          <h2>Change password</h2>
          <ErrorAlert error={errors.pw} />
          <div className="field">
            <label htmlFor="cp">Current password</label>
            <input id="cp" type="password" className="input" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} required />
          </div>
          <div className="field">
            <label htmlFor="np">New password</label>
            <input id="np" type="password" className="input" autoComplete="new-password" minLength={8} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} required />
            <span className="hint">At least 8 characters.</span>
          </div>
          <div className="field">
            <label htmlFor="np2">Repeat new password</label>
            <input id="np2" type="password" className="input" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required />
          </div>
          <div>
            <Button variant="primary" type="submit" loading={busy === 'pw'}>
              Change password
            </Button>
          </div>
        </form>
      </div>
      <SignedInDevices />
      <DisplaySettings />
    </>
  );
}

const OPTIONS: { key: keyof Preferences; label: string; hint: string; choices: [string, string][] }[] = [
  { key: 'textSize', label: 'Text and button size', hint: 'Makes everything larger, like zooming in.', choices: [['normal', 'Standard'], ['large', 'Large'], ['larger', 'Larger']] },
  { key: 'contrast', label: 'Contrast', hint: 'Darker text and borders, and a strong focus outline.', choices: [['normal', 'Standard'], ['high', 'High contrast']] },
  { key: 'spacing', label: 'Text spacing', hint: 'More space between lines, words and letters, which some readers find easier.', choices: [['normal', 'Standard'], ['wide', 'Wider']] },
  { key: 'links', label: 'Links', hint: 'Underline links so they do not rely on colour.', choices: [['normal', 'Standard'], ['underline', 'Always underlined']] },
  { key: 'motion', label: 'Motion', hint: 'Turns off animations such as celebration effects and sliding panels.', choices: [['system', 'Follow my device'], ['reduce', 'Reduce motion']] },
];

/** Personal display settings. They follow the person to any device they sign in on. */
function DisplaySettings() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const prefs = user!.preferences ?? {};
  const set = async (key: keyof Preferences, value: string) => {
    applyPreferences({ ...prefs, [key]: value });
    try {
      const { user: u } = await api.patch<{ user: User }>('/api/auth/me', { preferences: { [key]: value } });
      setUser(u);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <section className="card card-pad stack" style={{ maxWidth: 900, marginTop: 18 }} aria-labelledby="display-h">
      <div>
        <h2 id="display-h">Display and accessibility</h2>
        <p className="small muted" style={{ margin: 0 }}>
          These settings are saved to your account, so they apply on any device you sign in on.
        </p>
      </div>
      {OPTIONS.map((o) => (
        <fieldset key={o.key} className="pref-row">
          <legend>
            <b>{o.label}</b>
            <span className="small muted">{o.hint}</span>
          </legend>
          <div
            className="segmented"
            role="radiogroup"
            aria-label={o.label}
            onKeyDown={(e) => {
              // Radio groups move with the arrow keys; Tab moves on to the next group.
              const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const cur = o.choices.findIndex(([v]) => v === (prefs[o.key] ?? o.choices[0][0]));
              const next = (cur + step + o.choices.length) % o.choices.length;
              set(o.key, o.choices[next][0]);
              (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
            }}
          >
            {o.choices.map(([v, label]) => {
              const on = (prefs[o.key] ?? o.choices[0][0]) === v;
              return (
                <button key={v} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={on ? 'on' : ''} onClick={() => set(o.key, v)}>
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      <ToursReset />
    </section>
  );
}

function ToursReset() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  if (!user!.toursDone?.length) return null;
  return (
    <div className="row wrap">
      <span className="small muted" style={{ flex: 1 }}>
        You have finished {user!.toursDone.length} interactive tutorial{user!.toursDone.length === 1 ? '' : 's'}.
      </span>
      <Button
        size="sm"
        variant="ghost"
        onClick={async () => {
          const { user: u } = await api.patch<{ user: User }>('/api/auth/me', { toursReset: true });
          setUser(u);
          toast('Tutorials marked as not done');
        }}
      >
        Mark all tutorials as not done
      </Button>
    </div>
  );
}

interface DeviceSession {
  device: string;
  signedInAt: string;
  lastSeenAt: string;
  current: boolean;
}

/** Where this account is signed in, with a way to sign out everywhere else (e.g. after using a shared computer). */
function SignedInDevices() {
  const toast = useToast();
  const [list, setList] = useState<DeviceSession[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api
      .get<{ sessions: DeviceSession[] }>('/api/auth/sessions')
      .then((r) => setList(r.sessions))
      .catch(() => setList([]));
  }, []);
  useEffect(load, [load]);
  const others = list?.filter((s) => !s.current).length ?? 0;
  return (
    <section className="card card-pad stack" style={{ maxWidth: 900, marginTop: 18 }} aria-labelledby="devices-h">
      <div>
        <h2 id="devices-h">Signed-in devices</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Sign-ins last 12 hours. Signing out, changing your password or having it reset signs you out of other devices.
        </p>
      </div>
      {list === null ? (
        <p className="muted small">Loading…</p>
      ) : (
        <ul className="device-list">
          {list.map((s, i) => (
            <li key={i}>
              <b>{s.device}</b>
              {s.current && <span className="badge badge-green">This device</span>}
              <span className="small muted">
                Signed in {timeAgo(s.signedInAt).toLowerCase()} · active {timeAgo(s.lastSeenAt).toLowerCase()}
              </span>
            </li>
          ))}
        </ul>
      )}
      {others > 0 && (
        <div>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.post<{ ended: number }>('/api/auth/sessions/sign-out-others', {});
                toast(`Signed out of ${r.ended} other device${r.ended === 1 ? '' : 's'}`);
                load();
              } catch (e) {
                toast((e as Error).message, 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            Sign out of other devices
          </Button>
        </div>
      )}
    </section>
  );
}
