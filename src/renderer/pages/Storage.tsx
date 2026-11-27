import { useEffect, useState } from 'react';
import { ChevronRight, FolderOpen, HardDrive, Info, RefreshCw } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useAsync, useProgress } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { Badge, Button, Group, Note, Progress, Row, Segmented, SkeletonRows } from '../components/ui';
import { formatBytes, formatCount } from '../../shared/format';
import type { FolderSize, SystemStorage } from '../../shared/types';

const COLORS = {
  files: 'var(--accent)',
  apps: 'color-mix(in srgb, var(--accent) 55%, var(--surface))',
  windows: 'var(--orange-fill)',
  other: 'var(--fill-press)',
};

export function StoragePage() {
  const { report, toast, confirm } = useStore();
  const [ov, reload] = useAsync(() => api.storage.overview(), []);
  const [appData] = useAsync(() => api.storage.appData(), []);
  const [sys, setSys] = useState<SystemStorage | null>(null);
  const [sysBusy, setSysBusy] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress] = useProgress('tidy');

  const o = ov.data;
  const files = o ? o.folders.reduce((a, f) => a + f.bytes, 0) : 0;
  const windows = o ? o.pagefileBytes + o.hibernationBytes : 0;
  const parts = o
    ? [
        { key: 'files', label: 'Your files', bytes: files, color: COLORS.files },
        { key: 'apps', label: 'Apps', bytes: o.appsBytes, color: COLORS.apps },
        ...(appData.data != null ? [{ key: 'appdata', label: 'App data and caches', bytes: appData.data, color: 'color-mix(in srgb, var(--accent) 30%, var(--surface))' }] : []),
        { key: 'windows', label: 'Page file and hibernation', bytes: windows, color: COLORS.windows },
        { key: 'other', label: appData.data != null ? 'Windows and other' : 'Windows, app data and other', bytes: Math.max(0, o.otherBytes - (appData.data ?? 0)), color: COLORS.other },
      ]
    : [];

  const loadSystem = async () => {
    setSysBusy(true);
    try {
      const r = await api.storage.system();
      if (!r.cancelled) setSys(r);
      else toast('Administrator permission was declined.', 'info');
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setSysBusy(false);
  };

  const act = async (key: string, fn: () => Promise<import('../../shared/types').ActionResult>, after?: () => void) => {
    setBusy(key);
    try {
      const r = await fn();
      report(r);
      if (r.ok) after?.();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(null);
  };

  return (
    <PageShell
      title="Storage"
      actions={
        <Button size="md" className="icon-btn" aria-label="Refresh" disabled={ov.status === 'loading'} onClick={() => void reload()}>
          <RefreshCw size={15} />
        </Button>
      }
    >
      <p className="page-intro">What is filling your {o?.drive ?? 'C:'} drive, in plain categories. Most “mystery” space is Windows files, app data, OneDrive and restore points; all of them are shown here.</p>

      {ov.status === 'loading' && !o && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="t-headline">Measuring</div>
          <Progress label="Measuring storage" />
          <div className="t-callout c-2 truncate">{progress?.message ?? 'Starting…'}</div>
        </div>
      )}
      {ov.status === 'error' && (
        <Note tone="warn" icon={<Info size={16} />}>
          Couldn't measure storage: {ov.error}
        </Note>
      )}

      {o && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
            <span className="t-title1 num">{formatBytes(o.free)}</span>
            <span className="c-2">free of {formatBytes(o.total, 0)} on {o.drive}</span>
          </div>
          <div className="stack-bar" style={{ height: 12 }} role="img" aria-label={parts.map((p) => `${p.label} ${formatBytes(p.bytes)}`).join(', ')}>
            {parts.map((p) => (
              <span key={p.key} style={{ width: `${(p.bytes / o.total) * 100}%`, background: p.color }} />
            ))}
          </div>
          {appData.status === 'loading' && <div className="t-caption c-3">Still measuring app data and caches…</div>}
          <div className="legend t-callout">
            {parts.map((p) => (
              <span key={p.key}>
                <i style={{ background: p.color }} /> {p.label} <strong className="num">{formatBytes(p.bytes)}</strong>
              </span>
            ))}
            <span>
              <i style={{ background: 'var(--track)' }} /> Free <strong className="num">{formatBytes(o.free)}</strong>
            </span>
          </div>
        </section>
      )}

      {o && (
        <Group title="Your folders" footer="Open a folder to see what is inside. Clearwise never deletes your personal files from here.">
          {[...o.folders]
            .sort((a, b) => b.bytes - a.bytes)
            .map((f) => (
              <Row
                key={f.id}
                title={f.label}
                sub={<span className="mono">{f.path}</span>}
                aside={
                  <>
                    <span className="bar-cell" aria-hidden>
                      <span style={{ width: `${files ? (f.bytes / files) * 100 : 0}%` }} />
                    </span>
                    <span className="row-value">{formatBytes(f.bytes)}</span>
                    <Button variant="plain" className="icon-btn" aria-label={`Open ${f.label}`} title="Open in File Explorer" onClick={() => void api.app.reveal(f.path)}>
                      <FolderOpen size={15} />
                    </Button>
                  </>
                }
              />
            ))}
        </Group>
      )}

      {o && o.oneDrive.length > 0 && (
        <Group title="OneDrive" footer="“Free up space” keeps every file in OneDrive but removes the copy on this PC. Files download again when you open them, so you need internet to open them.">
          {o.oneDrive.map((d) => (
            <Row
              key={d.folder}
              inset={62}
              leading={
                <span className="tile accent" aria-hidden>
                  <HardDrive size={16} />
                </span>
              }
              title={
                <>
                  OneDrive{d.account.startsWith('Business') ? ' (work or school)' : ''}
                  {d.localBytes > 5 * 1024 ** 3 && <Badge tone="orange">Using a lot of space</Badge>}
                </>
              }
              sub={`${formatBytes(d.localBytes)} stored on this PC, out of ${formatBytes(d.totalBytes)} in ${formatCount(d.files)} files.`}
              aside={
                d.localBytes > 100 * 1024 ** 2 ? (
                  <Button
                    loading={busy === d.folder}
                    disabled={!!busy}
                    onClick={async () => {
                      if (await confirm({ title: 'Free up OneDrive space?', message: `About ${formatBytes(d.localBytes)} becomes online-only. Nothing is deleted from OneDrive; files download again when you open them.`, confirmLabel: 'Free up space' }))
                        await act(d.folder, () => api.storage.freeUpOneDrive(d.folder), () => void reload());
                    }}
                  >
                    Free up space
                  </Button>
                ) : (
                  <Badge tone="green">Mostly online-only</Badge>
                )
              }
            />
          ))}
        </Group>
      )}

      {o && (
        <Group
          title="Windows files"
          aside={
            !sys && (
              <Button variant="plain" loading={sysBusy} onClick={loadSystem}>
                Show restore points and search index
              </Button>
            )
          }
          footer="These are the usual reasons “System & reserved” looks huge in Settings."
        >
          <Row
            title="Page file"
            sub={
              o.pagefileAutomatic
                ? 'Space Windows uses as extra memory when RAM runs out. Windows sizes it automatically, which is best.'
                : 'Its size was set by hand (often by a “tweak” guide). Letting Windows manage it is safer and usually smaller.'
            }
            aside={
              <>
                <span className="row-value">{formatBytes(o.pagefileBytes)}</span>
                {!o.pagefileAutomatic && (
                  <Button loading={busy === 'pf'} disabled={!!busy} onClick={() => act('pf', api.storage.automaticPagefile, () => void reload())}>
                    Let Windows manage
                  </Button>
                )}
              </>
            }
          />
          <Row
            title="Hibernation file"
            sub={o.hibernationBytes ? 'Reserved so the PC can hibernate. You can turn it off in Speed & health.' : 'Hibernation is off, so no space is reserved.'}
            aside={<span className="row-value">{formatBytes(o.hibernationBytes)}</span>}
          />
          {sys && (
            <>
              <Row
                title="Restore points"
                sub={
                  sys.restoreUsed != null
                    ? `Snapshots Windows keeps so you can undo system changes. Allowed to grow to ${formatBytes(sys.restoreMax)}. Lowering the limit removes the oldest ones.`
                    : 'System Restore is off for this drive.'
                }
                aside={
                  sys.restoreUsed != null ? (
                    <>
                      <span className="row-value">{formatBytes(sys.restoreUsed)}</span>
                      <Segmented<string>
                        label="Restore point limit"
                        value=""
                        onChange={async (v) => {
                          if (await confirm({ title: `Limit restore points to ${v}%?`, message: 'Older restore points beyond the new limit are deleted. Create a new restore point afterwards to be safe.', confirmLabel: 'Set limit', destructive: true }))
                            await act('rp', () => api.storage.limitRestorePoints(Number(v)), loadSystem);
                        }}
                        options={[
                          { value: '3', label: '3%' },
                          { value: '5', label: '5%' },
                          { value: '8', label: '8%' },
                        ]}
                      />
                    </>
                  ) : undefined
                }
              />
              <Row
                title="Search index"
                sub="The database that makes Windows search instant. If it is many GB, rebuilding it in Speed & health usually shrinks it."
                aside={<span className="row-value">{sys.searchIndexBytes != null ? formatBytes(sys.searchIndexBytes) : 'Not found'}</span>}
              />
              <Row
                title="Reserved storage"
                sub="About 7 GB Windows keeps free so updates always have room. It is normal and should stay on."
                aside={<Badge>{sys.reservedStorage ?? 'Unknown'}</Badge>}
              />
            </>
          )}
        </Group>
      )}

      <FolderExplorer />
    </PageShell>
  );
}

/** Drill into folders to see what is big. */
function FolderExplorer() {
  const [stack, setStack] = useState<string[]>([]);
  const [roots, setRoots] = useState<string[]>([]);
  const [items, setItems] = useState<FolderSize[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [progress] = useProgress('tidy');

  useEffect(() => {
    api.app.defaultRoots().then(setRoots, () => undefined);
  }, []);

  const open = async (dir: string, replace = false) => {
    setLoading(true);
    setError('');
    setItems(null);
    setStack((s) => (replace ? [dir] : [...s, dir]));
    try {
      setItems(await api.storage.folder(dir));
    } catch (e) {
      setError(errorText(e));
    }
    setLoading(false);
  };

  const up = (i: number) => {
    const dir = stack[i];
    setStack(stack.slice(0, i));
    void open(dir);
  };

  const current = stack[stack.length - 1];
  const max = Math.max(1, ...(items ?? []).map((i) => i.bytes));

  return (
    <Group
      title="Find what's big"
      aside={
        <div className="chips">
          {roots.map((r) => (
            <Button key={r} variant={current?.startsWith(r) ? 'primary' : 'secondary'} onClick={() => void open(r, true)}>
              {r.length > 4 ? 'My user folder' : `Drive ${r.slice(0, 2)}`}
            </Button>
          ))}
          <Button onClick={() => void open((roots[0] ?? 'C:\\').slice(0, 3), true)}>Whole {(roots[0] ?? 'C:').slice(0, 2)} drive</Button>
        </div>
      }
      footer="Measuring a whole drive can take a few minutes. Folders you can't read without administrator rights may show smaller than they are."
    >
      {!current && <Row title="Pick a place to start" sub="Folders are listed biggest first. Click one to look inside it." />}
      {current && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 2 }}>
          {stack.map((s, i) => (
            <span key={s + i} style={{ display: 'inline-flex', alignItems: 'center' }}>
              {i > 0 && <ChevronRight size={12} className="c-3" />}
              <Button variant="plain" disabled={i === stack.length - 1 || loading} onClick={() => up(i)}>
                {i === 0 ? s : s.split('\\').pop()}
              </Button>
            </span>
          ))}
        </div>
      )}
      {loading && (
        <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
          <Progress value={progress?.fraction} label="Measuring folders" />
          <div className="t-callout c-2 truncate">{progress?.message ?? 'Starting…'}</div>
        </div>
      )}
      {loading && <SkeletonRows rows={4} icon={false} label="Measuring folders" />}
      {error && <Row title="Couldn't open this folder" sub={error} />}
      {items?.map((f) => (
        <Row
          key={f.id}
          onClick={f.isDir && !loading ? () => void open(f.path) : undefined}
          title={
            <>
              <span className="truncate">{f.name}</span>
              {f.denied && <Badge>Partly hidden</Badge>}
            </>
          }
          sub={`${formatCount(f.files)} files`}
          aside={
            <>
              <span className="bar-cell" aria-hidden>
                <span style={{ width: `${(f.bytes / max) * 100}%` }} />
              </span>
              <span className="row-value">{formatBytes(f.bytes)}</span>
              <Button variant="plain" className="icon-btn" aria-label="Show in File Explorer" title="Show in File Explorer" onClick={(e) => { e.stopPropagation(); void api.app.reveal(f.path); }}>
                <FolderOpen size={15} />
              </Button>
              {f.isDir ? <ChevronRight size={14} className="c-3" /> : <span style={{ width: 14 }} />}
            </>
          }
        />
      ))}
    </Group>
  );
}
