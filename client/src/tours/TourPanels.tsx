import { useState } from 'react';
import { useAuth } from '../auth';
import { Icon } from '../components/Icon';
import { Button } from '../components/ui';
import { toursFor } from './tours';
import { useTours } from './TourProvider';

/** A friendly prompt on the home page until the person has taken (or dismissed) the introduction tour. */
export function TourPrompt() {
  const { user } = useAuth();
  const { start } = useTours();
  const intro = toursFor(user!.role).find((t) => t.intro);
  const key = `ib-tour-dismissed-${user!.id}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  if (!intro || hidden || user!.toursDone?.includes(intro.id)) return null;
  return (
    <div className="card card-pad tour-prompt" role="region" aria-label="Interactive tutorial">
      <span className="tour-prompt-icon" aria-hidden="true">
        <Icon name="play" />
      </span>
      <div style={{ flex: 1, minWidth: 200 }}>
        <strong>New here? Take the {intro.minutes}-minute tour</strong>
        <div className="small muted">{intro.summary} More tutorials are in Help.</div>
      </div>
      <Button variant="primary" onClick={() => start(intro.id)}>
        Start the tour
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          try {
            localStorage.setItem(key, '1');
          } catch {
            /* ignore */
          }
          setHidden(true);
        }}
      >
        Not now
      </Button>
    </div>
  );
}

/** The list of tutorials for the person's role, in Help. */
export function TutorialList() {
  const { user } = useAuth();
  const { start } = useTours();
  const list = toursFor(user!.role);
  return (
    <ul className="tutorial-list">
      {list.map((t) => {
        const done = user!.toursDone?.includes(t.id);
        return (
          <li key={t.id} className="card card-pad">
            <div style={{ flex: 1 }}>
              <strong>{t.title}</strong>
              <div className="small muted">
                {t.summary} · {t.steps.length} steps · about {t.minutes} min
              </div>
            </div>
            {done && (
              <span className="badge badge-green">
                <Icon name="check" size={12} /> Done
              </span>
            )}
            <Button size="sm" variant={done ? 'default' : 'primary'} icon="play" onClick={() => start(t.id)}>
              {done ? 'Take again' : 'Start'}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
