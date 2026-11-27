import { Info, RefreshCw, Sparkles } from '../components/icons';
import { useProgress } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { AutoCleanGroup } from '../components/ExtraGroups';
import { CategoryList } from '../components/CategoryList';
import { Button, Empty, Note, Progress } from '../components/ui';
import { formatBytes, plural } from '../../shared/format';

export function JunkPage() {
  const { junk, scanJunk, cleanJunk, confirm, toast } = useStore();
  const [progress] = useProgress(['junk', 'clean'], 'main');
  const items = Object.values(junk.results).filter((r) => r.group !== 'developer');
  const busy = junk.main.phase === 'scanning' || junk.main.phase === 'cleaning';
  const selected = items.filter((r) => junk.selected.has(r.id));
  const selectedBytes = selected.reduce((a, r) => a + (r.bytes ?? 0), 0);
  const unknownSelected = selected.some((r) => r.bytes === null);

  const onClean = async () => {
    const recycle = selected.some((r) => r.id === 'recycle-bin');
    const admin = selected.some((r) => r.requiresAdmin);
    const ok = await confirm({
      title: `Clean ${plural(selected.length, 'item')}?`,
      message: (
        <>
          {formatBytes(selectedBytes)}
          {unknownSelected ? ' or more' : ''} will be permanently deleted. Files in use are skipped.
          {recycle && ' The Recycle Bin will be emptied and its files cannot be restored.'}
          {admin && ' Windows will ask for administrator permission once.'}
        </>
      ),
      confirmLabel: 'Clean',
      destructive: recycle,
    });
    if (!ok) return;
    const s = await cleanJunk(selected.map((r) => r.id));
    if (!s) return;
    if (s.adminDeclined) toast('System items were skipped because administrator permission was declined.', 'info');
    toast(`Freed ${formatBytes(s.freedBytes)}${s.skippedFiles ? ` · ${plural(s.skippedFiles, 'file')} in use were skipped` : ''}`);
  };

  const scannedOnce = items.length > 0;

  return (
    <PageShell
      title="Junk files"
      actions={
        scannedOnce && (
          <Button size="md" onClick={() => scanJunk()} disabled={busy}>
            <RefreshCw size={14} aria-hidden /> Scan again
          </Button>
        )
      }
    >
      {!scannedOnce && !busy && junk.main.phase !== 'error' && (
        <div className="card">
          <Empty
            icon={<Sparkles size={22} />}
            title="Find junk files"
            action={
              <Button variant="primary" size="lg" onClick={() => scanJunk()}>
                Scan
              </Button>
            }
          >
            Looks through temporary files, browser and app caches, Windows Update leftovers, crash dumps and more. You choose what gets deleted.
          </Empty>
        </div>
      )}

      {busy && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="t-headline">{junk.main.phase === 'scanning' ? 'Scanning' : 'Cleaning'}</div>
          <Progress value={progress?.fraction} label="Progress" />
          <div className="t-callout c-2 truncate">{progress?.message ?? 'Starting…'}</div>
        </div>
      )}

      {junk.main.phase === 'error' && (
        <Note tone="warn" icon={<Info size={16} />}>
          <strong>Something went wrong.</strong> {junk.main.error}{' '}
          <Button variant="plain" onClick={() => scanJunk()}>
            Try again
          </Button>
        </Note>
      )}

      <AutoCleanGroup />

      {scannedOnce && (
        <>
          <CategoryList busy={busy} title="Windows" items={items.filter((r) => r.group === 'system')} />
          <CategoryList busy={busy} title="Browsers" items={items.filter((r) => r.group === 'browsers')} footer="Only caches are removed. You stay signed in and keep your history, bookmarks and passwords. Close a browser first to clean all of its cache." />
          <CategoryList busy={busy} title="Apps" items={items.filter((r) => r.group === 'apps')} footer="If Windows Settings keeps showing about 8.6 GB of temporary files that never go away, that is a known Windows 11 display bug, not real files." />

          <div className="action-bar">
            <div className="grow">
              <div className="t-headline num">
                {selected.length ? `${formatBytes(selectedBytes)}${unknownSelected ? '+' : ''} selected` : 'Nothing selected'}
              </div>
              <div className="t-callout c-2">{selected.length ? plural(selected.length, 'location') : 'Tick the items you want to clean.'}</div>
            </div>
            <Button variant="primary" size="md" disabled={!selected.length || busy} loading={junk.main.phase === 'cleaning'} onClick={onClean}>
              Clean
            </Button>
          </div>
        </>
      )}
    </PageShell>
  );
}
