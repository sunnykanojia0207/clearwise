import path from 'node:path';
import { CATALOG, targetFilter, toInfo, type CategoryDef, type Target } from './junkCatalog';
import { deleteContents, exists, listChildren, measure } from '../lib/fsutil';
import { assertDeletable } from '../lib/safety';
import { isAdmin, runElevated, runPS, runPSJson } from '../lib/ps';
import { DEFAULT_NOTE, NOTES } from './junkNotes';
import type { CategoryInfo, CategoryScan, CleanSummary, LocationDetail, ProgressEvent } from '../../src/shared/types';

type Emit = (e: ProgressEvent) => void;

const byId = new Map(CATALOG.map((c) => [c.id, c]));

const info = (d: CategoryDef): CategoryInfo => ({ ...toInfo(d), ...(NOTES[d.id] ?? DEFAULT_NOTE) });
export const listCategories = () => CATALOG.map(info);

type Measured = { bytes: number; files: number; denied: boolean; present: boolean; newest: number | null; oldest: number | null };
const maxN = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));
const minN = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));

async function measureTarget(t: Target): Promise<Measured> {
  if (!(await exists(t.dir))) return { bytes: 0, files: 0, denied: false, present: false, newest: null, oldest: null };
  const filter = targetFilter(t);
  if (!filter) return { ...(await measure(t.dir)), present: true };
  const acc: Measured = { bytes: 0, files: 0, denied: false, present: true, newest: null, oldest: null };
  for (const child of await listChildren(t.dir, filter)) {
    const r = await measure(child);
    acc.bytes += r.bytes;
    acc.files += r.files;
    acc.denied ||= r.denied;
    acc.newest = maxN(acc.newest, r.newest);
    acc.oldest = minN(acc.oldest, r.oldest);
  }
  return acc;
}

// ------------------------------------------------------------ Recycle Bin
let sidCache: string | null = null;
async function userSid(): Promise<string> {
  sidCache ??= (await runPS('[Security.Principal.WindowsIdentity]::GetCurrent().User.Value')).trim();
  return sidCache;
}

export async function fixedDrives(): Promise<{ letter: string; label: string; size: number; free: number }[]> {
  const rows = await runPSJson<{ DeviceID: string; VolumeName: string | null; Size: number; FreeSpace: number }>(
    "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,VolumeName,Size,FreeSpace",
  );
  return rows.map((r) => ({ letter: r.DeviceID, label: r.VolumeName ?? '', size: Number(r.Size) || 0, free: Number(r.FreeSpace) || 0 }));
}

export async function recycleBinBytes(): Promise<{ bytes: number; files: number }> {
  const sid = await userSid();
  let bytes = 0;
  let files = 0;
  for (const d of await fixedDrives()) {
    const r = await measure(path.join(`${d.letter}\\`, '$Recycle.Bin', sid));
    bytes += r.bytes;
    files += r.files;
  }
  // Each deleted item has a small $I metadata file next to it; count items, not both.
  return { bytes, files: Math.round(files / 2) };
}

export async function emptyRecycleBin(): Promise<number> {
  const before = (await recycleBinBytes()).bytes;
  await runPS('Clear-RecycleBin -Force -ErrorAction SilentlyContinue');
  const after = (await recycleBinBytes()).bytes;
  return Math.max(0, before - after);
}

// ------------------------------------------------------------------- Scan
export async function scanCategories(ids: string[], emit: Emit, scope: 'main' | 'dev' = 'main'): Promise<CategoryScan[]> {
  const admin = await isAdmin();
  const defs = ids.map((id) => byId.get(id)).filter((d): d is CategoryDef => !!d);
  let done = 0;
  const scanOne = async (def: CategoryDef): Promise<CategoryScan> => {
    emit({ task: 'junk', scope, message: def.label, fraction: done / defs.length });
    try {
      if (def.special === 'recycle-bin') {
        const r = await recycleBinBytes().catch(() => ({ bytes: 0, files: 0 }));
        return { ...info(def), bytes: r.bytes, files: r.files, present: r.bytes > 0, locations: [], newest: null, oldest: null };
      }
      let bytes = 0;
      let files = 0;
      let denied = false;
      let present = false;
      let newest: number | null = null;
      let oldest: number | null = null;
      const locations: LocationDetail[] = [];
      for (const t of await def.targets()) {
        const r = await measureTarget(t);
        bytes += r.bytes;
        files += r.files;
        denied ||= r.denied;
        present ||= r.present;
        newest = maxN(newest, r.newest);
        oldest = minN(oldest, r.oldest);
        if (r.bytes > 0) locations.push({ path: t.dir, bytes: r.bytes, files: r.files, newest: r.newest, oldest: r.oldest });
      }
      const unknown = denied && !admin && def.requiresAdmin && bytes === 0;
      locations.sort((a, b) => b.bytes - a.bytes);
      return { ...info(def), bytes: unknown ? null : bytes, files, present: present || unknown, locations, newest, oldest };
    } finally {
      done++;
      emit({ task: 'junk', scope, message: `Measured ${def.label}`, fraction: done / defs.length });
    }
  };
  // A few categories at a time: big caches (hundreds of thousands of files) don't block the rest.
  const results: CategoryScan[] = new Array(defs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, defs.length) }, async () => {
      while (next < defs.length) {
        const i = next++;
        results[i] = await scanOne(defs[i]);
      }
    }),
  );
  emit({ task: 'junk', scope, message: 'Done', fraction: 1 });
  return results;
}

// ------------------------------------------------------------------ Clean
const ELEVATED_CLEAN = String.raw`
$script:freed = [int64]0; $script:deleted = 0; $script:skipped = 0
$RP = [IO.FileAttributes]::ReparsePoint; $DIR = [IO.FileAttributes]::Directory
function Remove-Tree([string]$p) {
  try { $attr = [IO.File]::GetAttributes($p) } catch { return }
  if ($attr -band $RP) {
    # Links and junctions: remove the link itself, never what it points to.
    try { if ($attr -band $DIR) { [IO.Directory]::Delete($p, $false) } else { [IO.File]::Delete($p) } } catch {}
    return
  }
  if ($attr -band $DIR) {
    try { $children = @([IO.Directory]::EnumerateFileSystemEntries($p)) } catch { $script:skipped++; return }
    foreach ($c in $children) { Remove-Tree $c }
    try { [IO.Directory]::Delete($p, $false) } catch {}
  } else {
    try {
      $len = (New-Object IO.FileInfo $p).Length
      if ($attr -band [IO.FileAttributes]::ReadOnly) { [IO.File]::SetAttributes($p, [IO.FileAttributes]::Normal) }
      [IO.File]::Delete($p); $script:freed += $len; $script:deleted++
    } catch { $script:skipped++ }
  }
}
function Measure-Tree([string]$p) {
  $total = [int64]0
  try { $attr = [IO.File]::GetAttributes($p) } catch { return 0 }
  if ($attr -band $RP) { return 0 }
  if ($attr -band $DIR) {
    try { foreach ($c in [IO.Directory]::EnumerateFileSystemEntries($p)) { $total += Measure-Tree $c } } catch {}
    return $total
  }
  try { return (New-Object IO.FileInfo $p).Length } catch { return 0 }
}
$results = @{}
foreach ($c in $Data.categories) {
  $script:freed = [int64]0; $script:skipped = 0; $script:deleted = 0
  foreach ($s in @($c.stopServices)) { if ($s) { Stop-Service -Name $s -Force -ErrorAction SilentlyContinue } }
  if ($c.special -eq 'delivery-optimization') {
    $dir = $c.targets[0].dir
    $before = Measure-Tree $dir
    try { Delete-DeliveryOptimizationCache -Force -ErrorAction Stop } catch { foreach ($e in @([IO.Directory]::EnumerateFileSystemEntries($dir))) { Remove-Tree $e } }
    $script:freed = [math]::Max(0, $before - (Measure-Tree $dir))
  } else {
    foreach ($t in @($c.targets)) {
      if (-not [IO.Directory]::Exists($t.dir)) { continue }
      $cut = $null; if ($t.olderThanDays) { $cut = (Get-Date).AddDays(-[double]$t.olderThanDays) }
      try { $entries = @([IO.Directory]::EnumerateFileSystemEntries($t.dir)) } catch { continue }
      foreach ($e in $entries) {
        $name = [IO.Path]::GetFileName($e)
        if ($t.match -and ($name -notmatch $t.match)) { continue }
        if ($cut -and ([IO.File]::GetLastWriteTime($e) -ge $cut)) { continue }
        Remove-Tree $e
      }
    }
  }
  foreach ($s in @($c.stopServices)) { if ($s) { Start-Service -Name $s -ErrorAction SilentlyContinue } }
  $results[$c.id] = @{ freed = $script:freed; skipped = $script:skipped; deleted = $script:deleted }
}
$results | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutFile -Encoding UTF8
`;

export async function cleanCategories(ids: string[], emit: Emit, scope: 'main' | 'dev' = 'main'): Promise<CleanSummary> {
  const summary: CleanSummary = { freedBytes: 0, deletedFiles: 0, skippedFiles: 0, adminDeclined: false, perItem: {} };
  const defs = ids.map((id) => byId.get(id)).filter((d): d is CategoryDef => !!d);
  const userDefs = defs.filter((d) => !d.requiresAdmin);
  const adminDefs = defs.filter((d) => d.requiresAdmin);
  let step = 0;
  const total = defs.length;

  for (const def of userDefs) {
    emit({ task: 'clean', scope, message: `Cleaning ${def.label}`, fraction: step++ / total });
    if (def.special === 'recycle-bin') {
      const freed = await emptyRecycleBin().catch(() => 0);
      summary.perItem[def.id] = { freedBytes: freed, skippedFiles: 0 };
      summary.freedBytes += freed;
      continue;
    }
    const item = { freedBytes: 0, skippedFiles: 0 };
    for (const t of await def.targets()) {
      const r = await deleteContents(t.dir, targetFilter(t));
      item.freedBytes += r.freedBytes;
      item.skippedFiles += r.skippedFiles;
      summary.deletedFiles += r.deletedFiles;
    }
    summary.perItem[def.id] = item;
    summary.freedBytes += item.freedBytes;
    summary.skippedFiles += item.skippedFiles;
  }

  if (adminDefs.length) {
    emit({ task: 'clean', scope, message: 'Waiting for administrator permission…', fraction: step / total });
    const categories = [];
    for (const def of adminDefs) {
      const targets = (await def.targets()).filter((t) => {
        // Validate in this process before handing paths to the elevated script.
        try {
          if (def.special !== 'delivery-optimization') assertDeletable(path.join(t.dir, 'x'));
          return true;
        } catch {
          return false;
        }
      });
      categories.push({
        id: def.id,
        special: def.special ?? null,
        stopServices: def.stopServices ?? [],
        targets: targets.map((t) => ({ dir: t.dir, match: t.match?.source ?? null, olderThanDays: t.olderThanDays ?? null })),
      });
    }
    const res = await runElevated<Record<string, { freed: number; skipped: number; deleted: number }>>(ELEVATED_CLEAN, { categories });
    if (res.cancelled) summary.adminDeclined = true;
    for (const [id, r] of Object.entries(res.result ?? {})) {
      if (id === 'error') continue;
      summary.perItem[id] = { freedBytes: Number(r.freed) || 0, skippedFiles: Number(r.skipped) || 0 };
      summary.freedBytes += Number(r.freed) || 0;
      summary.skippedFiles += Number(r.skipped) || 0;
      summary.deletedFiles += Number(r.deleted) || 0;
    }
  }
  emit({ task: 'clean', scope, message: 'Done', fraction: 1 });
  return summary;
}
