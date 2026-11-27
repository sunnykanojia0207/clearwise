import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import { fastMeasure } from '../lib/fastsize';
import { runElevated, runPS, runPSJson } from '../lib/ps';
import type { ActionResult, FolderSize, OneDriveInfo, ProgressEvent, StorageOverview, SystemStorage } from '../../src/shared/types';

/**
 * "Where is my space going?" Rebuilds the categories Settings > Storage
 * shows (there is no public API for it) from measurable parts.
 */

const HOME = os.homedir();
const SYSTEM_DRIVE = (process.env.SystemDrive || 'C:') + '\\';

const USER_FOLDERS: { id: string; label: string; dir: string }[] = [
  { id: 'documents', label: 'Documents', dir: path.join(HOME, 'Documents') },
  { id: 'pictures', label: 'Pictures', dir: path.join(HOME, 'Pictures') },
  { id: 'videos', label: 'Videos', dir: path.join(HOME, 'Videos') },
  { id: 'music', label: 'Music', dir: path.join(HOME, 'Music') },
  { id: 'downloads', label: 'Downloads', dir: path.join(HOME, 'Downloads') },
  { id: 'desktop', label: 'Desktop', dir: path.join(HOME, 'Desktop') },
];

/** OneDrive folders with how much is stored on this PC versus only in the cloud. */
export async function oneDriveFolders(): Promise<OneDriveInfo[]> {
  const rows = await runPSJson<{ folder: string; account: string }>(String.raw`
    foreach ($a in Get-ChildItem 'HKCU:\Software\Microsoft\OneDrive\Accounts' -ErrorAction SilentlyContinue) {
      $f = (Get-ItemProperty $a.PSPath -ErrorAction SilentlyContinue).UserFolder
      if ($f -and (Test-Path -LiteralPath $f)) { [pscustomobject]@{ folder = $f; account = $a.PSChildName } }
    }`).catch(() => []);
  if (!rows.length) return [];
  const sizes = await fastMeasure(rows.map((r) => r.folder));
  return rows.map((r, i) => ({ folder: r.folder, account: r.account, localBytes: sizes[i]?.local ?? 0, totalBytes: sizes[i]?.bytes ?? 0, files: sizes[i]?.files ?? 0 }));
}

export async function storageOverview(emit: (e: ProgressEvent) => void): Promise<StorageOverview> {
  const st = await fs.statfs(SYSTEM_DRIVE);
  const total = st.blocks * st.bsize;
  const free = st.bavail * st.bsize;

  emit({ task: 'tidy', message: 'Measuring your folders, OneDrive and Windows files…' });
  const oneDrivePromise = oneDriveFolders();
  // Local bytes only, so OneDrive-backed folders (Documents/Desktop) don't count cloud-only files.
  // One process per folder so big folders are measured in parallel.
  const sizes = await Promise.all(USER_FOLDERS.map((f) => fastMeasure([f.dir]).then((r) => r[0])));
  const folders = USER_FOLDERS.map((f, i) => ({ ...f, bytes: sizes[i]?.local ?? 0 }));

  emit({ task: 'tidy', message: 'Reading Windows files…' });
  const [sys] = await runPSJson<{ pageMb: number; pageAuto: boolean; hiber: number | null; apps: number }>(String.raw`
    $pf = @(Get-CimInstance Win32_PageFileUsage -ErrorAction SilentlyContinue)
    $cs = Get-CimInstance Win32_ComputerSystem
    $h = Get-ChildItem -Force -LiteralPath "$env:SystemDrive\" -Filter hiberfil.sys -ErrorAction SilentlyContinue
    $keys = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
    $apps = (Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -and -not $_.SystemComponent } | Measure-Object EstimatedSize -Sum).Sum
    [pscustomobject]@{ pageMb = [int64](($pf | Measure-Object AllocatedBaseSize -Sum).Sum); pageAuto = [bool]$cs.AutomaticManagedPagefile; hiber = $(if ($h) { [int64]$h.Length } else { $null }); apps = [int64]$apps * 1024 }`);

  const oneDrive = await oneDrivePromise;
  const used = total - free;
  // OneDrive folders often live inside Documents/Desktop; only count its local part once.
  const userBytes = folders.reduce((a, f) => a + f.bytes, 0);
  const known = userBytes + (sys?.apps ?? 0) + (sys?.pageMb ?? 0) * 1024 * 1024 + (sys?.hiber ?? 0);
  return {
    drive: SYSTEM_DRIVE.slice(0, 2),
    total,
    free,
    used,
    folders: folders.map(({ id, label, dir, bytes }) => ({ id, label, path: dir, bytes })),
    appsBytes: sys?.apps ?? 0,
    pagefileBytes: (sys?.pageMb ?? 0) * 1024 * 1024,
    pagefileAutomatic: sys?.pageAuto ?? true,
    hibernationBytes: sys?.hiber ?? 0,
    otherBytes: Math.max(0, used - known),
    oneDrive,
  };
}

/** App data is often the biggest and slowest folder to measure, so it is measured on its own. */
export async function appDataSize(): Promise<number> {
  const [r] = await fastMeasure([path.join(HOME, 'AppData')]);
  return r?.local ?? 0;
}

/** Admin-only numbers: restore point storage, reserved storage, search index size. */
export async function systemStorage(): Promise<SystemStorage & { cancelled?: boolean }> {
  const res = await runElevated<{ used: number | null; max: number | null; reserved: string | null; search: number | null }>(String.raw`
    $s = Get-CimInstance Win32_ShadowStorage -ErrorAction SilentlyContinue | Select-Object -First 1
    $r = $null; try { $r = [string](Get-WindowsReservedStorageState -ErrorAction Stop).ReservedStorageState } catch {}
    $db = Get-Item -Force -LiteralPath "$env:ProgramData\Microsoft\Search\Data\Applications\Windows\Windows.db", "$env:ProgramData\Microsoft\Search\Data\Applications\Windows\Windows.edb" -ErrorAction SilentlyContinue | Measure-Object Length -Sum
    @{ used = $(if ($s) { [int64]$s.UsedSpace } else { $null }); max = $(if ($s) { [int64]$s.MaxSpace } else { $null }); reserved = $r; search = $(if ($db.Count) { [int64]$db.Sum } else { $null }) } | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutFile -Encoding UTF8`, undefined, 90_000);
  if (res.cancelled) return { restoreUsed: null, restoreMax: null, reservedStorage: null, searchIndexBytes: null, cancelled: true };
  const r = res.result;
  return { restoreUsed: r?.used ?? null, restoreMax: r?.max ?? null, reservedStorage: r?.reserved ?? null, searchIndexBytes: r?.search ?? null };
}

export async function limitRestorePoints(percent: number): Promise<ActionResult> {
  if (![3, 5, 8, 10].includes(percent)) return { ok: false, message: 'Choose 3, 5, 8 or 10 percent.' };
  const res = await runElevated(String.raw`
    $d = $env:SystemDrive
    vssadmin resize shadowstorage /For=$d /On=$d /MaxSize=$($Data.pct)% | Out-Null
    @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile`, { pct: percent }, 120_000);
  if (res.cancelled) return { ok: false, cancelled: true, message: 'Administrator permission was declined.' };
  if (!res.ok) return { ok: false, message: res.error ?? 'Could not change the limit.' };
  return { ok: true, message: `Restore points can now use at most ${percent}% of the drive. Older ones beyond that were removed; create a new restore point to be safe.` };
}

export async function automaticPagefile(): Promise<ActionResult> {
  const res = await runElevated(String.raw`
    Get-CimInstance Win32_ComputerSystem | Set-CimInstance -Property @{ AutomaticManagedPagefile = $true }
    @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile`, undefined, 60_000);
  if (res.cancelled) return { ok: false, cancelled: true, message: 'Administrator permission was declined.' };
  if (!res.ok) return { ok: false, message: res.error ?? 'Could not change the setting.' };
  return { ok: true, message: 'Windows will manage the page file size again. Restart your PC to apply.' };
}

export async function freeUpOneDrive(folder: string, known: string[]): Promise<ActionResult> {
  if (!known.some((k) => k.toLowerCase() === folder.toLowerCase())) return { ok: false, message: 'Unknown OneDrive folder. Refresh and try again.' };
  // Files On-Demand: +U unpins (online-only), -P removes "always keep on this device".
  await runPS(`attrib +U -P ($Data.folder + '\\*') /S /D | Out-Null`, { folder }, 30 * 60_000);
  return { ok: true, message: 'OneDrive files are now online-only. Space is freed as OneDrive processes them; they download again when you open them.' };
}

/** Sizes of the direct children of a folder, biggest first, for drill-down. */
export async function folderSizes(dir: string, signal: AbortSignal, emit: (e: ProgressEvent) => void): Promise<FolderSize[]> {
  const ents = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const subs = ents.filter((e) => e.isDirectory() && !e.isSymbolicLink()).map((e) => path.join(dir, e.name));
  emit({ task: 'tidy', message: `Measuring ${subs.length} folders in ${dir}` });
  const sizes = await fastMeasure(subs);
  if (signal.aborted) return [];
  const out: FolderSize[] = subs.map((full, i) => ({
    id: crypto.createHash('sha1').update(full).digest('hex').slice(0, 16),
    name: path.basename(full),
    path: full,
    bytes: sizes[i]?.local ?? 0,
    files: sizes[i]?.files ?? 0,
    isDir: true,
    denied: sizes[i]?.denied ?? false,
  }));
  let loose = 0;
  let looseFiles = 0;
  for (const e of ents) {
    if (!e.isFile()) continue;
    try {
      loose += (await fs.lstat(path.join(dir, e.name))).size;
      looseFiles++;
    } catch {
      /* skip */
    }
  }
  if (looseFiles) out.push({ id: 'loose', name: 'Files in this folder', path: dir, bytes: loose, files: looseFiles, isDir: false, denied: false });
  return out.sort((a, b) => b.bytes - a.bytes);
}
