import { useState } from 'react';
import { AppWindow, Info, RefreshCw } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useAsync } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { Badge, Button, Empty, Group, Note, Row, SkeletonRows, Spinner, Switch } from '../components/ui';
import type { StartupItem } from '../../shared/types';

export function StartupPage() {
  const { report, toast } = useStore();
  const [state, reload, setState] = useAsync(() => api.startup.list(), []);
  const [pending, setPending] = useState<string | null>(null);
  const items = state.data ?? [];
  const enabled = items.filter((i) => i.enabled).length;

  const toggle = async (item: StartupItem, on: boolean) => {
    setPending(item.id);
    try {
      const r = await api.startup.setEnabled(item.id, on);
      if (r.ok) {
        setState((s) => (s.data ? { status: 'success', data: s.data.map((x) => (x.id === item.id ? { ...x, enabled: on } : x)) } : s));
        toast(`${item.name}: ${r.message.toLowerCase()}`);
      } else report(r);
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setPending(null);
  };

  return (
    <PageShell
      title="Startup apps"
      actions={
        <Button size="md" onClick={reload} disabled={state.status === 'loading'}>
          <RefreshCw size={14} aria-hidden /> Refresh
        </Button>
      }
    >
      <p className="c-2 page-intro">
        Every app here launches when you sign in and keeps running in the background. Turning one off doesn't uninstall it; you can still open it yourself, and you can turn it back on any time.
      </p>

      {state.status === 'loading' && !state.data && (
        <Group title="Reading startup entries">
          <SkeletonRows rows={6} label="Reading startup entries" />
        </Group>
      )}
      {state.status === 'error' && (
        <Note tone="warn" icon={<Info size={16} />}>
          Couldn't read startup apps: {state.error}
        </Note>
      )}

      {state.data && (
        <Group
          title={`${enabled} of ${items.length} start with Windows`}
          footer="Changes take effect the next time you sign in. Items for all users need administrator permission. Some apps (Store apps, services and scheduled tasks) are managed elsewhere in Windows Settings."
        >
          {items.length === 0 ? (
            <Empty icon={<AppWindow size={22} />} title="No startup apps">
              Nothing is set to start when you sign in.
            </Empty>
          ) : (
            items.map((i) => (
              <Row
                key={i.id}
                inset={54}
                leading={
                  i.icon ? (
                    <img className="app-icon" src={i.icon} alt="" />
                  ) : (
                    <span className="app-icon-fallback" aria-hidden>
                      <AppWindow size={15} />
                    </span>
                  )
                }
                title={
                  <>
                    <span className="truncate">{i.name}</span>
                    {i.requiresAdmin && <Badge tone="blue">All users</Badge>}
                  </>
                }
                sub={
                  <span className="truncate" style={{ display: 'block' }} title={i.command}>
                    {[i.publisher || 'Unknown publisher', i.location].join(' · ')}
                  </span>
                }
                aside={
                  <>
                    {pending === i.id && <Spinner label="Saving" />}
                    <span className="t-callout c-3" style={{ minWidth: 24, textAlign: 'right' }}>
                      {i.enabled ? 'On' : 'Off'}
                    </span>
                    <Switch checked={i.enabled} disabled={pending !== null} onChange={(v) => toggle(i, v)} label={`Start ${i.name} with Windows`} />
                  </>
                }
              />
            ))
          )}
        </Group>
      )}
    </PageShell>
  );
}
