import { useEffect, useState } from 'react';
import { Archive, Disc3, File, FileText, FolderOpen, FolderPlus, HardDrive, Image, Music, Package, Search, Video, X, type IconType } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useProgress } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { FileTypeBreakdown } from '../components/ExtraGroups';
import { Button, Checkbox, Elapsed, Empty, Group, Progress, Row, Segmented } from '../components/ui';
import { formatBytes, plural, timeAgo } from '../../shared/format';
import type { LargeFileItem } from '../../shared/types';

const MB = 1024 * 1024;
const KIND_ICON: Record<LargeFileItem['kind'], { icon: IconType; tone: string; label: string }> = {
  video: { icon: Video, tone: 'pink', label: 'Video' },
  'disk-image': { icon: Disc3, tone: 'purple', label: 'Disk image' },
  archive: { icon: Archive, tone: 'orange', label: 'Archive' },
  installer: { icon: Package, tone: 'blue', label: 'Installer' },
  audio: { icon: Music, tone: 'red', label: 'Audio' },
  image: { icon: Image, tone: 'teal', label: 'Image' },
  document: { icon: FileText, tone: 'indigo', label: 'Document' },
  other: { icon: File, tone: 'gray', label: 'File' },
};

type Threshold = '100' | '500' | '1024';

export function LargeFilesPage() {
  const { confirm, toast } = useStore();
  const [roots, setRoots] = useState<string[]>([]);
  const [threshold, setThreshold] = useState<Threshold>('500');
  const [phase, setPhase] = useState<'idle' | 'scanning' | 'ready' | 'deleting' | 'error'>('idle');
  const [items, setItems] = useState<LargeFileItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [progress, setProgress] = useProgress(['large', 'clean']);

  useEffect(() => {
    api.app.defaultRoots().then(setRoots, () => undefined);
  }, []);

  const scan = async () => {
    setPhase('scanning');
    setProgress(null);
    setSelected(new Set());
    try {
      setItems(await api.large.scan(roots, Number(threshold) * MB));
      setPhase('ready');
    } catch (e) {
      setError(errorText(e));
      setPhase('error');
    }
  };

  const sel = items.filter((i) => selected.has(i.id));
  const selBytes = sel.reduce((a, i) => a + i.bytes, 0);

  const remove = async () => {
    const ok = await confirm({
      title: `Permanently delete ${plural(sel.length, 'file')}?`,
      message: (
        <>
          {formatBytes(selBytes)} will be deleted and will <strong>not</strong> go to the Recycle Bin. Make sure you have a copy of anything you want to keep.
        </>
      ),
      confirmLabel: 'Delete permanently',
      destructive: true,
    });
    if (!ok) return;
    setPhase('deleting');
    try {
      const s = await api.large.remove(sel.map((i) => i.id));
      setItems((list) => list.filter((i) => !(i.id in s.perItem) || (s.perItem[i.id]?.skippedFiles ?? 0) > 0));
      setSelected(new Set());
      toast(`Deleted ${formatBytes(s.freedBytes)}${s.skippedFiles ? ` · ${plural(s.skippedFiles, 'file')} in use could not be deleted` : ''}`, s.skippedFiles && !s.freedBytes ? 'error' : 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setPhase('ready');
  };

  const addFolder = async () => {
    const p = await api.app.pickFolder();
    if (p && !roots.includes(p)) setRoots([...roots, p]);
  };

  const allOn = items.length > 0 && items.every((i) => selected.has(i.id));

  return (
    <PageShell title="Big files">
      <p className="c-2 page-intro">Big files you may have forgotten: old videos, disk images, archives and installers. Nothing is selected for you; review each one.</p>

      <Group
        title="Search"
        aside={
          phase === 'scanning' ? (
            <Button variant="plain" onClick={() => void api.large.cancel()}>
              Stop
            </Button>
          ) : (
            <Button variant="primary" onClick={scan} disabled={!roots.length || phase === 'deleting'}>
              <Search size={13} aria-hidden /> {phase === 'idle' ? 'Find large files' : 'Search again'}
            </Button>
          )
        }
        footer="System files, program folders and app data are skipped."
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
        <Row
          title="Minimum size"
          aside={
            <Segmented<Threshold>
              label="Minimum file size"
              value={threshold}
              onChange={setThreshold}
              options={[
                { value: '100', label: '100 MB' },
                { value: '500', label: '500 MB' },
                { value: '1024', label: '1 GB' },
              ]}
            />
          }
        />
      </Group>

      {phase === 'scanning' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="t-headline" style={{ display: 'flex', justifyContent: 'space-between' }}>Searching <Elapsed /></div>
          <Progress label="Searching for large files" />
          <div className="t-callout c-2 truncate">{progress?.message ?? 'Starting…'}</div>
        </div>
      )}
      {phase === 'error' && <div className="c-red">{error}</div>}

      {(phase === 'ready' || phase === 'deleting') && <FileTypeBreakdown items={items} />}

      {(phase === 'ready' || phase === 'deleting') && (
        <Group
          title={`${plural(items.length, 'file')} · ${formatBytes(items.reduce((a, i) => a + i.bytes, 0))}`}
          aside={
            items.length > 0 && (
              <Button variant="plain" onClick={() => setSelected(allOn ? new Set() : new Set(items.map((i) => i.id)))}>
                {allOn ? 'Deselect all' : 'Select all'}
              </Button>
            )
          }
        >
          {items.length === 0 ? (
            <Empty icon={<HardDrive size={22} />} title="No large files found">
              No files over {threshold === '1024' ? '1 GB' : `${threshold} MB`} in these folders. Try a smaller size or add another folder.
            </Empty>
          ) : (
            items.map((i) => {
              const k = KIND_ICON[i.kind];
              return (
                <Row
                  key={i.id}
                  as="label"
                  inset={80}
                  leading={
                    <>
                      <Checkbox checked={selected.has(i.id)} disabled={phase === 'deleting'} onChange={(v) => setSelected((s) => { const n = new Set(s); if (v) n.add(i.id); else n.delete(i.id); return n; })} label={i.name} />
                      <span className={`tile tile-lg ${k.tone}`} aria-hidden>
                        <k.icon size={15} />
                      </span>
                    </>
                  }
                  title={<span className="truncate">{i.name}</span>}
                  sub={
                    <span className="truncate" style={{ display: 'block' }} title={i.path}>
                      {k.label} · modified {timeAgo(i.modified)} · {i.path.slice(0, i.path.length - i.name.length - 1)}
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
                          void api.app.reveal(i.path);
                        }}
                      >
                        <FolderOpen size={14} />
                      </Button>
                      <span className="row-value">{formatBytes(i.bytes)}</span>
                    </>
                  }
                />
              );
            })
          )}
        </Group>
      )}

      {sel.length > 0 && (
        <div className="action-bar">
          <div className="grow">
            <div className="t-headline num">{formatBytes(selBytes)} selected</div>
            <div className="t-callout c-2">{plural(sel.length, 'file')} · deleted permanently</div>
          </div>
          <Button variant="destructive" size="md" loading={phase === 'deleting'} onClick={remove}>
            Delete
          </Button>
        </div>
      )}
    </PageShell>
  );
}
