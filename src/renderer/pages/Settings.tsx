import { useState } from 'react';
import { api } from '../lib/api';
import { errorText, useAsync } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { Badge, Button, Group, Row, Segmented, SkeletonRows, Switch } from '../components/ui';
import { formatBytes, plural, timeAgo } from '../../shared/format';
import type { AppSettings } from '../../shared/types';

export function SettingsPage() {
  const { toast, confirm, advanced, setAdvanced } = useStore();
  const [state, , setState] = useAsync(() => api.settings.get(), []);
  const [history, reloadHistory] = useAsync(() => api.history.list(), []);
  const [busy, setBusy] = useState(false);
  const s = state.data;

  const update = async (patch: Partial<AppSettings> & { startWithWindows?: boolean }) => {
    if (!s) return;
    setBusy(true);
    try {
      const next = await api.settings.set(patch);
      setState({ status: 'success', data: { ...s, ...next, ...(patch.startWithWindows !== undefined ? { startWithWindows: patch.startWithWindows } : {}) } });
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  const total = (history.data ?? []).reduce((a, h) => a + h.freedBytes, 0);

  return (
    <PageShell title="Settings">
      {!s && <SkeletonRows rows={4} icon={false} label="Loading settings" />}
      {s && (
        <>
          <Group title="Appearance">
            <Row
              title="Theme"
              sub="Follow Windows, or always use light or dark."
              aside={
                <Segmented<AppSettings['theme']>
                  label="Theme"
                  value={s.theme}
                  onChange={(v) => update({ theme: v })}
                  options={[
                    { value: 'system', label: 'Like Windows' },
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                  ]}
                />
              }
            />
            <Row title="Advanced tools" sub="Shows technical options: developer files, DNS, network reset and drive maintenance." aside={<Switch checked={advanced} onChange={setAdvanced} label="Advanced tools" />} />
          </Group>

          <Group title="Running in the background" footer="In the tray, Clearwise uses almost no resources: it looks at disk, memory and temperature every two minutes.">
            <Row
              title="Keep Clearwise in the tray"
              sub="Closing the window keeps it next to the clock, with quick actions and alerts. Quit from the tray menu."
              aside={<Switch checked={s.tray} disabled={busy} onChange={(v) => update({ tray: v })} label="Keep Clearwise in the tray" />}
            />
            <Row
              title="Start with Windows"
              sub={s.canStartWithWindows ? 'Starts quietly in the tray when you sign in (with the tray option on).' : 'Available in the installed app.'}
              aside={<Switch checked={s.startWithWindows} disabled={busy || !s.canStartWithWindows} onChange={(v) => update({ startWithWindows: v })} label="Start with Windows" />}
            />
          </Group>

          <Group title="Alerts" footer="Alerts appear as Windows notifications, at most once every few hours for the same problem.">
            <Row title="Drive almost full" sub="When less than 8% of the system drive is free." aside={<Switch checked={s.alerts.disk} disabled={busy} onChange={(v) => update({ alerts: { ...s.alerts, disk: v } })} label="Drive almost full alert" />} />
            <Row title="Running very hot" sub="When the PC stays at 95 °C or more for several minutes." aside={<Switch checked={s.alerts.heat} disabled={busy} onChange={(v) => update({ alerts: { ...s.alerts, heat: v } })} label="Overheating alert" />} />
            <Row title="Memory full for a while" sub="When memory stays above 92% for about six minutes." aside={<Switch checked={s.alerts.memory} disabled={busy} onChange={(v) => update({ alerts: { ...s.alerts, memory: v } })} label="Memory alert" />} />
          </Group>

          <Group
            title="Cleanup history"
            aside={
              (history.data?.length ?? 0) > 0 && (
                <Button
                  variant="plain"
                  onClick={async () => {
                    if (await confirm({ title: 'Clear cleanup history?', message: 'Only the list of past cleanups is removed. Nothing else changes.', confirmLabel: 'Clear' })) {
                      await api.history.clear();
                      await reloadHistory();
                    }
                  }}
                >
                  Clear history
                </Button>
              )
            }
            footer="Stored only on this PC."
          >
            {history.data?.length === 0 && <Row title="No cleanups yet" sub="Every cleanup you run is listed here." />}
            {history.data && history.data.length > 0 && <Row title={`${formatBytes(total)} freed in total`} sub={`${plural(history.data.length, 'cleanup')} since ${new Date(history.data[history.data.length - 1].at).toLocaleDateString()}`} />}
            {history.data?.slice(0, 20).map((h) => (
              <Row key={h.at} title={h.label} sub={`${new Date(h.at).toLocaleString()} (${timeAgo(h.at)})${h.items ? ` · ${plural(h.items, 'file')}` : ''}`} aside={<span className="row-value">{formatBytes(h.freedBytes)}</span>} />
            ))}
          </Group>

          <Group title="About">
            <Row title="Clearwise" sub="A calm, safe cleaner and tune-up app for Windows. Open source under the MIT license." aside={<Badge>Version {s.version}</Badge>} />
          </Group>
        </>
      )}
    </PageShell>
  );
}
