import { useState } from 'react';
import { CheckCircle2, Info, RefreshCw, ShieldCheck, XCircle } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useAsync } from '../lib/hooks';
import { useStore } from '../lib/store';
import { UPDATE_ERRORS_UI } from '../lib/updateErrors';
import { PageShell } from '../components/Shell';
import { Badge, Button, Checkbox, Empty, Group, Note, Progress, Row, SkeletonRows } from '../components/ui';
import { formatBytes, plural, timeAgo } from '../../shared/format';
import type { WindowsUpdateItem } from '../../shared/types';

/** Plain-language name for an update title. */
function friendly(u: WindowsUpdateItem): string {
  if (/security intelligence|definition/i.test(u.title)) return 'Microsoft Defender virus definitions';
  if (/cumulative update/i.test(u.title)) return 'Windows security and quality update';
  if (/\.net/i.test(u.title)) return '.NET update';
  if (/malicious software removal/i.test(u.title)) return 'Malicious Software Removal Tool';
  if (u.kind === 'driver') return `Driver: ${u.title.replace(/^[^-]+ - /, '')}`;
  return u.title.replace(/\s*\(KB\d+\).*$/, '').replace(/ - KB\d+.*$/, '');
}

export function UpdatesPage() {
  const { confirm, report, toast } = useStore();
  const [pending, setPending] = useState<WindowsUpdateItem[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [installing, setInstalling] = useState(false);
  const [history, reloadHistory] = useAsync(() => api.updates.history(), []);

  const check = async () => {
    setChecking(true);
    setError('');
    try {
      const list = await api.updates.pending();
      setPending(list);
      setSelected(new Set(list.map((u) => u.id)));
    } catch (e) {
      setError(errorText(e));
    }
    setChecking(false);
  };

  const install = async () => {
    const list = (pending ?? []).filter((u) => selected.has(u.id));
    const reboot = list.some((u) => u.reboot);
    const ok = await confirm({
      title: `Install ${plural(list.length, 'update')}?`,
      message: `Windows downloads and installs them in the background. Keep the PC on until it finishes.${reboot ? ' A restart is needed afterwards.' : ''} Windows asks for permission once.`,
      confirmLabel: 'Install',
    });
    if (!ok) return;
    setInstalling(true);
    try {
      report(await api.updates.install(list.map((u) => u.id)));
      await check();
      await reloadHistory();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setInstalling(false);
  };

  const failed = (history.data ?? []).filter((h) => h.result === 4 || h.result === 5);

  return (
    <PageShell
      title="Windows updates"
      actions={
        <Button size="md" variant="plain" onClick={() => void api.updates.openSettings()}>
          Open Windows Update settings
        </Button>
      }
    >
      <p className="page-intro">Updates and drivers from Microsoft keep your PC secure and fix bugs. Clearwise uses Windows' own update service, so you get exactly what Windows Update would install.</p>

      <Group
        title="Available updates"
        aside={
          <Button variant="primary" onClick={check} loading={checking} disabled={installing}>
            <RefreshCw size={14} /> {pending ? 'Check again' : 'Check for updates'}
          </Button>
        }
        footer="Sizes are the largest possible download; Windows usually downloads much less. Drivers come from Microsoft's catalog, tested for your PC."
      >
        {!pending && !checking && !error && <Row title="Find out what's waiting" sub="Asking Microsoft takes up to a minute or two." />}
        {checking && (
          <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <Progress label="Checking for updates" />
            <span className="t-callout c-2">Asking Windows Update. This usually takes about a minute.</span>
          </div>
        )}
        {error && <Row title="Couldn't check for updates" sub={error} />}
        {pending && !checking && pending.length === 0 && (
          <Empty icon={<ShieldCheck size={22} />} title="Windows is up to date">
            No updates or drivers are waiting.
          </Empty>
        )}
        {pending?.map((u) => (
          <Row
            key={u.id}
            as="label"
            inset={48}
            leading={<Checkbox checked={selected.has(u.id)} disabled={installing} onChange={(v) => setSelected((s) => { const n = new Set(s); if (v) n.add(u.id); else n.delete(u.id); return n; })} label={u.title} />}
            title={
              <>
                <span className="truncate">{friendly(u)}</span>
                {u.kind === 'driver' && <Badge tone="blue">Driver</Badge>}
                {u.reboot && <Badge>Needs restart</Badge>}
              </>
            }
            sub={<span className="truncate" style={{ display: 'block' }} title={u.title}>{u.title}</span>}
            aside={<span className="row-value">{u.size ? `up to ${formatBytes(u.size, 0)}` : ''}</span>}
          />
        ))}
      </Group>

      {pending && pending.length > 0 && selected.size > 0 && (
        <div className="action-bar">
          <div className="grow">
            <div className="t-headline">{plural(selected.size, 'update')} selected</div>
            <div className="t-callout c-2">{installing ? 'Downloading and installing. This can take a while.' : 'Installed by Windows Update'}</div>
          </div>
          <Button variant="primary" size="md" loading={installing} onClick={install}>
            Install
          </Button>
        </div>
      )}

      {failed.length > 0 && (
        <Note tone="warn" icon={<Info size={16} />}>
          <strong>{plural(failed.length, 'update')} failed recently.</strong> The history below explains each error. If one keeps failing, use “Windows Update is stuck or failing” in Speed & health.
        </Note>
      )}

      <Group title="Recent history" footer="Microsoft Store app updates are not shown here.">
        {history.status === 'loading' && !history.data && <SkeletonRows rows={4} icon={false} label="Reading update history" />}
        {history.data?.length === 0 && <Row title="No update history yet" />}
        {history.data?.map((h, i) => {
          const ok = h.result === 2 || h.result === 3;
          const why = UPDATE_ERRORS_UI[h.code.toUpperCase().replace('0X', '0x')];
          return (
            <Row
              key={i}
              inset={48}
              leading={ok ? <CheckCircle2 size={18} weight="fill" className="c-green" /> : <XCircle size={18} weight="fill" className="c-red" />}
              title={<span className="truncate">{h.title}</span>}
              sub={ok ? `Installed ${timeAgo(h.at)}` : `Failed ${timeAgo(h.at)} (${h.code})${why ? `: ${why}` : ''}`}
            />
          );
        })}
      </Group>
    </PageShell>
  );
}
