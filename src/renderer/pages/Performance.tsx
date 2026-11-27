import { useState } from 'react';
import { Archive, Cpu, Gauge, HardDrive, History, MemoryStick, Moon, ShieldCheck, Timer, Trash2, Wrench } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useAsync, useInterval } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { HealthGroup } from '../components/HealthGroup';
import { VisualEffectsRow, WindowsFixesGroup } from '../components/ExtraGroups';
import { Badge, Button, Group, Meter, Row, SkeletonRows, Spinner, Switch } from '../components/ui';
import { formatBytes, formatDuration } from '../../shared/format';
import type { ActionResult, MaintenanceTask, SystemStats } from '../../shared/types';

export function PerformancePage() {
  const { report, confirm, toast, advanced } = useStore();
  const [stats, setStats] = useState<SystemStats | null>(null);
  useInterval(() => {
    api.system.stats().then(setStats, () => undefined);
  }, 1500);
  const [plans, reloadPlans] = useAsync(() => api.system.powerPlans(), []);
  const [hib, reloadHib] = useAsync(() => api.system.hibernation(), []);
  const [bin, reloadBin] = useAsync(() => api.system.recycleBinSize(), []);
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (key: string, fn: () => Promise<ActionResult>, after?: () => void) => {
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

  const maintenance = async (task: MaintenanceTask, title: string, message: string, after?: () => void) => {
    const ok = await confirm({ title, message, confirmLabel: 'Run' });
    if (ok) await act(task, () => api.system.runMaintenance(task), after);
  };

  const memPct = stats ? stats.memUsed / stats.memTotal : 0;
  const diskPct = stats ? 1 - stats.diskFree / stats.diskTotal : 0;
  const hasUltimate = plans.data?.some((p) => /ultimate/i.test(p.name));

  return (
    <PageShell title="Speed & health">
      <section className="tiles" aria-label="Live usage">
        <div className="stat">
          <div className="stat-head"><Cpu size={14} aria-hidden /> Processor</div>
          <div className="stat-value">{stats?.cpuPct ?? '-'}<small>%</small></div>
          <Meter value={(stats?.cpuPct ?? 0) / 100} label="Processor usage" />
        </div>
        <div className="stat">
          <div className="stat-head"><MemoryStick size={14} aria-hidden /> Memory</div>
          <div className="stat-value">{stats ? Math.round(memPct * 100) : '-'}<small>%</small></div>
          <Meter value={memPct} label="Memory usage" />
        </div>
        <div className="stat">
          <div className="stat-head"><HardDrive size={14} aria-hidden /> Drive {stats?.systemDrive}</div>
          <div className="stat-value">{stats ? formatBytes(stats.diskFree, 0).split(' ')[0] : '-'}<small>{stats ? `${formatBytes(stats.diskFree, 0).split(' ')[1]} free` : ''}</small></div>
          <Meter value={diskPct} label="Drive usage" />
        </div>
        <div className="stat">
          <div className="stat-head"><Timer size={14} aria-hidden /> Uptime</div>
          <div className="stat-value">{stats ? formatDuration(stats.uptimeSec) : '-'}</div>
          <div className="t-callout c-3">{stats && stats.uptimeSec > 7 * 86400 ? 'A restart is overdue' : 'Since last restart'}</div>
        </div>
      </section>

      <HealthGroup />

      <Group
        title="Power mode"
        aside={
          !hasUltimate && (
            <Button variant="plain" loading={busy === 'ultimate'} disabled={!!busy} onClick={() => act('ultimate', api.system.addUltimatePlan, reloadPlans)}>
              Add Ultimate Performance
            </Button>
          )
        }
        footer="High and Ultimate Performance keep the processor at full speed. On a laptop they drain the battery faster and run warmer; Balanced is fine for most use."
      >
        {plans.status === 'loading' && !plans.data && <SkeletonRows rows={3} icon={false} label="Reading power plans" />}
        {plans.data?.map((p) => (
          <Row
            key={p.guid}
            onClick={p.active || busy ? undefined : () => act(`plan-${p.guid}`, () => api.system.setPowerPlan(p.guid), reloadPlans)}
            leading={<span className="radio" data-on={p.active} role="radio" aria-checked={p.active} aria-label={p.name} />}
            inset={42}
            title={p.name}
            aside={busy === `plan-${p.guid}` ? <Spinner /> : p.active ? <Badge tone="blue">Active</Badge> : undefined}
          />
        ))}
      </Group>

      <Group title="Maintenance" footer="Tasks marked with a clock can take several minutes. Each asks for administrator permission once.">
        <Row
          inset={58}
          leading={<span className="tile tile-lg gray" aria-hidden><Trash2 size={15} /></span>}
          title="Empty Recycle Bin"
          sub={bin.data != null ? (bin.data > 0 ? `${formatBytes(bin.data)} of deleted files.` : 'Already empty.') : 'Measuring…'}
          aside={
            <Button
              disabled={!bin.data || !!busy}
              loading={busy === 'bin'}
              onClick={async () => {
                const ok = await confirm({ title: 'Empty the Recycle Bin?', message: `${formatBytes(bin.data ?? 0)} will be permanently deleted and cannot be restored.`, confirmLabel: 'Empty', destructive: true });
                if (ok) await act('bin', api.system.emptyRecycleBin, reloadBin);
              }}
            >
              Empty
            </Button>
          }
        />
        <Row
          inset={58}
          leading={<span className="tile tile-lg orange" aria-hidden><Archive size={15} /></span>}
          title={<>Deep Windows cleanup <Timer size={12} className="c-3" aria-label="Slow" /></>}
          sub="Runs Windows' own Disk Cleanup on the system parts this app can't reach: the previous Windows installation (Windows.old), old update files, replaced driver packages and upgrade logs. Often frees 5 to 30 GB after a big update. You can no longer roll back to the previous Windows version afterwards."
          aside={<Button loading={busy === 'disk-cleanup'} disabled={!!busy} onClick={() => maintenance('disk-cleanup', 'Run deep Windows cleanup?', 'Windows Disk Cleanup removes the previous Windows installation, old update files, replaced drivers and upgrade logs. You will not be able to go back to your previous version of Windows. It can take 10 to 30 minutes.')}>Clean up</Button>}
        />
        <Row
          inset={58}
          leading={<span className="tile tile-lg indigo" aria-hidden><Moon size={15} /></span>}
          title="Hibernation"
          sub={
            hib.data
              ? hib.data.enabled
                ? `The hibernation file uses ${formatBytes(hib.data.bytes)}. Turning hibernation off frees it, and also turns off Fast Startup.`
                : 'Off. No space is reserved for hibernation.'
              : 'Checking…'
          }
          aside={
            hib.data && (
              <>
                {(busy === 'hibernate-off' || busy === 'hibernate-on') && <Spinner />}
                <Switch
                  checked={hib.data.enabled}
                  disabled={!!busy}
                  label="Hibernation"
                  onChange={(on) =>
                    on
                      ? act('hibernate-on', () => api.system.runMaintenance('hibernate-on'), reloadHib)
                      : maintenance('hibernate-off', 'Turn off hibernation?', `Frees ${formatBytes(hib.data?.bytes ?? 0)}. You won't be able to hibernate, and Fast Startup is turned off too, so cold boots can take a few seconds longer.`, reloadHib)
                  }
                />
              </>
            )
          }
        />
        {advanced && (
          <>
        <Row
          inset={58}
          leading={<span className="tile tile-lg blue" aria-hidden><Gauge size={15} /></span>}
          title="Optimize drives"
          sub="Runs TRIM on SSDs so they keep their write speed. Windows does this weekly; run it now if that schedule was turned off."
          aside={<Button loading={busy === 'trim'} disabled={!!busy} onClick={() => maintenance('trim', 'Optimize drives?', 'Sends TRIM to every SSD. Hard drives are skipped. This can take a few minutes.')}>Optimize</Button>}
        />
        <Row
          inset={58}
          leading={<span className="tile tile-lg orange" aria-hidden><Archive size={15} /></span>}
          title={<>Clean up Windows components <Timer size={12} className="c-3" aria-label="Slow" /></>}
          sub="Removes old versions of system components left behind by updates. Often frees several gigabytes."
          aside={<Button loading={busy === 'component-cleanup'} disabled={!!busy} onClick={() => maintenance('component-cleanup', 'Clean up Windows components?', 'Runs the Windows DISM component cleanup. Installed updates can no longer be uninstalled afterwards. It can take 5 to 20 minutes.')}>Clean up</Button>}
        />
        <Row
          inset={58}
          leading={<span className="tile tile-lg green" aria-hidden><Wrench size={15} /></span>}
          title={<>Repair system files <Timer size={12} className="c-3" aria-label="Slow" /></>}
          sub="Checks Windows files for damage and repairs them (DISM and SFC). Use it if Windows feels unstable."
          aside={<Button loading={busy === 'repair-system'} disabled={!!busy} onClick={() => maintenance('repair-system', 'Repair system files?', 'Runs DISM RestoreHealth then SFC. It can take 15 to 40 minutes and needs an internet connection. You can keep using your PC meanwhile.')}>Repair</Button>}
        />
          </>
        )}
        <Row
          inset={58}
          leading={<span className="tile tile-lg teal" aria-hidden><History size={15} /></span>}
          title="Create a restore point"
          sub="A snapshot of system settings you can roll back to. Good to do before changing network or system settings."
          aside={<Button loading={busy === 'restore-point'} disabled={!!busy} onClick={() => act('restore-point', () => api.system.runMaintenance('restore-point'))}>Create</Button>}
        />
      </Group>

      <WindowsFixesGroup />

      <VisualEffectsRow />

      <div className="t-callout c-3" style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '0 4px' }}>
        <ShieldCheck size={13} aria-hidden /> {stats?.cpuModel}
      </div>
    </PageShell>
  );
}
