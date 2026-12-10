import { useState } from 'react';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { Button, EmptyState, ErrorAlert, Modal, Spinner, useAsync, useToast } from '../components/ui';
import { CreateActivityModal } from './ActivityPages';
import type { Assignment, SubmissionSummary, TeacherAssignment } from './model';
import { HelpButton, SubmitButton, Workspace } from './Workspace';

/** Student side of a lesson when the teacher has opened an activity: their own copy of the pages. */
export function LiveWorkspace({ assignmentId }: { assignmentId: number }) {
  const toast = useToast();
  const data = useAsync(() => api.post<{ assignment: Assignment; submission: SubmissionSummary }>(`/api/my/assignments/${assignmentId}/open`), [assignmentId]);
  if (data.loading && !data.data) return <Spinner label="Opening your work…" />;
  if (!data.data) return <ErrorAlert error={data.error} />;
  const { assignment: a, submission } = data.data;
  return (
    <div className="live-work">
      <div className="live-work-title">
        <Icon name="clipboard" size={16} /> <strong>{a.title}</strong>
        {a.instructions && <span className="muted"> · {a.instructions}</span>}
      </div>
      <Workspace
        assignment={a}
        submissionId={submission.submissionId}
        as="student"
        compact
        toolbarEnd={(w) => (
          <>
            <HelpButton work={w} />
            <SubmitButton
              work={w}
              onSubmit={async () => {
                try {
                  const r = await api.post<{ submission: SubmissionSummary }>(`/api/my/assignments/${a.id}/submit`);
                  w.setSummary(r.submission);
                  toast('Handed in. Well done!');
                } catch (e) {
                  toast((e as Error).message, 'error');
                }
              }}
            />
          </>
        )}
      />
    </div>
  );
}

/** Teacher picks one of the class's activities to send everyone to during the lesson. */
export function OpenActivityModal({ classId, onOpen, onClose }: { classId: number; onOpen(assignmentId: number): Promise<string | null>; onClose(): void }) {
  const data = useAsync(() => api.get<{ assignments: TeacherAssignment[] }>(`/api/assignments?classId=${classId}`), [classId]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const open = async (id: number) => {
    setBusy(id);
    const err = await onOpen(id);
    setBusy(null);
    if (err) setError(err);
    else onClose();
  };
  if (creating) return <CreateActivityModal classId={classId} onClose={() => setCreating(false)} onCreated={(a) => open(a.id)} />;
  const list = (data.data?.assignments ?? []).filter((a) => a.status === 'open');
  return (
    <Modal
      wide
      title="Student work time"
      description="Everyone in the lesson switches from your slides to their own copy of the activity. You can watch their work live and bring them back to the slides at any time."
      onClose={onClose}
      footer={
        <>
          <Button icon="plus" onClick={() => setCreating(true)} style={{ marginRight: 'auto' }}>
            New activity
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </>
      }
    >
      <ErrorAlert error={error ?? data.error} />
      {data.loading && !data.data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState icon="clipboard" title="No open activities for this class">
          Create one now from a file in your library or from blank pages.
        </EmptyState>
      ) : (
        <ul className="list">
          {list.map((a) => (
            <li key={a.id} className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--ink-100)' }}>
              <div style={{ flex: 1 }}>
                <strong>{a.title}</strong>
                <div className="small muted">
                  {a.pageCount} page{a.pageCount === 1 ? '' : 's'} · {a.working + a.submitted + a.returned} of {a.students} started
                </div>
              </div>
              <Button variant="primary" size="sm" icon="play" loading={busy === a.id} onClick={() => open(a.id)}>
                Open for class
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

