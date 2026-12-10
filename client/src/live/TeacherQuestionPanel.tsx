import { useEffect, useState, type MutableRefObject } from 'react';
import { Icon } from '../components/Icon';
import { Button, HelpTip } from '../components/ui';
import { QuestionHeader } from '../questions/QuestionEditor';
import { Results } from '../questions/Results';
import { formatSeconds, type ResponseInfo } from '../questions/model';
import type { TeacherRun } from './questionTypes';
import { RichText } from '../questions/RichText';

export function useCountdown(endsAt: number | null | undefined, offset: MutableRefObject<number>, active: boolean) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!endsAt || !active) return setLeft(null);
    const tick = () => setLeft(Math.max(0, Math.ceil((endsAt - (Date.now() + offset.current)) / 1000)));
    tick();
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [endsAt, active, offset]);
  return left;
}

/**
 * The teacher's view of the question on screen: live answer count, results, and controls.
 * The teacher's screen is often projected, so names and the answer key stay hidden until switched on.
 */
export function TeacherQuestionPanel({
  run,
  onlineCount,
  serverOffset,
  act,
}: {
  run: TeacherRun;
  onlineCount: number;
  serverOffset: MutableRefObject<number>;
  act(event: 'question:close' | 'question:reveal' | 'question:reopen' | 'question:dismiss' | 'question:mark', extra?: Record<string, unknown>): void;
}) {
  const [minimized, setMinimized] = useState(false);
  const [showNames, setShowNames] = useState(false);
  const [peekKey, setPeekKey] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const left = useCountdown(run.endsAt, serverOffset, run.status === 'open');
  const answered = run.summary.answered;
  const expected = Math.max(answered + run.notAnswered.length, answered);
  const showKey = run.revealed || peekKey;
  const q = run.question;
  const openLike = ['open', 'exit', 'short', 'math', 'drawing', 'photo'].includes(q.type) || run.summary.kind === 'score' || run.summary.kind === 'values';

  useEffect(() => {
    setPeekKey(false);
    setMinimized(false);
  }, [run.runId]);

  if (minimized)
    return (
      <button className="tq-mini" onClick={() => setMinimized(false)} aria-label="Show question results">
        <Icon name="question" size={16} />
        <span>
          {answered}/{expected} answered
        </span>
        {left !== null && <span className="mono">{formatSeconds(left)}</span>}
        <span className={`badge ${run.status === 'open' ? 'badge-live' : ''}`}>{run.status === 'open' ? 'Open' : run.revealed ? 'Revealed' : 'Closed'}</span>
      </button>
    );

  return (
    <section className="tq-panel" aria-label="Question on screen">
      <header className="row" style={{ gap: 8 }}>
        <span className={`badge ${run.status === 'open' ? 'badge-live' : ''}`}>{run.status === 'open' ? 'Accepting answers' : run.revealed ? 'Answer revealed' : 'Closed'}</span>
        {left !== null && (
          <span className={`tq-timer ${left <= 5 ? 'low' : ''}`} aria-live="off">
            <Icon name="clock" size={14} /> {formatSeconds(left)}
          </span>
        )}
        <span className="spacer" />
        <span className="tq-count" aria-live="polite">
          <b>{answered}</b> / {expected} answered
          {run.cardAnswers ? <span className="small"> · {run.cardAnswers} by card</span> : null}
        </span>
        <Button size="sm" icon="minimize" onClick={() => setMinimized(true)} aria-label="Minimise" title="Minimise (keeps running)" />
        <Button size="sm" icon="x" onClick={() => act('question:dismiss')} aria-label="Close question for everyone" title="Remove the question from every screen" />
      </header>
      <div className="tq-body">
        <QuestionHeader view={q} dark />
        <div className="tq-progress" aria-hidden="true">
          <div style={{ width: `${expected ? (answered / expected) * 100 : 0}%` }} />
        </div>
        <Results
          type={q.type}
          data={q.data}
          summary={run.summary}
          answerKey={showKey ? run.key : undefined}
          responses={openLike ? (run.responses as ResponseInfo[]) : undefined}
          showNames={showNames}
          dark
          onMark={
            run.manual || openLike
              ? (r, correct, feedback) => act('question:mark', { responseId: r.id, correct, ...(feedback !== undefined ? { feedback } : {}) })
              : undefined
          }
        />
        {run.notAnswered.length > 0 && (
          <div>
            <button className="linkish small" style={{ background: 'none', color: '#cda7f8', padding: 0 }} onClick={() => setShowMissing((x) => !x)}>
              {showMissing ? '▾' : '▸'} {run.notAnswered.length} not answered yet
            </button>
            {showMissing && <p className="small" style={{ color: '#dfc7fb', marginTop: 4 }}>{run.notAnswered.map((s) => s.name).join(', ')}</p>}
          </div>
        )}
        {run.revealed && q.explanation && (
          <div className="tq-explain">
            <b>Explanation:</b> <RichText text={q.explanation} />
          </div>
        )}
      </div>
      <footer className="row wrap" style={{ gap: 6 }}>
        <label className="tq-toggle">
          <input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} /> Names
        </label>
        {run.graded && !run.revealed && (
          <label className="tq-toggle" title="Shows the correct answer on this screen only. Students do not see it.">
            <input type="checkbox" checked={peekKey} onChange={(e) => setPeekKey(e.target.checked)} /> Answer key
          </label>
        )}
        <HelpTip
          title="Running a question"
          what="Shows how many students have answered and how the class answered, as it happens."
          when="Use Close when enough students have answered. Then reveal the answer to discuss it."
          how="Names and the answer key are hidden by default because your screen may be projected. Students never see each other's names."
          manual="live-questions"
        />
        <span className="spacer" />
        {run.status === 'open' ? (
          <Button size="sm" onClick={() => act('question:close')}>
            Close answers
          </Button>
        ) : (
          <Button size="sm" icon="refresh" onClick={() => act('question:reopen')}>
            Reopen
          </Button>
        )}
        {!run.revealed && (
          <Button size="sm" variant="primary" onClick={() => act('question:reveal')}>
            {run.graded ? 'Reveal answer' : run.manual ? 'Show results & marks' : 'Show results to students'}
          </Button>
        )}
        {run.revealed && (
          <Button size="sm" variant="primary" icon="check" onClick={() => act('question:dismiss')}>
            Done
          </Button>
        )}
      </footer>
    </section>
  );
}
