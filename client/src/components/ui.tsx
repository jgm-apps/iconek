import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from './Icon';
import { formatClass, formatTag } from '../api';

/* ───────── Toasts ───────── */
interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}
const ToastCtx = createContext<(text: string, kind?: Toast['kind']) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* ───────── Buttons ───────── */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'danger' | 'ghost' | 'default';
  size?: 'sm' | 'lg';
  icon?: IconName;
  loading?: boolean;
  block?: boolean;
};
export function Button({ variant = 'default', size, icon, loading, block, children, className = '', ...rest }: BtnProps) {
  const cls = [
    'btn',
    variant !== 'default' && `btn-${variant}`,
    size && `btn-${size}`,
    block && 'btn-block',
    !children && 'icon-btn',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button className={cls} disabled={loading || rest.disabled} {...rest}>
      {loading ? <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> : icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}

/* ───────── Modal ───────── */
export function Modal({
  title,
  description,
  children,
  footer,
  onClose,
  wide,
  xl,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onClose(): void;
  wide?: boolean;
  xl?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const id = useId();
  useEffect(() => {
    // Remember where focus was, move it into the dialog, and give it back on close.
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input, select, textarea, button:not(.modal-x)')?.focus();
    const topmost = () => {
      const all = document.querySelectorAll('.modal');
      return all[all.length - 1] === ref.current;
    };
    const onKey = (e: KeyboardEvent) => {
      if (!topmost()) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      } else if (e.key === 'Tab' && ref.current) {
        // Keep keyboard focus inside the dialog.
        const f = [...ref.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), math-field')].filter(
          (el) => el.offsetParent !== null,
        );
        if (!f.length) return;
        const first = f[0],
          last = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === first || !ref.current.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !ref.current.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${xl ? 'xl' : wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={description ? `${id}-d` : undefined} ref={ref}>
        <div className="modal-head">
          <div style={{ flex: 1 }}>
            <h2 id={`${id}-t`}>{title}</h2>
            {description && <p id={`${id}-d`}>{description}</p>}
          </div>
          <button className="btn btn-ghost btn-sm icon-btn modal-x" onClick={onClose} aria-label="Close">
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmModal({
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm(): Promise<void> | void;
  onClose(): void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p>{message}</p>
    </Modal>
  );
}

/* ───────── Misc ───────── */
export function ErrorAlert({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return (
    <div className="alert alert-error" role="alert">
      {error}
    </div>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="center-fill">
      <div className="row muted">
        <span className="spinner" /> {label}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="tile-icon">
        <Icon name={icon} size={22} />
      </div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function PageHead({ title, subtitle, actions, crumb }: { title: string; subtitle?: ReactNode; actions?: ReactNode; crumb?: { to: string; label: string } }) {
  return (
    <div className="page-head">
      <div>
        {crumb && (
          <Link className="crumb" to={crumb.to}>
            <Icon name="chevronLeft" size={14} /> {crumb.label}
          </Link>
        )}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="row wrap">{actions}</div>}
    </div>
  );
}

/**
 * Contextual help: what the feature does, when to use it, how, an example, and a link to the manual.
 */
export function HelpTip({
  title,
  what,
  when,
  how,
  example,
  manual,
}: {
  title: string;
  what: string;
  when: string;
  how: string;
  example?: string;
  manual?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <span className="help-tip" ref={ref}>
      <button type="button" aria-label={`Help: ${title}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        ?
      </button>
      {open && (
        <div className="help-pop" role="dialog" aria-label={title}>
          <h4>{title}</h4>
          <dl>
            <dt>What it does</dt>
            <dd>{what}</dd>
            <dt>When to use it</dt>
            <dd>{when}</dd>
            <dt>How</dt>
            <dd>{how}</dd>
            {example && (
              <>
                <dt>Example</dt>
                <dd>{example}</dd>
              </>
            )}
          </dl>
          {manual && (
            <p style={{ marginTop: 10 }}>
              <Link to={`/help#${manual}`} onClick={() => setOpen(false)}>
                Read more in the user manual →
              </Link>
            </p>
          )}
        </div>
      )}
    </span>
  );
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn()
      .then((d) => live && (setData(d), setError(null)))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1), setData };
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const toast = useToast();
  return (
    <Button
      size="sm"
      icon="copy"
      onClick={() =>
        navigator.clipboard
          .writeText(text)
          .then(() => toast('Copied to clipboard'))
          .catch(() => toast('Could not copy. Select the text and copy it manually.', 'error'))
      }
    >
      {label}
    </Button>
  );
}

export function DocThumb({ format }: { format: string }) {
  return <div className={`doc-thumb ${formatClass(format)}`}>{formatTag(format)}</div>;
}
