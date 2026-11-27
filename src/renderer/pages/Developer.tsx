import { useEffect, useMemo, useState } from 'react';
import { Code2, FolderOpen, FolderPlus, Package, Search, X } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useProgress } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { CategoryList } from '../components/CategoryList';
import { Badge, Button, Checkbox, Empty, Group, Progress, Row, Segmented } from '../components/ui';
import { formatBytes, plural, timeAgo } from '../../shared/format';
import type { ProjectItem } from '../../shared/types';

type Age = 'all' | '30' | '90';

export function DeveloperPage() {
  const { junk, scanJunk, cleanJunk, confirm, toast } = useStore();
  const caches = Object.values(junk.results).filter((r) => r.group === 'developer');
  const cacheBusy = junk.dev.phase === 'scanning' || junk.dev.phase === 'cleaning';
  const cacheSelected = caches.filter((r) => junk.selected.has(r.id));
  const cacheSelectedBytes = cacheSelected.reduce((a, r) => a + (r.bytes ?? 0), 0);

  useEffect(() => {
    if (!caches.length && !cacheBusy) void scanJunk('dev');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [roots, setRoots] = useState<string[]>([]);
  useEffect(() => {
    api.app.defaultRoots().then(setRoots, () => undefined);
  }, []);

  const [phase, setPhase] = useState<'idle' | 'scanning' | 'ready' | 'cleaning' | 'error'>('idle');
  const [items, setItems] = useState<ProjectItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [age, setAge] = useState<Age>('all');
  const [progress, setProgress] = useProgress(['projects', 'clean']);
  const [cacheProgress] = useProgress(['junk', 'clean'], 'dev');

  const shown = useMemo(() => {
    const cutoff = age === 'all' ? Infinity : Date.now() - Number(age) * 86_400_000;
    return items.filter((i) => age === 'all' || i.modified < cutoff);
  }, [items, age]);
  const shownSelected = shown.filter((i) => selected.has(i.id));
  const selBytes = shownSelected.reduce((a, i) => a + i.bytes, 0);

  const scanProjects = async () => {
    setPhase('scanning');
    setProgress(null);
    setError('');
    try {
      const res = await api.projects.scan(roots);
      setItems(res);
      setSelected(new Set(res.filter((i) => i.risk === 'safe' && i.modified < Date.now() - 30 * 86_400_000).map((i) => i.id)));
      setPhase('ready');
    } catch (e) {
      setError(errorText(e));
      setPhase('error');
    }
  };

  const cleanProjects = async () => {
    const ids = shownSelected.map((i) => i.id);
    const review = shownSelected.some((i) => i.risk === 'review');
    const ok = await confirm({
      title: `Delete ${plural(ids.length, 'folder')}?`,
      message: (
        <>
          {formatBytes(selBytes)} will be permanently deleted. Your source code is not touched; run your install or build command to bring these back.
          {review && ' Some selected folders are build outputs or virtual environments: make sure you do not need them as they are.'}
        </>
      ),
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    setPhase('cleaning');
    try {
      const s = await api.projects.clean(ids);
      setItems((list) => list.filter((i) => !(i.id in s.perItem) || (s.perItem[i.id]?.skippedFiles ?? 0) > 0));
      setSelected(new Set());
      toast(`Freed ${formatBytes(s.freedBytes)}${s.skippedFiles ? ` · ${plural(s.skippedFiles, 'file')} in use were skipped` : ''}`);
      setPhase('ready');
    } catch (e) {
      toast(errorText(e), 'error');
      setPhase('ready');
    }
  };

  const onCleanCaches = async () => {
    const ok = await confirm({
      title: `Clear ${plural(cacheSelected.length, 'cache')}?`,
      message: `${formatBytes(cacheSelectedBytes)} of package and tool caches will be deleted. Tools download what they need again on next use.`,
      confirmLabel: 'Clear caches',
    });
    if (!ok) return;
    const s = await cleanJunk(cacheSelected.map((r) => r.id), 'dev');
    if (s) toast(`Freed ${formatBytes(s.freedBytes)}`);
  };

  const addFolder = async () => {
    const p = await api.app.pickFolder();
    if (p && !roots.includes(p)) setRoots([...roots, p]);
  };

  const allOn = shown.length > 0 && shown.every((i) => selected.has(i.id));
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  return (
    <PageShell title="Developer files">
      <p className="c-2 page-intro">Dependency folders, build output and package caches pile up fast. Everything here can be rebuilt from your source code or downloaded again.</p>

      <Group
        title="Project folders"
        aside={
          phase === 'scanning' ? (
            <Button
              variant="plain"
              onClick={() => {
                void api.projects.cancel();
              }}
            >
              Stop
            </Button>
          ) : (
            <Button variant="primary" onClick={scanProjects} disabled={!roots.length || phase === 'cleaning'}>
              <Search size={13} aria-hidden /> {phase === 'idle' ? 'Find folders' : 'Scan again'}
            </Button>
          )
        }
        footer="Folders are only listed when the file that proves what they are sits beside them, such as package.json next to node_modules or Cargo.toml next to target."
      >
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span className="t-callout c-2" style={{ marginRight: 4 }}>
            Look in
          </span>
          <div className="chips">
            {roots.map((r) => (
              <span className="chip" key={r} title={r}>
                <span className="truncate">{r}</span>
                <button aria-label={`Remove ${r}`} onClick={() => setRoots(roots.filter((x) => x !== r))}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
          <Button variant="plain" onClick={addFolder}>
            <FolderPlus size={14} aria-hidden /> Add folder
          </Button>
        </div>

        {phase === 'scanning' && (
          <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8, padding: '14px' }}>
            <Progress value={progress?.task === 'projects' ? progress.fraction : undefined} label="Scanning project folders" />
            <div className="t-callout c-2 truncate">{progress?.message ?? 'Starting…'}</div>
          </div>
        )}

        {phase === 'error' && (
          <div className="row">
            <span className="c-red">{error}</span>
          </div>
        )}

        {phase === 'idle' && (
          <Empty icon={<Code2 size={22} />} title="Find node_modules and build folders">
            Scans the folders above for node_modules, .next, dist, target, __pycache__, .venv and similar folders, and shows how big each one is.
          </Empty>
        )}

        {(phase === 'ready' || phase === 'cleaning') && items.length === 0 && <Empty icon={<Package size={22} />} title="No project junk found">Nothing rebuildable was found in these folders.</Empty>}

        {(phase === 'ready' || phase === 'cleaning') && items.length > 0 && (
          <>
            <div className="row" style={{ gap: 12 }}>
              <Checkbox checked={allOn} indeterminate={!allOn && shownSelected.length > 0} onChange={(v) => setSelected(v ? new Set(shown.map((i) => i.id)) : new Set())} label="Select all" />
              <span className="t-callout c-2" style={{ flex: 1 }}>
                {plural(shown.length, 'folder')} · {formatBytes(shown.reduce((a, i) => a + i.bytes, 0))}
              </span>
              <Segmented<Age>
                label="Filter by age"
                value={age}
                onChange={setAge}
                options={[
                  { value: 'all', label: 'All' },
                  { value: '30', label: 'Untouched 30+ days' },
                  { value: '90', label: '90+ days' },
                ]}
              />
            </div>
            {shown.map((i) => (
              <Row
                key={i.id}
                as="label"
                inset={42}
                leading={<Checkbox checked={selected.has(i.id)} onChange={(v) => toggle(i.id, v)} label={`${i.kind} in ${i.project}`} disabled={phase === 'cleaning'} />}
                title={
                  <>
                    <span className="truncate">{i.project.split('\\').pop()}</span>
                    <Badge tone={i.risk === 'review' ? 'orange' : undefined}>{i.kind}</Badge>
                  </>
                }
                sub={
                  <span className="truncate" style={{ display: 'block' }} title={i.paths.join('\n')}>
                    {i.project}
                    {i.paths.length > 1 ? ` · ${i.paths.length} folders` : ''} · changed {timeAgo(i.modified)}
                  </span>
                }
                aside={
                  <>
                    <Button
                      variant="plain"
                      className="icon-btn"
                      aria-label="Show in File Explorer"
                      title="Show in File Explorer"
                      onClick={(e) => {
                        e.preventDefault();
                        void api.app.reveal(i.paths[0]);
                      }}
                    >
                      <FolderOpen size={14} />
                    </Button>
                    <span className="row-value">{formatBytes(i.bytes)}</span>
                  </>
                }
              />
            ))}
          </>
        )}
      </Group>

      {(phase === 'ready' || phase === 'cleaning') && shownSelected.length > 0 && (
        <div className="action-bar">
          <div className="grow">
            <div className="t-headline num">{formatBytes(selBytes)} selected</div>
            <div className="t-callout c-2">{plural(shownSelected.length, 'folder')}</div>
          </div>
          <Button variant="destructive" size="md" loading={phase === 'cleaning'} onClick={cleanProjects}>
            Delete folders
          </Button>
        </div>
      )}

      <CategoryList busy={cacheBusy} title="Package and tool caches" items={caches} footer="Shared caches used by npm, Yarn, pip, NuGet, Cargo, Go and other tools. Items marked Review take a while to download again." />
      {junk.dev.phase === 'scanning' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="t-headline">Measuring package caches</div>
          <Progress value={cacheProgress?.fraction} label="Scanning caches" />
          <div className="t-callout c-2 truncate">{cacheProgress?.message ?? 'Starting…'} · big caches can hold hundreds of thousands of files</div>
        </div>
      )}
      {cacheSelected.length > 0 && !(phase === 'ready' && shownSelected.length > 0) && (
        <div className="action-bar">
          <div className="grow">
            <div className="t-headline num">{formatBytes(cacheSelectedBytes)} of caches selected</div>
            <div className="t-callout c-2">{plural(cacheSelected.length, 'cache')}</div>
          </div>
          <Button variant="primary" size="md" loading={junk.dev.phase === 'cleaning'} disabled={cacheBusy} onClick={onCleanCaches}>
            Clear caches
          </Button>
        </div>
      )}
    </PageShell>
  );
}
