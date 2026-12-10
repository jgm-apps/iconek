import { useEffect, useState, type MutableRefObject } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/ui';
import { AnswerForm, finalizeAnswer } from '../questions/AnswerForm';
import { QuestionHeader } from '../questions/QuestionEditor';
import { Results } from '../questions/Results';
import { formatSeconds, UNGRADED, type Answer } from '../questions/model';
import type { StudentRun } from './questionTypes';
import { useCountdown } from './TeacherQuestionPanel';
import { RichText } from '../questions/RichText';

type Emit = (event: string, payload: unknown) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>;

/** A question from the teacher, shown over the lesson on the student's device. */
export function StudentQuestion({ run, emit, serverOffset, onAnswered, sessionId }: { run: StudentRun; emit: Emit; serverOffset: MutableRefObject<number>; onAnswered(a: Answer): void; sessionId?: number }) {
  const [value, setValue] = useState<Answer | null>(run.myAnswer);
  const [editing, setEditing] = useState(!run.myAnswer);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const left = useCountdown(run.endsAt, serverOffset, run.status === 'open');
  const open = run.status === 'open' && left !== 0;

  useEffect(() => {
    setValue(run.myAnswer);
    setEditing(!run.myAnswer);
    setError(null);
    setMinimized(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.runId]);
  useEffect(() => {
    if (run.revealed) setMinimized(false);
  }, [run.revealed]);

  const submit = async () => {
    const f = finalizeAnswer(run.question, value);
    if ('error' in f) return setError(f.error);
    setBusy(true);
    setError(null);
    const res = await emit('question:answer', { runId: run.runId, answer: f.answer });
    setBusy(false);
    if (!res.ok) return setError(res.error ?? 'Your answer was not sent. Try again.');
    onAnswered(f.answer);
    setEditing(false);
  };

  if (minimized)
    return (
      <button className="sq-mini" onClick={() => setMinimized(false)}>
        <Icon name="question" size={16} /> {run.myAnswer ? 'Your answer was sent' : 'A question is waiting for you'}
        {left !== null && open && <span className="mono">{formatSeconds(left)}</span>}
      </button>
    );

  const view = run.revealed && run.fullQuestion ? { ...run.question } : run.question;
  const answered = !!run.myAnswer;
  const r = run.myResult;
  return (
    <section className="sq-sheet" role="dialog" aria-label="Question from your teacher">
      <header className="row">
        <span className="tiny" style={{ fontWeight: 700, color: 'var(--brand-700)' }}>
          QUESTION FROM YOUR TEACHER
        </span>
        <span className="spacer" />
        {left !== null && open && (
          <span className={`sq-timer ${left <= 5 ? 'low' : ''}`} role="timer" aria-label={`${left} seconds left`}>
            <Icon name="clock" size={14} /> {formatSeconds(left)}
          </span>
        )}
        {!run.required || answered || !open ? (
          <Button size="sm" variant="ghost" icon="minimize" aria-label="Minimise" title="Minimise" onClick={() => setMinimized(true)} />
        ) : null}
      </header>
      <div className="sq-body">
        <QuestionHeader view={view} />
        {run.revealed && (
          <div className={`sq-result ${r?.correct === true ? 'right' : r?.correct === false ? 'wrong' : ''}`} role="status">
            {!answered
              ? 'You did not answer this question.'
              : UNGRADED.has(run.question.type)
                ? 'Thanks for your answer!'
                : r?.correct === null || r?.correct === undefined
                  ? 'Your teacher will mark this answer.'
                  : r.correct
                    ? `Correct! +${r.score} point${r.score === 1 ? '' : 's'}`
                    : (r.fraction ?? 0) > 0
                      ? `Partly right: ${Math.round((r.fraction ?? 0) * 100)}% (+${r.score} point${r.score === 1 ? '' : 's'})`
                      : 'Not quite. Look at the correct answer below.'}
            {r?.feedback && (
              <div className="small" style={{ marginTop: 6, fontWeight: 500 }}>
                <b>Feedback from your teacher:</b> {r.feedback}
              </div>
            )}
          </div>
        )}
        <AnswerForm
          view={run.question}
          value={run.revealed ? run.myAnswer : value}
          onChange={(v) => {
            setValue(v);
            setError(null);
          }}
          disabled={!open || !editing || busy}
          answerKey={run.revealed ? run.key ?? null : null}
          sessionId={sessionId}
        />
        {run.revealed && run.explanation && (
          <div className="sq-explain">
            <b>Why:</b> <RichText text={run.explanation} />
          </div>
        )}
        {run.revealed && run.classSummary && run.classSummary.answered > 0 && run.classSummary.kind !== 'text' && (
          <div>
            <p className="label" style={{ margin: '6px 0' }}>
              How the class answered
            </p>
            <Results type={run.question.type} data={run.question.data} summary={run.classSummary} answerKey={run.key ?? undefined} />
          </div>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
      </div>
      {!run.revealed && (
        <footer className="row">
          {open ? (
            editing ? (
              <Button variant="primary" size="lg" block loading={busy} onClick={submit}>
                {answered ? 'Send new answer' : 'Send answer'}
              </Button>
            ) : (
              <>
                <span className="sq-sent" role="status">
                  <Icon name="check" size={16} /> Answer sent
                </span>
                <span className="spacer" />
                {run.question.settings.allowRevise && (
                  <Button size="sm" onClick={() => setEditing(true)}>
                    Change answer
                  </Button>
                )}
              </>
            )
          ) : (
            <span className="small muted" role="status">
              {answered ? 'Answers are closed. Your answer was sent. Wait for your teacher.' : 'Answers are closed.'}
            </span>
          )}
        </footer>
      )}
    </section>
  );
}
