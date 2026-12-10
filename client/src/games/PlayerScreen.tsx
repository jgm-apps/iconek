import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { parseDate } from '../api';
import { Icon } from '../components/Icon';
import { Button } from '../components/ui';
import { AnswerForm, finalizeAnswer } from '../questions/AnswerForm';
import type { Answer, StudentView } from '../questions/model';
import { Letter } from './HostScreen';
import { choicesOf, keyText, ordinal, TILES, type GameQuestion, type PlayerState, type RoundResult } from './model';
import { chime, unlockAudio } from './sounds';
import { useClock, type useGame } from './useGame';
import { RichText, plainText } from '../questions/RichText';

type Game = ReturnType<typeof useGame>;

const asView = (q: GameQuestion): StudentView => ({ type: q.type, prompt: q.prompt, image: null, imageUrl: q.imageUrl, data: q.data, points: 0, timeLimit: 0, settings: { randomize: false, allowRevise: false } });

/** Answer input: big tiles for choice questions (one tap sends), the normal form for typed answers. */
function AnswerPad({ q, showText, disabled, onSend }: { q: GameQuestion; showText: boolean; disabled: boolean; onSend(a: Answer): Promise<string | null> }) {
  const [value, setValue] = useState<Answer | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choices = choicesOf(q);
  const multi = q.type === 'ms' || (q.type === 'poll' && q.data.multiple);
  const send = async (a: Answer) => {
    setBusy(true);
    setError(null);
    const err = await onSend(a);
    setBusy(false);
    if (err) setError(err);
  };
  if (choices.length) {
    const toAnswer = (ids: string[]): Answer => (q.type === 'tf' ? { value: ids[0] === 'true' } : q.type === 'mc' ? { choice: ids[0] } : { choices: ids });
    return (
      <div className="pad">
        <div className={`pad-tiles n${choices.length}`} role={multi ? 'group' : 'radiogroup'} aria-label="Answers">
          {choices.map((c, i) => {
            const t = TILES[i % TILES.length];
            const on = picked.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                className={`pad-tile g-choice ${on ? 'on' : ''}`}
                style={{ ['--c' as string]: t.color }}
                disabled={disabled || busy}
                aria-pressed={multi ? on : undefined}
                aria-label={`${t.letter}${showText && c.text ? `: ${plainText(c.text)}` : ''}`}
                onClick={() => {
                  unlockAudio();
                  if (multi) setPicked((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]));
                  else void send(toAnswer([c.id]));
                }}
              >
                <Letter i={i} size={showText ? 'md' : 'lg'} />
                {showText && c.imageUrl && <img src={c.imageUrl} alt="" />}
                {showText && c.text && (
                  <span className="g-choice-text">
                    <RichText text={c.text} />
                  </span>
                )}
                {multi && on && (
                  <span className="pad-check">
                    <Icon name="check" size={18} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {multi && (
          <Button variant="primary" size="lg" block loading={busy} disabled={!picked.length || disabled} onClick={() => send(toAnswer(picked))}>
            Send answer
          </Button>
        )}
        {error && <p className="pad-error">{error}</p>}
      </div>
    );
  }
  return (
    <div className="pad pad-form">
      <AnswerForm view={asView(q)} value={value} onChange={setValue} disabled={disabled || busy} />
      {error && <p className="pad-error">{error}</p>}
      <Button
        variant="primary"
        size="lg"
        block
        loading={busy}
        disabled={disabled}
        onClick={() => {
          const f = finalizeAnswer(asView(q), value);
          if ('error' in f) return setError(f.error);
          void send(f.answer);
        }}
      >
        Send answer
      </Button>
    </div>
  );
}

function ResultCard({ r, q, keyValue, explanation, me }: { r: RoundResult; q: GameQuestion | null; keyValue?: Record<string, any> | null; explanation?: string; me: PlayerState['me'] }) {
  const neutral = r.correct === null;
  const cls = neutral ? 'neutral' : r.correct ? 'right' : (r.fraction ?? 0) > 0 ? 'partial' : 'wrong';
  const title = neutral ? (r.timedOut || r.missed ? 'No answer' : 'Thanks for answering!') : r.correct ? 'Correct!' : (r.fraction ?? 0) > 0 ? `Partly right (${Math.round((r.fraction ?? 0) * 100)}%)` : r.timedOut ? "Time's up" : 'Not this time';
  return (
    <div className={`result-card ${cls}`} role="status">
      <span className="result-icon" aria-hidden="true">
        {cls === 'right' ? '✓' : cls === 'wrong' ? '✕' : cls === 'partial' ? '◐' : '•'}
      </span>
      <div className="result-title">{title}</div>
      {r.points + r.bonus > 0 && (
        <div className="result-points">
          +{r.points + r.bonus}
          {r.bonus > 0 && <span className="result-bonus">includes {r.bonus} streak bonus 🔥</span>}
        </div>
      )}
      {!neutral && me.streak >= 2 && <div className="result-streak">🔥 {me.streak} in a row</div>}
      {q && keyValue && !r.correct && keyText(q, keyValue) && (
        <div className="result-key">
          Answer:{' '}
          <b>
            <RichText text={keyText(q, keyValue)} />
          </b>
        </div>
      )}
      {explanation && <p className="result-explain">{explanation}</p>}
    </div>
  );
}

function MeBar({ p }: { p: PlayerState }) {
  return (
    <div className="me-bar" style={{ borderTopColor: p.me.teamColor ?? undefined }}>
      <span className="truncate">
        {p.me.showNickname ? p.me.nickname : 'You'}
        {p.me.teamName && (
          <span className="me-team" style={{ background: p.me.teamColor ?? undefined }}>
            {p.me.teamName}
          </span>
        )}
      </span>
      <span className="spacer" />
      <b>{p.me.score}</b>
    </div>
  );
}

/** A student's device during a quiz. */
export function PlayerScreen({ game }: { game: Game }) {
  const p = game.player!;
  const [sound, setSound] = useState(false);
  const lastResult = useRef('');

  // A chime for right or wrong, if the student turned sound on.
  useEffect(() => {
    const r = p.mode === 'live' ? p.round?.result : p.round?.last;
    const k = `${p.phase}:${p.round?.index}:${p.mode === 'self' ? p.round?.last?.index : ''}`;
    if (!sound || !r || r.correct === null || lastResult.current === k) return;
    lastResult.current = k;
    chime(!!r.correct);
  }, [p, sound]);

  return (
    <div className="game player" style={{ ['--team' as string]: p.me.teamColor ?? '#a454ff' }}>
      <header className="game-top">
        <Link to="/student" className="btn btn-sm">
          Leave
        </Link>
        <h1 className="truncate">{p.title}</h1>
        <span className="spacer" />
        {p.mode === 'live' && p.round && p.phase !== 'lobby' && (
          <span className="game-pill">
            {p.round.index + 1}/{p.total}
          </span>
        )}
        <Button
          size="sm"
          icon={sound ? 'volume' : 'mute'}
          aria-label={sound ? 'Sound off' : 'Sound on'}
          onClick={() => {
            unlockAudio();
            setSound((s) => !s);
          }}
        />
        <span className={`conn ${game.connected ? 'ok' : ''}`}>
          <span className="dot" />
        </span>
      </header>
      <main className="player-stage">{p.mode === 'self' ? <SelfPlayer game={game} p={p} /> : <LivePlayer game={game} p={p} />}</main>
      <MeBar p={p} />
    </div>
  );
}

function LivePlayer({ game, p }: { game: Game; p: PlayerState }) {
  const r = p.round;
  const getReady = useClock(p.phase === 'question' ? r?.startsAt : null, game.offset);
  const left = useClock(p.phase === 'question' ? r?.endsAt : null, game.offset);
  const [sent, setSent] = useState<number | null>(null);
  if (p.phase === 'lobby')
    return (
      <div className="player-msg">
        <div className="player-big">You're in!</div>
        {p.me.showNickname ? (
          <p>
            Look for <b className="player-nick">{p.me.nickname}</b> on the screen.
          </p>
        ) : (
          <p>See your name on the screen?</p>
        )}
        <p className="muted-light">The game starts soon.</p>
      </div>
    );
  if (p.phase === 'podium' || p.status === 'finished')
    return (
      <div className="player-msg">
        <div className="player-big">{ordinal(p.me.rank)} place</div>
        <p>
          {p.me.score} points · {p.me.correct} correct
        </p>
        {p.podium && (
          <ol className="player-podium">
            {p.podium.map((x) => (
              <li key={x.rank + x.name}>
                <span>{['🥇', '🥈', '🥉'][x.rank - 1] ?? x.rank}</span> {x.name} <b>{x.score}</b>
              </li>
            ))}
          </ol>
        )}
        {p.teams.length > 0 && <TeamLine p={p} />}
        <Link to="/student" className="btn btn-primary">
          Done
        </Link>
      </div>
    );
  if (!r || !r.question) return null;
  if (p.phase === 'question') {
    if (getReady !== null && getReady > 0)
      return (
        <div className="player-msg">
          <div className="player-count">Question {r.index + 1}</div>
          {p.settings.questionOnDevices && <h2 className="player-prompt">
            <RichText text={r.question.prompt} />
          </h2>}
          <div className="player-ready">{Math.ceil(getReady)}</div>
        </div>
      );
    if (r.answered || sent === r.index)
      return (
        <div className="player-msg">
          <div className="player-big">Answer sent</div>
          <p>Waiting for everyone else…</p>
        </div>
      );
    return (
      <div className="player-q">
        <div className="player-q-head">
          {p.settings.questionOnDevices ? <h2 className="player-prompt">
            <RichText text={r.question.prompt} />
          </h2> : <p className="player-look">Look at the screen and choose</p>}
          {left !== null && <span className={`player-left ${left <= 5 ? 'low' : ''}`}>{Math.ceil(left)}</span>}
        </div>
        {p.settings.questionOnDevices && r.question.imageUrl && <img className="player-img" src={r.question.imageUrl} alt="" />}
        <AnswerPad
          key={r.index}
          q={r.question}
          showText={p.settings.questionOnDevices}
          disabled={left === 0}
          onSend={async (a) => {
            const res = await game.emit('game:answer', { index: r.index, answer: a });
            if (!res.ok) return res.error;
            setSent(r.index);
            return null;
          }}
        />
      </div>
    );
  }
  if (p.phase === 'reveal' && r.result) return <ResultCard r={r.result} q={r.question} keyValue={r.key} explanation={r.explanation} me={p.me} />;
  if (p.phase === 'leaderboard')
    return (
      <div className="player-msg">
        <div className="player-big">{ordinal(p.me.rank)}</div>
        <p>{p.me.score} points</p>
        {p.me.behind ? (
          <p className="muted-light">
            {p.me.behind.gap} points behind {p.me.behind.name}
          </p>
        ) : (
          <p className="muted-light">You're in the lead!</p>
        )}
        {p.teams.length > 0 && <TeamLine p={p} />}
      </div>
    );
  return null;
}

function TeamLine({ p }: { p: PlayerState }) {
  const t = p.teams.find((x) => x.team === p.me.team);
  if (!t) return null;
  return (
    <p className="team-line" style={{ color: t.color }}>
      {t.name}: {ordinal(t.rank)} of {p.teams.length} teams
    </p>
  );
}

function SelfPlayer({ game, p }: { game: Game; p: PlayerState }) {
  const r = p.round!;
  const left = useClock(r.question ? r.endsAt : null, game.offset);
  const [showResult, setShowResult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timedOut = useRef<number | null>(null);
  const due = parseDate(p.deadline);

  const open = async () => {
    unlockAudio();
    setBusy(true);
    setError(null);
    const res = await game.emit('game:open');
    setBusy(false);
    if (!res.ok) return setError(res.error);
    game.setPlayer(res.state as PlayerState);
    setShowResult(false);
  };
  const answer = async (a: Answer | null) => {
    const res = await game.emit('game:answer', { index: r.index, answer: a });
    if (!res.ok) return res.error;
    setShowResult(true);
    return null;
  };
  // Out of time: send no answer.
  useEffect(() => {
    if (left === 0 && r.question && timedOut.current !== r.index) {
      timedOut.current = r.index;
      void answer(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  if (p.status === 'finished' && !r.finished)
    return (
      <div className="player-msg">
        <div className="player-big">This challenge has closed</div>
        <p>
          You scored {p.me.score} points ({ordinal(p.me.rank)} of {p.me.of}).
        </p>
      </div>
    );
  if (r.question && !showResult)
    return (
      <div className="player-q">
        <div className="player-q-head">
          <div>
            <div className="player-count">
              Question {r.index + 1} of {p.total}
            </div>
            <h2 className="player-prompt">
            <RichText text={r.question.prompt} />
          </h2>
          </div>
          {left !== null && <span className={`player-left ${left <= 5 ? 'low' : ''}`}>{Math.ceil(left)}</span>}
        </div>
        {r.question.imageUrl && <img className="player-img" src={r.question.imageUrl} alt="" />}
        <AnswerPad key={r.index} q={r.question} showText disabled={left === 0} onSend={answer} />
      </div>
    );
  if (showResult && r.last)
    return (
      <div className="player-msg">
        <ResultCard r={r.last} q={r.last.question} keyValue={r.last.key} explanation={r.last.explanation} me={p.me} />
        {r.finished ? (
          <Button variant="primary" size="lg" onClick={() => setShowResult(false)}>
            See my score
          </Button>
        ) : (
          <Button variant="primary" size="lg" loading={busy} onClick={open}>
            Next question <Icon name="chevronRight" size={18} />
          </Button>
        )}
      </div>
    );
  if (r.finished)
    return (
      <div className="player-msg">
        <div className="player-big">Finished!</div>
        <p>
          {p.me.score} points · {p.me.correct} correct
        </p>
        <p className="muted-light">
          {ordinal(p.me.rank)} of {p.me.of} so far{due && p.status !== 'finished' ? `. Final places are set at ${due.toLocaleString()}.` : '.'}
        </p>
        {p.teams.length > 0 && <TeamLine p={p} />}
        <Link to="/student" className="btn btn-primary">
          Done
        </Link>
      </div>
    );
  return (
    <div className="player-msg">
      <div className="player-count">Challenge</div>
      <div className="player-big">{p.title}</div>
      <p>
        {p.total} question{p.total === 1 ? '' : 's'}
        {r.index > 0 && ` · ${r.index} done`}. Each question has a timer: the faster you answer correctly, the more points you get.
      </p>
      {due && <p className="muted-light">Open until {due.toLocaleString()}</p>}
      {error && <p className="pad-error">{error}</p>}
      <Button variant="primary" size="lg" loading={busy} onClick={open}>
        {r.index > 0 ? 'Continue' : 'Start'} <Icon name="play" size={18} />
      </Button>
    </div>
  );
}
