import { promises as fs } from 'node:fs';
import path from 'node:path';
import { runCmd, runElevated, runPS } from '../lib/ps';
import type { ActionResult, GpuApp, GpuInfo, GpuPreference, GpuSnapshot } from '../../src/shared/types';

/**
 * Graphics cards. Adapters come from DirectX's own adapter registry (which
 * gives each GPU's LUID and real video memory), live usage from Windows'
 * GPU performance counters (the same ones Task Manager uses), and NVIDIA
 * temperature/power/clock from nvidia-smi, which ships with the NVIDIA driver.
 */

const SNAPSHOT = String.raw`
$adapters = @()
foreach ($k in Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\DirectX' -ErrorAction SilentlyContinue) {
  $p = Get-ItemProperty $k.PSPath
  if (-not $p.Description -or $p.VendorId -eq 0x1414) { continue }
  $l = [uint64]$p.AdapterLuid
  $adapters += [pscustomobject]@{ name = [string]$p.Description; vendor = ('{0:x}' -f [int]$p.VendorId); vram = [int64]$p.DedicatedVideoMemory; shared = [int64]$p.SharedSystemMemory
    luid = ('0x{0:x8}_0x{1:x8}' -f [uint32]($l -shr 32), [uint32]($l -band 0xffffffff)) }
}
$vc = @(Get-CimInstance Win32_VideoController | Select-Object Name, DriverVersion, @{n='date';e={ if ($_.DriverDate) { ([DateTimeOffset]$_.DriverDate).ToUnixTimeMilliseconds() } else { $null } }}, CurrentRefreshRate, CurrentHorizontalResolution, CurrentVerticalResolution)
$c = Get-Counter -Counter '\GPU Engine(*)\Utilization Percentage','\GPU Adapter Memory(*)\Dedicated Usage','\GPU Adapter Memory(*)\Shared Usage' -ErrorAction SilentlyContinue
$eng = @{}; $proc = @{}; $mem = @{}
foreach ($s in $c.CounterSamples) {
  $n = $s.InstanceName
  if ($s.Path -like '*gpu engine*') {
    $m = [regex]::Match($n, 'pid_(\d+)_luid_(0x[0-9a-f]+_0x[0-9a-f]+)_phys_\d+_eng_\d+_engtype_(.+)$')
    if (-not $m.Success) { continue }
    $procId = [int]$m.Groups[1].Value; $luid = $m.Groups[2].Value; $type = $m.Groups[3].Value
    $k1 = "$luid|$type"; $eng[$k1] = [double]$eng[$k1] + $s.CookedValue
    $k2 = "$procId|$luid|$type"; $proc[$k2] = [double]$proc[$k2] + $s.CookedValue
  } else {
    $m = [regex]::Match($n, 'luid_(0x[0-9a-f]+_0x[0-9a-f]+)_phys')
    if (-not $m.Success) { continue }
    $luid = $m.Groups[1].Value
    if (-not $mem[$luid]) { $mem[$luid] = @{ d = 0; s = 0 } }
    if ($s.Path -like '*dedicated usage') { $mem[$luid].d = [int64]$s.CookedValue } else { $mem[$luid].s = [int64]$s.CookedValue }
  }
}
# Task Manager shows the busiest engine (3D, video, copy...) as a GPU's usage.
$util = @{}; foreach ($k in $eng.Keys) { $luid = $k.Split('|')[0]; if ($eng[$k] -gt [double]$util[$luid]) { $util[$luid] = $eng[$k] } }
$pu = @{}; foreach ($k in $proc.Keys) { $parts = $k.Split('|'); $kk = "$($parts[0])|$($parts[1])"; if ($proc[$k] -gt [double]$pu[$kk]) { $pu[$kk] = $proc[$k] } }
$apps = foreach ($k in $pu.Keys) {
  if ($pu[$k] -lt 0.5) { continue }
  $parts = $k.Split('|'); $gp = Get-Process -Id ([int]$parts[0]) -ErrorAction SilentlyContinue
  if (-not $gp) { continue }
  $path = $null; try { $path = $gp.Path } catch {}
  [pscustomobject]@{ pid = [int]$parts[0]; luid = $parts[1]; util = [math]::Round($pu[$k], 1); name = $gp.ProcessName; path = $path; description = $(try { [string]$gp.MainModule.FileVersionInfo.FileDescription } catch { '' }) }
}
$prefs = @()
$pk = 'HKCU:\Software\Microsoft\DirectX\UserGpuPreferences'
if (Test-Path $pk) { $item = Get-Item $pk; foreach ($n in $item.GetValueNames()) { if ($n -and $n -ne 'DirectXUserGlobalSettings') { $prefs += [pscustomobject]@{ path = $n; value = [string]$item.GetValue($n) } } } }
$hags = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers' -Name HwSchMode -ErrorAction SilentlyContinue).HwSchMode
[pscustomobject]@{
  adapters = @($adapters); vc = $vc; apps = @($apps); prefs = @($prefs); hags = $hags
  util = @($util.Keys | ForEach-Object { [pscustomobject]@{ luid = $_; v = [math]::Round($util[$_], 1) } })
  mem = @($mem.Keys | ForEach-Object { [pscustomobject]@{ luid = $_; d = $mem[$_].d; s = $mem[$_].s } })
} | ConvertTo-Json -Depth 4 -Compress
`;

interface VcRow {
  Name: string;
  DriverVersion: string;
  date: number | null;
  CurrentRefreshRate: number | null;
  CurrentHorizontalResolution: number | null;
  CurrentVerticalResolution: number | null;
}

interface Raw {
  adapters: { name: string; vendor: string; vram: number; shared: number; luid: string }[];
  vc: VcRow[] | VcRow;
  apps: { pid: number; luid: string; util: number; name: string; path: string | null; description: string }[];
  prefs: { path: string; value: string }[];
  hags: number | null;
  util: { luid: string; v: number }[];
  mem: { luid: string; d: number; s: number }[];
}

const arr = <T>(v: T[] | T | null | undefined): T[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

export const vendorOf = (id: string): GpuInfo['vendor'] => (id === '10de' ? 'nvidia' : id === '8086' ? 'intel' : id === '1002' || id === '1022' ? 'amd' : 'other');

/** Parses `nvidia-smi --format=csv,noheader,nounits` for one or more GPUs. */
export function parseNvidiaSmi(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.split(',').map((x) => x.trim()))
    .filter((c) => c.length >= 9 && c[0])
    .map((c) => {
      const num = (s: string) => (/^-?[\d.]+$/.test(s) ? Number(s) : null);
      return { name: c[0], temp: num(c[1]), util: num(c[2]), memUsedMb: num(c[3]), memTotalMb: num(c[4]), powerW: num(c[5]), clockMhz: num(c[6]), fanPct: num(c[7]), driver: c[8], memClockMhz: num(c[9] ?? ''), maxClockMhz: num(c[10] ?? ''), pstate: c[11] && /^P\d+$/.test(c[11]) ? c[11] : null };
    });
}

/** "GpuPreference=2;" -> 'high'. */
export function parsePreference(v: string | undefined): GpuPreference {
  const m = v?.match(/GpuPreference=(\d)/);
  return m?.[1] === '2' ? 'high' : m?.[1] === '1' ? 'saving' : 'auto';
}

export async function nvidiaSmi() {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe');
  try {
    await fs.access(exe);
  } catch {
    return [];
  }
  const r = await runCmd(exe, ['--query-gpu=name,temperature.gpu,utilization.gpu,memory.used,memory.total,power.draw,clocks.gr,fan.speed,driver_version,clocks.mem,clocks.max.gr,pstate', '--format=csv,noheader,nounits'], 10_000);
  return r.code === 0 ? parseNvidiaSmi(r.out) : [];
}

export async function gpuSnapshot(getIcon: (p: string) => Promise<string | null>): Promise<GpuSnapshot> {
  const [rawText, smi] = await Promise.all([runPS(SNAPSHOT, undefined, 30_000), nvidiaSmi()]);
  const raw = JSON.parse(rawText.trim()) as Raw;
  const vc = arr(raw.vc);
  const util = new Map(arr(raw.util).map((u) => [u.luid, u.v]));
  const mem = new Map(arr(raw.mem).map((m) => [m.luid, m]));
  const prefs = new Map(arr(raw.prefs).map((p) => [p.path.toLowerCase(), parsePreference(p.value)]));

  const gpus: GpuInfo[] = arr(raw.adapters).map((a) => {
    const v = vc.find((x) => x.Name.trim().toLowerCase() === a.name.trim().toLowerCase());
    const vendor = vendorOf(a.vendor);
    const nv = vendor === 'nvidia' ? smi.find((s) => s.name.toLowerCase() === a.name.toLowerCase()) ?? smi[0] : undefined;
    // Integrated GPUs report a small "dedicated" carve-out and mostly use shared system memory.
    const integrated = vendor === 'intel' || a.vram < 512 * 1024 * 1024;
    return {
      luid: a.luid,
      name: a.name.trim(),
      vendor,
      integrated,
      vramBytes: a.vram,
      sharedBytes: a.shared,
      usagePct: Math.min(100, util.get(a.luid) ?? 0),
      dedicatedUsed: mem.get(a.luid)?.d ?? 0,
      sharedUsed: mem.get(a.luid)?.s ?? 0,
      driverVersion: nv?.driver || v?.DriverVersion || '',
      driverDate: v?.date ?? null,
      refreshRate: v?.CurrentRefreshRate || null,
      resolution: v?.CurrentHorizontalResolution ? `${v.CurrentHorizontalResolution} × ${v.CurrentVerticalResolution}` : null,
      tempC: nv?.temp ?? null,
      powerW: nv?.powerW ?? null,
      clockMhz: nv?.clockMhz ?? null,
      fanPct: nv?.fanPct ?? null,
    };
  });

  // Group apps by executable; keep the GPU each one uses most.
  // Fetch every icon in parallel first; the loop below then reads them from the cache.
  await Promise.all([...new Set([...arr(raw.apps).map((a) => a.path), ...prefs.keys()].filter((x): x is string => !!x))].map((p) => getIcon(p).catch(() => null)));
  const byExe = new Map<string, GpuApp>();
  for (const a of arr(raw.apps)) {
    const key = (a.path || a.name).toLowerCase();
    const cur = byExe.get(key);
    if (cur) {
      cur.usagePct += a.util;
      if (!cur.gpus.includes(a.luid)) cur.gpus.push(a.luid);
      continue;
    }
    byExe.set(key, {
      path: a.path ?? '',
      name: a.description || a.name,
      usagePct: a.util,
      gpus: [a.luid],
      preference: a.path ? prefs.get(a.path.toLowerCase()) ?? 'auto' : 'auto',
      icon: a.path ? await getIcon(a.path).catch(() => null) : null,
    });
  }
  // Apps with a saved preference that are not running right now.
  for (const [p, pref] of prefs) {
    if (byExe.has(p) || pref === 'auto') continue;
    byExe.set(p, { path: p, name: path.basename(p).replace(/\.exe$/i, ''), usagePct: 0, gpus: [], preference: pref, icon: await getIcon(p).catch(() => null) });
  }

  return {
    gpus,
    apps: [...byExe.values()].sort((a, b) => b.usagePct - a.usagePct).slice(0, 40),
    hardwareScheduling: raw.hags === 2 ? 'on' : raw.hags === 1 ? 'off' : 'unsupported',
  };
}

export async function setGpuPreference(exePath: string, pref: GpuPreference): Promise<ActionResult> {
  if (!/^[a-z]:\\.+\.exe$/i.test(exePath)) return { ok: false, message: 'Choose a program (.exe file).' };
  await runPS(
    String.raw`
    $k = 'HKCU:\Software\Microsoft\DirectX\UserGpuPreferences'
    if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
    if ($Data.pref -eq 'auto') { Remove-ItemProperty -Path $k -Name $Data.path -ErrorAction SilentlyContinue }
    else { New-ItemProperty -Path $k -Name $Data.path -PropertyType String -Value $Data.value -Force | Out-Null }`,
    { path: exePath, pref, value: pref === 'high' ? 'GpuPreference=2;' : 'GpuPreference=1;' },
  );
  const name = path.basename(exePath);
  const msg = pref === 'high' ? `${name} will use the high-performance GPU` : pref === 'saving' ? `${name} will use the power-saving GPU` : `Windows will choose the GPU for ${name}`;
  return { ok: true, message: `${msg}. Restart the app to apply.` };
}

export async function setHardwareScheduling(on: boolean): Promise<ActionResult> {
  const res = await runElevated(
    String.raw`
    New-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers' -Name HwSchMode -PropertyType DWord -Value $(if ($Data.on) { 2 } else { 1 }) -Force | Out-Null
    @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile`,
    { on },
    60_000,
  );
  if (res.cancelled) return { ok: false, cancelled: true, message: 'Administrator permission was declined.' };
  if (!res.ok) return { ok: false, message: res.error ?? 'Could not change the setting.' };
  return { ok: true, message: `Hardware-accelerated GPU scheduling turned ${on ? 'on' : 'off'}. Restart your PC to apply.` };
}

export const DRIVER_PAGES: Record<GpuInfo['vendor'], string | null> = {
  nvidia: 'https://www.nvidia.com/en-us/drivers/',
  intel: 'https://www.intel.com/content/www/us/en/support/detect.html',
  amd: 'https://www.amd.com/en/support/download/drivers.html',
  other: null,
};
