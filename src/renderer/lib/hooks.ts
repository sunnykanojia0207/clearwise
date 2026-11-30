import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { ProgressEvent } from '../../shared/types';

export type AsyncState<T> =
  | { status: 'idle'; data?: undefined; error?: undefined }
  | { status: 'loading'; data?: T; error?: undefined }
  | { status: 'success'; data: T; error?: undefined }
  | { status: 'error'; data?: T; error: string };

/** Runs an async loader; keeps the previous data while reloading. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = [], auto = true) {
  const [state, setState] = useState<AsyncState<T>>({ status: 'idle' });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(async () => {
    setState((s) => ({ status: 'loading', data: s.data }));
    try {
      const data = await fnRef.current();
      setState({ status: 'success', data });
      return data;
    } catch (e) {
      setState((s) => ({ status: 'error', data: s.data, error: errorText(e) }));
      return undefined;
    }
  }, []);
  useEffect(() => {
    if (auto) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return [state, run, setState] as const;
}

export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  // Strip Electron's IPC prefix: "Error invoking remote method 'x': Error: ..."
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
}

export function useProgress(task: ProgressEvent['task'] | ProgressEvent['task'][], scope?: 'main' | 'dev') {
  const [ev, setEv] = useState<ProgressEvent | null>(null);
  const tasks = Array.isArray(task) ? task : [task];
  const key = tasks.join(',');
  useEffect(() => {
    return api.onProgress((e) => {
      if (tasks.includes(e.task) && (!scope || !e.scope || e.scope === scope)) setEv(e);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, scope]);
  return [ev, setEv] as const;
}

/**
 * Pages stay mounted after their first visit so running work (Check my PC,
 * scans, searches) survives switching pages. This tells a page whether it is
 * the one on screen, so live refreshes pause while it is hidden.
 */
export const PageActiveContext = createContext(true);
export const usePageActive = () => useContext(PageActiveContext);

/** Repeats `fn` every `ms` while the page is on screen (and once when it comes back). */
export function useInterval(fn: () => void, ms: number | null) {
  const ref = useRef(fn);
  ref.current = fn;
  const active = usePageActive();
  useEffect(() => {
    if (ms == null || !active) return;
    ref.current();
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms, active]);
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Animates a number toward its target (ease-out), for scan results. */
export function useCountUp(target: number, duration = 700) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (reduceMotion()) {
      setValue(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(a + (target - a) * eased);
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}
