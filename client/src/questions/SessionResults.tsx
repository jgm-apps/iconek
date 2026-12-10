import { ExportMenu } from '../reports/ExportMenu';
import { api, parseDate } from '../api';
import { Modal, Spinner, ErrorAlert, useAsync, useToast } from '../components/ui';
import { QuestionHeader } from './QuestionEditor';
import { Results } from './Results';
import type { Answer, QuestionDraft, ResponseInfo, Summary } from './model';

interface ResultsData {
  session: { id: number; title: string; className: string; startedAt: string };
  questions: { runId: number; page: number | null; question: QuestionDraft & { imageUrl: string | null }; key: Answer | null; summary: Summary; responses: ResponseInfo[] }[];
}

/** Every question asked in a session, with each student's answer. Open answers can be marked here after the lesson. */
export function SessionResultsModal({ sessionId, onClose }: { sessionId: number; onClose(): void }) {
  const data = useAsync(() => api.get<ResultsData>(`/api/sessions/${sessionId}/results`), [sessionId]);
  const toast = useToast();
  const d = data.data;
  return (
    <Modal
      title="Session results"
      description={d ? `${d.session.title} · ${d.session.className} · ${parseDate(d.session.startedAt)?.toLocaleString()}` : undefined}
      onClose={onClose}
      xl
    >
      <ErrorAlert error={data.error} />
      {!d ? (
        <Spinner />
      ) : d.questions.length === 0 ? (
        <p className="muted">No questions were asked in this session.</p>
      ) : (
        <div className="stack" style={{ gap: 18 }}>
          <div className="row wrap">
            <p className="small muted" style={{ flex: 1, margin: 0 }}>
              Results describe how students answered each question. Use them to plan your next lesson. They are not a judgement of ability.
            </p>
            <ExportMenu base={`/api/reports/sessions/${sessionId}`} csvTable="Students" csvLabel="answers by student" />
          </div>
          {d.questions.map((q, i) => (
            <section key={q.runId} className="card card-pad stack" style={{ gap: 10 }}>
              <div className="row">
                <span className="badge">Question {i + 1}</span>
                {q.page && <span className="small muted">page {q.page}</span>}
                <span className="spacer" />
                <span className="small muted">
                  {q.summary.answered} answered{q.summary.graded ? ` · ${q.summary.correct} fully correct` : ''}
                </span>
              </div>
              <QuestionHeader view={q.question} />
              <Results type={q.question.type} data={q.question.data} summary={q.summary} answerKey={q.key ?? null} />
              {q.responses.length > 0 && (
                <details>
                  <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
                    Individual answers ({q.responses.length})
                  </summary>
                  <div style={{ marginTop: 8 }}>
                    <Results
                      type={q.question.type}
                      data={q.question.data}
                      summary={{ ...q.summary, kind: 'text' }}
                      answerKey={q.key ?? null}
                      responses={q.responses}
                      showNames
                      onMark={async (r, correct, feedback) => {
                        try {
                          await api.post(`/api/sessions/${sessionId}/responses/${r.id}/mark`, { correct, ...(feedback !== undefined ? { feedback } : {}) });
                          data.reload();
                        } catch (e) {
                          toast((e as Error).message, 'error');
                        }
                      }}
                    />
                  </div>
                </details>
              )}
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
