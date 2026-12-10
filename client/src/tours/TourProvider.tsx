import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, type User } from '../api';
import { useAuth } from '../auth';
import { TOURS, type Tour } from './tours';

interface TourCtx {
  start(id: string): void;
  active: Tour | null;
}
const Ctx = createContext<TourCtx>({ start: () => {}, active: null });
export const useTours = () => useContext(Ctx);

function findTarget(spec: string): HTMLElement | null {
  const visible = (el: Element | null): el is HTMLElement => {
    if (!(el instanceof HTMLElement)) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  if (spec.startsWith('nav:')) {
    const el = document.querySelector(`.sidebar a[href="${spec.slice(4)}"]`);
    return visible(el) ? el : null;
  }
  if (spec.startsWith('text:')) {
    const want = spec.slice(5).toLowerCase();
    const els = document.querySelectorAll('main button, main a, main [role="tab"], .page button, .page a');
    for (const el of els) if (visible(el) && (el.textContent ?? '').trim().toLowerCase().startsWith(want)) return el;
    return null;
  }
  const el = document.querySelector(spec);
  return visible(el) ? el : null;
}

const PAD = 6;

/** Runs the interactive tutorials: dims the page, outlines one thing at a time and explains it. */
export function TourProvider({ children }: { children: ReactNode }) {
  const [tour, setTour] = useState<Tour | null>(null);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [missing, setMissing] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  const { setUser } = useAuth();
  const card = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const step = tour?.steps[index];

  const start = useCallback((id: string) => {
    const t = TOURS.find((x) => x.id === id);
    if (!t) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    setTour(t);
    setIndex(0);
  }, []);

  const end = useCallback(
    async (finished: boolean) => {
      const t = tour;
      setTour(null);
      setRect(null);
      returnFocus.current?.focus?.();
      if (finished && t) {
        try {
          const { user } = await api.patch<{ user: User }>('/api/auth/me', { tourDone: t.id });
          setUser(user);
        } catch {
          /* not important */
        }
      }
    },
    [tour, setUser],
  );

  // Open the page for this step.
  useEffect(() => {
    if (step?.route && loc.pathname !== step.route) nav(step.route);
  }, [step, loc.pathname, nav]);

  // Find the thing to point at (pages can take a moment to load), then follow it as the page moves.
  useLayoutEffect(() => {
    if (!step) return;
    setRect(null);
    setMissing(false);
    if (!step.target) return;
    let el: HTMLElement | null = null;
    let raf = 0;
    const began = Date.now();
    let scrolled = false;
    const tick = () => {
      if (!el || !el.isConnected) el = findTarget(step.target!);
      if (el) {
        if (!scrolled) {
          el.scrollIntoView({ block: 'center', inline: 'nearest' });
          scrolled = true;
        }
        const r = el.getBoundingClientRect();
        setRect((old) => (old && old.x === r.x && old.y === r.y && old.width === r.width && old.height === r.height ? old : r));
        setMissing(false);
      } else if (Date.now() - began > 2500) setMissing(true);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [step, loc.pathname]);

  // Move keyboard focus to the explanation for each step, and keep it inside while the tour runs.
  useEffect(() => {
    if (step) heading.current?.focus();
  }, [step]);
  useEffect(() => {
    if (!tour) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void end(false);
      } else if (e.key === 'Tab' && card.current) {
        const f = [...card.current.querySelectorAll<HTMLElement>('button, [tabindex="-1"]')];
        const first = f[0],
          last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        } else if (!card.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [tour, end]);

  const last = tour ? index === tour.steps.length - 1 : false;
  const hole = rect && rect.width ? { x: rect.left - PAD, y: rect.top - PAD, w: rect.width + 2 * PAD, h: rect.height + 2 * PAD } : null;

  // Card position: beside the highlighted item where there is room, otherwise in the middle.
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const cw = Math.min(360, vw - 24);
  let pos: React.CSSProperties = { left: (vw - cw) / 2, top: Math.max(12, vh / 2 - 120), width: cw };
  if (hole) {
    if (hole.x + hole.w + cw + 24 < vw && hole.x < vw / 2) pos = { left: hole.x + hole.w + 14, top: Math.min(Math.max(12, hole.y), vh - 260), width: cw };
    else if (hole.y + hole.h + 230 < vh) pos = { left: Math.min(Math.max(12, hole.x), vw - cw - 12), top: hole.y + hole.h + 12, width: cw };
    else if (hole.y > 240) pos = { left: Math.min(Math.max(12, hole.x), vw - cw - 12), top: Math.max(12, hole.y - 230), width: cw };
  }

  return (
    <Ctx.Provider value={{ start, active: tour }}>
      {children}
      {tour && step && (
        <div className="tour" aria-live="off">
          {/* Four panels dim everything except the highlighted item, and keep clicks from reaching the page. */}
          {hole ? (
            <>
              <div className="tour-dim" style={{ left: 0, top: 0, width: '100%', height: Math.max(0, hole.y) }} />
              <div className="tour-dim" style={{ left: 0, top: hole.y + hole.h, width: '100%', bottom: 0 }} />
              <div className="tour-dim" style={{ left: 0, top: hole.y, width: Math.max(0, hole.x), height: hole.h }} />
              <div className="tour-dim" style={{ left: hole.x + hole.w, top: hole.y, right: 0, height: hole.h }} />
              <div className="tour-block" style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }} />
              <div className="tour-ring" style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }} aria-hidden="true" />
            </>
          ) : (
            <div className="tour-dim" style={{ inset: 0 }} />
          )}
          <div ref={card} className="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body" style={pos}>
            <div className="tour-progress">
              {tour.title} · Step {index + 1} of {tour.steps.length}
            </div>
            <h2 id="tour-title" ref={heading} tabIndex={-1}>
              {step.title}
            </h2>
            <p id="tour-body">{step.body}</p>
            {missing && <p className="tour-note">This part is not on the screen right now (on a small screen it may be in the menu). You can carry on.</p>}
            <div className="tour-dots" aria-hidden="true">
              {tour.steps.map((_, i) => (
                <span key={i} className={i === index ? 'on' : i < index ? 'done' : ''} />
              ))}
            </div>
            <div className="tour-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => end(false)}>
                Skip tour
              </button>
              <span className="spacer" />
              {index > 0 && (
                <button type="button" className="btn btn-sm" onClick={() => setIndex(index - 1)}>
                  Back
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => (last ? end(true) : setIndex(index + 1))}>
                {last ? 'Finish' : 'Next'}
              </button>
            </div>
          </div>
          <div className="sr-only" aria-live="polite">
            Step {index + 1} of {tour.steps.length}: {step.title}
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
