import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/ui';

export const userTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

/** Builds a download link for a report endpoint in the given format. */
export function exportUrl(base: string, params: Record<string, string | null | undefined>, format: 'csv' | 'xlsx' | 'pdf', table?: string) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  q.set('tz', userTimeZone());
  q.set('format', format);
  if (table) q.set('table', table);
  return `${base}?${q}`;
}

/** “Export” button with Excel, PDF and CSV choices. */
export function ExportMenu({ base, params = {}, csvTable, csvLabel }: { base: string; params?: Record<string, string | null | undefined>; csvTable?: string; csvLabel?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const items: [string, string, string, 'csv' | 'xlsx' | 'pdf', string?][] = [
    ['Excel workbook (.xlsx)', 'Every table on its own sheet', 'sheet', 'xlsx'],
    ['PDF document', 'To print or share', 'file', 'pdf'],
    [`Spreadsheet (.csv)${csvLabel ? `: ${csvLabel}` : ''}`, 'One table, for any spreadsheet app', 'download', 'csv', csvTable],
  ];
  return (
    <div className="export-menu" ref={ref}>
      <Button icon="download" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Export
      </Button>
      {open && (
        <div className="export-pop" role="menu">
          {items.map(([label, hint, icon, fmt, table]) => (
            <a key={fmt} role="menuitem" href={exportUrl(base, params, fmt, table)} download onClick={() => setOpen(false)}>
              <Icon name={icon as never} size={18} />
              <span>
                <b>{label}</b>
                <small>{hint}</small>
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
