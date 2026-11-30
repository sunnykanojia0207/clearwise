import { useEffect, useMemo, useState } from 'react';
import { File, FolderOpen, FolderPlus, Layers, Search, X } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useProgress } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { Badge, Button, Checkbox, Elapsed, Empty, Group, Progress, Row, Segmented } from '../components/ui';
import { formatBytes, plural, timeAgo } from '../../shared/format';
import type { BrokenShortcut, DuplicateGroup, EmptyFolder } from '../../shared/types';

type Mode = 'duplicates' | 'empty' | 'shortcuts';
const MB = 1024 * 1024;

export function TidyPage() {
  const { confirm, toast, report } = useStore();
  const [mode, setMode] = useState<Mode>('duplicates');
  const [roots, setRoots] = useState<string[]>([]);
  const [phase, setPhase] = useState<'idle' | 'scanning' | 'ready' | 'working'>('idle');
  const [error, setError] = useState('');
  const [dupes, setDupes] = useState<DuplicateGroup[]>([]);
  const [empties, setEmpties] = useState<EmptyFolder[]>([]);
  const [shortcuts, setShortcuts] = useState<BrokenShortcut[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useProgress('tidy');

  useEffect(() => {
    api.app.defaultRoots().then(setRoots, () => undefined);
  }, []);

  const switchMode = (m: Mode) => {
    setMode(m);
    setPhase('idle');
    setSelected(new Set());
    setError('');
  };

  const scan = async () => {
    setPhase('scanning');
    setProgress(null);
    setSelected(new Set());
    setError('');
    try {
      if (mode === 'duplicates') {
        const g = await api.tidy.duplicates(roots, MB);
        setDupes(g);
        // Pre-select every copy except the newest in each group.
        setSelected(new Set(g.flatMap((x) => x.files.slice(1).map((f) => f.id))));
      } else if (mode === 'empty') {
        const e = await api.tidy.emptyFolders(roots);
        setEmpties(e);
        setSelected(new Set(e.map((x) => x.id)));
      } else {
        const s = await api.tidy.brokenShortcuts();
        setShortcuts(s);
        setSelected(new Set(s.map((x) => x.id)));
      }
      setPhase('ready');
    } catch (e) {
      setError(errorText(e));
      setPhase('idle');
    }
  };

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const dupeBytes = useMemo(() => dupes.reduce((a, g) => a + g.files.filter((f) => selected.has(f.id)).length * g.bytes, 0), [dupes, selected]);
  const wasted = dupes.reduce((a, g) => a + g.bytes * (g.files.length - 1), 0);
  const allCopiesSelected = dupes.some((g) => g.files.every((f) => selected.has(f.id)));

  const act = async () => {
    const ids = [...selected];
    if (mode === 'empty') {
      setPhase('working');
      try {
        const r = await api.tidy.removeEmpty(ids);
        report(r);
        setEmpties((l) => l.filter((x) => !selected.has(x.id)));
        setSelected(new Set());
      } catch (e) {
        toast(errorText(e), 'error');
      }
      setPhase('ready');
      return;
    }
    const ok = await confirm({
      title: mode === 'duplicates' ? `Move ${plural(ids.length, 'copy', 'copies')} to the Recycle Bin?` : `Move ${plural(ids.length, 'shortcut')} to the Recycle Bin?`,
      message:
        mode === 'duplicates'
          ? allCopiesSelected
            ? 'Every copy of at least one file is selected, so that file would be gone from its original place. You can still restore it from the Recycle Bin.'
            : `${formatBytes(dupeBytes)} of duplicates go to the Recycle Bin. One copy of each file stays where it is.`
          : 'Shortcuts whose program or file no longer exists go to the Recycle Bin.',
      confirmLabel: 'Move to Recycle Bin',
      destructive: allCopiesSelected,
    });
    if (!ok) return;
    setPhase('working');
    try {
      const s = await api.tidy.recycle(ids);
      const done = new Set(Object.entries(s.perItem).filter(([, v]) => v.skippedFiles === 0).map(([k]) => k));
      if (mode === 'duplicates') setDupes((gs) => gs.map((g) => ({ ...g, files: g.files.filter((f) => !done.has(f.id)) })).filter((g) => g.files.length > 1));
      else setShortcuts((l) => l.filter((x) => !done.has(x.id)));
      setSelected(new Set());
      toast(`Moved ${plural(s.deletedFiles, 'item')} to the Recycle Bin${s.freedBytes ? ` (${formatBytes(s.freedBytes)})` : ''}${s.skippedFiles ? `. ${s.skippedFiles} could not be moved` : ''}`);
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setPhase('ready');
  };

  const addFolder = async () => {
    const p = await api.app.pickFolder();
    if (p && !roots.includes(p)) setRoots([...roots, p]);
  };

  const count = mode === 'duplicates' ? dupes.length : mode === 'empty' ? empties.length : shortcuts.length;

  return (
    <PageShell title="Duplicate files">
      <p className="page-intro">Identical copies of the same file, folders with nothing in them, and shortcuts that point to programs you removed. Duplicates and shortcuts go to the Recycle Bin, so you can undo.</p>

      <Group
        title={
          <Segmented<Mode>
            label="What to find"
            value={mode}
            onChange={switchMode}
            options={[
              { value: 'duplicates', label: 'Duplicate files' },
              { value: 'empty', label: 'Empty folders' },
              { value: 'shortcuts', label: 'Broken shortcuts' },
            ]}
          />
        }
        aside={
          phase === 'scanning' ? (
            <Button variant="plain" onClick={() => void api.tidy.cancel()}>
              Stop
            </Button>
          ) : (
            <Button variant="primary" onClick={scan} disabled={(mode !== 'shortcuts' && !roots.length) || phase === 'working'}>
              <Search size={14} aria-hidden /> {phase === 'idle' ? 'Find' : 'Search again'}
            </Button>
          )
        }
        footer={
          mode === 'duplicates'
            ? 'Files of 1 MB or more are compared by content (SHA-256), not by name. Hard links are recognised and never counted twice.'
            : mode === 'empty'
              ? 'A folder counts as empty when it holds nothing, or only other empty folders. Hidden dot-folders and app data are skipped.'
              : 'Checks your Desktop and Start menu.'
        }
      >
        {mode !== 'shortcuts' && (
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
              <FolderPlus size={15} aria-hidden /> Add folder
            </Button>
          </div>
        )}
        {phase === 'scanning' && (
          <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <Progress value={progress?.fraction} label="Searching" />
            <div className="t-callout c-2" style={{ display: 'flex', gap: 12 }}><span className="truncate" style={{ flex: 1 }}>{progress?.message ?? 'Starting…'}</span><Elapsed /></div>
          </div>
        )}
        {error && (
          <div className="row">
            <span className="c-red">{error}</span>
          </div>
        )}
      </Group>

      {(phase === 'ready' || phase === 'working') && count === 0 && (
        <div className="card">
          <Empty icon={<Layers size={22} />} title={mode === 'duplicates' ? 'No duplicates found' : mode === 'empty' ? 'No empty folders' : 'No broken shortcuts'}>
            {mode === 'duplicates' ? 'No identical files of 1 MB or more in these folders.' : 'Nothing to tidy here.'}
          </Empty>
        </div>
      )}

      {mode === 'duplicates' && dupes.length > 0 && (phase === 'ready' || phase === 'working') && (
        <>
          <div className="t-callout c-2" style={{ marginBottom: -20, padding: '0 2px' }}>
            {plural(dupes.length, 'file')} have copies, wasting {formatBytes(wasted)}. The newest copy of each is kept by default.
          </div>
          {dupes.slice(0, 150).map((g) => (
            <Group key={g.id} title={<span className="truncate" style={{ maxWidth: 560, display: 'inline-block' }}>{g.files[0].path.split('\\').pop()}</span>} aside={<span className="t-callout c-2 num">{g.files.length} copies · {formatBytes(g.bytes)} each</span>}>
              {g.files.map((f, i) => (
                <Row
                  key={f.id}
                  as="label"
                  inset={48}
                  leading={<Checkbox checked={selected.has(f.id)} disabled={phase === 'working'} onChange={(v) => toggle(f.id, v)} label={f.path} />}
                  title={
                    <>
                      <span className="truncate mono" title={f.path}>{f.path}</span>
                      {i === 0 && <Badge tone="green">Newest</Badge>}
                    </>
                  }
                  sub={`Modified ${timeAgo(f.modified)}`}
                  aside={
                    <Button variant="plain" className="icon-btn" aria-label="Show in File Explorer" title="Show in File Explorer" onClick={(e) => { e.preventDefault(); void api.app.reveal(f.path); }}>
                      <FolderOpen size={15} />
                    </Button>
                  }
                />
              ))}
            </Group>
          ))}
        </>
      )}

      {mode === 'empty' && empties.length > 0 && (phase === 'ready' || phase === 'working') && (
        <Group title={plural(empties.length, 'empty folder')}>
          {empties.slice(0, 500).map((f) => (
            <Row key={f.id} as="label" inset={48} leading={<Checkbox checked={selected.has(f.id)} onChange={(v) => toggle(f.id, v)} label={f.path} />} title={<span className="truncate mono">{f.path}</span>} />
          ))}
        </Group>
      )}

      {mode === 'shortcuts' && shortcuts.length > 0 && (phase === 'ready' || phase === 'working') && (
        <Group title={plural(shortcuts.length, 'broken shortcut')}>
          {shortcuts.map((s) => (
            <Row
              key={s.id}
              as="label"
              inset={48}
              leading={<Checkbox checked={selected.has(s.id)} onChange={(v) => toggle(s.id, v)} label={s.path} />}
              title={<span className="truncate">{s.path.split('\\').pop()?.replace(/\.lnk$/i, '')}</span>}
              sub={
                <span className="truncate mono" style={{ display: 'block' }}>
                  <File size={11} aria-hidden /> Missing: {s.target}
                </span>
              }
            />
          ))}
        </Group>
      )}

      {selected.size > 0 && (phase === 'ready' || phase === 'working') && count > 0 && (
        <div className="action-bar">
          <div className="grow">
            <div className="t-headline num">
              {mode === 'duplicates' ? `${formatBytes(dupeBytes)} selected` : `${plural(selected.size, mode === 'empty' ? 'folder' : 'shortcut')} selected`}
            </div>
            <div className="t-callout c-2">{mode === 'empty' ? 'Empty folders are removed directly' : 'Goes to the Recycle Bin'}</div>
          </div>
          <Button variant="primary" size="md" loading={phase === 'working'} onClick={act}>
            {mode === 'empty' ? 'Remove folders' : 'Move to Recycle Bin'}
          </Button>
        </div>
      )}
    </PageShell>
  );
}
