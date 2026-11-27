import { useState } from 'react';
import { Archive, File, HardDrive, Info, RefreshCw, Search, ShieldAlert, Sparkles, Wrench } from './icons';
import { api } from '../lib/api';
import { errorText, useAsync } from '../lib/hooks';
import { useStore } from '../lib/store';
import { Badge, Button, Group, Row, SkeletonRows, Spinner, Switch } from './ui';
import { formatBytes } from '../../shared/format';
import type { ActionResult, LargeFileItem, MaintenanceTask } from '../../shared/types';

function useAction() {
  const { report, toast } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<ActionResult>, after?: () => void) => {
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
  return [busy, run] as const;
}

const FIXES: { task: MaintenanceTask; title: string; when: string; confirm: string; icon: typeof Wrench }[] = [
  { task: 'windows-update-reset', title: 'Windows Update is stuck or failing', when: 'Resets Windows Update’s download folders so updates can download fresh. Use it when updates fail again and again.', confirm: 'Windows Update’s temporary folders are reset and its services restarted. Your installed updates and update history are not removed.', icon: RefreshCw },
  { task: 'store-reset', title: 'Microsoft Store won’t open or download', when: 'Clears the Store’s cache. The Store opens when it is done; you can close it.', confirm: 'The Microsoft Store cache is cleared. Your apps and purchases are not affected.', icon: Archive },
  { task: 'print-queue', title: 'A print job is stuck', when: 'Cancels every waiting print job so the printer can start again.', confirm: 'All waiting print jobs are cancelled. You will need to print them again.', icon: File },
  { task: 'check-disk', title: 'Check the drive for errors', when: 'Scans your system drive for file-system errors while you keep working. Use it after crashes or files that won’t open.', confirm: 'Windows scans your system drive for errors. You can keep using your PC; it can take a few minutes.', icon: HardDrive },
  { task: 'search-rebuild', title: 'Search can’t find files', when: 'Rebuilds the Windows search index from scratch. Search results come back over the next hour.', confirm: 'The search index is deleted and rebuilt. Searching may be incomplete for about an hour.', icon: Search },
];

/** One-click fixes for common Windows problems, described by symptom. */
export function WindowsFixesGroup() {
  const { confirm } = useStore();
  const [busy, run] = useAction();
  return (
    <Group title="Fix common Windows problems" footer="Pick the problem you have. Each fix asks for permission once and doesn't delete your files.">
      {FIXES.map((f) => (
        <Row
          key={f.task}
          inset={62}
          leading={
            <span className="tile" aria-hidden>
              <f.icon size={16} />
            </span>
          }
          title={f.title}
          sub={f.when}
          aside={
            <Button
              loading={busy === f.task}
              disabled={!!busy}
              onClick={async () => {
                if (await confirm({ title: `${f.title}?`, message: f.confirm, confirmLabel: 'Fix it' })) await run(f.task, () => api.system.runMaintenance(f.task));
              }}
            >
              Fix
            </Button>
          }
        />
      ))}
    </Group>
  );
}

/** Reduce animations and transparency. Reversible. */
export function VisualEffectsRow() {
  const [state, reload] = useAsync(() => api.system.visualEffects(), []);
  const [busy, run] = useAction();
  return (
    <Group title="Look and feel" footer="Takes full effect after you sign out and back in.">
      <Row
        inset={62}
        leading={
          <span className="tile" aria-hidden>
            <Sparkles size={16} />
          </span>
        }
        title="Reduce animations and transparency"
        sub="Makes older or slower PCs feel snappier by turning off window animations, shadows and see-through effects."
        aside={
          <>
            {busy && <Spinner label="Saving" />}
            <Switch checked={!!state.data} disabled={state.data === undefined || !!busy} onChange={(v) => run('vfx', () => api.system.setVisualEffects(v), reload)} label="Reduce animations and transparency" />
          </>
        }
      />
    </Group>
  );
}

/** Weekly automatic cleaning via Windows Task Scheduler. */
export function AutoCleanGroup() {
  const [state, reload] = useAsync(() => api.system.autoClean(), []);
  const [busy, run] = useAction();
  return (
    <Group footer="Runs on Sundays at noon, or the next time your PC is on. Only safe items are cleaned (no Recycle Bin, no Downloads), and nothing that needs administrator permission.">
      <Row
        inset={62}
        leading={
          <span className="tile accent" aria-hidden>
            <RefreshCw size={16} />
          </span>
        }
        title="Clean automatically every week"
        sub="Keeps junk from piling up and sends a notification if your drive is getting full."
        aside={
          <>
            {busy && <Spinner label="Saving" />}
            <Switch checked={!!state.data} disabled={state.data === undefined || !!busy} onChange={(v) => run('auto', () => api.system.setAutoClean(v), reload)} label="Clean automatically every week" />
          </>
        }
      />
    </Group>
  );
}

/** Hosts-file redirects and proxy settings. */
export function SafetyCheckGroup() {
  const { confirm } = useStore();
  const [state, reload] = useAsync(() => api.network.safetyCheck(), []);
  const [busy, run] = useAction();
  const s = state.data;
  return (
    <Group title="Safety check" footer="Adware sometimes redirects websites through the hosts file or a proxy. If you didn't set these up yourself, they are worth a closer look.">
      {!s && state.status === 'loading' && <SkeletonRows rows={2} label="Checking" />}
      {s && (
        <>
          <Row
            inset={62}
            leading={
              <span className={`tile ${s.hostsEntries.length ? 'orange' : 'green'}`} aria-hidden>
                <ShieldAlert size={16} />
              </span>
            }
            title={s.hostsEntries.length ? `${s.hostsEntries.length} website redirect${s.hostsEntries.length === 1 ? '' : 's'} in the hosts file` : 'No website redirects'}
            sub={s.hostsEntries.length ? <span className="mono">{s.hostsEntries.slice(0, 3).join('  ·  ')}{s.hostsEntries.length > 3 ? ' …' : ''}</span> : 'Websites open where they should.'}
            aside={s.hostsEntries.length ? <Badge tone="orange">Check</Badge> : <Badge tone="green">OK</Badge>}
          />
          <Row
            inset={62}
            leading={
              <span className={`tile ${s.proxyEnabled || s.autoConfigUrl ? 'orange' : 'green'}`} aria-hidden>
                <Info size={16} />
              </span>
            }
            title={s.proxyEnabled || s.autoConfigUrl ? 'Your internet goes through a proxy' : 'No proxy'}
            sub={s.proxyEnabled || s.autoConfigUrl ? `Traffic is sent through ${s.proxyServer || s.autoConfigUrl}. Workplaces use this on purpose; otherwise it can slow you down or be adware.` : 'Your PC connects to the internet directly.'}
            aside={
              s.proxyEnabled || s.autoConfigUrl ? (
                <Button
                  loading={busy === 'proxy'}
                  disabled={!!busy}
                  onClick={async () => {
                    if (await confirm({ title: 'Turn off the proxy?', message: 'Your PC will connect directly. If this is a work PC that needs the proxy, websites may stop loading until you turn it back on in Settings.', confirmLabel: 'Turn off' }))
                      await run('proxy', api.network.turnOffProxy, reload);
                  }}
                >
                  Turn off
                </Button>
              ) : (
                <Badge tone="green">OK</Badge>
              )
            }
          />
        </>
      )}
    </Group>
  );
}

const KIND_COLORS: Record<LargeFileItem['kind'], string> = {
  video: 'var(--accent)',
  'disk-image': 'color-mix(in srgb, var(--accent) 70%, var(--text))',
  archive: 'color-mix(in srgb, var(--accent) 45%, var(--surface))',
  installer: 'var(--orange-fill)',
  audio: 'color-mix(in srgb, var(--orange-fill) 50%, var(--surface))',
  image: 'var(--green-fill)',
  document: 'color-mix(in srgb, var(--green-fill) 50%, var(--surface))',
  other: 'var(--fill-press)',
};
const KIND_LABEL: Record<LargeFileItem['kind'], string> = { video: 'Videos', 'disk-image': 'Disk images', archive: 'Archives', installer: 'Installers', audio: 'Audio', image: 'Pictures', document: 'Documents', other: 'Other' };

/** Stacked bar of what kind of files take the space. */
export function FileTypeBreakdown({ items }: { items: LargeFileItem[] }) {
  const total = items.reduce((a, i) => a + i.bytes, 0);
  if (!total) return null;
  const by = new Map<LargeFileItem['kind'], number>();
  for (const i of items) by.set(i.kind, (by.get(i.kind) ?? 0) + i.bytes);
  const rows = [...by.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '18px 20px' }}>
      <div className="t-headline">What's taking the space</div>
      <div className="stack-bar" role="img" aria-label={rows.map(([k, b]) => `${KIND_LABEL[k]} ${formatBytes(b)}`).join(', ')}>
        {rows.map(([k, b]) => (
          <span key={k} style={{ width: `${(b / total) * 100}%`, background: KIND_COLORS[k] }} />
        ))}
      </div>
      <div className="legend t-callout">
        {rows.map(([k, b]) => (
          <span key={k}>
            <i style={{ background: KIND_COLORS[k] }} /> {KIND_LABEL[k]} <strong className="num">{formatBytes(b)}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
