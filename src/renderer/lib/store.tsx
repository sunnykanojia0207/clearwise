import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { toast as sonner } from 'sonner';
import { api } from './api';
import { errorText } from './hooks';
import type { ActionResult, CategoryInfo, CategoryScan, CleanSummary } from '../../shared/types';

/* ------------------------------------------------------------------ Toasts */
export type ToastTone = 'success' | 'error' | 'info';

/* -------------------------------------------------------------- Confirm UI */
export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
}

/* ------------------------------------------------------------- Junk state */
export type JunkPhase = 'idle' | 'scanning' | 'ready' | 'cleaning' | 'cleaned' | 'error';

export type Scope = 'main' | 'dev';
export interface ScopeState {
  phase: JunkPhase;
  lastClean: CleanSummary | null;
  error: string | null;
}
interface JunkState {
  categories: CategoryInfo[];
  results: Record<string, CategoryScan>;
  selected: Set<string>;
  /** System Junk and Developer caches scan and clean independently. */
  main: ScopeState;
  dev: ScopeState;
}

const patch =
  (scope: Scope, p: Partial<ScopeState>) =>
  (s: JunkState): JunkState => ({ ...s, [scope]: { ...s[scope], ...p } });

interface Ctx {
  toast: (text: string, tone?: ToastTone) => void;
  report: (r: ActionResult) => void;
  confirm: (o: ConfirmOptions) => Promise<boolean>;
  confirmState: (ConfirmOptions & { resolve: (v: boolean) => void }) | null;
  junk: JunkState;
  scanJunk: (scope?: Scope) => Promise<CategoryScan[]>;
  cleanJunk: (ids: string[], scope?: Scope) => Promise<CleanSummary | null>;
  toggleJunk: (id: string, on?: boolean) => void;
  setJunkSelection: (ids: string[], on: boolean) => void;
  isAdmin: boolean | null;
  setIsAdmin: (v: boolean) => void;
  /** Shows technical tools (developer files, DNS, network reset…). Off by default. */
  advanced: boolean;
  setAdvanced: (v: boolean) => void;
  /** Small cross-page cache (e.g. the last PC check) so results survive navigation. */
  memo: Record<string, unknown>;
  setMemo: (key: string, value: unknown) => void;
}

const StoreContext = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  // Notifications are rendered by Sonner (<Toaster /> in Overlays).
  const toast = useCallback((text: string, tone: ToastTone = 'success') => {
    if (tone === 'error') sonner.error(text, { duration: 6000 });
    else if (tone === 'info') sonner.info(text);
    else sonner.success(text);
  }, []);
  const report = useCallback(
    (r: ActionResult) => {
      if (r.cancelled) toast('Administrator permission was declined. Nothing changed.', 'info');
      else toast(r.message, r.ok ? 'success' : 'error');
    },
    [toast],
  );

  const [confirmState, setConfirmState] = useState<Ctx['confirmState']>(null);
  const confirm = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) =>
        setConfirmState({
          ...o,
          resolve: (v) => {
            setConfirmState(null);
            resolve(v);
          },
        }),
      ),
    [],
  );

  const [junk, setJunk] = useState<JunkState>(() => {
    const idle: ScopeState = { phase: 'idle', lastClean: null, error: null };
    return { categories: [], results: {}, selected: new Set(), main: idle, dev: idle };
  });

  const scanJunk = useCallback(async (scope: Scope = 'main') => {
    try {
      setJunk(patch(scope, { phase: 'scanning', error: null }));
      const categories = await api.junk.list();
      const wanted = categories.filter((c) => (scope === 'dev' ? c.group === 'developer' : c.group !== 'developer'));
      setJunk((s) => ({ ...s, categories }));
      const results = await api.junk.scan(wanted.map((c) => c.id), scope);
      const out = results;
      setJunk((s) => {
        const merged = { ...s.results };
        const selected = new Set(s.selected);
        for (const r of results) {
          merged[r.id] = r;
          const hasContent = r.bytes === null || r.bytes > 0;
          if (r.defaultSelected && hasContent) selected.add(r.id);
          if (!hasContent) selected.delete(r.id);
        }
        return patch(scope, { phase: 'ready' })({ ...s, results: merged, selected });
      });
      return out;
    } catch (e) {
      setJunk(patch(scope, { phase: 'error', error: errorText(e) }));
      return [];
    }
  }, []);

  const cleanJunk = useCallback(async (ids: string[], scope: Scope = 'main') => {
    setJunk(patch(scope, { phase: 'cleaning', error: null }));
    try {
      const summary = await api.junk.clean(ids, scope);
      setJunk((s) => {
        const results = { ...s.results };
        for (const id of ids) {
          const r = results[id];
          if (!r) continue;
          const freed = summary.perItem[id]?.freedBytes ?? 0;
          const declined = summary.adminDeclined && r.requiresAdmin;
          results[id] = { ...r, bytes: declined ? r.bytes : r.bytes === null ? 0 : Math.max(0, r.bytes - freed) };
        }
        const selected = new Set([...s.selected].filter((id) => !ids.includes(id) || (summary.adminDeclined && results[id]?.requiresAdmin)));
        return patch(scope, { phase: 'cleaned', lastClean: summary })({ ...s, results, selected });
      });
      return summary;
    } catch (e) {
      setJunk(patch(scope, { phase: 'error', error: errorText(e) }));
      return null;
    }
  }, []);

  const toggleJunk = useCallback((id: string, on?: boolean) => {
    setJunk((s) => {
      const selected = new Set(s.selected);
      const want = on ?? !selected.has(id);
      if (want) selected.add(id);
      else selected.delete(id);
      return { ...s, selected };
    });
  }, []);

  const setJunkSelection = useCallback((ids: string[], on: boolean) => {
    setJunk((s) => {
      const selected = new Set(s.selected);
      for (const id of ids) {
        if (on) selected.add(id);
        else selected.delete(id);
      }
      return { ...s, selected };
    });
  }, []);

  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [advanced, setAdvancedState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('clearwise.advanced') === '1';
    } catch {
      return false;
    }
  });
  const setAdvanced = useCallback((v: boolean) => {
    setAdvancedState(v);
    try {
      localStorage.setItem('clearwise.advanced', v ? '1' : '0');
    } catch {
      /* storage unavailable: setting lasts for this session */
    }
  }, []);
  const [memo, setMemoState] = useState<Record<string, unknown>>({});
  const setMemo = useCallback((key: string, value: unknown) => setMemoState((m) => ({ ...m, [key]: value })), []);

  const value = useMemo<Ctx>(
    () => ({ toast, report, confirm, confirmState, junk, scanJunk, cleanJunk, toggleJunk, setJunkSelection, isAdmin, setIsAdmin, advanced, setAdvanced, memo, setMemo }),
    [toast, report, confirm, confirmState, junk, scanJunk, cleanJunk, toggleJunk, setJunkSelection, isAdmin, advanced, setAdvanced, memo, setMemo],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Ctx {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore outside StoreProvider');
  return ctx;
}
