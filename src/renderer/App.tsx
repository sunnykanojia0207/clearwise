import { useEffect, useState } from 'react';
import { IconContext } from '@phosphor-icons/react';
import { api } from './lib/api';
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
import { NetworkPage } from './pages/Network';
import { PerformancePage } from './pages/Performance';

function Layout() {
  const [page, setPage] = useState<PageId>('overview');
  const { setIsAdmin } = useStore();

  useEffect(() => {
    api.app.isAdmin().then(setIsAdmin, () => setIsAdmin(false));
  }, [setIsAdmin]);

  return (
    <div className="app">
      <Sidebar page={page} go={setPage} />
      {page === 'overview' && <Overview go={setPage} />}
      {page === 'storage' && <StoragePage />}
      {page === 'hardware' && <HardwarePage />}
      {page === 'junk' && <JunkPage />}
      {page === 'developer' && <DeveloperPage />}
      {page === 'large' && <LargeFilesPage />}
      {page === 'tidy' && <TidyPage />}
      {page === 'apps' && <AppsPage />}
      {page === 'activity' && <ActivityPage />}
      {page === 'privacy' && <PrivacyPage />}
      {page === 'gpu' && <GpuPage />}
      {page === 'startup' && <StartupPage />}
      {page === 'network' && <NetworkPage />}
      {page === 'performance' && <PerformancePage />}
      <ConfirmSheet />
      <Toasts />
    </div>
  );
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
