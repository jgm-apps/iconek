import { useState } from 'react';
import { DrawingView, MathText } from './ExtraAnswers';
import { answerText, LETTERS, type Answer, type Choice, type QuestionType, type ResponseInfo, type Summary } from './model';
import { RichText, plainText } from './RichText';

interface Props {
  type: QuestionType;
  data: Record<string, any>;
  summary: Summary;
  /** Show which answers are correct. */
  answerKey?: Answer | null;
  responses?: ResponseInfo[];
  showNames?: boolean;
  /** Teacher marking of individual answers. */
  onMark?(r: ResponseInfo, correct: boolean | null, feedback?: string): void;
  dark?: boolean;
}

const CLOUD_COLORS = ['#8435de', '#0f766e', '#b45309', '#be185d', '#7c3aed', '#0369a1', '#15803d'];

/** Class results: bar chart, word cloud, average ranking, values, or the list of written answers. */
export function Results({ type, data, summary, answerKey, responses, showNames, onMark, dark }: Props) {
  const total = summary.answered;
  if (total === 0 && summary.kind !== 'choices') return <p className="small" style={{ opacity: 0.7 }}>No answers yet.</p>;

  if (summary.kind === 'choices') {
    const rows: { id: string; label: string; text: string; image?: string | null }[] =
      type === 'tf'
        ? [
            { id: 'true', label: 'T', text: 'True' },
            { id: 'false', label: 'F', text: 'False' },
          ]
        : (data.choices as Choice[]).map((c, i) => ({ id: c.id, label: LETTERS[i], text: c.text, image: c.imageUrl }));
    const keyIds: string[] = !answerKey ? [] : type === 'tf' ? [String(answerKey.value)] : answerKey.choice ? [answerKey.choice] : answerKey.choices ?? [];
    const max = Math.max(1, ...Object.values(summary.counts ?? {}));
    return (
      <>
      <div className="bars" role="list">
        {rows.map((r, i) => {
          const n = summary.counts?.[r.id] ?? 0;
          const right = keyIds.includes(r.id);
          return (
            <div key={r.id} className={`bar-row ${right ? 'right' : ''}`} role="listitem" aria-label={`${r.label} ${plainText(r.text)}: ${n} answers`}>
              <span className={`bar-letter c${i % 4}`}>{r.label}</span>
              <div className="bar-track">
                <div className={`bar-fill c${i % 4}`} style={{ width: `${(n / max) * 100}%` }} />
                <span className="bar-text">
                  {r.image && <img src={r.image} alt="" />}
                  <RichText text={r.text} />
                  {right && ' ✓'}
                </span>
              </div>
              <span className="bar-count">
                {n} <small>({total ? Math.round((n / total) * 100) : 0}%)</small>
              </span>
            </div>
          );
        })}
      </div>
      {keyIds.length > 0 && total > 0 && (
        <p className="small" style={{ marginTop: 8 }}>
          Class accuracy: <b>{Math.round((summary.correct / total) * 100)}%</b> ({summary.correct} of {total} correct)
        </p>
      )}
      </>
    );
  }

  if (summary.kind === 'words') {
    const words = summary.words ?? [];
    const max = Math.max(1, ...words.map((w) => w.count));
    return (
      <div className={`word-cloud ${dark ? 'dark' : ''}`} aria-label="Word cloud">
        {words.map((w, i) => (
          <span key={w.word} style={{ fontSize: `${14 + (w.count / max) * 34}px`, color: dark ? undefined : CLOUD_COLORS[i % CLOUD_COLORS.length] }} title={`${w.count}`}>
            {w.word}
          </span>
        ))}
      </div>
    );
  }

  if (summary.kind === 'ranking') {
    const items = (data.items as { id: string; text: string }[]).map((it) => ({ ...it, avg: summary.averageRank?.[it.id] ?? null }));
    items.sort((a, b) => (a.avg ?? 99) - (b.avg ?? 99));
    return (
      <ol className="rank-results">
        {items.map((it) => (
          <li key={it.id}>
            <span style={{ flex: 1 }}><RichText text={it.text} /></span>
            <span className="small" style={{ opacity: 0.75 }}>
              average position {it.avg?.toFixed(1)}
            </span>
          </li>
        ))}
      </ol>
    );
  }

  const graded = summary.graded > 0;
  return (
    <div className="stack" style={{ gap: 10 }}>
      {summary.kind === 'values' && (
        <div className="row wrap" style={{ gap: 6 }}>
          {summary.values?.map((v) => (
            <span key={v.value} className={`badge ${answerKey && Math.abs(v.value - answerKey.value) <= (answerKey.tolerance ?? 0) + 1e-9 ? 'badge-green' : ''}`}>
              {v.value} {data.unit} × {v.count}
            </span>
          ))}
          {summary.median !== null && summary.median !== undefined && <span className="small" style={{ opacity: 0.75 }}>median {summary.median}</span>}
        </div>
      )}
      {graded && answerKey !== undefined && (
        <p className="small">
          <b>{summary.correct}</b> of {summary.graded} fully correct
          {summary.averageFraction !== null && summary.kind === 'score' && <> · average {Math.round((summary.averageFraction ?? 0) * 100)}%</>}
        </p>
      )}
      {summary.confidence && summary.confidence.some(Boolean) && (
        <div className="row wrap small" style={{ gap: 6 }}>
          Confidence:
          {['Not yet', 'A little', 'Mostly', 'Very'].map((l, i) => (
            <span key={l} className="badge">
              {l}: {summary.confidence![i]}
            </span>
          ))}
        </div>
      )}
      {responses && <ResponseList type={type} data={data} responses={responses} showNames={showNames} onMark={onMark} showCorrect={answerKey !== undefined} />}
    </div>
  );
}

function ResponseList({
  type,
  data,
  responses,
  showNames,
  onMark,
  showCorrect,
}: {
  type: QuestionType;
  data: Record<string, any>;
  responses: ResponseInfo[];
  showNames?: boolean;
  onMark?: Props['onMark'];
  showCorrect: boolean;
}) {
  const [feedbackFor, setFeedbackFor] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');
  return (
    <ul className={`response-list ${type === 'drawing' || type === 'photo' ? 'gallery' : ''}`}>
      {responses.map((r, i) => (
        <li key={r.id}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="small" style={{ fontWeight: 700, opacity: 0.85 }}>
              {showNames ? r.name : `Student ${i + 1}`}
              {showCorrect && r.correct !== null && (
                <span className={`badge ${r.correct ? 'badge-green' : 'badge-red'}`} style={{ marginLeft: 8 }}>
                  {r.correct ? 'Correct' : (r.fraction ?? 0) > 0 ? `${Math.round((r.fraction ?? 0) * 100)}%` : 'Incorrect'}
                </span>
              )}
              {r.markedByTeacher && <span className="badge" style={{ marginLeft: 6 }}>marked</span>}
            </div>
            {type === 'drawing' ? (
              <div className="response-media">
                <DrawingView strokes={r.answer.strokes} background={data.background} width={260} />
              </div>
            ) : type === 'photo' ? (
              <a className="response-media" href={`/api/work/files/${r.answer.file}`} target="_blank" rel="noreferrer" title="Open the full photo">
                <img src={`/api/work/files/${r.answer.file}`} alt={`Photo from ${showNames ? r.name : `student ${i + 1}`}`} />
              </a>
            ) : type === 'math' ? (
              <div className="response-text math-answer">
                <MathText latex={r.answer.latex} />
              </div>
            ) : (
              <div className="response-text">{answerText({ type, data }, r.answer)}</div>
            )}
            {r.feedback && <div className="tiny" style={{ marginTop: 2, opacity: 0.8 }}>Feedback: {r.feedback}</div>}
            {feedbackFor === r.id && (
              <form
                className="row"
                style={{ marginTop: 6 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  onMark?.(r, r.correct, feedback);
                  setFeedbackFor(null);
                }}
              >
                <input className="input" style={{ height: 32 }} autoFocus value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Private feedback for this student" />
                <button className="btn btn-sm btn-primary">Send</button>
              </form>
            )}
          </div>
          {onMark && (
            <div className="row" style={{ gap: 4 }}>
              <button className={`btn btn-sm icon-btn ${r.correct === true ? 'mark-on-right' : ''}`} aria-label={`Mark ${r.name} correct`} title="Mark correct" onClick={() => onMark(r, true)}>
                ✓
              </button>
              <button className={`btn btn-sm icon-btn ${r.correct === false ? 'mark-on-wrong' : ''}`} aria-label={`Mark ${r.name} incorrect`} title="Mark incorrect" onClick={() => onMark(r, false)}>
                ✗
              </button>
              <button
                className="btn btn-sm"
                title="Write private feedback"
                onClick={() => {
                  setFeedback(r.feedback);
                  setFeedbackFor(feedbackFor === r.id ? null : r.id);
                }}
              >
                Feedback
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
