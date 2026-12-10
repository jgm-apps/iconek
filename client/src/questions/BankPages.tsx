import { useState } from 'react';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { Button, ConfirmModal, EmptyState, ErrorAlert, Modal, PageHead, Spinner, useAsync, useToast } from '../components/ui';
import { QuestionEditor } from './QuestionEditor';
import { TYPE_LABEL, TYPES, type Question, type QuestionType } from './model';
import { RichText } from './RichText';

interface BankData {
  questions: Question[];
  tags: string[];
}

function useBank(q: string, type: string, tag: string) {
  return useAsync(() => api.get<BankData>(`/api/questions?q=${encodeURIComponent(q)}&type=${type}&tag=${encodeURIComponent(tag)}`), [q, type, tag]);
}

function Filters({ q, setQ, type, setType, tag, setTag, tags }: { q: string; setQ(v: string): void; type: string; setType(v: string): void; tag: string; setTag(v: string): void; tags: string[] }) {
  return (
    <div className="row wrap" style={{ marginBottom: 14 }}>
      <input className="input" style={{ maxWidth: 300 }} placeholder="Search questions" aria-label="Search questions" value={q} onChange={(e) => setQ(e.target.value)} />
      <select className="input" style={{ maxWidth: 220 }} aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value)}>
        <option value="">All types</option>
        {TYPES.map((t) => (
          <option key={t.type} value={t.type}>
            {t.label}
          </option>
        ))}
      </select>
      {tags.length > 0 && (
        <select className="input" style={{ maxWidth: 200 }} aria-label="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)}>
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

function QuestionRowView({ q, children }: { q: Question; children?: React.ReactNode }) {
  const t = TYPES.find((x) => x.type === q.type)!;
  return (
    <li>
      <span className="tile-icon" style={{ width: 36, height: 36 }}>
        <Icon name={t.icon} size={17} />
      </span>
      <div className="grow">
        <div className="title" style={{ whiteSpace: 'normal' }}>
          <RichText text={q.prompt} />
        </div>
        <div className="small muted row wrap" style={{ gap: 6, marginTop: 2 }}>
          <span>{TYPE_LABEL[q.type]}</span>
          {q.points > 0 && <span>· {q.points} pt</span>}
          {q.timeLimit > 0 && <span>· {q.timeLimit}s</span>}
          {q.usedIn > 0 && <span>· used in {q.usedIn} lesson place{q.usedIn === 1 ? '' : 's'}</span>}
          {q.tags.map((tg) => (
            <span key={tg} className="badge">
              {tg}
            </span>
          ))}
        </div>
      </div>
      {children}
    </li>
  );
}

export function QuestionBankPage() {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [tag, setTag] = useState('');
  const data = useBank(q, type, tag);
  const [editing, setEditing] = useState<Question | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Question | null>(null);
  const toast = useToast();
  const questions = data.data?.questions ?? [];
  return (
    <>
      <PageHead
        title="Question Bank"
        subtitle="Write questions once and use them in any lesson or live session."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>
            New question
          </Button>
        }
      />
      <Filters q={q} setQ={setQ} type={type} setType={setType} tag={tag} setTag={setTag} tags={data.data?.tags ?? []} />
      <ErrorAlert error={data.error} />
      <section className="card">
        {data.loading && !data.data ? (
          <Spinner />
        ) : questions.length === 0 ? (
          q || type || tag ? (
            <EmptyState icon="search" title="No questions match" />
          ) : (
            <EmptyState icon="question" title="Your question bank is empty" action={<Button variant="primary" icon="plus" onClick={() => setEditing('new')}>Write your first question</Button>}>
              Choose from 14 question types: multiple choice, polls, word clouds, matching, ordering and more.
            </EmptyState>
          )
        ) : (
          <ul className="list">
            {questions.map((x) => (
              <QuestionRowView key={x.id} q={x}>
                <Button size="sm" icon="pen" onClick={() => setEditing(x)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="copy"
                  aria-label="Duplicate"
                  title="Duplicate"
                  onClick={async () => {
                    await api.post(`/api/questions/${x.id}/duplicate`);
                    toast('Question duplicated');
                    data.reload();
                  }}
                />
                <Button size="sm" variant="ghost" icon="trash" aria-label="Delete" title="Delete" onClick={() => setDeleting(x)} />
              </QuestionRowView>
            ))}
          </ul>
        )}
      </section>
      {editing && <QuestionEditor initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => data.reload()} />}
      {deleting && (
        <ConfirmModal
          title="Delete this question?"
          message={
            deleting.usedIn > 0
              ? `It is removed from your question bank but stays in the ${deleting.usedIn} lesson place(s) where you used it.`
              : 'The question is deleted. Results from past sessions are kept.'
          }
          confirmLabel="Delete"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await api.del(`/api/questions/${deleting.id}`);
            toast('Question deleted');
            data.reload();
          }}
        />
      )}
    </>
  );
}

/** Choose a question from the bank. */
export function BankPicker({ onPick, onClose, title = 'Choose from your question bank', actionLabel = 'Use', allowedTypes }: { onPick(q: Question): void; onClose(): void; title?: string; actionLabel?: string; allowedTypes?: QuestionType[] }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [tag, setTag] = useState('');
  const data = useBank(q, type, tag);
  const list = (data.data?.questions ?? []).filter((x) => !allowedTypes || allowedTypes.includes(x.type));
  return (
    <Modal title={title} onClose={onClose} wide>
      <Filters q={q} setQ={setQ} type={type} setType={setType} tag={tag} setTag={setTag} tags={data.data?.tags ?? []} />
      <div className="card" style={{ maxHeight: '55vh', overflow: 'auto' }}>
        {data.loading && !data.data ? (
          <p className="card-body muted">Loading…</p>
        ) : list.length === 0 ? (
          <EmptyState icon="question" title="No questions found">
            Create questions in the Question Bank, or write a new one here.
          </EmptyState>
        ) : (
          <ul className="list">
            {list.map((x) => (
              <QuestionRowView key={x.id} q={x}>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    onPick(x);
                    onClose();
                  }}
                >
                  {actionLabel}
                </Button>
              </QuestionRowView>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
