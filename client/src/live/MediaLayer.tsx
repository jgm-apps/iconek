import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { MediaInfo, MediaState } from '../api';
import { Icon } from '../components/Icon';

export type MediaPatch = { open?: boolean; playing?: boolean; time?: number };

interface Props {
  media: MediaInfo[];
  states: Record<number, MediaState>;
  role: 'teacher' | 'student';
  serverOffset: MutableRefObject<number>;
  onControl?(mediaId: number, patch: MediaPatch): void;
  /** 'placed' = players at their position on the page; 'floating' = clips added by the teacher, shown over the visible area. */
  part: 'placed' | 'floating';
  /** Teacher only: questions placed at moments in a clip. */
  checkpoints?: { id: number; mediaId: number | null; atSeconds: number | null }[];
  onCheckpoint?(placementId: number): void;
  registerEl?(mediaId: number, el: HTMLMediaElement | null): void;
}

/** Expected playback position now, from the last shared state. */
function expectedTime(st: MediaState, offset: number) {
  return st.playing ? st.time + (Date.now() + offset - st.updatedAt) / 1000 : st.time;
}

/**
 * Video and audio on the current page. The teacher's players have normal controls and every
 * play / pause / seek is shared; students' players follow the teacher and stay within half a second.
 */
export function MediaLayer({ media, states, role, serverOffset, onControl, part, checkpoints, onCheckpoint, registerEl }: Props) {
  const extra = { checkpoints, onCheckpoint, registerEl };
  const placed = media.filter((m) => m.rect);
  const floating = media.filter((m) => !m.rect);
  const openFloating = floating.filter((m) => states[m.id]?.open);
  const closedFloating = floating.filter((m) => !states[m.id]?.open);
  if (part === 'placed')
    return (
      <>
        {placed.map((m) => (
        <div
          key={m.id}
          className={`media-item ${m.kind === 'audio' ? 'audio' : ''}`}
          style={{ left: `${m.rect!.x * 100}%`, top: `${m.rect!.y * 100}%`, width: `${m.rect!.w * 100}%`, height: m.kind === 'audio' ? 'auto' : `${m.rect!.h * 100}%` }}
        >
          <Player m={m} state={states[m.id]} role={role} serverOffset={serverOffset} onControl={onControl} {...extra} />
        </div>
        ))}
      </>
    );
  if (!openFloating.length && !(role === 'teacher' && closedFloating.length)) return null;
  return (
    <div className="media-layer">
      {openFloating.map((m) => (
        <div key={m.id} className={`media-panel ${m.kind === 'audio' ? 'audio' : ''}`} role="region" aria-label={m.title}>
          <header>
            <Icon name={m.kind === 'audio' ? 'volume' : 'play'} size={14} />
            <span>{m.title}</span>
            {role === 'teacher' && (
              <button className="btn btn-sm btn-ghost icon-btn" style={{ color: '#fff' }} aria-label={`Close ${m.title}`} title="Close for everyone" onClick={() => onControl?.(m.id, { open: false })}>
                <Icon name="x" size={14} />
              </button>
            )}
          </header>
          <div className="body">
            <Player m={m} state={states[m.id]} role={role} serverOffset={serverOffset} onControl={onControl} {...extra} />
          </div>
        </div>
      ))}
      {role === 'teacher' && closedFloating.length > 0 && (
        <div className="media-chips">
          {closedFloating.map((m) => (
            <button key={m.id} className="media-chip" onClick={() => onControl?.(m.id, { open: true })} title="Show this clip on every screen">
              <Icon name={m.kind === 'audio' ? 'volume' : 'play'} size={14} /> {m.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Player({ m, state, role, serverOffset, onControl, checkpoints, onCheckpoint, registerEl }: { m: MediaInfo; state?: MediaState } & Omit<Props, 'media' | 'states' | 'part'>) {
  if (m.kind === 'youtube')
    return (
      <iframe
        title={m.title}
        src={`https://www.youtube-nocookie.com/embed/${m.youtubeId}?rel=0`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
      />
    );
  return role === 'teacher' ? (
    <TeacherPlayer
      m={m}
      state={state}
      serverOffset={serverOffset}
      onControl={onControl}
      checkpoints={(checkpoints ?? []).filter((c) => c.mediaId === m.id && c.atSeconds !== null)}
      onCheckpoint={onCheckpoint}
      registerEl={registerEl}
    />
  ) : <StudentPlayer m={m} state={state} serverOffset={serverOffset} />;
}

function TeacherPlayer({
  m,
  state,
  serverOffset,
  onControl,
  checkpoints,
  onCheckpoint,
  registerEl,
}: {
  m: MediaInfo;
  state?: MediaState;
  serverOffset: MutableRefObject<number>;
  onControl?: Props['onControl'];
  checkpoints: { id: number; atSeconds: number | null }[];
  onCheckpoint?(id: number): void;
  registerEl?(mediaId: number, el: HTMLMediaElement | null): void;
}) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const restored = useRef(false);
  const lastTime = useRef(0);
  const fired = useRef(new Set<number>());

  useEffect(() => {
    registerEl?.(m.id, ref.current);
    return () => registerEl?.(m.id, null);
  }, [m.id, registerEl]);

  // Commands from a paired phone (or another teacher screen): play, pause and seek this player.
  useEffect(() => {
    const el = ref.current;
    if (!el || !state || state.local) return;
    const target = expectedTime(state, serverOffset.current);
    if (el.readyState >= 1 && Math.abs(el.currentTime - target) > 1) el.currentTime = target;
    if (state.playing && el.paused) el.play().catch(() => {});
    else if (!state.playing && !el.paused) el.pause();
  }, [state, serverOffset]);

  /** Pauses at each question time once per pass; seeking back before a question arms it again. */
  const onTimeUpdate = () => {
    const el = ref.current;
    if (!el) return;
    const t = el.currentTime;
    if (t < lastTime.current - 0.5) for (const c of checkpoints) if ((c.atSeconds ?? 0) > t) fired.current.delete(c.id);
    if (!el.paused) {
      const hit = checkpoints.find((c) => c.atSeconds !== null && lastTime.current < c.atSeconds && t >= c.atSeconds && t - c.atSeconds < 1.5 && !fired.current.has(c.id));
      if (hit) {
        fired.current.add(hit.id);
        el.pause();
        onCheckpoint?.(hit.id);
      }
    }
    lastTime.current = t;
  };

  // When coming back to a page, continue from the shared position.
  const onLoaded = () => {
    const el = ref.current;
    if (!el || restored.current || !state) return;
    restored.current = true;
    const t = expectedTime(state, serverOffset.current);
    if (t > 0 && t < (el.duration || Infinity)) el.currentTime = t;
    if (state.playing) el.play().catch(() => {});
  };

  // Leaving the page while a clip plays pauses it for everyone.
  useEffect(() => {
    const el = ref.current;
    return () => {
      if (el && !el.paused && !el.ended) onControl?.(m.id, { playing: false, time: el.currentTime });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id]);

  const send = (playing: boolean) => {
    const el = ref.current;
    if (el) onControl?.(m.id, { playing, time: el.currentTime });
  };
  const common = {
    ref,
    src: m.src!,
    controls: true,
    preload: 'metadata' as const,
    onLoadedMetadata: onLoaded,
    onPlay: () => send(true),
    onPause: () => send(false),
    onSeeked: () => {
      const el = ref.current;
      if (el) onControl?.(m.id, { playing: !el.paused, time: el.currentTime });
    },
    onEnded: () => send(false),
    onTimeUpdate,
  };
  return m.kind === 'audio' ? <audio {...common} aria-label={m.title} /> : <video {...common} poster={m.poster ?? undefined} playsInline aria-label={m.title} />;
}

function StudentPlayer({ m, state, serverOffset }: { m: MediaInfo; state?: MediaState; serverOffset: MutableRefObject<number> }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [blocked, setBlocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !state) return;
    const apply = () => {
      const target = expectedTime(state, serverOffset.current);
      const dur = Number.isFinite(el.duration) ? el.duration : Infinity;
      if (el.readyState >= 1 && Math.abs(el.currentTime - target) > 0.6 && target < dur) el.currentTime = target;
      if (state.playing && el.paused && target < dur) {
        el.play()
          .then(() => setBlocked(false))
          .catch(() => setBlocked(true));
      } else if (!state.playing && !el.paused) el.pause();
    };
    apply();
    if (!state.playing) return;
    const t = setInterval(apply, 2000);
    return () => clearInterval(t);
  }, [state, serverOffset]);

  const common = {
    ref,
    src: m.src!,
    preload: 'auto' as const,
    muted,
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onLoadedMetadata: () => {
      const el = ref.current;
      if (el && state) {
        const t = expectedTime(state, serverOffset.current);
        if (t > 0 && t < (el.duration || Infinity)) el.currentTime = t;
        if (state.playing) el.play().catch(() => setBlocked(true));
      }
    },
  };
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', display: 'flex', alignItems: 'center' }}>
      {m.kind === 'audio' ? (
        <>
          <audio {...common} aria-label={m.title} />
          <div className="media-chip" style={{ cursor: 'default' }} aria-live="polite">
            <Icon name="volume" size={14} /> {playing ? `Playing: ${m.title}` : m.title}
          </div>
        </>
      ) : (
        <>
          <video {...common} poster={m.poster ?? undefined} playsInline aria-label={m.title} />
          {playing && <span className="media-status" title="Your teacher controls this video">Synced</span>}
        </>
      )}
      <button className="media-mute" onClick={() => setMuted((x) => !x)} aria-label={muted ? 'Unmute' : 'Mute'} title={muted ? 'Unmute' : 'Mute'}>
        <Icon name={muted ? 'mute' : 'volume'} size={15} />
      </button>
      {blocked && (
        <button
          className="tap-to-play"
          onClick={() => {
            setBlocked(false);
            ref.current?.play().catch(() => setBlocked(true));
          }}
        >
          ▶ Tap to play with your class
        </button>
      )}
    </div>
  );
}
