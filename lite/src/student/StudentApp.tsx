/** A student's device in a Conek Lite class: join with a code, follow the board, answer, play quizzes. */
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../client/src/components/ui';
import { chime, unlockAudio } from '../../../client/src/games/sounds';
import { Board } from '../board/Board';
import { LETTERS } from '../live/marking';
import { Guest, type ToStudent } from '../live/peer';
import { uid, type Paper, type Sheet, type Student } from '../store';
import { COLORS } from '../teacher/Ask';

type QMsg = Extract<ToStudent, { t: 'question' }>;
type RevealMsg = Extract<ToStudent, { t: 'reveal' }>;

function deviceKey() {
  let k = localStorage.getItem('lite-device');
  if (!k) {
    k = uid('d');
    localStorage.setItem('lite-device', k);
  }
  return k;
}

export function StudentApp({ code: initial }: { code: string }) {
  const [code, setCode] = useState(initial.toUpperCase());
  const [name, setName] = useState(() => localStorage.getItem('lite-name') ?? '');
  const [joined, setJoined] = useState(false);
  const [status, setStatus] = useState<'connecting' | 'open' | 'lost' | 'failed'>('connecting');
  const [why, setWhy] = useState('');
  const [roster, setRoster] = useState<Student[] | null>(null);
  const [className, setClassName] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [pos, setPos] = useState({ index: 0, count: 0 });
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null);
  const [q, setQ] = useState<QMsg | null>(null);
  const [closed, setClosed] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [text, setText] = useState('');
  const [reveal, setReveal] = useState<RevealMsg | null>(null);
  const [end, setEnd] = useState<Extract<ToStudent, { t: 'quizEnd' }> | null>(null);
  const [hand, setHand] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [over, setOver] = useState<'ended' | 'kicked' | null>(null);
  const guest = useRef<Guest | null>(null);

  const connect = (who: string, studentId: number | null) => {
    guest.current?.leave();
    const g = new Guest();
    guest.current = g;
    g.onStatus = (s, w) => {
      setStatus(s);
      setWhy(w ?? '');
    };
    g.onMessage = (m) => {
      switch (m.t) {
        case 'welcome':
          setRoster(m.roster);
          setClassName(m.className);
          break;
        case 'sheet':
          setSheet({ id: m.id, paper: m.paper as Paper, image: m.image ?? undefined, items: m.items });
          setPos({ index: m.index, count: m.count });
          setLaser(null);
          break;
        case 'item':
          setSheet((s) => (s ? { ...s, items: [...s.items.filter((x) => x.id !== m.item.id), m.item] } : s));
          break;
        case 'remove':
          setSheet((s) => (s ? { ...s, items: s.items.filter((x) => !m.ids.includes(x.id)) } : s));
          break;
        case 'laser':
          setLaser(m.x === null ? null : { x: m.x, y: m.y as number });
          break;
        case 'question':
          setQ(m);
          setClosed(false);
          setSent(null);
          setPicked([]);
          setText('');
          setReveal(null);
          setEnd(null);
          break;
        case 'closed':
          setClosed(true);
          break;
        case 'reveal':
          setReveal(m);
          setClosed(true);
          if (m.mine?.correct === true) chime(true);
          else if (m.mine?.correct === false) chime(false);
          break;
        case 'clearq':
          setQ(null);
          setReveal(null);
          break;
        case 'quizEnd':
          setEnd(m);
          setQ(null);
          setReveal(null);
          break;
        case 'ack':
          if (m.what === 'hand') break;
          break;
        case 'kicked':
          setOver('kicked');
          g.leave();
          break;
        case 'ended':
          setOver('ended');
          g.leave();
          break;
      }
    };
    g.join(code, { t: 'hello', key: deviceKey(), name: who, studentId });
  };

  useEffect(() => {
    if (!q?.endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [q?.endsAt]);
  useEffect(() => () => guest.current?.leave(), []);

  // Picking a name from the class list (sent by the teacher once connected).
  useEffect(() => {
    if (!joined || !roster?.length || pickedId !== null) return;
    const saved = Number(localStorage.getItem(`lite-pick-${className}`));
    if (saved && roster.some((r) => r.id === saved)) choose(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster]);
  const choose = (id: number) => {
    const s = roster?.find((r) => r.id === id);
    if (!s) return;
    setPickedId(id);
    localStorage.setItem(`lite-pick-${className}`, String(id));
    connect(s.name, id); // say hello again with the chosen name
  };

  if (over)
    return (
      <div className="lite-student center">
        <img src="./conek-logo.png" width={180} alt="conek" />
        <h1>{over === 'ended' ? 'The class has ended' : 'Your teacher removed you from the class'}</h1>
        <Button variant="primary" onClick={() => location.reload()}>
          Join again
        </Button>
      </div>
    );

  if (!joined)
    return (
      <div className="lite-student center">
        <img src="./conek-logo.png" width={200} alt="conek: Teach, Engage, Assess" />
        <form
          className="lite-join-form card card-pad stack"
          onSubmit={(e) => {
            e.preventDefault();
            unlockAudio();
            if (!code.trim()) return;
            localStorage.setItem('lite-name', name.trim());
            setJoined(true);
            connect(name.trim() || 'Student', null);
          }}
        >
          <h1>Join your class</h1>
          <div className="field">
            <label htmlFor="j-code">Class code</label>
            <input id="j-code" className="input lite-code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} autoCapitalize="characters" autoComplete="off" required />
          </div>
          <div className="field">
            <label htmlFor="j-name">Your name</label>
            <input id="j-name" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="If your class has a list, you pick your name next" />
          </div>
          <Button type="submit" variant="primary" size="lg" disabled={code.length < 6}>
            Join
          </Button>
        </form>
      </div>
    );

  if (status !== 'open' && !sheet)
    return (
      <div className="lite-student center">
        <img src="./conek-logo.png" width={160} alt="conek" />
        {status === 'failed' ? (
          <>
            <h1>Could not join</h1>
            <p className="lite-msg">{why}</p>
            <Button variant="primary" onClick={() => connect(name || 'Student', pickedId)}>
              Try again
            </Button>
            <Button variant="ghost" onClick={() => setJoined(false)}>
              Change the code
            </Button>
          </>
        ) : (
          <h1>Connecting to your teacher…</h1>
        )}
      </div>
    );

  if (roster && roster.length > 0 && pickedId === null)
    return (
      <div className="lite-student center">
        <h1>Who are you?</h1>
        {className && <p className="lite-msg">{className}</p>}
        <div className="lite-names">
          {roster.map((r) => (
            <button key={r.id} type="button" onClick={() => choose(r.id)}>
              {r.name}
            </button>
          ))}
        </div>
      </div>
    );

  const left = q?.endsAt ? Math.max(0, Math.ceil((q.endsAt - now) / 1000)) : null;
  const send = (value: string) => {
    guest.current?.send({ t: 'answer', qid: q!.q.id, value });
    setSent(value);
  };
  const multi = false;

  return (
    <div className="lite-student">
      <header className="lite-shead">
        <img src="./conek-lockup-dark.png" height={22} alt="conek" />
        <span className="lite-sname">{roster?.find((r) => r.id === pickedId)?.name ?? name}</span>
        {status !== 'open' && <span className="lite-chip warn">{status === 'lost' ? 'Reconnecting…' : 'Connecting…'}</span>}
        <span style={{ flex: 1 }} />
        {pos.count > 0 && (
          <span className="lite-chip">
            {pos.index + 1} / {pos.count}
          </span>
        )}
        <button
          type="button"
          className={`lite-handbtn ${hand ? 'on' : ''}`}
          aria-pressed={hand}
          onClick={() => {
            guest.current?.send({ t: 'hand', up: !hand });
            setHand(!hand);
          }}
        >
          ✋ {hand ? 'Hand up' : 'Raise hand'}
        </button>
      </header>
      <main className="lite-sboard">{sheet ? <Board sheet={sheet} readOnly laser={laser} /> : <p className="lite-msg">Waiting for your teacher…</p>}</main>

      {(q || end) && (
        <div className="game player lite-sq" role="dialog" aria-modal="true" aria-label="Question">
          <div className="player-stage">
            {end ? (
              <div className="player-msg">
                <div className="player-big">{end.rank ? `You came ${ordinal(end.rank)}!` : 'Quiz over'}</div>
                <p>{end.score} points</p>
                <ol className="player-podium">
                  {end.top.map((t, i) => (
                    <li key={i}>
                      {i + 1}. {t.name}
                      <b>{t.score}</b>
                    </li>
                  ))}
                </ol>
                <Button onClick={() => setEnd(null)}>Back to the board</Button>
              </div>
            ) : reveal ? (
              <div className={`result-card ${reveal.mine?.correct === true ? 'right' : reveal.mine?.correct === false ? 'wrong' : 'neutral'}`} role="status">
                <span className="result-icon" aria-hidden="true">
                  {reveal.mine?.correct === true ? '✓' : reveal.mine?.correct === false ? '✕' : '•'}
                </span>
                <div className="result-title">{reveal.mine?.correct === true ? 'Correct!' : reveal.mine?.correct === false ? 'Not quite' : sent ? 'Answer sent' : 'Time’s up'}</div>
                {reveal.mine?.points !== undefined && reveal.mine.points > 0 && <div className="result-points">+{reveal.mine.points}</div>}
                {reveal.mine?.rank ? <p className="result-explain">{`You are ${ordinal(reveal.mine.rank)} with ${reveal.mine.total} points`}</p> : null}
                {reveal.correct.length > 0 && q && q.q.type !== 'short' && (
                  <div className="result-key">
                    Answer: <b>{reveal.correct.map((i) => `${LETTERS[i]} ${q.q.choices[i] !== LETTERS[i] ? q.q.choices[i] : ''}`).join(', ')}</b>
                  </div>
                )}
                {reveal.accept && reveal.accept.filter(Boolean).length > 0 && q?.q.type === 'short' && (
                  <div className="result-key">
                    Answer: <b>{reveal.accept.filter(Boolean)[0]}</b>
                  </div>
                )}
              </div>
            ) : q ? (
              <div className="player-q">
                <div className="player-q-head">
                  <div>
                    {q.quiz && (
                      <div className="player-count">
                        Question {q.quiz.index + 1} of {q.quiz.total}
                      </div>
                    )}
                    <h2 className="player-prompt">{q.q.prompt}</h2>
                  </div>
                  {left !== null && <div className={`player-left ${left <= 5 ? 'low' : ''}`}>{left}</div>}
                </div>
                {closed ? (
                  <div className="player-msg">
                    <div className="player-big">{sent ? 'Answer sent' : 'Answers are closed'}</div>
                  </div>
                ) : q.q.type === 'short' ? (
                  <form
                    className="pad pad-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (text.trim()) send(text.trim());
                    }}
                  >
                    <label className="label" htmlFor="s-ans">
                      Your answer
                    </label>
                    <input id="s-ans" className="input" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} autoFocus />
                    <Button type="submit" variant="primary" size="lg" block disabled={!text.trim()}>
                      {sent ? 'Change answer' : 'Send answer'}
                    </Button>
                    {sent && <p className="pad-error" style={{ color: 'var(--green-700)' }}>Sent: {sent}</p>}
                  </form>
                ) : (
                  <div className="pad">
                    <div className="pad-tiles" role="radiogroup" aria-label="Answers">
                      {q.q.choices.map((c, i) => (
                        <button
                          key={i}
                          type="button"
                          className={`pad-tile g-choice ${sent === String(i) || picked.includes(i) ? 'on' : ''}`}
                          style={{ ['--c' as string]: COLORS[i] }}
                          aria-pressed={sent === String(i)}
                          onClick={() => {
                            if (multi) setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
                            else send(String(i));
                          }}
                        >
                          <span className="g-letter md" aria-hidden="true">
                            {LETTERS[i]}
                          </span>
                          {c && c !== LETTERS[i] && <span className="g-choice-text">{c}</span>}
                          {c === LETTERS[i] && <span className="sr-only">{c}</span>}
                        </button>
                      ))}
                    </div>
                    {sent !== null && <p className="lite-msg">Answer sent. You can change it until answers close.</p>}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
