import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, CheckCircle2, File, FileText, HardDrive, History, Image, Info, Music, RotateCcw, Search, Trash2, Video, X } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useAsync, useProgress } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { Badge, Button, Checkbox, Elapsed, Empty, Group, Note, Progress, Row, Segmented, SkeletonRows } from '../components/ui';
import { formatBytes, plural, timeAgo } from '../../shared/format';
import type { DeletedFile, RecoveryCategory, RecoveryScanOptions, RecycledItem } from '../../shared/types';
import type { IconType as Icon } from '../components/icons';

type Source = 'bin' | 'deep';
type Cat = RecoveryCategory | 'all';
type Sort = 'date' | 'size' | 'name';
type Origin = 'all' | 'table' | 'snapshot' | 'carved';
type Phase = 'starting' | 'table' | 'snapshots' | 'carving' | 'done';
type Kind = Exclude<RecoveryCategory, 'other'>;
type When = 'any' | 'day' | 'week' | 'month' | 'year' | 'custom';

const CATS: { id: Cat; label: string; icon: Icon }[] = [
  { id: 'all', label: 'All', icon: File },
  { id: 'pictures', label: 'Pictures', icon: Image },
  { id: 'videos', label: 'Videos', icon: Video },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'music', label: 'Music', icon: Music },
  { id: 'archives', label: 'Archives', icon: Archive },
  { id: 'other', label: 'Other', icon: File },
];
const KINDS = CATS.filter((c) => c.id !== 'all' && c.id !== 'other') as { id: Kind; label: string; icon: Icon }[];
const iconFor = (c: RecoveryCategory): Icon => CATS.find((x) => x.id === c)?.icon ?? File;

const WHEN: { id: When; label: string; days?: number }[] = [
  { id: 'any', label: 'Any time' },
  { id: 'day', label: 'Last 24 hours', days: 1 },
  { id: 'week', label: 'Last 7 days', days: 7 },
  { id: 'month', label: 'Last 30 days', days: 30 },
  { id: 'year', label: 'Last year', days: 365 },
  { id: 'custom', label: 'Custom' },
];

/** Long result lists are cut to this many rows; search or a category narrows them. */
const SHOW = 400;

const CHANCE: Record<DeletedFile['chance'], { label: string; tone?: 'green' | 'orange' | 'red'; hint: string }> = {
  good: { label: 'Good chance', tone: 'green', hint: 'Its space on the drive has not been reused.' },
  partial: { label: 'Partly overwritten', tone: 'orange', hint: 'Some of its space was reused; the file may open damaged.' },
  overwritten: { label: 'Overwritten', tone: 'red', hint: 'Its space was reused by other files; it cannot be recovered.' },
  unsupported: { label: 'Not recoverable', hint: 'Compressed or encrypted files cannot be recovered this way.' },
  erased: { label: 'Erased by drive', tone: 'red', hint: 'The drive has wiped this file\'s data (SSDs do this automatically after a delete). No tool can recover it.' },
};

const PHASES: { id: Exclude<Phase, 'starting' | 'done'>; label: string; hint: string; origin: Exclude<Origin, 'all'> }[] = [
  { id: 'table', label: 'File table', hint: 'Recently deleted, with names', origin: 'table' },
  { id: 'snapshots', label: 'Restore points', hint: 'Earlier copies Windows kept', origin: 'snapshot' },
  { id: 'carving', label: 'Deep signature scan', hint: 'Free space, formats, cards', origin: 'carved' },
];

const dayStart = (iso: string) => (iso ? new Date(`${iso}T00:00:00`).getTime() : null);
const dayEnd = (iso: string) => (iso ? new Date(`${iso}T23:59:59`).getTime() : null);

export function RecoverPage() {
  const { toast, report, confirm } = useStore();
  const [source, setSource] = useState<Source>('bin');
  const [cat, setCat] = useState<Cat>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('date');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  // Recycle Bin
  const [bin, reloadBin] = useAsync(() => api.recovery.recycleBin(), []);

  // Deep scan: what to look for
  const [drives] = useAsync(() => api.app.drives(), []);
  const [inv] = useAsync(() => api.hardware.inventory(), []);
  /** "SSD" / "HDD" per drive letter, from the hardware inventory. */
  const mediaOf = (letter: string): string => {
    const l = letter.slice(0, 2).toUpperCase();
    const disk = inv.data?.disks.find((d) => d.volumes.some((v) => v.letter.toUpperCase() === l));
    return disk?.media ?? '';
  };
  const [drive, setDrive] = useState('');
  const [kinds, setKinds] = useState<Set<Kind>>(new Set());
  const [extra, setExtra] = useState('');
  const [when, setWhen] = useState<When>('any');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [nameText, setNameText] = useState('');
  const [mode, setMode] = useState<'full' | 'quick'>('full');
  const [editing, setEditing] = useState(true);

  // Deep scan: progress and results
  const [scan, setScan] = useState<{ files: DeletedFile[]; ssd: boolean; drive: string; ntfs: boolean; snapshots: number; stopped: boolean; done: boolean; carved: boolean } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [phase, setPhase] = useState<Phase>('starting');
  const [onlyLikely, setOnlyLikely] = useState(true);
  const [origin, setOrigin] = useState<Origin>('all');
  const [progress, setProgress] = useProgress('recover');

  // While a scan runs, pull newly found files every second and a half so results appear live.
  const liveTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const haveRef = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => () => { if (liveTimer.current) clearInterval(liveTimer.current); }, []);
  const startLive = () => {
    if (liveTimer.current) clearInterval(liveTimer.current);
    haveRef.current = 0;
    liveTimer.current = setInterval(async () => {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        const r = await api.recovery.live(haveRef.current);
        setPhase(r.phase);
        if (r.files.length) {
          haveRef.current += r.files.length;
          setScan((c) => (c ? { ...c, files: [...c.files, ...r.files] } : c));
        }
      } catch {
        /* next tick */
      }
      inFlight.current = false;
    }, 1500);
  };

  const extraList = extra.split(/[\s,;]+/).filter(Boolean);
  const options = (): RecoveryScanOptions => {
    const preset = WHEN.find((w) => w.id === when);
    return {
      categories: [...kinds],
      extensions: extraList,
      since: when === 'custom' ? dayStart(from) : preset?.days ? Date.now() - preset.days * 86_400_000 : null,
      until: when === 'custom' ? dayEnd(to) : null,
      name: nameText,
    };
  };
  // The signature scan cannot see names or extra extensions; it only runs for its own types.
  const carving = mode === 'full' && !nameText.trim() && (kinds.size > 0 || extraList.length === 0);
  const filterSummary = () => {
    const parts: string[] = [];
    if (kinds.size) parts.push([...kinds].map((k) => KINDS.find((x) => x.id === k)!.label).join(', '));
    if (extraList.length) parts.push(`.${extraList.join(', .')}`);
    if (!parts.length) parts.push('All file types');
    if (when !== 'any') parts.push(when === 'custom' ? `${from || 'any date'} to ${to || 'today'}` : WHEN.find((w) => w.id === when)!.label.toLowerCase());
    if (nameText.trim()) parts.push(`name contains “${nameText.trim()}”`);
    return parts.join(' · ');
  };

  const items: (RecycledItem | DeletedFile)[] = source === 'bin' ? bin.data ?? [] : scan?.files ?? [];
  const usable =
    source === 'deep'
      ? items.filter((f) => {
          const d = f as DeletedFile;
          return (!onlyLikely || d.chance === 'good' || d.chance === 'partial') && (origin === 'all' || d.source === origin);
        })
      : items;
  const originCounts = useMemo(() => {
    const c: Record<string, number> = { table: 0, snapshot: 0, carved: 0 };
    for (const f of scan?.files ?? []) if (!onlyLikely || f.chance === 'good' || f.chance === 'partial') c[f.source]++;
    return c;
  }, [scan, onlyLikely]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: usable.length };
    for (const f of usable) c[f.category] = (c[f.category] ?? 0) + 1;
    return c;
  }, [usable]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = usable.filter((f) => (cat === 'all' || f.category === cat) && (!q || f.name.toLowerCase().includes(q) || f.folder.toLowerCase().includes(q)));
    const date = (f: RecycledItem | DeletedFile) => ('deleted' in f ? f.deleted : f.modified);
    list.sort((a, b) => (sort === 'size' ? b.bytes - a.bytes : sort === 'name' ? a.name.localeCompare(b.name) : date(b) - date(a)));
    return list;
  }, [usable, cat, query, sort]);

  const switchSource = (s: Source) => {
    setSource(s);
    setSelected(new Set());
    setCat('all');
  };
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const selItems = shown.filter((f) => selected.has(f.id));
  const selBytes = selItems.reduce((a, f) => a + f.bytes, 0);
  const pickable = (f: RecycledItem | DeletedFile) => !('chance' in f) || f.chance === 'good' || f.chance === 'partial';
  const allShownSelected = shown.length > 0 && shown.slice(0, SHOW).filter(pickable).every((f) => selected.has(f.id));

  const runScan = async () => {
    if (!drive) return;
    if (when === 'custom' && from && to && dayStart(from)! > dayEnd(to)!) {
      toast('The start date is after the end date.', 'error');
      return;
    }
    const willCarve = carving;
    setScanning(true);
    setStopping(false);
    setEditing(false);
    setPhase('starting');
    setProgress(null);
    setSelected(new Set());
    setOrigin('all');
    setCat('all');
    setScan({ files: [], ssd: false, drive, ntfs: true, snapshots: 0, stopped: false, done: false, carved: willCarve });
    startLive();
    try {
      const r = await api.recovery.scan(drive, mode, options());
      if (r.cancelled) {
        toast('Administrator permission was declined. Nothing was scanned.', 'info');
        setScan(null);
        setEditing(true);
      } else {
        setScan({ files: r.files, ssd: r.ssd, drive, ntfs: r.ntfs, snapshots: r.snapshots, stopped: r.stopped, done: true, carved: willCarve });
        toast(`${r.stopped ? 'Scan stopped' : 'Scan finished'}: ${plural(r.files.length, 'deleted file')} found.`, 'info');
      }
    } catch (e) {
      toast(errorText(e), 'error');
      setEditing(true);
    }
    if (liveTimer.current) clearInterval(liveTimer.current);
    setPhase('done');
    setScanning(false);
  };

  const stopScan = async () => {
    setStopping(true);
    await api.recovery.stop();
  };

  const restore = async () => {
    const ok = await confirm({
      title: `Restore ${plural(selItems.length, 'item')}?`,
      message: 'Each one goes back to the folder it was deleted from. If a file with the same name is there now, the restored copy gets “(restored)” added to its name.',
      confirmLabel: 'Restore',
    });
    if (!ok) return;
    setBusy(true);
    try {
      report(await api.recovery.restore(selItems.map((f) => f.id)));
      setSelected(new Set());
      await reloadBin();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  const recover = async () => {
    const dest = await api.app.pickFolder();
    if (!dest) return;
    if (scan && dest.slice(0, 2).toUpperCase() === scan.drive.slice(0, 2).toUpperCase()) {
      toast(`Choose a folder on a different drive than ${scan.drive.slice(0, 2)}. Saving there could overwrite the files you want back.`, 'error');
      return;
    }
    setBusy(true);
    try {
      const r = await api.recovery.recover(selItems.map((f) => f.id), dest);
      report(r);
      if (r.ok && r.folder) void api.app.reveal(r.folder);
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  const showResults = source === 'bin' || (scan && (scan.files.length > 0 || scan.done));
  const order: Phase[] = ['starting', 'table', 'snapshots', 'carving', 'done'];
  const phasesShown = PHASES.filter((p) => p.id === 'table' || (mode === 'full' && (p.id === 'snapshots' || scan?.carved)));

  return (
    <PageShell
      title="Recover files"
      actions={
        showResults ? (
          <label className="search-wrap">
            <Search size={14} aria-hidden />
            <input className="search" type="search" placeholder="Search results" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search results" />
          </label>
        ) : undefined
      }
    >
      <p className="page-intro">
        Get back files you deleted, even permanently. Start with the Recycle Bin; for Shift+Delete, an emptied Recycle Bin or a formatted drive, search the drive itself.
      </p>

      <Segmented<Source>
        label="Where to look"
        value={source}
        onChange={switchSource}
        options={[
          { value: 'bin', label: `Recycle Bin${bin.data ? ` · ${bin.data.length}` : ''}` },
          { value: 'deep', label: 'Deleted permanently' },
        ]}
      />

      {/* ------------------------------------------------ search form */}
      {source === 'deep' && editing && (
        <section className="card rec-form" aria-label="What to look for">
          <div className="rec-field">
            <div className="rec-label">
              <span className="rec-step">1</span> Drive
            </div>
            <div className="rec-drives">
              {!drives.data && <span className="c-3 t-callout">Reading drives…</span>}
              {drives.data?.map((d) => {
                const letter = d.letter.replace('\\', '');
                return (
                  <button key={d.letter} type="button" className={`rec-drive ${drive === d.letter ? 'on' : ''}`} onClick={() => setDrive(d.letter)} aria-pressed={drive === d.letter}>
                    <HardDrive size={20} aria-hidden />
                    <span className="rec-drive-text">
                      <strong>
                        {letter} {d.label && <span>{d.label}</span>}
                      </strong>
                      <span className="t-caption">
                        {mediaOf(d.letter) === 'SSD' ? 'SSD' : mediaOf(d.letter) === 'HDD' ? 'Hard disk' : 'Drive'} · {formatBytes(d.free)} free
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {drive && mediaOf(drive) === 'SSD' && (
            <Note tone="warn" icon={<Info size={16} />}>
              <strong>{drive.slice(0, 2)} is an SSD.</strong> SSDs erase a deleted file's data within minutes (TRIM), so most files deleted from it cannot come back, even when their names are still listed. Clearwise checks each file's data and marks wiped ones “Erased by drive”. Restore points, OneDrive's recycle bin or a backup are the best hope for SSD files.
            </Note>
          )}

          <div className="rec-field">
            <div className="rec-label">
              <span className="rec-step">2</span> File types <span className="c-3 t-callout">{kinds.size || extraList.length ? '' : 'all types'}</span>
            </div>
            <div className="rec-chips">
              {KINDS.map((k) => {
                const on = kinds.has(k.id);
                return (
                  <button
                    key={k.id}
                    type="button"
                    className={`rec-chip ${on ? 'on' : ''}`}
                    aria-pressed={on}
                    onClick={() =>
                      setKinds((s) => {
                        const n = new Set(s);
                        if (on) n.delete(k.id);
                        else n.add(k.id);
                        return n;
                      })
                    }
                  >
                    <k.icon size={15} aria-hidden /> {k.label}
                  </button>
                );
              })}
              <input className="rec-input rec-ext" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="More extensions: psd, dwg, apk" aria-label="More file extensions" />
            </div>
          </div>

          <div className="rec-field">
            <div className="rec-label">
              <span className="rec-step">3</span> Deleted or changed
            </div>
            <div className="rec-chips">
              {WHEN.map((w) => (
                <button key={w.id} type="button" className={`rec-chip ${when === w.id ? 'on' : ''}`} aria-pressed={when === w.id} onClick={() => setWhen(w.id)}>
                  {w.label}
                </button>
              ))}
              {when === 'custom' && (
                <span className="rec-dates">
                  <input type="date" className="rec-input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
                  <span className="c-3">to</span>
                  <input type="date" className="rec-input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
                </span>
              )}
            </div>
          </div>

          <div className="rec-field">
            <div className="rec-label">
              <span className="rec-step">4</span> Name contains <span className="c-3 t-callout">optional</span>
            </div>
            <input className="rec-input rec-name" value={nameText} onChange={(e) => setNameText(e.target.value)} placeholder="e.g. invoice, IMG_2024, thesis" aria-label="File name contains" />
          </div>

          <div className="rec-foot">
            <Segmented<'full' | 'quick'>
              label="Scan depth"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'full', label: 'Full scan' },
                { value: 'quick', label: 'Quick scan' },
              ]}
            />
            <span className="t-callout c-2 rec-foot-text">
              {mode === 'quick'
                ? 'File table only: fast, keeps names, finds recently deleted files.'
                : carving
                  ? 'File table, restore points, then free space by file signature. Most thorough; stop any time.'
                  : 'File table and restore points. The signature scan is skipped: it cannot see names or extra extensions.'}
            </span>
            <Button variant="primary" size="lg" disabled={!drive} onClick={runScan}>
              <Search size={16} /> Find deleted files
            </Button>
          </div>
          <p className="t-caption c-3 rec-note">
            One administrator prompt. Nothing on the drive is changed, and found files are saved to a different drive. Avoid saving anything to that drive until you are done.
          </p>
        </section>
      )}

      {/* ------------------------------------------------ scan summary + progress */}
      {source === 'deep' && !editing && scan && (
        <section className="card rec-status" aria-label="Scan">
          <div className="rec-status-head">
            <div style={{ minWidth: 0 }}>
              <div className="t-headline">
                {scanning ? `Searching ${scan.drive.slice(0, 2)}` : `${plural(scan.files.length, 'deleted file')} found on ${scan.drive.slice(0, 2)}`}
                {!scanning && scan.stopped && <span className="c-3"> (stopped early)</span>}
              </div>
              <div className="t-callout c-2 truncate">
                {filterSummary()} · {mode === 'full' ? 'full scan' : 'quick scan'}
              </div>
            </div>
            {scanning ? (
              <Button size="md" loading={stopping} onClick={stopScan}>
                <X size={14} /> Stop
              </Button>
            ) : (
              <Button size="md" onClick={() => setEditing(true)}>
                Change search
              </Button>
            )}
          </div>
          <ol className="rec-steps">
            {phasesShown.map((p) => {
              const state = phase === 'done' || order.indexOf(phase) > order.indexOf(p.id) ? 'done' : phase === p.id ? 'now' : 'wait';
              return (
                <li key={p.id} className={`rec-steps-item ${state}`}>
                  <span className="rec-steps-mark" aria-hidden>
                    {state === 'done' ? <CheckCircle2 size={16} weight="fill" /> : state === 'now' ? <span className="spinner" /> : <span className="dot" />}
                  </span>
                  <span className="rec-steps-text">
                    <strong>{p.label}</strong>
                    <span className="t-caption c-3">
                      {state === 'wait' ? p.hint : p.id === 'snapshots' && scan.done && !scan.snapshots ? 'No restore points on this drive' : `${originCounts[p.origin].toLocaleString()} found`}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
          {scanning && (
            <div className="rec-progress">
              <Progress value={progress?.fraction} label="Scanning for deleted files" />
              <div className="t-callout c-2" style={{ display: 'flex', gap: 12 }}>
                <span className="truncate" style={{ flex: 1 }}>
                  {stopping ? 'Stopping… files found so far are kept.' : progress?.message ?? 'Waiting for permission…'}
                </span>
                <Elapsed />
              </div>
            </div>
          )}
        </section>
      )}

      {source === 'deep' && scan?.done && !scan.ntfs && (
        <Note icon={<Info size={16} />}>
          <strong>{scan.drive.slice(0, 2)} is not an NTFS drive</strong> (USB sticks and memory cards often use FAT or exFAT). The file table step was skipped; the signature scan covers these drives.
        </Note>
      )}
      {source === 'deep' && scan?.ssd && (
        <Note tone="warn" icon={<Info size={16} />}>
          <strong>{scan.drive.slice(0, 2)} is an SSD.</strong> SSDs erase deleted files' contents soon after deletion (TRIM), so a file can show a good chance and still come back empty. Recovery works best on hard disks, USB drives and memory cards.
        </Note>
      )}

      {/* ------------------------------------------------ results */}
      {showResults && (
        <>
          <div className="rec-filters">
            <div className="recover-cats" role="tablist" aria-label="File types">
              {CATS.map((c) => (
                <button key={c.id} role="tab" aria-selected={cat === c.id} className={`recover-cat ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>
                  <c.icon size={15} aria-hidden /> {c.label}
                  <span className="num">{counts[c.id] ?? 0}</span>
                </button>
              ))}
            </div>
            {source === 'deep' && (
              <div className="rec-filters-row">
                <Segmented<Origin>
                  label="Found by"
                  value={origin}
                  onChange={setOrigin}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'table', label: `With names · ${originCounts.table}` },
                    { value: 'snapshot', label: `Restore points · ${originCounts.snapshot}` },
                    { value: 'carved', label: `By signature · ${originCounts.carved}` },
                  ]}
                />
                <label className="recover-likely">
                  <Checkbox checked={onlyLikely} onChange={setOnlyLikely} label="Only files that can be recovered" /> Only recoverable
                </label>
              </div>
            )}
          </div>

          <Group
            title={shown.length ? `${plural(shown.length, source === 'bin' ? 'item' : 'file')} · ${formatBytes(shown.reduce((a, f) => a + f.bytes, 0))}` : undefined}
            aside={
              shown.length > 0 && (
                <>
                  <Segmented<Sort>
                    label="Sort"
                    value={sort}
                    onChange={setSort}
                    options={[
                      { value: 'date', label: 'Newest' },
                      { value: 'size', label: 'Largest' },
                      { value: 'name', label: 'Name' },
                    ]}
                  />
                  <Button
                    variant="plain"
                    onClick={() =>
                      setSelected((s) => {
                        const n = new Set(s);
                        for (const f of shown.slice(0, SHOW)) {
                          if (allShownSelected) n.delete(f.id);
                          else if (pickable(f)) n.add(f.id);
                        }
                        return n;
                      })
                    }
                  >
                    {allShownSelected ? 'Deselect all' : 'Select all'}
                  </Button>
                </>
              )
            }
            footer={shown.length > SHOW ? `Showing the first ${SHOW}. Search, or pick a type, to find a specific file.` : undefined}
          >
            {source === 'bin' && bin.status === 'loading' && !bin.data && <SkeletonRows rows={5} label="Reading the Recycle Bin" />}
            {source === 'bin' && bin.data?.length === 0 && (
              <Empty icon={<Trash2 size={22} />} title="The Recycle Bin is empty">
                Files deleted with Shift+Delete, or after the Recycle Bin was emptied, skip it. Use “Deleted permanently”.
              </Empty>
            )}
            {source === 'deep' && scanning && items.length === 0 && <Row title="Searching…" sub="Files appear here as soon as they are found." />}
            {items.length > 0 && shown.length === 0 && <Row title="Nothing matches" sub="Try another type, or turn off “Only recoverable”." />}
            {source === 'deep' && scan?.done && items.length === 0 && (
              <Row title="No deleted files found" sub={`Nothing matching this search was found on ${scan.drive.slice(0, 2)}. Try fewer filters${mode === 'quick' ? ' or a full scan' : ''}.`} />
            )}
            {shown.slice(0, SHOW).map((f) => {
              const RowIcon = iconFor(f.category);
              const deep = 'chance' in f ? (f as DeletedFile) : null;
              return (
                <Row
                  key={f.id}
                  as="label"
                  inset={84}
                  leading={
                    <span className="recover-lead">
                      <Checkbox checked={selected.has(f.id)} disabled={!pickable(f) || busy} onChange={(v) => toggle(f.id, v)} label={f.name} />
                      <span className={`recover-icon cat-${f.category}`} aria-hidden>
                        <RowIcon size={17} />
                      </span>
                    </span>
                  }
                  title={
                    <>
                      <span className="truncate">{f.name}</span>
                      {deep?.source === 'snapshot' && (
                        <Badge tone="blue">
                          <History size={11} /> Restore point
                        </Badge>
                      )}
                      {deep?.source === 'carved' && <Badge>By signature</Badge>}
                      {deep && <Badge tone={CHANCE[deep.chance].tone}>{CHANCE[deep.chance].label}</Badge>}
                    </>
                  }
                  sub={
                    <span className="truncate" style={{ display: 'block' }} title={deep ? CHANCE[deep.chance].hint : (f as RecycledItem).originalPath}>
                      {f.folder}
                      {deep
                        ? deep.source === 'snapshot' && deep.snapshot
                          ? ` · copy from ${timeAgo(deep.snapshot)}`
                          : deep.modified
                            ? ` · ${deep.source === 'carved' ? 'taken' : 'changed'} ${timeAgo(deep.modified)}`
                            : deep.source === 'carved'
                              ? ' · date unknown'
                              : ''
                        : ` · deleted ${timeAgo((f as RecycledItem).deleted)}`}
                    </span>
                  }
                  aside={<span className="row-value">{formatBytes(f.bytes)}</span>}
                />
              );
            })}
          </Group>
        </>
      )}

      {selItems.length > 0 && (
        <div className="action-bar">
          <div className="grow">
            <div className="t-headline num">
              {plural(selItems.length, source === 'bin' ? 'item' : 'file')} · {formatBytes(selBytes)}
            </div>
            <div className="t-callout c-2">{source === 'bin' ? 'Restored to where they were deleted from' : 'Copied to a folder you choose on another drive'}</div>
          </div>
          {source === 'bin' ? (
            <Button variant="primary" size="md" loading={busy} onClick={restore}>
              <RotateCcw size={14} /> Restore
            </Button>
          ) : (
            <Button variant="primary" size="md" loading={busy} onClick={recover}>
              Recover to…
            </Button>
          )}
        </div>
      )}
    </PageShell>
  );
}
