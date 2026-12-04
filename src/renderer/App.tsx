import { useEffect, useState, type ReactNode } from 'react';
import { IconContext } from '@phosphor-icons/react';
import { MotionConfig } from 'motion/react';
import { api } from './lib/api';
import { PageActiveContext } from './lib/hooks';
import { StoreProvider, useStore } from './lib/store';
import { Sidebar, type PageId } from './components/Shell';
import { ConfirmSheet, Toasts } from './components/Overlays';
import { Overview } from './pages/Overview';
import { JunkPage } from './pages/Junk';
import { DeveloperPage } from './pages/Developer';
import { LargeFilesPage } from './pages/LargeFiles';
import { StartupPage } from './pages/Startup';
import { ActivityPage } from './pages/Activity';
import { AppsPage } from './pages/Apps';
import { TidyPage } from './pages/Tidy';
import { PrivacyPage } from './pages/Privacy';
import { GpuPage } from './pages/Gpu';
import { StoragePage } from './pages/Storage';
import { HardwarePage } from './pages/Hardware';
import { UpdatesPage } from './pages/Updates';
import { SettingsPage } from './pages/Settings';
import { RecoverPage } from './pages/Recover';
import { CommandPalette } from './components/CommandPalette';
import { NetworkPage } from './pages/Network';
import { PerformancePage } from './pages/Performance';

function Layout() {
  const [page, setPage] = useState<PageId>('overview');
  const [palette, setPalette] = useState(false);
  // Pages opened once stay mounted (hidden when not shown) so work in progress survives switching.
  const [visited, setVisited] = useState<PageId[]>(['overview']);
  useEffect(() => setVisited((v) => (v.includes(page) ? v : [...v, page])), [page]);
  const { setIsAdmin, setMemo } = useStore();

  const go = (p: PageId, action?: string) => {
    setPage(p);
    if (action === 'check') setMemo('autoCheck', Date.now());
  };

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
            {renderPage(id, setPage)}
          </div>
        </PageActiveContext.Provider>
      ))}
      <CommandPalette open={palette} onClose={() => setPalette(false)} go={go} />
      <ConfirmSheet />
      <Toasts />
    </div>
  );
}

function renderPage(id: PageId, go: (p: PageId) => void): ReactNode {
  switch (id) {
    case 'overview': return <Overview go={go} />;
    case 'storage': return <StoragePage />;
    case 'updates': return <UpdatesPage />;
    case 'settings': return <SettingsPage />;
    case 'recover': return <RecoverPage />;
    case 'hardware': return <HardwarePage />;
    case 'junk': return <JunkPage />;
    case 'developer': return <DeveloperPage />;
    case 'large': return <LargeFilesPage />;
    case 'tidy': return <TidyPage />;
    case 'apps': return <AppsPage />;
    case 'activity': return <ActivityPage />;
    case 'privacy': return <PrivacyPage />;
    case 'gpu': return <GpuPage />;
    case 'startup': return <StartupPage />;
    case 'network': return <NetworkPage />;
    case 'performance': return <PerformancePage />;
  }
}

export function App() {
  return (
    <IconContext.Provider value={{ weight: 'regular', mirrored: false }}>
      {/* Follows Windows' "Animation effects" setting. */}
      <MotionConfig reducedMotion="user">
        <StoreProvider>
          <Layout />
        </StoreProvider>
      </MotionConfig>
    </IconContext.Provider>
  );
}
