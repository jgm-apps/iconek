import { timeAgo, type LiveHelp } from '../api';
import { Icon } from '../components/Icon';

/** Raised hands in the presenter's side panel (dark theme). */
export function HelpQueue({ help, onResolve, assignmentId }: { help: LiveHelp[]; onResolve(id: number): void; assignmentId?: number }) {
  if (!help.length) return null;
  return (
    <section className="help-queue" aria-label="Raised hands">
      <h3>
        <Icon name="hand" size={15} /> Raised hands <span className="badge badge-amber">{help.length}</span>
      </h3>
      <ul>
        {help.map((h) => (
          <li key={h.id}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>{h.name}</strong>
              <div className="tiny">
                {h.note || (h.submissionId ? 'On the activity' : 'In the lesson')} · {timeAgo(h.createdAt)}
              </div>
            </div>
            {h.submissionId && assignmentId && (
              <a className="btn btn-sm" href={`/teacher/activities/${assignmentId}/work/${h.submissionId}`} target="_blank" rel="noreferrer" title="Open their work in a new tab">
                <Icon name="eye" size={14} />
              </a>
            )}
            <button type="button" className="btn btn-sm" onClick={() => onResolve(h.id)} aria-label={`Mark ${h.name}'s question as answered`} title="Answered">
              <Icon name="check" size={14} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
