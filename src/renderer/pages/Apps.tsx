import { useMemo, useState } from 'react';
import { AppWindow, Info, Package, RefreshCw, Search } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useAsync } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { Badge, Button, Empty, Group, Note, Row, Segmented, SkeletonRows } from '../components/ui';
import { formatBytes, plural, timeAgo } from '../../shared/format';
import type { InstalledApp } from '../../shared/types';

type Sort = 'size' | 'name' | 'date';
type Kind = 'all' | 'desktop' | 'store' | 'unwanted';

export function AppsPage() {
  const { confirm, report, toast } = useStore();
  const [apps, reloadApps] = useAsync(() => api.apps.list(), []);
  const [updates, reloadUpdates] = useAsync(() => api.apps.updates(), []);
  const [sort, setSort] = useState<Sort>('size');
  const [allUpdates, setAllUpdates] = useState(false);
  const [kind, setKind] = useState<Kind>('all');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (apps.data ?? [])
      .filter((a) => kind === 'all' || (kind === 'unwanted' ? !!a.unwanted : a.kind === kind))
      .filter((a) => !q || a.name.toLowerCase().includes(q) || a.publisher.toLowerCase().includes(q))
      .sort((a, b) =>
        sort === 'size' ? (b.sizeBytes ?? -1) - (a.sizeBytes ?? -1) : sort === 'date' ? (b.installDate ?? 0) - (a.installDate ?? 0) : a.name.localeCompare(b.name),
      );
  }, [apps.data, sort, kind, query]);

  const totalSize = (apps.data ?? []).reduce((a, x) => a + (x.sizeBytes ?? 0), 0);

  const uninstall = async (a: InstalledApp) => {
    const ok = await confirm({
      title: `Uninstall ${a.name}?`,
      message:
        a.kind === 'store'
          ? 'The app and its data on this PC are removed. You can reinstall it from the Microsoft Store.'
          : `${a.name}'s own uninstaller opens. Follow its steps to finish.${a.machineWide ? ' Windows asks for administrator permission first.' : ''}`,
      confirmLabel: 'Uninstall',
      destructive: true,
    });
    if (!ok) return;
    setBusy(a.id);
    try {
      report(await api.apps.uninstall(a.id));
      await reloadApps();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(null);
  };

  const update = async (id: string, name: string) => {
    setBusy(`u:${id}`);
    toast(`Updating ${name}. This can take a few minutes.`, 'info');
    try {
      report(await api.apps.update(id));
      await reloadUpdates();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(null);
  };

  const updateAll = async () => {
    for (const u of updates.data?.updates ?? []) await update(u.id, u.name);
  };

  const upd = updates.data;

  return (
    <PageShell
      title="Apps"
      actions={
        <>
          <label className="search-wrap">
            <Search size={14} aria-hidden />
            <input className="search" type="search" placeholder="Search apps" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search apps" />
          </label>
          <Button size="md" className="icon-btn" aria-label="Refresh" disabled={apps.status === 'loading'} onClick={() => { void reloadApps(); void reloadUpdates(); }}>
            <RefreshCw size={15} />
          </Button>
        </>
      }
    >
      <p className="page-intro">Programs you no longer use take space and often run updaters in the background. Updating the rest keeps them fast and secure.</p>

      <Group
        title={upd?.updates.length ? `${plural(upd.updates.length, 'update')} available` : 'Updates'}
        aside={
          upd?.available && upd.updates.length > 1 ? (
            <Button variant="primary" disabled={!!busy} onClick={updateAll}>
              Update all
            </Button>
          ) : undefined
        }
        footer="Updates come from winget, Microsoft's package manager, which downloads from each publisher's official source."
      >
        {updates.status === 'loading' && !upd && <SkeletonRows rows={2} icon={false} label="Checking for updates" />}
        {updates.status === 'error' && <Row title="Couldn't check for updates" sub={updates.error} />}
        {upd && !upd.available && <Row title="winget is not installed" sub="Install “App Installer” from the Microsoft Store to get app updates here." />}
        {upd?.available && upd.updates.length === 0 && <Row title="Everything is up to date" sub="No updates were found for apps winget knows about." />}
        {upd?.updates.slice(0, allUpdates ? undefined : 6).map((u) => (
          <Row
            key={u.id}
            title={<span className="truncate">{u.name}</span>}
            sub={
              <span className="num">
                {u.current} → {u.available} <span className="c-3">{u.id}</span>
              </span>
            }
            aside={
              <Button disabled={!!busy && busy !== `u:${u.id}`} loading={busy === `u:${u.id}`} onClick={() => update(u.id, u.name)}>
                Update
              </Button>
            }
          />
        ))}
        {upd && upd.updates.length > 6 && (
          <Row
            title={
              <Button variant="plain" onClick={() => setAllUpdates((v) => !v)}>
                {allUpdates ? 'Show fewer' : `Show all ${upd.updates.length}`}
              </Button>
            }
          />
        )}
      </Group>

      <Group
        title={apps.data ? `${plural(apps.data.length, 'app')} · ${formatBytes(totalSize)}` : 'Installed apps'}
        aside={
          <>
            <Segmented<Kind> label="Type" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, { value: 'unwanted', label: `Often unwanted${(apps.data ?? []).some((a) => a.unwanted) ? ` (${(apps.data ?? []).filter((a) => a.unwanted).length})` : ''}` }, { value: 'desktop', label: 'Desktop' }, { value: 'store', label: 'Store' }]} />
            <Segmented<Sort> label="Sort by" value={sort} onChange={setSort} options={[{ value: 'size', label: 'Size' }, { value: 'date', label: 'Date' }, { value: 'name', label: 'Name' }]} />
          </>
        }
        footer="Sizes are what each installer reported to Windows, so some apps show no size. Store app sizes are not reported."
      >
        {apps.status === 'loading' && !apps.data && <SkeletonRows rows={8} label="Reading installed apps" />}
        {apps.status === 'error' && (
          <div className="row">
            <Note tone="warn" icon={<Info size={16} />}>
              Couldn't read installed apps: {apps.error}
            </Note>
          </div>
        )}
        {apps.data && list.length === 0 && <Empty icon={<Package size={22} />} title="No apps match">Try a different search or filter.</Empty>}
        {list.map((a) => (
          <Row
            key={a.id}
            inset={58}
            leading={
              a.icon ? (
                <img className="app-icon" src={a.icon} alt="" />
              ) : (
                <span className="app-icon-fallback" aria-hidden>
                  <AppWindow size={15} />
                </span>
              )
            }
            title={
              <>
                <span className="truncate">{a.name}</span>
                {a.kind === 'store' && <Badge>Store</Badge>}
                {a.unwanted && <Badge tone="orange">Often unwanted</Badge>}
              </>
            }
            sub={
              <span className="truncate" style={{ display: 'block' }}>
                {a.unwanted ?? [a.publisher, a.version && `v${a.version}`, a.installDate && `installed ${timeAgo(a.installDate)}`].filter(Boolean).join(' · ')}
              </span>
            }
            aside={
              <>
                <span className="row-value">{a.sizeBytes ? formatBytes(a.sizeBytes) : ''}</span>
                <Button variant="danger-text" disabled={!!busy && busy !== a.id} loading={busy === a.id} onClick={() => uninstall(a)}>
                  Uninstall
                </Button>
              </>
            }
          />
        ))}
      </Group>
    </PageShell>
  );
}
