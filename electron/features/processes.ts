import os from 'node:os';
import { runElevated, runPS } from '../lib/ps';
import type { ActionResult, ActivitySnapshot, ProcessInfo } from '../../src/shared/types';

/**
 * Activity monitor. CPU is measured from two raw performance-counter samples
 * 0.8 s apart (works for every process without admin rights). Memory is the
 * private working set, the same number Task Manager shows.
 */

/** Windows cannot keep running without these. Ending them is refused. */
const CRITICAL = new Set([
  'system', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsaiso', 'svchost', 'fontdrvhost',
  'dwm', 'memory compression', 'secure system', 'msmpeng', 'mpdefendercoreservice', 'sgrmbroker', 'spoolsv', 'audiodg', 'wudfhost',
  'lsm', 'conhost', 'sihost', 'ctfmon', 'dllhost', 'taskhostw', 'searchindexer', 'nissrv', 'securityhealthservice',
]);

const BROWSER = 'Browsers run every tab, extension and helper as its own process, so they show up many times. Close tabs you are not using, or turn on the browser’s memory saver.';
const ELECTRON = 'Built on a browser engine (Electron), so it uses about as much memory as a few browser tabs, even when idle.';

/** Plain explanations for common processes, keyed by lower-case name without .exe. */
export const NOTES: Record<string, string> = {
  chrome: BROWSER, msedge: BROWSER, brave: BROWSER, firefox: BROWSER, opera: BROWSER, opera_gx: BROWSER, vivaldi: BROWSER, arc: BROWSER,
  msedgewebview2: 'A web view used by Windows widgets, Teams, Outlook and many other apps to show web content. It belongs to whichever app opened it.',
  system: 'The Windows kernel and drivers. High CPU here usually means a driver is busy (disk, network or graphics).',
  'memory compression': 'Windows compresses memory that apps are not actively using instead of writing it to disk. A large number means RAM is under pressure: close heavy apps or add RAM.',
  svchost: 'Hosts Windows services (updates, networking, audio, search…). Spikes are usually Windows Update or Defender working and settle down on their own.',
  msmpeng: 'Microsoft Defender antivirus. It scans files as they are opened, downloaded or built, so it spikes during installs, builds and scheduled scans.',
  mpdefendercoreservice: 'Part of Microsoft Defender antivirus.',
  dwm: 'Desktop Window Manager draws everything on screen. It uses more with many windows open, multiple or high-refresh monitors, and transparency effects.',
  explorer: 'File Explorer, the taskbar and the Start menu. Ending it makes the taskbar disappear briefly; Windows restarts it.',
  searchindexer: 'Windows Search indexing your files so searches are instant. It is busy after many files change, then calms down.',
  searchhost: 'The Windows search box and Start menu search.',
  wmiprvse: 'Answers system-information requests from apps and tools (including Clearwise). Short spikes are normal.',
  runtimebroker: 'Checks permissions for Microsoft Store apps. Several copies are normal.',
  startmenuexperiencehost: 'The Start menu.',
  shellexperiencehost: 'Notifications, the clock flyout and other taskbar pop-ups.',
  textinputhost: 'The touch keyboard, emoji panel and handwriting input.',
  widgets: 'Windows Widgets board (news, weather). You can turn Widgets off in taskbar settings.',
  phoneexperiencehost: 'Phone Link. Turn it off in Settings if you do not use it.',
  onedrive: 'OneDrive syncing your files. It uses more CPU and network while uploading or downloading.',
  code: 'VS Code. Each window, the extension host and every language server is its own process. Heavy extensions are the usual cause of high usage.',
  cursor: 'Cursor editor. Each window, the extension host and every language server is its own process.',
  node: 'A Node.js program: usually a dev server, build tool, or something an editor extension started. Check the path to see which project it belongs to.',
  python: 'A Python program. Check the path to see which script or app it belongs to.',
  java: 'A Java program, for example Android Studio, a Gradle build, Minecraft or a language server.',
  discord: ELECTRON, slack: ELECTRON, notion: ELECTRON, spotify: ELECTRON, whatsapp: ELECTRON, figma: ELECTRON, obsidian: ELECTRON,
  'ms-teams': 'Microsoft Teams. Video calls and screen sharing use a lot of CPU.',
  teams: 'Microsoft Teams. Video calls and screen sharing use a lot of CPU.',
  vmmem: 'A virtual machine (WSL or Docker). Memory is reserved for Linux. Run "wsl --shutdown" or quit Docker Desktop to give it back.',
  vmmemwsl: 'WSL (Linux on Windows). Memory is reserved for Linux. Run "wsl --shutdown" to give it back.',
  'com.docker.backend': 'Docker Desktop. Quit Docker Desktop when you are not using containers.',
  steam: 'Steam client.',
  steamwebhelper: "Steam's built-in browser for the store, library and overlay. Several copies are normal.",
  audiodg: 'The Windows audio engine. High CPU usually comes from an audio enhancement or effect plug-in.',
  nvcontainer: 'NVIDIA driver services (GeForce Experience, overlays).',
  'nvdisplay.container': 'NVIDIA display driver service.',
  ctfmon: 'Keyboard and language input.',
  lsass: 'Handles sign-in and security policy.',
  csrss: 'Core Windows process that manages consoles and windows.',
  winlogon: 'Handles sign-in, sign-out and the lock screen.',
  services: 'Starts and stops Windows services.',
  smss: 'Starts your Windows session.',
  wininit: 'Starts core Windows services at boot.',
  fontdrvhost: 'Renders fonts safely.',
  conhost: 'Hosts a command-line window.',
  sihost: 'Shell infrastructure: part of the desktop and taskbar.',
  dllhost: 'Runs components on behalf of other apps (for example thumbnails).',
  taskhostw: 'Runs scheduled tasks and background jobs.',
  spoolsv: 'Print spooler.',
  registry: 'Holds the Windows registry in memory.',
  idm: 'Internet Download Manager.',
  idman: 'Internet Download Manager.',
  'lghub_agent': 'Logitech G HUB background agent.',
  lghub: 'Logitech G HUB.',
  voicemod: 'Voicemod voice changer. It processes audio continuously while running.',
};

interface RawProc {
  pid: number;
  ppid: number;
  name: string;
  path: string | null;
  started: number | null;
  cpu: number;
  mem: number;
  threads: number;
  io: number;
}
interface RawSnapshot {
  procs: RawProc[];
  mem: { total: number; available: number; committed: number; limit: number; cached: number };
  cores: number;
  disk: number;
  vinfo: { path: string; description: string; company: string }[];
}

const SCRIPT = String.raw`
$cores = [Environment]::ProcessorCount
$q = 'Win32_PerfRawData_PerfProc_Process'
# In the long-lived PowerShell worker, the previous refresh's sample (kept in
# $global:CwPrev, under 15 s old) is the baseline, so only the first refresh
# has to wait between two samples.
$prev = $global:CwPrev
if ($prev -and ((Get-Date) - $prev.at).TotalSeconds -lt 15) {
  $s1 = $prev.s; $d1 = $prev.d
} else {
  $s1 = @{}; foreach ($p in Get-CimInstance $q -Property IDProcess,PercentProcessorTime,Timestamp_Sys100NS,IODataBytesPersec) { $s1[[int]$p.IDProcess] = $p }
  $d1 = Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk -Filter "Name='_Total'" -Property PercentIdleTime,Timestamp_Sys100NS
  Start-Sleep -Milliseconds 800
}
$s2 = Get-CimInstance $q -Property Name,IDProcess,PercentProcessorTime,Timestamp_Sys100NS,WorkingSetPrivate,ThreadCount,IODataBytesPersec,Frequency_Sys100NS
$d2 = Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk -Filter "Name='_Total'" -Property PercentIdleTime,Timestamp_Sys100NS
$next = @{}; foreach ($p in $s2) { $next[[int]$p.IDProcess] = $p }
$global:CwPrev = @{ at = Get-Date; s = $next; d = $d2 }
$diskBusy = 0; if ($d1 -and $d2) { $dt = [double]($d2.Timestamp_Sys100NS - $d1.Timestamp_Sys100NS); if ($dt -gt 0) { $diskBusy = [math]::Max(0, [math]::Min(100, 100 - ([double]($d2.PercentIdleTime - $d1.PercentIdleTime) / $dt * 100))) } }
$wp = @{}; foreach ($p in Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,ExecutablePath,CreationDate,Name) { $wp[[int]$p.ProcessId] = $p }
$procs = foreach ($p in $s2) {
  if ($p.Name -eq '_Total' -or $p.Name -eq 'Idle') { continue }
  $id = [int]$p.IDProcess; $a = $s1[$id]; $cpu = 0.0
  $io = 0.0
  if ($a) { $dt = [double]($p.Timestamp_Sys100NS - $a.Timestamp_Sys100NS); if ($dt -gt 0) { $cpu = [double]($p.PercentProcessorTime - $a.PercentProcessorTime) / $dt * 100 / $cores; $io = [double]($p.IODataBytesPersec - $a.IODataBytesPersec) / ($dt / 1e7) } }
  $w = $wp[$id]; $name = ($p.Name -replace '#\d+$',''); $path = $null; $ppid = 0; $started = $null
  if ($w) { $name = ($w.Name -replace '\.exe$',''); $path = $w.ExecutablePath; $ppid = [int]$w.ParentProcessId; if ($w.CreationDate) { $started = ([DateTimeOffset]$w.CreationDate).ToUnixTimeMilliseconds() } }
  [pscustomobject]@{ pid = $id; ppid = $ppid; name = $name; path = $path; started = $started; cpu = [math]::Round([math]::Max(0,$cpu), 1); mem = [int64]$p.WorkingSetPrivate; threads = [int]$p.ThreadCount; io = [int64][math]::Max(0, $io) }
}
$m = Get-CimInstance Win32_PerfRawData_PerfOS_Memory -Property AvailableBytes,CommittedBytes,CommitLimit,StandbyCacheNormalPriorityBytes,StandbyCacheReserveBytes,StandbyCacheCoreBytes,ModifiedPageListBytes
$total = (Get-CimInstance Win32_ComputerSystem -Property TotalPhysicalMemory).TotalPhysicalMemory
$known = @{}; foreach ($k in @($Data.known)) { if ($k) { $known[$k] = 1 } }
$vinfo = foreach ($path in ($procs | Where-Object { $_.path } | Select-Object -ExpandProperty path -Unique)) {
  if ($known.ContainsKey($path)) { continue }
  try { $vi = [Diagnostics.FileVersionInfo]::GetVersionInfo($path); [pscustomobject]@{ path = $path; description = [string]$vi.FileDescription; company = [string]$vi.CompanyName } }
  catch { [pscustomobject]@{ path = $path; description = ''; company = '' } }
}
[pscustomobject]@{
  procs = @($procs); cores = $cores; vinfo = @($vinfo); disk = [math]::Round($diskBusy, 1)
  mem = [pscustomobject]@{ total = [int64]$total; available = [int64]$m.AvailableBytes; committed = [int64]$m.CommittedBytes; limit = [int64]$m.CommitLimit;
    cached = [int64]($m.StandbyCacheNormalPriorityBytes + $m.StandbyCacheReserveBytes + $m.StandbyCacheCoreBytes + $m.ModifiedPageListBytes) }
} | ConvertTo-Json -Depth 4 -Compress
`;

const versionCache = new Map<string, { description: string; company: string }>();
/** Last snapshot, used to validate end-process requests. */
let lastSeen = new Map<number, { name: string; started: number | null; critical: boolean }>();

export async function activitySnapshot(getIcon: (path: string) => Promise<string | null>, selfPids: Set<number>): Promise<ActivitySnapshot> {
  const raw = JSON.parse((await runPS(SCRIPT, { known: [...versionCache.keys()] }, 60_000)).trim()) as RawSnapshot;
  for (const v of raw.vinfo ?? []) versionCache.set(v.path, { description: v.description.trim(), company: v.company.trim() });

  // Fetch every icon in parallel first; the loop below then reads them from the cache.
  await Promise.all([...new Set((raw.procs ?? []).map((p) => p.path).filter((x): x is string => !!x))].map((p) => getIcon(p).catch(() => null)));
  const selfExe = process.execPath.toLowerCase();
  const seen = new Map<number, { name: string; started: number | null; critical: boolean }>();
  const processes: ProcessInfo[] = [];
  for (const p of raw.procs ?? []) {
    const key = p.name.toLowerCase();
    const v = p.path ? versionCache.get(p.path) : undefined;
    const self = selfPids.has(p.pid) || (!!p.path && p.path.toLowerCase() === selfExe);
    // Processes with no readable path that run as SYSTEM are treated as critical, as are well-known Windows ones.
    const critical = p.pid <= 4 || CRITICAL.has(key) || (key === 'system');
    seen.set(p.pid, { name: p.name, started: p.started, critical });
    processes.push({
      pid: p.pid,
      ppid: p.ppid,
      name: p.name,
      description: v?.description || '',
      company: v?.company || '',
      path: p.path ?? '',
      cpuPct: Number(p.cpu) || 0,
      memBytes: Number(p.mem) || 0,
      threads: p.threads,
      started: p.started,
      critical,
      self,
      note: self ? 'Clearwise itself.' : (NOTES[key] ?? null),
      diskBps: Number(p.io) || 0,
      icon: p.path ? await getIcon(p.path).catch(() => null) : null,
    });
  }
  lastSeen = seen;
  const cpuPct = Math.min(100, Math.round(processes.reduce((a, p) => a + p.cpuPct, 0)));
  const compressed = processes.find((p) => p.name.toLowerCase() === 'memory compression')?.memBytes ?? 0;
  return {
    processes,
    cores: raw.cores || os.cpus().length,
    cpuPct,
    diskBusyPct: Number(raw.disk) || 0,
    memory: {
      total: Number(raw.mem.total) || os.totalmem(),
      available: Number(raw.mem.available) || os.freemem(),
      committed: Number(raw.mem.committed) || 0,
      commitLimit: Number(raw.mem.limit) || 0,
      cached: Number(raw.mem.cached) || 0,
      compressed,
    },
  };
}

export async function endProcesses(pids: number[], selfPids: Set<number>): Promise<ActionResult> {
  const blocked: string[] = [];
  const targets: number[] = [];
  for (const pid of pids) {
    const info = lastSeen.get(pid);
    if (!info) continue; // not in the last list: refuse silently (could be a reused PID)
    if (info.critical) blocked.push(info.name);
    else if (selfPids.has(pid) || pid === process.pid) blocked.push('Clearwise');
    else targets.push(pid);
  }
  if (!targets.length) {
    return { ok: false, message: blocked.length ? `${[...new Set(blocked)].join(', ')} cannot be ended: Windows needs it to run.` : 'Those processes are no longer running.' };
  }

  let ended = 0;
  const denied: number[] = [];
  for (const pid of targets) {
    try {
      process.kill(pid);
      ended++;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ESRCH') ended++; // already gone
      else denied.push(pid);
    }
  }
  if (denied.length) {
    // Processes running as administrator or another user need elevation.
    const res = await runElevated(
      String.raw`
        $done = 0
        foreach ($id in @($Data.pids)) { try { Stop-Process -Id ([int]$id) -Force -ErrorAction Stop; $done++ } catch {} }
        @{ done = $done } | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutFile -Encoding UTF8`,
      { pids: denied },
      60_000,
    );
    if (res.cancelled) {
      return { ok: ended > 0, cancelled: ended === 0, message: ended ? `Ended ${ended}; ${denied.length} need administrator permission, which was declined.` : 'Administrator permission was declined.' };
    }
    ended += Number((res.result as { done?: number } | null)?.done ?? 0);
  }
  for (const pid of targets) lastSeen.delete(pid);
  const total = targets.length;
  return ended >= total
    ? { ok: true, message: total === 1 ? 'Process ended' : `${total} processes ended` }
    : { ok: ended > 0, message: `Ended ${ended} of ${total}. The rest are protected or already restarting.` };
}
