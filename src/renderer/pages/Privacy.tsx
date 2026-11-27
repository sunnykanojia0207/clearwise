import { useState } from 'react';
import { Info, ShieldCheck, Trash2 } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useAsync } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { BrowserCheckGroup } from '../components/IssueGroups';
import { Badge, Button, Group, Note, Row, SkeletonRows, Spinner, Switch } from '../components/ui';
import type { PrivacySetting, TraceKind } from '../../shared/types';

const TRACES: { kind: TraceKind; title: string; sub: string; label: string }[] = [
  { kind: 'recent', title: 'Recent files list', sub: 'The list of files you opened recently in File Explorer and Quick access. The files themselves are not touched.', label: 'Clear' },
  { kind: 'run', title: 'Typed history', sub: 'What you typed in the Run box, the File Explorer address bar and File Explorer search.', label: 'Clear' },
  { kind: 'clipboard', title: 'Clipboard history', sub: 'Everything saved in clipboard history (Windows key + V). Pinned items stay.', label: 'Clear' },
];

export function PrivacyPage() {
  const { report, toast, confirm } = useStore();
  const [state, reload, setState] = useAsync(() => api.privacy.list(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const items = state.data ?? [];
  const groups = [...new Set(items.map((i) => i.group))];
  const protectedCount = items.filter((i) => i.on).length;

  const set = async (s: PrivacySetting, on: boolean) => {
    setBusy(s.id);
    try {
      const r = await api.privacy.set(s.id, on);
      report(r);
      if (r.ok) setState((st) => (st.data ? { status: 'success', data: st.data.map((x) => (x.id === s.id ? { ...x, on } : x)) } : st));
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(null);
  };

  const protectAll = async () => {
    const off = items.filter((i) => !i.on);
    const admin = off.some((i) => i.requiresAdmin);
    const ok = await confirm({
      title: `Turn on ${off.length} protections?`,
      message: `Ads, suggestions and tracking listed here are turned off.${admin ? ' Windows asks for administrator permission once for each system-wide setting.' : ''} You can switch any of them back.`,
      confirmLabel: 'Turn on all',
    });
    if (!ok) return;
    for (const s of off) await set(s, true);
    await reload();
  };

  const clear = async (kind: TraceKind) => {
    setBusy(`t:${kind}`);
    try {
      report(await api.privacy.clearTraces(kind));
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(null);
  };

  return (
    <PageShell
      title="Privacy"
      actions={
        items.length > 0 && protectedCount < items.length ? (
          <Button size="md" variant="primary" disabled={!!busy} onClick={protectAll}>
            <ShieldCheck size={15} weight="bold" /> Turn on all
          </Button>
        ) : undefined
      }
    >
      <p className="page-intro">Windows shows ads and suggestions and sends usage data by default. Each switch below turns one of those off using Windows' own settings, and switching it back restores the default.</p>

      {state.status === 'loading' && !state.data && (
        <Group title="Reading settings">
          <SkeletonRows rows={6} icon={false} label="Reading privacy settings" />
        </Group>
      )}
      {state.status === 'error' && (
        <Note tone="warn" icon={<Info size={16} />}>
          Couldn't read privacy settings: {state.error}
        </Note>
      )}

      {state.data && (
        <div className="t-callout c-2" style={{ margin: '-14px 2px -14px' }}>
          {protectedCount} of {items.length} protections on
        </div>
      )}

      {groups.map((g) => (
        <Group key={g} title={g} footer={g === 'Diagnostics' ? 'On Windows Home and Pro, “required only” is the lowest level Windows allows.' : undefined}>
          {items
            .filter((i) => i.group === g)
            .map((s) => (
              <Row
                key={s.id}
                title={
                  <>
                    <span className="truncate">{s.label}</span>
                    {s.requiresAdmin && <Badge tone="blue">Admin</Badge>}
                  </>
                }
                sub={s.description}
                aside={
                  <>
                    {busy === s.id && <Spinner label="Saving" />}
                    <Switch checked={s.on} disabled={!!busy} onChange={(v) => set(s, v)} label={s.label} />
                  </>
                }
              />
            ))}
        </Group>
      ))}

      <BrowserCheckGroup />

      <Group title="Activity traces" footer="These lists only exist on this PC. Clearing them doesn't change any settings.">
        {TRACES.map((t) => (
          <Row
            key={t.kind}
            inset={62}
            leading={
              <span className="tile" aria-hidden>
                <Trash2 size={16} />
              </span>
            }
            title={t.title}
            sub={t.sub}
            aside={
              <Button loading={busy === `t:${t.kind}`} disabled={!!busy} onClick={() => clear(t.kind)}>
                {t.label}
              </Button>
            }
          />
        ))}
      </Group>
    </PageShell>
  );
}
