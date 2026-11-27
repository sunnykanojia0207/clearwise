import { useEffect, useRef } from 'react';
import { CheckCircle2, Info, XCircle } from './icons';
import { useStore } from '../lib/store';
import { Button } from './ui';

export function ConfirmSheet() {
  const { confirmState } = useStore();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const lastFocus = useRef<Element | null>(null);

  useEffect(() => {
    if (!confirmState) return;
    lastFocus.current = document.activeElement;
    // Destructive sheets focus Cancel so Enter never deletes by accident.
    (confirmState.destructive ? cancelRef : confirmRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') confirmState.resolve(false);
      if (e.key === 'Tab') {
        const order = [cancelRef.current, confirmRef.current].filter(Boolean) as HTMLElement[];
        const i = order.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        order[(i + (e.shiftKey ? -1 : 1) + order.length) % order.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      (lastFocus.current as HTMLElement | null)?.focus?.();
    };
  }, [confirmState]);

  if (!confirmState) return null;
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && confirmState.resolve(false)}>
      <div className="sheet" role="alertdialog" aria-modal="true" aria-labelledby="sheet-title" aria-describedby="sheet-body">
        <h2 id="sheet-title" className="t-title3">
          {confirmState.title}
        </h2>
        <div id="sheet-body" className="c-2">
          {confirmState.message}
        </div>
        <div className="sheet-actions">
          <Button ref={cancelRef} size="md" onClick={() => confirmState.resolve(false)}>
            Cancel
          </Button>
          <Button ref={confirmRef} size="md" variant={confirmState.destructive ? 'destructive' : 'primary'} onClick={() => confirmState.resolve(true)}>
            {confirmState.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.tone === 'success' ? (
            <CheckCircle2 size={18} className="c-green" aria-hidden />
          ) : t.tone === 'error' ? (
            <XCircle size={18} className="c-red" aria-hidden />
          ) : (
            <Info size={18} className="c-accent" aria-hidden />
          )}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
