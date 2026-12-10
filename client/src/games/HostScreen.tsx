import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { api, parseDate } from '../api';
import { Icon } from '../components/Icon';
import { Button, ConfirmModal, Modal, useToast } from '../components/ui';
import { choicesOf, keyText, ordinal, TILES, type BoardRow, type GameQuestion, type HostState, type Team } from './model';
import { chime, fanfare, playMusic, stopMusic, tick, unlockAudio } from './sounds';
import { useClock, type useGame } from './useGame';
import { RichText } from '../questions/RichText';
import { usePublicOrigin } from '../auth';

type Game = ReturnType<typeof useGame>;

/** The letter badge on an answer choice. */
export function Letter({ i, size = 'md' }: { i: number; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`g-letter ${size}`} aria-hidden="true">
      {TILES[i % TILES.length].letter}
    </span>
  );
}

function useMusic(h: HostState, on: boolean, left: number | null) {
  const phaseKey = `${h.phase}:${h.index}`;
  const prev = useRef('');
  useEffect(() => {
    if (!on || h.mode !== 'live') {
      stopMusic();
      return;
    }
    if (prev.current === phaseKey) return;
    prev.current = phaseKey;
    if (h.phase === 'lobby') playMusic('lobby');
    else if (h.phase === 'question') playMusic('question');
    else {
      stopMusic();
      if (h.phase === 'reveal') chime(true);
      if (h.phase === 'podium') fanfare();
    }
  }, [phaseKey, on, h.phase, h.mode, h.reveal]);
  useEffect(() => () => stopMusic(), []);
  // Ticks in the last five seconds.
  const lastTick = useRef<number | null>(null);
  useEffect(() => {
    if (!on || h.phase !== 'question' || left === null) return;
    const s = Math.ceil(left);
    if (s <= 5 && s > 0 && lastTick.current !== s) {
      lastTick.current = s;
      tick(s <= 3);
    }
  }, [left, on, h.phase]);
}

/** The big screen: lobby with PIN, questions, answers, leaderboards and the podium. */
export function HostScreen({ game }: { game: Game }) {
  const h = game.host!;
  const nav = useNavigate();
  const toast = useToast();
  const [muted, setMuted] = useState(() => {
    try {
      return localStorage.getItem('ib-game-muted') === '1';
    } catch {
      return false;
    }
  });
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [busy, setBusy] = useState(false);
  const getReady = useClock(h.phase === 'question' ? h.round?.startsAt : null, game.offset);
  const left = useClock(h.phase === 'question' ? h.round?.endsAt : null, game.offset);
  const soundOn = h.settings.music && !muted;
  useMusic(h, soundOn, getReady && getReady > 0 ? null : left);

  const next = async () => {
    if (busy) return;
    unlockAudio();
    setBusy(true);
    const r = await game.emit('game:next');
    setBusy(false);
    if (!r.ok) toast(r.error, 'error');
  };

  // Space, Enter or → moves the game on.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, button, .modal')) return;
      if ((e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') && h.mode === 'live' && h.status !== 'finished') {
        e.preventDefault();
        void next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toggleMute = () => {
    unlockAudio();
    setMuted((m) => {
      try {
        localStorage.setItem('ib-game-muted', m ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !m;
    });
  };

  const nextLabel =
    h.phase === 'lobby'
      ? 'Start game'
      : h.phase === 'question'
        ? 'Show answer'
        : h.phase === 'reveal'
          ? h.index >= h.total - 1
            ? 'Final results'
            : 'Leaderboard'
          : h.phase === 'leaderboard'
            ? 'Next question'
            : '';

  const online = h.players.filter((p) => p.connected).length;
  return (
    <div className="game host">
      <header className="game-top">
        <Link to="/teacher/quizzes" className="btn btn-sm" title="Back to Quizzes (the game keeps running)">
          <Icon name="chevronLeft" size={16} /> Quizzes
        </Link>
        <h1 className="truncate">{h.title}</h1>
        {h.mode === 'live' && h.phase !== 'lobby' && h.status !== 'finished' && (
          <span className="game-pill">
            Question {h.index + 1} of {h.total}
          </span>
        )}
        {h.mode === 'live' && h.status !== 'finished' && h.phase !== 'lobby' && (
          <span className="game-pill" title="Join with this PIN">
            PIN <b>{h.pin}</b>
          </span>
        )}
        <span className="spacer" />
        <span className={`conn ${game.connected ? 'ok' : ''}`}>
          <span className="dot" /> {online} online
        </span>
        {h.mode === 'live' && h.settings.music && (
          <Button size="sm" icon={muted ? 'mute' : 'volume'} onClick={toggleMute} aria-label={muted ? 'Turn music on' : 'Turn music off'} title="Music and sounds" />
        )}
        <Button
          size="sm"
          icon="fullscreen"
          aria-label="Full screen"
          onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())}
        />
        {h.status === 'finished' ? (
          <Button size="sm" variant="primary" icon="bars" onClick={() => nav(`/teacher/games/${h.id}/results`)}>
            Results
          </Button>
        ) : (
          <Button size="sm" variant="danger" onClick={() => setConfirmEnd(true)}>
            {h.phase === 'lobby' ? 'Cancel game' : h.mode === 'self' ? 'End challenge' : 'End game'}
          </Button>
        )}
      </header>

      <main className="game-stage">
        {h.mode === 'self' ? (
          <SelfPacedHost h={h} />
        ) : h.phase === 'lobby' ? (
          <Lobby h={h} />
        ) : h.phase === 'question' ? (
          <QuestionView h={h} getReady={getReady} left={left} />
        ) : h.phase === 'reveal' ? (
          <RevealView h={h} />
        ) : h.phase === 'leaderboard' ? (
          <Leaderboard rows={h.leaderboard ?? []} teams={h.teams} />
        ) : (
          <Podium rows={h.leaderboard ?? []} teams={h.teams} onResults={() => nav(`/teacher/games/${h.id}/results`)} />
        )}
      </main>

      {h.mode === 'live' && h.status !== 'finished' && (
        <footer className="game-bottom">
          {h.phase === 'question' && (
            <span className="game-answered" aria-live="polite">
              <b>{h.round?.answered ?? 0}</b> / {h.players.length} answered
            </span>
          )}
          {h.phase === 'lobby' && (
            <span className="game-answered">
              <b>{h.players.length}</b> player{h.players.length === 1 ? '' : 's'} joined
            </span>
          )}
          <span className="spacer" />
          {h.phase === 'question' && (
            <Button onClick={() => game.emit('game:extend', { seconds: 15 })} icon="clock">
              +15 s
            </Button>
          )}
          <Button variant="primary" size="lg" onClick={next} loading={busy} disabled={h.phase === 'lobby' && !h.players.length}>
            {nextLabel} <Icon name="chevronRight" size={18} />
          </Button>
        </footer>
      )}

      {confirmEnd && (
        <ConfirmModal
          danger
          title={h.phase === 'lobby' ? 'Cancel this game?' : 'End the game now?'}
          message={h.phase === 'lobby' ? 'The game is removed and students go back to their home page.' : 'Scores so far are kept and shown in the results.'}
          confirmLabel={h.phase === 'lobby' ? 'Cancel game' : 'End now'}
          onConfirm={async () => {
            const wasLobby = h.phase === 'lobby';
            await game.emit('game:end');
            setConfirmEnd(false);
            if (wasLobby) nav('/teacher/quizzes');
          }}
          onClose={() => setConfirmEnd(false)}
        />
      )}
    </div>
  );
}

function Lobby({ h }: { h: HostState }) {
  const pub = usePublicOrigin();
  const url = `${pub.origin}/join/${h.pin}`;
  return (
    <div className="lobby">
      <div className="lobby-join">
        <div>
          <p className="lobby-how">
            Go to <b>{pub.host}/join</b> and enter
          </p>
          <div className="lobby-pin" aria-label={`Game PIN ${h.pin.split('').join(' ')}`}>
            {h.pin}
          </div>
          <p className="lobby-how small">Students sign in with their own account. {h.settings.names === 'nicknames' && 'Each gets a fun nickname for the screen.'}</p>
        </div>
        <div className="lobby-qr">
          <QRCodeSVG value={url} size={150} marginSize={2} title={`QR code to join the game with PIN ${h.pin}`} />
        </div>
      </div>
      <div className="lobby-players" aria-live="polite">
        {h.players.length === 0 ? (
          <p className="lobby-wait">Waiting for players…</p>
        ) : (
          h.players.map((p) => (
            <span key={p.id} className={`lobby-chip ${p.connected ? '' : 'off'}`}>
              {p.name}
            </span>
          ))
        )}
      </div>
      <div className="lobby-settings">
        {h.settings.teams ? <span>{h.settings.teams} teams, picked at random when you start</span> : <span>Everyone for themselves</span>}
        {h.settings.streakBonus && <span>Streak bonus</span>}
        {!h.settings.questionOnDevices && <span>Questions on this screen only</span>}
        {h.settings.shuffleQuestions && <span>Questions shuffled</span>}
      </div>
    </div>
  );
}

function Timer({ left, total }: { left: number; total: number }) {
  const f = total ? left / total : 0;
  return (
    <div className={`game-timer ${left <= 5 ? 'low' : ''}`} role="timer" aria-label={`${Math.ceil(left)} seconds left`}>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="19" className="track" />
        <circle cx="22" cy="22" r="19" className="bar" strokeDasharray={`${f * 119.4} 200`} />
      </svg>
      <span>{Math.ceil(left)}</span>
    </div>
  );
}

function QuestionHeader({ q, index, total }: { q: GameQuestion; index: number; total: number }) {
  return (
    <div className="gq-head">
      <div className="gq-count">
        Question {index + 1} of {total}
      </div>
      <h2 className="gq-prompt">
        <RichText text={q.prompt} />
      </h2>
      {q.imageUrl && <img className="gq-image" src={q.imageUrl} alt="" />}
    </div>
  );
}

function HINT(q: GameQuestion) {
  switch (q.type) {
    case 'short':
      return 'Type your answer on your device';
    case 'numeric':
      return 'Type a number on your device';
    case 'fill':
      return 'Fill in the blanks on your device';
    case 'ordering':
      return 'Put the items in order on your device';
    case 'ms':
      return 'Choose every correct answer';
    default:
      return '';
  }
}

function QuestionView({ h, getReady, left }: { h: HostState; getReady: number | null; left: number | null }) {
  const r = h.round!;
  const q = r.question;
  const ready = getReady !== null && getReady > 0;
  const choices = choicesOf(q);
  return (
    <div className="gq split">
      <div className="gq-left">
        <QuestionHeader q={q} index={h.index} total={h.total} />
        {!ready && (
          <div className="gq-meta">
            {left !== null && <Timer left={left} total={r.timeLimit} />}
            <div className="gq-answered">
              <b>{r.answered}</b>
              <span>answer{r.answered === 1 ? '' : 's'}</span>
            </div>
            {r.pointsMode === 'double' && <span className="game-pill gold">Double points</span>}
            {r.pointsMode === 'none' && <span className="game-pill">No points</span>}
          </div>
        )}
        {!ready && HINT(q) && <p className="gq-hint">{HINT(q)}</p>}
      </div>
      <div className="gq-right">
        {ready ? (
          <div className="gq-ready" aria-live="polite">
            <span>Get ready</span>
            <b key={Math.ceil(getReady!)}>{Math.ceil(getReady!)}</b>
          </div>
        ) : choices.length > 0 ? (
          <ol className={`g-choices n${choices.length}`}>
            {choices.map((c, i) => (
              <li key={c.id} className="g-choice" style={{ ['--c' as string]: TILES[i % TILES.length].color }}>
                <Letter i={i} size="lg" />
                {c.imageUrl && <img src={c.imageUrl} alt="" />}
                <span className="g-choice-text">
                  <RichText text={c.text} />
                </span>
              </li>
            ))}
          </ol>
        ) : q.type === 'ordering' ? (
          <ul className="gq-items">
            {(q.data.items as { id: string; text: string }[]).map((it) => (
              <li key={it.id}>
                <RichText text={it.text} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="gq-ready muted-ready">
            <span>{HINT(q)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function RevealView({ h }: { h: HostState }) {
  const r = h.round!;
  const rv = h.reveal!;
  const q = r.question;
  const choices = choicesOf(q);
  const keyIds: string[] = rv.key ? (rv.key.choice ? [rv.key.choice] : rv.key.choices ?? (q.type === 'tf' ? [String(rv.key.value)] : [])) : [];
  const counts = rv.summary.counts ?? {};
  const max = Math.max(1, ...Object.values(counts));
  const total = Math.max(1, Object.values(counts).reduce((a, b) => a + b, 0));
  return (
    <div className="gq split">
      <div className="gq-left">
        <QuestionHeader q={q} index={h.index} total={h.total} />
        {rv.key && choices.length > 0 && q.type !== 'poll' && (
          <p className="gq-score">
            <b>{rv.correctCount}</b> of {h.players.length} correct
          </p>
        )}
        {rv.explanation && (
          <p className="gq-explain">
            <RichText text={rv.explanation} />
          </p>
        )}
      </div>
      <div className="gq-right">
        {choices.length > 0 ? (
          <ol className={`g-choices results n${choices.length}`}>
            {choices.map((c, i) => {
              const n = counts[c.id] ?? 0;
              const right = keyIds.includes(c.id);
              return (
                <li key={c.id} className={`g-choice ${keyIds.length && !right ? 'dim' : ''} ${right ? 'right' : ''}`} style={{ ['--c' as string]: TILES[i % TILES.length].color }}>
                  <span className="g-choice-fill" style={{ width: `${(n / max) * 100}%` }} aria-hidden="true" />
                  <Letter i={i} size="lg" />
                  <span className="g-choice-text">
                  <RichText text={c.text} />
                </span>
                  {right && (
                    <span className="g-right-badge">
                      <Icon name="check" size={18} /> Correct
                    </span>
                  )}
                  <span className="g-choice-n">
                    {n}
                    <small>{Math.round((n / total) * 100)}%</small>
                  </span>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="gq-key">
            <div className="gq-key-label">Correct answer</div>
            <div className="gq-key-text">
            <RichText text={keyText(q, rv.key)} />
          </div>
            <div className="gq-key-stat">
              {rv.correctCount} of {r.answered} correct
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TeamBoard({ teams }: { teams: Team[] }) {
  if (!teams.length) return null;
  const max = Math.max(1, ...teams.map((t) => t.score));
  return (
    <div className="team-board">
      {teams
        .slice()
        .sort((a, b) => a.rank - b.rank)
        .map((t) => (
          <div key={t.team} className="team-row">
            <span className="team-rank">{ordinal(t.rank)}</span>
            <span className="team-name" style={{ color: t.color }}>
              {t.name}
            </span>
            <div className="team-bar">
              <div style={{ width: `${(t.score / max) * 100}%`, background: t.color }} />
            </div>
            <span className="team-score">{t.score}</span>
            <span className="team-members">
              {t.members} player{t.members === 1 ? '' : 's'} · average
            </span>
          </div>
        ))}
    </div>
  );
}

export function Leaderboard({ rows, teams }: { rows: BoardRow[]; teams: Team[] }) {
  return (
    <div className="board">
      <h2>Leaderboard</h2>
      <TeamBoard teams={teams} />
      <ol className="board-list">
        {rows.map((r) => (
          <li key={r.id} style={{ borderLeftColor: r.team !== null && teams[0] ? teams.find((t) => t.team === r.team)?.color : undefined }}>
            <span className="board-rank">{r.rank}</span>
            <span className="board-name truncate">{r.name}</span>
            {r.streak >= 2 && (
              <span className="board-streak" title={`${r.streak} correct in a row`}>
                🔥 {r.streak}
              </span>
            )}
            {r.moved > 0 && (
              <span className="board-moved" title={`Up ${r.moved}`}>
                ▲ {r.moved}
              </span>
            )}
            {r.gained > 0 && <span className="board-gained">+{r.gained}</span>}
            <span className="board-score">{r.score}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Podium({ rows, teams, onResults }: { rows: BoardRow[]; teams: Team[]; onResults?(): void }) {
  const winningTeam = teams.length ? teams.slice().sort((a, b) => a.rank - b.rank)[0] : null;
  const medals = ['gold', 'silver', 'bronze'];
  return (
    <div className="finale">
      <div className="sparkles" aria-hidden="true">
        {Array.from({ length: 36 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 12) * 0.3}s`, background: i % 3 ? TILES[i % TILES.length].color : '#fff' }} />
        ))}
      </div>
      <p className="finale-kicker">Final standings</p>
      {winningTeam && (
        <p className="finale-team">
          <span className="finale-team-dot" style={{ background: winningTeam.color }} aria-hidden="true" /> {winningTeam.name} win the team prize
        </p>
      )}
      <ol className="finale-top">
        {rows.slice(0, 3).map((r, i) => (
          <li key={r.id} className={`finale-card ${medals[i]}`} style={{ animationDelay: `${(2 - i) * 0.35}s` }}>
            <span className="finale-rank">{ordinal(r.rank)}</span>
            <span className="finale-name">{r.name}</span>
            <span className="finale-score">{r.score.toLocaleString()} pts</span>
          </li>
        ))}
      </ol>
      {rows.length > 3 && (
        <ol className="board-list compact" start={4}>
          {rows.slice(3).map((r) => (
            <li key={r.id}>
              <span className="board-rank">{r.rank}</span>
              <span className="board-name truncate">{r.name}</span>
              <span className="board-score">{r.score}</span>
            </li>
          ))}
        </ol>
      )}
      {onResults && (
        <Button variant="primary" size="lg" icon="bars" onClick={onResults}>
          See full results
        </Button>
      )}
    </div>
  );
}

function SelfPacedHost({ h }: { h: HostState }) {
  const [deadlineOpen, setDeadlineOpen] = useState(false);
  const due = parseDate(h.deadline);
  const done = h.players.filter((p) => p.finished).length;
  return (
    <div className="self-host">
      <div className="self-host-head">
        <div>
          <span className="game-pill">Self-paced challenge</span>
          <h2>{h.status === 'finished' ? 'Challenge finished' : 'Students work through the quiz at their own pace'}</h2>
          <p>
            {due && (h.status === 'finished' ? `Deadline was ${due.toLocaleString()}` : `Open until ${due.toLocaleString()}`)} · {done} of {h.players.length} finished
            {h.status !== 'finished' && (
              <>
                {' · '}
                Students open it from their home page, or with PIN <b>{h.pin}</b>.
              </>
            )}
          </p>
        </div>
        <Button icon="clock" onClick={() => setDeadlineOpen(true)}>
          {h.status === 'finished' ? 'Reopen with a new deadline' : 'Change deadline'}
        </Button>
      </div>
      <div className="self-host-grid">
        <div className="card self-progress">
          <h3>Progress</h3>
          {h.players.length === 0 ? (
            <p className="muted">Nobody has started yet.</p>
          ) : (
            <ul>
              {h.players
                .slice()
                .sort((a, b) => b.progress - a.progress)
                .map((p) => (
                  <li key={p.id}>
                    <span className="truncate" style={{ flex: 1 }}>
                      {p.realName}
                    </span>
                    <div className="progress-line" style={{ width: 140 }}>
                      <span style={{ width: `${(p.progress / h.total) * 100}%` }} />
                    </div>
                    <span className="small">
                      {p.progress}/{h.total}
                    </span>
                    <span className="small" style={{ width: 60, textAlign: 'right' }}>
                      {p.score}
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </div>
        <div>
          <Leaderboard rows={h.leaderboard ?? []} teams={h.teams} />
        </div>
      </div>
      {deadlineOpen && <DeadlineModal gameId={h.id} current={h.deadline} onClose={() => setDeadlineOpen(false)} />}
    </div>
  );
}

export function DeadlineModal({ gameId, current, onClose }: { gameId: number; current: string | null; onClose(): void }) {
  const toLocal = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const start = parseDate(current);
  const [value, setValue] = useState(toLocal(start && start.getTime() > Date.now() ? start : new Date(Date.now() + 86400e3)));
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  return (
    <Modal
      title="Deadline"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={async () => {
              try {
                await api.patch(`/api/games/${gameId}`, { deadline: new Date(value).toISOString() });
                toast('Deadline saved');
                onClose();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      {error && <p className="text-red small">{error}</p>}
      <div className="field">
        <label htmlFor="dl">Students can play until</label>
        <input id="dl" className="input" type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} />
        <span className="hint">Current: {current ? parseDate(current)?.toLocaleString() : 'none'}</span>
      </div>
    </Modal>
  );
}
