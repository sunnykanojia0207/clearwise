import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { runCmd, runElevated } from '../lib/ps';
import { NTFS_RECOVER_SOURCE } from './ntfsRecover';
import { CARVER_SOURCE } from './carver';
import type { DeletedFile, RecoveryCategory, RecycledItem, ProgressEvent, ActionResult } from '../../src/shared/types';

/**
 * File recovery, two sources:
 *  - Recycle Bin: read straight from each drive's $Recycle.Bin (the $I index
 *    files hold the original path, size and deletion time). Restoring moves
 *    the $R file back, exactly what Explorer's "Restore" does. No admin.
 *  - Deep scan: deleted entries in an NTFS drive's master file table (MFT),
 *    with a check of whether their clusters have been reused since. Reading a
 *    drive directly needs administrator rights (one prompt per scan or
 *    recovery). Recovery only reads the source drive and writes copies to a
 *    folder on a different drive.
 */

/* ------------------------------------------------------------ categories */

export const CATEGORY_EXTS: Record<Exclude<RecoveryCategory, 'other'>, string[]> = {
  pictures: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'heic', 'heif', 'avif', 'tif', 'tiff', 'raw', 'cr2', 'cr3', 'nef', 'arw', 'dng', 'psd', 'svg', 'ico'],
  videos: ['mp4', 'mkv', 'mov', 'avi', 'wmv', 'webm', 'm4v', 'flv', '3gp', 'mts', 'm2ts', 'ts'],
  documents: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'txt', 'rtf', 'csv', 'md', 'pages', 'numbers', 'key', 'epub', 'one'],
  music: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'wma', 'aif', 'aiff', 'opus', 'mid'],
  archives: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'iso', 'cab'],
};
const EXT_CAT = new Map<string, RecoveryCategory>(Object.entries(CATEGORY_EXTS).flatMap(([cat, exts]) => exts.map((e) => [e, cat as RecoveryCategory] as const)));
export const categoryOf = (name: string): RecoveryCategory => EXT_CAT.get(path.win32.extname(name).slice(1).toLowerCase()) ?? 'other';

/** What a deep scan looks for. Empty lists and null dates mean "everything". */
export interface ScanOptions {
  categories: Exclude<RecoveryCategory, 'other'>[];
  /** Extra extensions, e.g. ["psd", "dwg"]. */
  extensions: string[];
  /** Deleted or changed between these times (ms since 1970), either may be null. */
  since: number | null;
  until: number | null;
  name: string;
}

const CARVE_CODES: Record<string, number> = { pictures: 0, videos: 1, documents: 2, music: 3, archives: 4 };

/** Turns options into the comma-separated values the elevated script passes on. */
export function scanFilterData(o: ScanOptions) {
  const extra = o.extensions.map((e) => e.trim().replace(/^\*?\./, '').toLowerCase()).filter((e) => /^[a-z0-9]{1,10}$/.test(e));
  const exts = o.categories.length || extra.length ? [...new Set([...o.categories.flatMap((c) => CATEGORY_EXTS[c]), ...extra])] : [];
  // The signature scan only knows its own types: with only extra extensions chosen, it looks for none of its categories.
  const carveCats = o.categories.length ? o.categories.map((c) => CARVE_CODES[c]) : extra.length ? [-1] : [];
  return {
    exts: exts.join(','),
    cats: carveCats.join(','),
    sinceMs: o.since ?? 0,
    untilMs: o.until ?? 0,
    name: o.name.trim().slice(0, 100),
  };
}

const idOf = (s: string) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

/* ------------------------------------------------------------ Recycle Bin */

let sidCache: string | null = null;
async function currentSid(): Promise<string> {
  if (sidCache) return sidCache;
  const r = await runCmd('whoami.exe', ['/user', '/fo', 'csv', '/nh'], 15_000);
  const m = r.out.match(/S-1-5-[\d-]+/);
  if (!m) throw new Error('Could not read your Windows user ID.');
  sidCache = m[0];
  return sidCache;
}

/** $I file: version (8), size (8), deletion FILETIME (8), then the original path (v1 fixed 260 chars, v2 length-prefixed). */
export function parseRecycleIndex(buf: Buffer): { original: string; size: number; deleted: number } | null {
  if (buf.length < 24) return null;
  const version = Number(buf.readBigInt64LE(0));
  const size = Number(buf.readBigInt64LE(8));
  const ft = buf.readBigInt64LE(16);
  const deleted = Number((ft - 116444736000000000n) / 10000n);
  let original = '';
  if (version >= 2 && buf.length >= 28) {
    const len = buf.readUInt32LE(24);
    original = buf.subarray(28, 28 + len * 2).toString('utf16le');
  } else {
    original = buf.subarray(24, 24 + 520).toString('utf16le');
  }
  original = original.replace(/\0[\s\S]*$/, '');
  if (!original) return null;
  return { original, size, deleted };
}

/** id -> location of the $R and $I files and where it came from. */
const recycled = new Map<string, { r: string; i: string; original: string }>();

async function fixedDriveRoots(): Promise<string[]> {
  const roots: string[] = [];
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const root = `${letter}:\\`;
    try {
      await fs.access(root);
      roots.push(root);
    } catch {
      /* no such drive */
    }
  }
  return roots;
}

export async function listRecycleBin(): Promise<RecycledItem[]> {
  const sid = await currentSid();
  recycled.clear();
  const out: RecycledItem[] = [];
  for (const root of await fixedDriveRoots()) {
    const dir = path.join(root, '$Recycle.Bin', sid);
    let names: string[];
    try {
      names = await fs.readdir(dir);
    } catch {
      continue;
    }
    await Promise.all(
      names
        .filter((n) => n.startsWith('$I'))
        .map(async (n) => {
          const iPath = path.join(dir, n);
          const rPath = path.join(dir, '$R' + n.slice(2));
          try {
            const [buf, st] = await Promise.all([fs.readFile(iPath), fs.stat(rPath)]);
            const meta = parseRecycleIndex(buf);
            if (!meta) return;
            const name = path.win32.basename(meta.original);
            const id = idOf(rPath);
            recycled.set(id, { r: rPath, i: iPath, original: meta.original });
            out.push({
              id,
              name,
              originalPath: meta.original,
              folder: path.win32.dirname(meta.original),
              bytes: st.isDirectory() ? meta.size : st.size,
              deleted: meta.deleted,
              isFolder: st.isDirectory(),
              category: st.isDirectory() ? 'other' : categoryOf(name),
            });
          } catch {
            /* orphaned index or file in use */
          }
        }),
    );
  }
  return out.sort((a, b) => b.deleted - a.deleted);
}

/** Picks a free name next to the original if something with that name exists now. */
async function freeName(target: string): Promise<string> {
  const ext = path.win32.extname(target);
  const base = target.slice(0, target.length - ext.length);
  for (let n = 0; n < 1000; n++) {
    const candidate = n === 0 ? target : `${base} (restored${n > 1 ? ` ${n}` : ''})${ext}`;
    try {
      await fs.access(candidate);
    } catch {
      return candidate;
    }
  }
  throw new Error('No free file name');
}

export async function restoreFromRecycleBin(ids: string[]): Promise<ActionResult & { restored: number; failed: number }> {
  let restored = 0;
  let failed = 0;
  for (const id of ids) {
    const it = recycled.get(id);
    if (!it) {
      failed++;
      continue;
    }
    // Only files inside a $Recycle.Bin folder are ever moved.
    if (!/^[a-z]:\\\$recycle\.bin\\s-1-5-[\d-]+\\\$r[^\\]+$/i.test(it.r)) {
      failed++;
      continue;
    }
    try {
      await fs.mkdir(path.win32.dirname(it.original), { recursive: true });
      const target = await freeName(it.original);
      await fs.rename(it.r, target);
      await fs.rm(it.i, { force: true }).catch(() => undefined);
      recycled.delete(id);
      restored++;
    } catch {
      failed++;
    }
  }
  return {
    ok: failed === 0,
    restored,
    failed,
    message: restored
      ? `Restored ${restored} item${restored === 1 ? '' : 's'} to where ${restored === 1 ? 'it was' : 'they were'}.${failed ? ` ${failed} could not be restored.` : ''}`
      : 'Nothing could be restored. The files may be in use or already restored.',
  };
}

/* ------------------------------------------------------------ deep recovery */

/**
 * One elevated "full scan" runs the three methods the best recovery tools
 * combine, in order of speed:
 *  1. file table (MFT): names and folders of recently deleted files;
 *  2. restore points (Volume Shadow Copies): intact earlier copies of files
 *     that are gone now;
 *  3. signature carving of free space: files whose table entry is gone, after
 *     a format, and on FAT/exFAT cards (names are lost; named by type).
 * Each method appends to its own result file as it goes; the app reads them
 * while the scan runs so results appear live, and a stop file ends it early.
 */

type Found =
  | { kind: 'table'; drive: string; record: number }
  | { kind: 'carved'; drive: string; offset: number; length: number; name: string }
  | { kind: 'snapshot'; source: string; name: string };

const deepFound = new Map<string, Found>();

interface Live {
  dir: string;
  drive: string;
  files: DeletedFile[];
  offsets: { table: number; shadow: number; carve: number };
  tableStarts: Set<number>;
  phase: 'starting' | 'table' | 'snapshots' | 'carving' | 'done';
  fraction: number | null;
  message: string;
  shadowDates: number[];
  shadowDevices: string[];
  carvedCount: number;
}
let live: Live | null = null;

const CAT_NAMES: Record<number, RecoveryCategory> = { 0: 'pictures', 1: 'videos', 2: 'documents', 3: 'music', 4: 'archives' };
const NOUN: Record<RecoveryCategory, string> = { pictures: 'Photo', videos: 'Video', documents: 'Document', music: 'Audio', archives: 'Archive', other: 'File' };
const ftToMs = (ft: number) => (ft > 0 ? Math.round((ft - 116444736000000000) / 10000) : 0);

/** Reads whatever new complete lines a result file has gained since last time. */
async function readNew(file: string, from: number): Promise<{ lines: string[]; next: number }> {
  let fh;
  try {
    fh = await fs.open(file, 'r');
  } catch {
    return { lines: [], next: from };
  }
  try {
    const size = (await fh.stat()).size;
    if (size <= from) return { lines: [], next: from };
    const buf = Buffer.alloc(size - from);
    await fh.read(buf, 0, buf.length, from);
    const text = buf.toString('utf8');
    const end = text.lastIndexOf('\n');
    if (end < 0) return { lines: [], next: from };
    return { lines: text.slice(0, end).split(/\r?\n/).filter(Boolean), next: from + Buffer.byteLength(text.slice(0, end + 1)) };
  } finally {
    await fh.close();
  }
}

/** Pulls new results and progress from the scan's files into `live`. */
async function refreshLive(l: Live): Promise<void> {
  // Restore points must be known before their results can be read.
  if (!l.shadowDevices.length) {
    try {
      const info = JSON.parse((await fs.readFile(path.join(l.dir, 'shadows.json'), 'utf8')).replace(/^\uFEFF/, '')) as { shadows: number[] | number; devices: string[] | string };
      l.shadowDates = ([] as number[]).concat(info.shadows ?? []);
      l.shadowDevices = ([] as string[]).concat(info.devices ?? []);
    } catch {
      /* not listed yet */
    }
  }
  const t = await readNew(path.join(l.dir, 'table.tsv'), l.offsets.table);
  l.offsets.table = t.next;
  for (const line of t.lines) {
    const parts = line.split('\t');
    if (parts.length < 6) continue;
    const [rec, size, ft, state, firstOff] = parts;
    const full = parts.slice(5).join('\t');
    const record = Number(rec);
    const name = path.win32.basename(full);
    const id = idOf(`${l.drive}|t|${record}`);
    if (Number(firstOff) >= 0) l.tableStarts.add(Number(firstOff));
    deepFound.set(id, { kind: 'table', drive: l.drive, record });
    l.files.push({
      id,
      name,
      folder: path.win32.dirname(full),
      bytes: Number(size),
      modified: ftToMs(Number(ft)),
      chance: (['good', 'partial', 'overwritten', 'unsupported', 'erased'] as const)[Number(state)] ?? 'unsupported',
      category: categoryOf(name),
      source: 'table',
    });
  }
  const sh = l.shadowDevices.length ? await readNew(path.join(l.dir, 'shadow.tsv'), l.offsets.shadow) : { lines: [] as string[], next: l.offsets.shadow };
  l.offsets.shadow = sh.next;
  for (const line of sh.lines) {
    const parts = line.split('\t');
    if (parts.length < 4) continue;
    const [snap, size, ft] = parts;
    const rel = parts.slice(3).join('\t');
    const name = path.win32.basename(rel);
    const id = idOf(`${l.drive}|s|${rel}`);
    const device = l.shadowDevices[Number(snap)];
    if (!device) continue;
    deepFound.set(id, { kind: 'snapshot', source: device + rel, name });
    l.files.push({
      id,
      name,
      folder: l.drive + path.win32.dirname(rel),
      bytes: Number(size),
      modified: ftToMs(Number(ft)),
      chance: 'good',
      category: categoryOf(name),
      source: 'snapshot',
      snapshot: l.shadowDates[Number(snap)] ?? 0,
    });
  }
  const c = await readNew(path.join(l.dir, 'carve.tsv'), l.offsets.carve);
  l.offsets.carve = c.next;
  for (const line of c.lines) {
    const [off, len, ext, cat, chance, taken] = line.split('\t');
    const offset = Number(off);
    // Already listed (with its real name) from the file table.
    if (l.tableStarts.has(offset)) continue;
    const category = CAT_NAMES[Number(cat)] ?? 'other';
    const takenMs = ftToMs(Number(taken));
    l.carvedCount++;
    const stamp = takenMs ? new Date(takenMs).toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.') : String(l.carvedCount).padStart(5, '0');
    const name = `${NOUN[category]} ${stamp}.${ext}`;
    const id = idOf(`${l.drive}|c|${offset}`);
    deepFound.set(id, { kind: 'carved', drive: l.drive, offset, length: Number(len), name });
    l.files.push({
      id,
      name,
      folder: 'Found by file signature (original name unknown)',
      bytes: Number(len),
      modified: takenMs,
      chance: Number(chance) === 0 ? 'good' : 'partial',
      category,
      source: 'carved',
    });
  }
  try {
    const [phase, done, total, found] = (await fs.readFile(path.join(l.dir, 'progress.txt'), 'utf8')).trim().split(' ');
    const d = Number(done), tot = Number(total);
    const frac = tot > 0 ? d / tot : null;
    if (phase === 'quick') {
      l.phase = 'table';
      l.fraction = frac;
      l.message = `Reading the file table: ${d.toLocaleString()} of ${tot.toLocaleString()} entries`;
    } else if (phase === 'verify') {
      l.phase = 'table';
      l.fraction = frac;
      l.message = `Checking each deleted file's data: ${d.toLocaleString()} of ${tot.toLocaleString()}`;
    } else if (phase === 'shadow') {
      l.phase = 'snapshots';
      l.fraction = frac;
      l.message = `Searching restore point ${d + 1} of ${tot} for deleted files (${Number(found).toLocaleString()} found)`;
    } else if (phase === 'carve') {
      l.phase = 'carving';
      l.fraction = frac;
      l.message = `Deep scan of free space: ${Math.round((frac ?? 0) * 100)}% (${l.carvedCount.toLocaleString()} files found by signature)`;
    }
  } catch {
    /* not started yet */
  }
}

type ShadowLive = Live;

/** The elevated full-scan script (exported for the tests, which run it on a disk image). */
export const FULL_SCAN_SCRIPT = String.raw`Add-Type -TypeDefinition $Data.ntfs -Language CSharp
Add-Type -TypeDefinition $Data.carver -Language CSharp
$vol = $Data.vol
# Filters: extensions and carve categories arrive comma-separated; dates as ms since 1970 (0 = none).
$exts = [string[]]@(([string]$Data.exts) -split ',' | Where-Object { $_ })
$cats = [int[]]@(([string]$Data.cats) -split ',' | Where-Object { $_ -ne '' } | ForEach-Object { [int]$_ })
$epoch = [long]116444736000000000
$since = if ([long]$Data.sinceMs -gt 0) { [long]$Data.sinceMs * 10000 + $epoch } else { [long]0 }
$until = if ([long]$Data.untilMs -gt 0) { [long]$Data.untilMs * 10000 + $epoch } else { [long]0 }
$name = [string]$Data.name
$out = @{ ssd = $false; ntfs = $true; shadows = @(); devices = @(); stopped = $false }
try { [Clearwise.NtfsRecover]::Scan($vol, $Data.table, $Data.progress, $exts, $since, $until, $name) | Out-Null } catch { $out.ntfs = $false }
if ($Data.mode -eq 'full' -and -not (Test-Path -LiteralPath $Data.stop)) {
  try {
    $guid = (Get-CimInstance Win32_Volume -Filter ("DriveLetter='" + $vol + "'")).DeviceID
    $sh = @(Get-CimInstance Win32_ShadowCopy -ErrorAction Stop | Where-Object { $_.VolumeName -eq $guid } | Sort-Object InstallDate -Descending)
    $out.shadows = @($sh | ForEach-Object { ([DateTimeOffset]$_.InstallDate).ToUnixTimeMilliseconds() })
    $out.devices = @($sh | ForEach-Object { [string]$_.DeviceObject })
    # Written first so the app can name restore points while results stream in.
    @{ shadows = $out.shadows; devices = $out.devices } | ConvertTo-Json -Compress | Set-Content -LiteralPath $Data.shadowInfo -Encoding UTF8
    if ($sh.Count) { [Clearwise.ShadowFind]::Scan($vol, [string[]]$out.devices, [string[]]@($Data.roots), $Data.shadowOut, $Data.progress, $Data.stop, $exts, $since, $until, $name) | Out-Null }
  } catch { }
}
# The signature scan is skipped when a name is given (it cannot see names) or no carvable type was chosen.
if ($Data.mode -eq 'full' -and -not $name -and -not ($cats.Count -eq 1 -and $cats[0] -eq -1) -and -not (Test-Path -LiteralPath $Data.stop)) {
  [Clearwise.Carver]::Scan($vol, $Data.carve, $Data.progress, $Data.stop, $cats, $since, $until) | Out-Null
}
$out.stopped = [bool](Test-Path -LiteralPath $Data.stop)
try { $p = Get-Partition -DriveLetter $Data.letter -ErrorAction Stop | Get-Disk | Get-PhysicalDisk -ErrorAction Stop; $out.ssd = ([string]$p.MediaType -eq 'SSD') } catch { }
$out | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutFile -Encoding UTF8`;

export async function fullScan(
  drive: string,
  mode: 'full' | 'quick',
  options: ScanOptions,
  emit: (e: ProgressEvent) => void,
): Promise<{ files: DeletedFile[]; cancelled?: boolean; ssd: boolean; ntfs: boolean; snapshots: number; stopped: boolean }> {
  const letter = /^([a-z]):?\\?$/i.exec(drive)?.[1];
  if (!letter) throw new Error('Choose a drive to scan.');
  const vol = `${letter.toUpperCase()}:`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clearwise-recover-'));
  deepFound.clear();
  const l: ShadowLive = {
    dir,
    drive: vol,
    files: [],
    offsets: { table: 0, shadow: 0, carve: 0 },
    tableStarts: new Set(),
    phase: 'starting',
    fraction: null,
    message: `Waiting for permission to read ${vol}…`,
    shadowDates: [],
    shadowDevices: [],
    carvedCount: 0,
  };
  live = l;
  // Restore points: on the Windows drive search your user folder; elsewhere the whole drive.
  const home = os.homedir();
  const roots = home.slice(0, 2).toUpperCase() === vol ? [home.slice(2)] : ['\\'];
  let polling = true;
  const poll = (async () => {
    while (polling) {
      await new Promise((r) => setTimeout(r, 700));
      await refreshLive(l).catch(() => undefined);
      emit({ task: 'recover', message: l.message, fraction: l.fraction ?? undefined });
    }
  })();
  try {
    emit({ task: 'recover', message: l.message });
    const res = await runElevated<{ ssd: boolean; ntfs: boolean; shadows: number[]; devices: string[]; stopped: boolean }>(
      FULL_SCAN_SCRIPT,
      {
        ntfs: NTFS_RECOVER_SOURCE,
        carver: CARVER_SOURCE,
        vol,
        letter: letter.toUpperCase(),
        mode,
        roots,
        ...scanFilterData(options),
        table: path.join(dir, 'table.tsv'),
        shadowOut: path.join(dir, 'shadow.tsv'),
        shadowInfo: path.join(dir, 'shadows.json'),
        carve: path.join(dir, 'carve.tsv'),
        progress: path.join(dir, 'progress.txt'),
        stop: path.join(dir, 'stop'),
      },
      6 * 60 * 60_000,
    );
    polling = false;
    await poll;
    if (res.cancelled) return { files: [], cancelled: true, ssd: false, ntfs: true, snapshots: 0, stopped: false };
    if (!res.ok) throw new Error(res.error || 'The scan did not finish.');
    l.shadowDates = res.result?.shadows ?? [];
    l.shadowDevices = res.result?.devices ?? [];
    await refreshLive(l);
    l.phase = 'done';
    return { files: l.files, ssd: !!res.result?.ssd, ntfs: res.result?.ntfs !== false, snapshots: l.shadowDates.length, stopped: !!res.result?.stopped };
  } finally {
    polling = false;
    await poll;
    // Keep the folder until the next scan only while live results may still be read.
    setTimeout(() => void fs.rm(dir, { recursive: true, force: true }).catch(() => undefined), 5000);
  }
}

/** Files found so far by the running scan (from index `have` on), for live display. */
export async function liveResults(have: number): Promise<{ files: DeletedFile[]; phase: Live['phase']; message: string; fraction: number | null; total: number }> {
  if (!live) return { files: [], phase: 'done', message: '', fraction: null, total: 0 };
  const l = live;
  return { files: l.files.slice(have), phase: l.phase, message: l.message, fraction: l.fraction, total: l.files.length };
}

/** Asks the running scan to stop; results found so far are kept. */
export async function stopScan(): Promise<void> {
  if (live) await fs.writeFile(path.join(live.dir, 'stop'), '').catch(() => undefined);
}

export async function recoverDeleted(ids: string[], dest: string): Promise<ActionResult & { recovered: number; failed: number; cancelled?: boolean; folder?: string }> {
  const items = ids.map((id) => deepFound.get(id)).filter((x): x is Found => !!x);
  if (!items.length) return { ok: false, recovered: 0, failed: 0, message: 'Scan again, then choose the files to recover.' };
  const vol = live?.drive ?? '';
  // Writing to the drive being recovered can overwrite the files still waiting there.
  if (vol && path.win32.parse(path.win32.resolve(dest)).root.toUpperCase().startsWith(vol.toUpperCase())) {
    return { ok: false, recovered: 0, failed: 0, message: `Choose a folder on a different drive than ${vol}. Saving to ${vol} could overwrite the files you want back.` };
  }
  const folder = path.win32.join(dest, `Recovered from ${vol[0] ?? ''} ${new Date().toISOString().slice(0, 10)}`);
  await fs.mkdir(folder, { recursive: true });
  const table = items.filter((i): i is Extract<Found, { kind: 'table' }> => i.kind === 'table');
  const carved = items.filter((i): i is Extract<Found, { kind: 'carved' }> => i.kind === 'carved');
  const snaps = items.filter((i): i is Extract<Found, { kind: 'snapshot' }> => i.kind === 'snapshot');
  const res = await runElevated<{ ok: number; failed: number }>(
    String.raw`Add-Type -TypeDefinition $Data.ntfs -Language CSharp
Add-Type -TypeDefinition $Data.carver -Language CSharp
$ok = 0; $failed = 0
if (@($Data.records).Count) { $r = [Clearwise.NtfsRecover]::Recover($Data.vol, [long[]]@($Data.records), $Data.dest); $ok += $r[0]; $failed += $r[1] }
if (@($Data.offs).Count) { $r = [Clearwise.Carver]::Recover($Data.vol, [long[]]@($Data.offs), [long[]]@($Data.lens), [string[]]@($Data.names), (Join-Path $Data.dest 'Found by signature')); $ok += $r[0]; $failed += $r[1] }
if (@($Data.sources).Count) { $r = [Clearwise.ShadowFind]::Recover([string[]]@($Data.sources), [string[]]@($Data.snapNames), (Join-Path $Data.dest 'From restore points')); $ok += $r[0]; $failed += $r[1] }
@{ ok = $ok; failed = $failed } | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutFile -Encoding UTF8`,
    {
      ntfs: NTFS_RECOVER_SOURCE,
      carver: CARVER_SOURCE,
      vol,
      dest: folder,
      records: table.map((t) => t.record),
      offs: carved.map((c) => c.offset),
      lens: carved.map((c) => c.length),
      names: carved.map((c) => c.name),
      sources: snaps.map((s) => s.source),
      snapNames: snaps.map((s) => s.name),
    },
    6 * 60 * 60_000,
  );
  if (res.cancelled) return { ok: false, recovered: 0, failed: 0, cancelled: true, message: 'Administrator permission was declined. Nothing changed.' };
  if (!res.ok) return { ok: false, recovered: 0, failed: items.length, message: res.error || 'Recovery did not finish.' };
  const recovered = Number(res.result?.ok ?? 0);
  const failed = Number(res.result?.failed ?? 0);
  return {
    ok: recovered > 0,
    recovered,
    failed,
    folder,
    message: recovered
      ? `Recovered ${recovered} file${recovered === 1 ? '' : 's'} to ${folder}.${failed ? ` ${failed} could not be recovered (their space was reused).` : ''}`
      : 'None of these files could be recovered: their space on the drive has been reused.',
  };
}
