import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { RotateCcw, Circuitry, Activity, AppWindow, RefreshCw, SlidersHorizontal, Search, Code2, Cpu, Gauge, Layers, ShieldCheck, Monitor, HardDrive, LayoutGrid, Power, Sparkles, Wifi, type IconType } from './icons';
import { formatBytes } from '../../shared/format';
import { useStore } from '../lib/store';
import { Switch } from './ui';
import { Logo } from './Logo';

export type PageId = 'recover' | 'updates' | 'settings' | 'hardware' | 'storage' | 'gpu' | 'overview' | 'junk' | 'developer' | 'large' | 'tidy' | 'apps' | 'activity' | 'startup' | 'network' | 'performance' | 'privacy';

export const NAV: { section: string; items: { id: PageId; label: string; icon: IconType; tone: string; advanced?: boolean }[] }[] = [
  { section: '', items: [{ id: 'overview', label: 'Home', icon: LayoutGrid, tone: 'gray' }] },
  {
    section: 'Clean up',
    items: [
      { id: 'storage', label: 'Storage', icon: HardDrive, tone: 'gray' },
      { id: 'junk', label: 'Junk files', icon: Sparkles, tone: 'blue' },
      { id: 'developer', label: 'Developer files', icon: Code2, tone: 'indigo', advanced: true },
      { id: 'large', label: 'Big files', icon: HardDrive, tone: 'orange' },
      { id: 'tidy', label: 'Duplicate files', icon: Layers, tone: 'gray' },
      { id: 'apps', label: 'Apps', icon: AppWindow, tone: 'gray' },
    ],
  },
  {
    section: 'Speed up',
    items: [
      { id: 'activity', label: 'What’s running', icon: Activity, tone: 'purple' },
      { id: 'gpu', label: 'Graphics', icon: Monitor, tone: 'gray' },
      { id: 'updates', label: 'Windows updates', icon: RefreshCw, tone: 'gray' },
      { id: 'startup', label: 'Startup apps', icon: Power, tone: 'green' },
      { id: 'network', label: 'Internet', icon: Wifi, tone: 'teal' },
      { id: 'performance', label: 'Speed & health', icon: Gauge, tone: 'red' },
    ],
  },
  {
    section: 'Your PC',
    items: [{ id: 'hardware', label: 'Hardware', icon: Circuitry, tone: 'gray' }],
  },
  {
    section: 'Protect',
    items: [
      { id: 'recover', label: 'Recover files', icon: RotateCcw, tone: 'gray' },
      { id: 'privacy', label: 'Privacy', icon: ShieldCheck, tone: 'gray' },
      { id: 'settings', label: 'Settings', icon: SlidersHorizontal, tone: 'gray' },
    ],
  },
];

export function Sidebar({ page, go, onSearch }: { page: PageId; go: (p: PageId) => void; onSearch: () => void }) {
  const { junk, isAdmin, advanced, setAdvanced } = useStore();
  const junkTotal = Object.values(junk.results)
    .filter((r) => r.group !== 'developer')
    .reduce((a, r) => a + (r.bytes ?? 0), 0);
  const devTotal = Object.values(junk.results)
    .filter((r) => r.group === 'developer')
    .reduce((a, r) => a + (r.bytes ?? 0), 0);
  // One highlight that glides to the active item (CSS transform, always lands exactly).
  const navRef = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = navRef.current?.querySelector<HTMLElement>('.nav-item[aria-current="page"]');
    setPill(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
  }, [page, advanced]);

  const meta: Partial<Record<PageId, string>> = {
    junk: junkTotal > 0 ? formatBytes(junkTotal) : undefined,
    developer: devTotal > 0 ? formatBytes(devTotal) : undefined,
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <span className="brand-logo" aria-hidden>
          <Logo size={26} />
        </span>
        <span className="brand-name">Clearwise</span>
      </div>
      <button className="nav-search" onClick={onSearch} aria-label="Search Clearwise (Ctrl+K)">
        <Search size={14} aria-hidden /> <span>Search</span> <kbd>Ctrl K</kbd>
      </button>
      <nav className="nav" aria-label="Sections" ref={navRef}>
        {pill && <span className="nav-pill" aria-hidden style={{ transform: `translateY(${pill.top}px)`, height: pill.height }} />}
        {NAV.map((s) => (
          <div key={s.section || 'top'}>
            {s.section && <div className="nav-section">{s.section}</div>}
            {s.items.filter((it) => advanced || !it.advanced).map((it) => (
              <button key={it.id} className="nav-item" aria-current={page === it.id ? 'page' : undefined} onClick={() => go(it.id)}>
                <span className="nav-icon" aria-hidden>
                  <it.icon size={17} weight={page === it.id ? 'fill' : 'regular'} />
                </span>
                <span className="nav-label">{it.label}</span>
                {meta[it.id] && <span className="nav-meta num">{meta[it.id]}</span>}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-foot">
        <label className="adv-toggle">
          <span>
            <span className="t-callout" style={{ display: 'block', fontWeight: 540, color: 'var(--text)' }}>Advanced tools</span>
            <span className="t-caption c-3">{advanced ? 'Showing technical options' : 'Off: simple view'}</span>
          </span>
          <Switch checked={advanced} onChange={setAdvanced} label="Show advanced tools" />
        </label>
        <div className="t-caption c-3" style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 10 }}>
          <Cpu size={12} aria-hidden />
          {isAdmin == null ? 'Checking permissions…' : isAdmin ? 'Running as administrator' : 'Asks before system changes'}
        </div>
      </div>
    </aside>
  );
}

/**
 * Page frame with an Apple-style large title: the big title scrolls away and
 * a compact one fades into the frosted toolbar. Content scrolls under it.
 */
export function PageShell({ title, largeTitle, actions, children }: { title: string; largeTitle?: string; actions?: ReactNode; children: ReactNode }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setScrolled(el.scrollTop > 34);
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <main className="main" data-scrolled={scrolled || undefined}>
      <header className="toolbar">
        <div className="toolbar-title" aria-hidden>
          {title}
        </div>
        {actions && <div className="toolbar-actions">{actions}</div>}
      </header>
      <div className="scroll" ref={scrollRef}>
        <div className="page">
          <h1 className="page-title">{largeTitle ?? title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}
