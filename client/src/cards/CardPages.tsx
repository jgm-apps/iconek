import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, type ClassSummary } from '../api';
import { Icon } from '../components/Icon';
import { Button, ConfirmModal, EmptyState, ErrorAlert, HelpTip, Modal, PageHead, Spinner, useAsync, useToast } from '../components/ui';

interface CardInfo {
  id: number;
  number: number;
  code: string;
  studentId: number | null;
  studentName: string | null;
}
interface CardsData {
  cards: CardInfo[];
  students: { id: number; name: string; cardNumber: number | null }[];
}

/** Overview: one row per class with its card status. */
export function CardsHub() {
  const data = useAsync(async () => {
    const { classes } = await api.get<{ classes: ClassSummary[] }>('/api/classes');
    const withCards = await Promise.all(classes.map(async (c) => ({ c, d: await api.get<CardsData>(`/api/classes/${c.id}/cards`) })));
    return withCards;
  }, []);
  return (
    <>
      <PageHead title="QR Response Cards" subtitle="Students without devices answer by holding up a printed card. You scan the room with your phone." />
      <HowItWorks />
      <ErrorAlert error={data.error} />
      {data.loading && !data.data ? (
        <Spinner />
      ) : !data.data!.length ? (
        <div className="card">
          <EmptyState icon="classes" title="Create a class first">
            Cards belong to a class, one per student.
          </EmptyState>
        </div>
      ) : (
        <section className="card">
          <ul className="list">
            {data.data!.map(({ c, d }) => {
              const missing = d.students.filter((s) => s.cardNumber === null).length;
              return (
                <li key={c.id}>
                  <span className="tile-icon">
                    <Icon name="qr" />
                  </span>
                  <div className="grow">
                    <div className="title">{c.name}</div>
                    <div className="small muted">
                      {d.cards.length} card{d.cards.length === 1 ? '' : 's'} · {c.studentCount} student{c.studentCount === 1 ? '' : 's'}
                      {missing > 0 && <span style={{ color: 'var(--amber-700)' }}> · {missing} without a card</span>}
                    </div>
                  </div>
                  <Link className="btn btn-sm btn-primary" to={`/teacher/classes/${c.id}/cards`}>
                    Manage cards
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

function HowItWorks() {
  return (
    <section className="card card-pad" style={{ marginBottom: 18 }}>
      <div className="grid grid-4 small">
        {[
          ['1. Print', 'Each student gets a numbered card with a QR code and the letters A, B, C, D on its edges.'],
          ['2. Ask', 'Ask a multiple-choice, true/false or poll question in a live session. The choices show on the board.'],
          ['3. Hold up', 'Students turn their card so their answer is at the top, and hold it up.'],
          ['4. Scan', 'Open Scan cards on your paired phone and sweep across the room. Results appear on the board.'],
        ].map(([t, d]) => (
          <div key={t}>
            <b>{t}</b>
            <p className="muted" style={{ marginTop: 4 }}>
              {d}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

const LAYOUTS = [
  { n: 4, label: '4 per page', size: '7.5 cm codes', reach: 'up to about 2 m (small rooms, groups)' },
  { n: 2, label: '2 per page', size: '11 cm codes', reach: 'up to about 3 m (most classrooms)' },
  { n: 1, label: '1 per page', size: '15 cm codes', reach: 'up to about 4 m (large rooms)' },
];

function PrintModal({ classId, ids, onClose }: { classId: number; ids?: number[]; onClose(): void }) {
  const [layout, setLayout] = useState(2);
  const href = `/api/classes/${classId}/cards/pdf?layout=${layout}${ids ? `&ids=${ids.join(',')}` : ''}`;
  return (
    <Modal
      title={ids ? 'Print card' : 'Print class set'}
      description="Bigger cards can be read from further away. Print on plain white paper, at 100% (not “fit to page”). Thicker paper or lamination helps cards last."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <a className="btn btn-primary" href={href} download onClick={() => setTimeout(onClose, 300)}>
            <Icon name="download" size={16} /> Download PDF
          </a>
        </>
      }
    >
      <div className="stack" style={{ gap: 8 }}>
        {LAYOUTS.map((l) => (
          <button key={l.n} className={`choice ${layout === l.n ? 'on' : ''}`} onClick={() => setLayout(l.n)}>
            <Icon name="print" />
            <div>
              <div style={{ fontWeight: 600 }}>
                {l.label} · {l.size}
              </div>
              <div className="small muted">Scans {l.reach} with a phone at normal zoom.</div>
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** Cards for one class: create, give out, replace lost ones, print. */
export function ClassCards() {
  const { id } = useParams();
  const classId = Number(id);
  const cls = useAsync(() => api.get<{ class: ClassSummary }>(`/api/classes/${classId}`), [classId]);
  const data = useAsync(() => api.get<CardsData>(`/api/classes/${classId}/cards`), [classId]);
  const [printing, setPrinting] = useState<number[] | 'all' | null>(null);
  const [replacing, setReplacing] = useState<CardInfo | null>(null);
  const [removing, setRemoving] = useState<CardInfo | null>(null);
  const [spares, setSpares] = useState(0);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  if ((data.loading && !data.data) || (cls.loading && !cls.data)) return <Spinner />;
  if (data.error || cls.error) return <ErrorAlert error={data.error ?? cls.error} />;
  const { cards, students } = data.data!;
  const without = students.filter((s) => s.cardNumber === null);
  const c = cls.data!.class;

  const generate = async () => {
    setBusy(true);
    try {
      const r = await api.post<CardsData & { created: number }>(`/api/classes/${classId}/cards/generate`, { spares });
      data.setData(r);
      toast(r.created ? `${r.created} card${r.created === 1 ? '' : 's'} created. Print them next.` : 'Every student already has a card.');
      setSpares(0);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead
        crumb={{ to: '/teacher/cards', label: 'QR Response Cards' }}
        title={`Response cards: ${c.name}`}
        subtitle="One card per student. The number on the card stays the same if you replace it."
        actions={
          cards.length > 0 && (
            <Button variant="primary" icon="print" onClick={() => setPrinting('all')}>
              Print class set
            </Button>
          )
        }
      />
      {(without.length > 0 || cards.length === 0) && (
        <section className="card card-pad stack" style={{ marginBottom: 16 }}>
          <div className="row">
            <h2 style={{ flex: 1 }}>{cards.length === 0 ? 'Create cards for this class' : `${without.length} student${without.length === 1 ? ' has' : 's have'} no card`}</h2>
            <HelpTip
              title="Response cards"
              what="Printed cards that let students answer without a phone or computer."
              when="Use them when students do not have devices, or for quick checks without unlocking devices."
              how="Create the cards, print them, and hand each student their card. Students hold up the card with their answer at the top; you scan the room from your paired phone."
              manual="cards"
            />
          </div>
          {without.length > 0 && cards.length > 0 && <p className="small muted">{without.map((s) => s.name).join(', ')}</p>}
          <div className="row wrap">
            <label className="row small">
              Spare cards
              <input className="input" type="number" min={0} max={20} style={{ width: 80 }} value={spares} onChange={(e) => setSpares(Math.max(0, Math.min(20, Number(e.target.value))))} />
            </label>
            <Button variant="primary" icon="plus" loading={busy} onClick={generate}>
              {cards.length === 0 ? `Create ${students.length} card${students.length === 1 ? '' : 's'}` : 'Create missing cards'}
            </Button>
          </div>
          <p className="tiny muted">Spare cards have no student yet. Give one out when a new student joins or a card is lost.</p>
        </section>
      )}
      {cards.length > 0 && (
        <section className="card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 70 }}>Card</th>
                  <th>Student</th>
                  <th>Code</th>
                  <th className="actions">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {cards.map((k) => (
                  <tr key={k.id}>
                    <td>
                      <span className="order-num" style={{ width: 32, height: 32, fontSize: 15 }}>
                        {k.number}
                      </span>
                    </td>
                    <td>
                      <select
                        className="input"
                        style={{ maxWidth: 260, height: 34 }}
                        aria-label={`Student for card ${k.number}`}
                        value={k.studentId ?? ''}
                        onChange={async (e) => {
                          try {
                            data.setData(await api.patch<CardsData>(`/api/classes/${classId}/cards/${k.id}`, { studentId: e.target.value ? Number(e.target.value) : null }));
                            toast(`Card ${k.number} updated`);
                          } catch (err) {
                            toast((err as Error).message, 'error');
                          }
                        }}
                      >
                        <option value="">Spare (no student)</option>
                        {students.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                            {s.cardNumber && s.cardNumber !== k.number ? ` (has card ${s.cardNumber})` : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="mono small muted">{k.code}</td>
                    <td className="actions">
                      <Button size="sm" variant="ghost" icon="print" onClick={() => setPrinting([k.id])}>
                        Print
                      </Button>
                      <Button size="sm" variant="ghost" icon="refresh" onClick={() => setReplacing(k)}>
                        Replace lost card
                      </Button>
                      <Button size="sm" variant="ghost" icon="trash" aria-label={`Remove card ${k.number}`} title="Remove card" onClick={() => setRemoving(k)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {printing && <PrintModal classId={classId} ids={printing === 'all' ? undefined : printing} onClose={() => setPrinting(null)} />}
      {replacing && (
        <ConfirmModal
          title={`Replace card ${replacing.number}?`}
          message={`The old card ${replacing.number} stops working straight away, so a lost card cannot be used by someone else. A new card ${replacing.number} is made for ${replacing.studentName ?? 'this spare'}. Print it next.`}
          confirmLabel="Replace and print"
          onClose={() => setReplacing(null)}
          onConfirm={async () => {
            const r = await api.post<CardsData & { cardId: number }>(`/api/classes/${classId}/cards/${replacing.id}/replace`);
            data.setData(r);
            setTimeout(() => setPrinting([r.cardId]));
          }}
        />
      )}
      {removing && (
        <ConfirmModal
          title={`Remove card ${removing.number}?`}
          message="The card stops working. Past answers are kept."
          confirmLabel="Remove card"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            data.setData(await api.del<CardsData>(`/api/classes/${classId}/cards/${removing.id}`));
          }}
        />
      )}
    </>
  );
}
