import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Toaster } from 'sonner';
import { CheckCircle2, Info, XCircle } from './icons';
import { useStore } from '../lib/store';
import { Button } from './ui';

/** Shared springs so every overlay moves the same way. */
export const SPRING_POP = { type: 'spring', stiffness: 460, damping: 34, mass: 0.8 } as const;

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

  return (
    <AnimatePresence>
      {confirmState && (
        <motion.div
          key="sheet"
          className="backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onMouseDown={(e) => e.target === e.currentTarget && confirmState.resolve(false)}
        >
          <motion.div
            className="sheet"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="sheet-title"
            aria-describedby="sheet-body"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6, transition: { duration: 0.14 } }}
            transition={SPRING_POP}
          >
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
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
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
