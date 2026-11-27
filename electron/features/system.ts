import os from 'node:os';
import { promises as fs } from 'node:fs';
import { runCmd, runElevated, runPS, runPSJson } from '../lib/ps';
import type { ActionResult, MaintenanceTask, PowerPlan, ProcessRow, SystemStats } from '../../src/shared/types';

const SYSTEM_DRIVE = process.env.SystemDrive || 'C:';

let lastCpu = os.cpus().map((c) => c.times);
export async function systemStats(): Promise<SystemStats> {
  const now = os.cpus();
  let idle = 0;
  let total = 0;
  now.forEach((c, i) => {
    const prev = lastCpu[i] ?? c.times;
    const t = c.times;
    const dTotal = t.user + t.nice + t.sys + t.idle + t.irq - (prev.user + prev.nice + prev.sys + prev.idle + prev.irq);
    idle += t.idle - prev.idle;
    total += dTotal;
  });
  lastCpu = now.map((c) => c.times);
  const st = await fs.statfs(`${SYSTEM_DRIVE}\\`);
  return {
    cpuPct: total > 0 ? Math.max(0, Math.min(100, Math.round((1 - idle / total) * 100))) : 0,
    memUsed: os.totalmem() - os.freemem(),
    memTotal: os.totalmem(),
    diskFree: st.bavail * st.bsize,
    diskTotal: st.blocks * st.bsize,
    systemDrive: SYSTEM_DRIVE,
    uptimeSec: os.uptime(),
    cpuModel: now[0]?.model.trim() ?? '',
  };
}

export async function topProcesses(): Promise<ProcessRow[]> {
  const rows = await runPSJson<{ name: string; count: number; mem: number }>(String.raw`
    Get-Process | Group-Object ProcessName | ForEach-Object {
      [pscustomobject]@{ name = $_.Name; count = $_.Count; mem = [int64]($_.Group | Measure-Object WorkingSet64 -Sum).Sum }
    } | Sort-Object mem -Descending | Select-Object -First 8`);
  return rows.map((r) => ({ name: r.name, count: Number(r.count), memBytes: Number(r.mem) }));
}

/** Parses `powercfg /list` in any language: lines carry a GUID, a name in parentheses and `*` for the active plan. */
export function parsePowerPlans(text: string): PowerPlan[] {
  const plans: PowerPlan[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+\((.+)\)\s*(\*)?\s*$/i);
    if (m) plans.push({ guid: m[1].toLowerCase(), name: m[2].trim(), active: !!m[3] });
  }
  return plans;
}

export async function powerPlans(): Promise<PowerPlan[]> {
  return parsePowerPlans((await runCmd('powercfg', ['/list'])).out);
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function setPowerPlan(guid: string): Promise<ActionResult> {
  if (!GUID.test(guid)) return { ok: false, message: 'Invalid power plan.' };
  const r = await runCmd('powercfg', ['/setactive', guid]);
  return r.code === 0 ? { ok: true, message: 'Power plan changed' } : { ok: false, message: r.out.trim() || 'Could not change the power plan.' };
}

const ULTIMATE = 'e9a42b02-d5df-448d-aa00-03f14749eb61';
export async function addUltimatePlan(): Promise<ActionResult> {
  const existing = (await powerPlans()).find((p) => /ultimate/i.test(p.name));
  if (existing) return setPowerPlan(existing.guid);
  const r = await runCmd('powercfg', ['-duplicatescheme', ULTIMATE]);
  const guid = r.out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];
  if (r.code !== 0 || !guid) return { ok: false, message: 'Windows did not allow adding the Ultimate Performance plan on this PC.' };
  return setPowerPlan(guid);
}

export async function hibernation(): Promise<{ enabled: boolean; bytes: number }> {
  const [row] = await runPSJson<{ len: number }>(
    `Get-ChildItem -Force -LiteralPath "$env:SystemDrive\\" -Filter hiberfil.sys -ErrorAction SilentlyContinue | Select-Object @{n='len';e={$_.Length}}`,
  );
  return { enabled: !!row, bytes: row ? Number(row.len) : 0 };
}

const TASKS: Record<MaintenanceTask, { script: string; ok: string; timeout: number }> = {
  trim: {
    script: String.raw`
      Get-Volume | Where-Object { $_.DriveType -eq 'Fixed' -and $_.DriveLetter } | ForEach-Object {
        Optimize-Volume -DriveLetter $_.DriveLetter -ReTrim -ErrorAction SilentlyContinue
      }`,
    ok: 'Drives optimized',
    timeout: 30 * 60_000,
  },
  'component-cleanup': {
    script: 'Dism.exe /Online /Cleanup-Image /StartComponentCleanup | Out-Null',
    ok: 'Old Windows component versions removed',
    timeout: 60 * 60_000,
  },
  'repair-system': {
    script: 'Dism.exe /Online /Cleanup-Image /RestoreHealth | Out-Null; sfc.exe /scannow | Out-Null',
    ok: 'System file check finished',
    timeout: 90 * 60_000,
  },
  'restore-point': {
    script: String.raw`
      Enable-ComputerRestore -Drive "$env:SystemDrive\" -ErrorAction SilentlyContinue
      Checkpoint-Computer -Description 'Clearwise' -RestorePointType MODIFY_SETTINGS -ErrorAction Stop`,
    ok: 'Restore point created',
    timeout: 10 * 60_000,
  },
  'disk-cleanup': {
    // Windows' own Disk Cleanup handlers, run unattended (profile 42): the
    // previous Windows installation, update leftovers, old driver packages and
    // upgrade logs. The Downloads folder handler is never selected.
    script: String.raw`
      $root = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\VolumeCaches'
      $handlers = 'Previous Installations','Update Cleanup','Windows Upgrade Log Files','Device Driver Packages','Temporary Setup Files','Windows ESD installation files','Setup Log Files','Upgrade Discarded Files','Downloaded Program Files','Temporary Files','System error memory dump files','System error minidump files','Windows Error Reporting Files','Delivery Optimization Files','D3D Shader Cache','Old ChkDsk Files','Diagnostic Data Viewer database files'
      foreach ($h in $handlers) { $k = Join-Path $root $h; if (Test-Path -LiteralPath $k) { New-ItemProperty -LiteralPath $k -Name 'StateFlags0042' -PropertyType DWord -Value 2 -Force | Out-Null } }
      Start-Process -FilePath "$env:SystemRoot\System32\cleanmgr.exe" -ArgumentList '/sagerun:42' -Wait
      foreach ($h in $handlers) { $k = Join-Path $root $h; if (Test-Path -LiteralPath $k) { Remove-ItemProperty -LiteralPath $k -Name 'StateFlags0042' -ErrorAction SilentlyContinue } }`,
    ok: 'Windows Disk Cleanup finished',
    timeout: 90 * 60_000,
  },
  'windows-update-reset': {
    script: String.raw`
      $svc = 'wuauserv','bits','cryptsvc'
      Stop-Service -Name $svc -Force -ErrorAction SilentlyContinue
      $sd = "$env:SystemRoot\SoftwareDistribution"; $cr = "$env:SystemRoot\System32\catroot2"
      Remove-Item "$sd.old" -Recurse -Force -ErrorAction SilentlyContinue; Remove-Item "$cr.old" -Recurse -Force -ErrorAction SilentlyContinue
      if (Test-Path $sd) { Rename-Item $sd "SoftwareDistribution.old" -ErrorAction SilentlyContinue }
      if (Test-Path $cr) { Rename-Item $cr "catroot2.old" -ErrorAction SilentlyContinue }
      Start-Service -Name $svc -ErrorAction SilentlyContinue`,
    ok: 'Windows Update was reset. Open Settings > Windows Update and check again.',
    timeout: 10 * 60_000,
  },
  'store-reset': { script: 'Start-Process wsreset.exe -Wait', ok: 'Microsoft Store cache was reset', timeout: 5 * 60_000 },
  'print-queue': {
    script: String.raw`
      Stop-Service -Name Spooler -Force -ErrorAction SilentlyContinue
      Remove-Item "$env:SystemRoot\System32\spool\PRINTERS\*" -Force -ErrorAction SilentlyContinue
      Start-Service -Name Spooler -ErrorAction SilentlyContinue`,
    ok: 'Print queue cleared',
    timeout: 2 * 60_000,
  },
  'check-disk': {
    script: String.raw`
      $r = Repair-Volume -DriveLetter ($env:SystemDrive.Substring(0,1)) -Scan -ErrorAction Stop
      $msg = switch ([string]$r) { 'NoErrorsFound' { 'No errors found on your system drive' } 'ScanNeeded' { 'Problems were found. Restart your PC so Windows can repair them.' } 'SpotFixNeeded' { 'Problems were found. Restart your PC so Windows can repair them.' } default { "Drive check finished: $r" } }
      @{ ok = $true; message = $msg } | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutFile -Encoding UTF8`,
    ok: 'Drive check finished',
    timeout: 60 * 60_000,
  },
  'search-rebuild': {
    script: String.raw`
      Stop-Service -Name WSearch -Force -ErrorAction SilentlyContinue
      Set-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows Search' -Name SetupCompletedSuccessfully -Value 0 -Type DWord
      Start-Service -Name WSearch -ErrorAction SilentlyContinue`,
    ok: 'Search index is being rebuilt. Searches may be incomplete for an hour or so.',
    timeout: 5 * 60_000,
  },
  'hibernate-off': { script: 'powercfg.exe /hibernate off', ok: 'Hibernation turned off and its file removed', timeout: 60_000 },
  'hibernate-on': { script: 'powercfg.exe /hibernate on', ok: 'Hibernation turned on', timeout: 60_000 },
};

export async function runMaintenance(task: MaintenanceTask): Promise<ActionResult> {
  const t = TASKS[task];
  if (!t) return { ok: false, message: 'Unknown task.' };
  if (task === 'store-reset') {
    // wsreset resets the current user's Store cache, so it runs without elevation.
    await runPS(t.script, undefined, t.timeout).catch(() => undefined);
    return { ok: true, message: t.ok };
  }
  const res = await runElevated<{ message?: string }>(
    `${t.script}\nif (-not (Test-Path -LiteralPath $OutFile)) { @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile }`,
    undefined,
    t.timeout,
  );
  if (res.cancelled) return { ok: false, cancelled: true, message: 'Administrator permission was declined.' };
  if (!res.ok) {
    const msg = res.error ?? 'The task failed.';
    if (task === 'restore-point' && /1440|frequency|already/i.test(msg)) {
      return { ok: false, message: 'Windows only allows one restore point every 24 hours. One was made recently.' };
    }
    return { ok: false, message: msg };
  }
  return { ok: true, message: res.result?.message ?? t.ok };
}
