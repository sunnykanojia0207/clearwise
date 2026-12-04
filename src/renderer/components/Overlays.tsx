import { useEffect, useRef } from 'react';
import { usePresence } from '../lib/hooks';
import { Toaster } from 'sonner';
import { CheckCircle2, Info, XCircle } from './icons';
import { useStore } from '../lib/store';
import { Button } from './ui';

export function ConfirmSheet() {
  const { confirmState } = useStore();
  // Keep the last sheet's content while its exit animation plays.
  const lastState = useRef(confirmState);
  if (confirmState) lastState.current = confirmState;
  const { mounted, closing } = usePresence(!!confirmState);
  const sheet = confirmState ?? lastState.current;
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

  if (!mounted || !sheet) return null;
  return (
    <div className={`backdrop ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && confirmState?.resolve(false)}>
      <div className="sheet" role="alertdialog" aria-modal="true" aria-labelledby="sheet-title" aria-describedby="sheet-body">
        <h2 id="sheet-title" className="t-title3">
          {sheet.title}
        </h2>
        <div id="sheet-body" className="c-2">
          {sheet.message}
        </div>
        <div className="sheet-actions">
          <Button ref={cancelRef} size="md" onClick={() => confirmState?.resolve(false)}>
            Cancel
          </Button>
          <Button ref={confirmRef} size="md" variant={sheet.destructive ? 'destructive' : 'primary'} onClick={() => confirmState?.resolve(true)}>
            {sheet.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Notifications (Sonner), styled with the app's tokens in styles.css. */
export function Toasts() {
  return (
    <Toaster
      // Top-right, under the title bar: bottom-right would cover the action bar's buttons.
      position="top-right"
      offset={{ top: 66, right: 24 }}
      gap={10}
      visibleToasts={3}
      theme="system"
      icons={{
        success: <CheckCircle2 size={18} weight="fill" className="c-green" />,
        error: <XCircle size={18} weight="fill" className="c-red" />,
        info: <Info size={18} weight="fill" className="c-accent" />,
      }}
      toastOptions={{ className: 'cw-toast' }}
    />
  );
}
