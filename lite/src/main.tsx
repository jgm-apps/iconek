import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../client/src/styles.css';
import './lite.css';
import { ToastProvider } from '../../client/src/components/ui';
import { StudentApp } from './student/StudentApp';
import { TeacherApp } from './teacher/TeacherApp';

/** #/join/ABC123 opens the student screen; anything else is the teacher's board (after a welcome screen). */
function route() {
  const m = /^#\/join\/?([A-Za-z0-9]*)/.exec(location.hash);
  return m ? { student: true, code: m[1] ?? '' } : { student: false, code: '' };
}

function Welcome({ onTeach }: { onTeach(): void }) {
  return (
    <div className="lite-welcome">
      <div className="lite-welcome-card">
        <img src="./conek-logo.png" width={260} alt="conek: Teach, Engage, Assess" />
        <h1>Conek Lite</h1>
        <p>A free interactive board for your classroom. Students join on their devices to answer questions and play quizzes. Everything stays on your computer.</p>
        <button type="button" className="btn btn-primary btn-lg" onClick={onTeach} autoFocus>
          Start teaching
        </button>
        <a className="lite-welcome-join" href="#/join">
          I’m a student: join a class
        </a>
      </div>
    </div>
  );
}

function App() {
  const [r, setR] = useState(route);
  const [teaching, setTeaching] = useState(() => {
    try {
      return sessionStorage.getItem('lite-teach') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const f = () => setR(route());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  if (r.student) return <StudentApp key={r.code} code={r.code} />;
  if (!teaching)
    return (
      <Welcome
        onTeach={() => {
          try {
            sessionStorage.setItem('lite-teach', '1');
          } catch {
            /* storage can be blocked; the welcome screen just shows again next time */
          }
          setTeaching(true);
        }}
      />
    );
  return <TeacherApp />;
}

/** A build made with VITE_PREVIEW=1 (for a sandboxed preview page) says what cannot work there. */
function PreviewNote() {
  const [open, setOpen] = useState(true);
  if (!import.meta.env.VITE_PREVIEW || !open) return null;
  return (
    <div className="lite-preview-note" role="note">
      <span>
        <b>Preview.</b> The board, PDF import, questions, quizzes and classroom tools work here. Live classes on students' devices, downloads and the noise meter's microphone only work from your GitHub Pages link.
      </span>
      <button type="button" aria-label="Close the preview note" onClick={() => setOpen(false)}>
        ✕
      </button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <PreviewNote />
      <App />
    </ToastProvider>
  </StrictMode>,
);
