import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui';
import { usePdf, type PdfDoc } from './pdf';

const textCache = new Map<string, Promise<string[]>>();

function pageTexts(doc: PdfDoc, key: string) {
  let p = textCache.get(key);
  if (!p) {
    p = (async () => {
      const out: string[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        out.push(
          (tc.items as { str?: string; hasEOL?: boolean }[])
            .map((it) => (it.str ?? '') + (it.hasEOL ? '\n' : ''))
            .join('')
            .replace(/[ \t]+/g, ' '),
        );
      }
      return out;
    })();
    textCache.set(key, p);
  }
  return p;
}

interface Hit {
  page: number;
  before: string;
  match: string;
  after: string;
}

/** Find text in the presented document and jump to the page. */
export function SearchPopover({ fileUrl, onGo, onClose }: { fileUrl: string; onGo(page: number): void; onClose(): void }) {
  const { doc } = usePdf(fileUrl);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    setTimeout(() => document.addEventListener('mousedown', close));
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [onClose]);

  const run = async () => {
    if (!doc || !q.trim()) return;
    setBusy(true);
    const texts = await pageTexts(doc, fileUrl);
    const needle = q.trim().toLowerCase();
    const found: Hit[] = [];
    texts.forEach((t, i) => {
      const lower = t.toLowerCase();
      let idx = lower.indexOf(needle);
      let perPage = 0;
      while (idx >= 0 && perPage < 3) {
        found.push({
          page: i + 1,
          before: t.slice(Math.max(0, idx - 40), idx).replace(/\s+/g, ' '),
          match: t.slice(idx, idx + needle.length),
          after: t.slice(idx + needle.length, idx + needle.length + 50).replace(/\s+/g, ' '),
        });
        perPage++;
        idx = lower.indexOf(needle, idx + needle.length);
      }
    });
    setHits(found);
    setBusy(false);
  };

  return (
    <div className="search-pop" ref={ref} role="dialog" aria-label="Find in document">
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input className="input" autoFocus placeholder="Find text in this document" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search text" />
        <Button variant="primary" type="submit" loading={busy} disabled={!doc}>
          Find
        </Button>
      </form>
      {hits && (
        <ul>
          {hits.length === 0 && <li className="small muted" style={{ padding: 8 }}>No matches. Scanned documents and text inside images cannot be searched.</li>}
          {hits.map((h, i) => (
            <li key={i}>
              <button
                onClick={() => {
                  onGo(h.page);
                  onClose();
                }}
              >
                <b>Page {h.page}</b> · …{h.before}
                <mark>{h.match}</mark>
                {h.after}…
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
