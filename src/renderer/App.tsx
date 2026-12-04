import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { IconContext } from '@phosphor-icons/react';
import { api } from './lib/api';
import { PageActiveContext } from './lib/hooks';
import { StoreProvider, useStore } from './lib/store';
import { Sidebar, type PageId } from './components/Shell';
import { ConfirmSheet, Toasts } from './components/Overlays';
import { Overview } from './pages/Overview';

/**
 * Only Home is in the startup bundle. Every other page (and search) is its
 * own chunk: loaded on first visit, and also fetched in the background once
 * the window has painted and the app is idle, so switching stays instant.
 */
const load = <K extends string>(importer: () => Promise<Record<K, ComponentType>>, name: K) => {
  const Comp = lazy(() => importer().then((m) => ({ default: m[name] })));
  return { Comp, prefetch: importer };
};

const PAGES: Record<Exclude<PageId, 'overview'>, ReturnType<typeof load>> = {
  storage: load(() => import('./pages/Storage'), 'StoragePage'),
  junk: load(() => import('./pages/Junk'), 'JunkPage'),
  large: load(() => import('./pages/LargeFiles'), 'LargeFilesPage'),
  tidy: load(() => import('./pages/Tidy'), 'TidyPage'),
  apps: load(() => import('./pages/Apps'), 'AppsPage'),
  developer: load(() => import('./pages/Developer'), 'DeveloperPage'),
  activity: load(() => import('./pages/Activity'), 'ActivityPage'),
  gpu: load(() => import('./pages/Gpu'), 'GpuPage'),
  updates: load(() => import('./pages/Updates'), 'UpdatesPage'),
  startup: load(() => import('./pages/Startup'), 'StartupPage'),
  network: load(() => import('./pages/Network'), 'NetworkPage'),
  performance: load(() => import('./pages/Performance'), 'PerformancePage'),
  hardware: load(() => import('./pages/Hardware'), 'HardwarePage'),
  recover: load(() => import('./pages/Recover'), 'RecoverPage'),
  privacy: load(() => import('./pages/Privacy'), 'PrivacyPage'),
  settings: load(() => import('./pages/Settings'), 'SettingsPage'),
};
const importPalette = () => import('./components/CommandPalette');
const CommandPalette = lazy(() => importPalette().then((m) => ({ default: m.CommandPalette })));

/** Fetches the remaining chunks one at a time while the app is idle. */
function prefetchAll() {
  const queue: (() => Promise<unknown>)[] = [...Object.values(PAGES).map((p) => p.prefetch), importPalette];
  const idle = (cb: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(cb, { timeout: 2000 }) : setTimeout(cb, 200));
  const next = () => {
    const job = queue.shift();
    if (job) idle(() => void job().catch(() => undefined).finally(next));
  };
  next();
}

/** Shown for the instant a page's chunk is still loading. */
function PageLoading() {
  return (
    <main className="main">
      <div className="scroll">
        <div className="page">
          <span className="skel" style={{ width: 220, height: 34, marginTop: 4 }} />
          <span className="skel" style={{ width: '60%', height: 14 }} />
          <span className="skel" style={{ height: 160, borderRadius: 18 }} />
        </div>
      </div>
    </main>
  );
}

function Layout() {
  const [page, setPage] = useState<PageId>('overview');
  const [palette, setPalette] = useState(false);
  const [paletteUsed, setPaletteUsed] = useState(false);
  // Pages opened once stay mounted (hidden when not shown) so work in progress survives switching.
  const [visited, setVisited] = useState<PageId[]>(['overview']);
  useEffect(() => setVisited((v) => (v.includes(page) ? v : [...v, page])), [page]);
  useEffect(() => {
    if (palette) setPaletteUsed(true);
  }, [palette]);
  const { setIsAdmin, setMemo } = useStore();

  const go = (p: PageId, action?: string) => {
    setPage(p);
    if (action === 'check') setMemo('autoCheck', Date.now());
  };

  // After the first paint, quietly fetch the other pages so they open instantly.
  useEffect(() => {
    const t = setTimeout(prefetchAll, 1200);
    return () => clearTimeout(t);
  }, []);

  // Ctrl+K opens search from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The tray and notifications can open a page.
  useEffect(() => api.onNavigate((e) => go(e.page as PageId, e.action)), []);

  useEffect(() => {
    api.app.isAdmin().then(setIsAdmin, () => setIsAdmin(false));
  }, [setIsAdmin]);

  return (
    <div className="app">
      <Sidebar page={page} go={setPage} onSearch={() => setPalette(true)} />
      {visited.map((id) => (
        <PageActiveContext.Provider key={id} value={id === page}>
          <div className="page-slot" hidden={id !== page}>
            <Suspense fallback={<PageLoading />}>{renderPage(id, setPage)}</Suspense>
          </div>
        </PageActiveContext.Provider>
      ))}
      {paletteUsed && (
        <Suspense fallback={null}>
          <CommandPalette open={palette} onClose={() => setPalette(false)} go={go} />
        </Suspense>
      )}
      <ConfirmSheet />
      <Toasts />
    </div>
  );
}

function renderPage(id: PageId, go: (p: PageId) => void): ReactNode {
  if (id === 'overview') return <Overview go={go} />;
  const { Comp } = PAGES[id];
  return <Comp />;
}

export function App() {
  return (
    <IconContext.Provider value={{ weight: 'regular', mirrored: false }}>
      <StoreProvider>
        <Layout />
      </StoreProvider>
    </IconContext.Provider>
  );
}
