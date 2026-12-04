import { app } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { runCmd, runPS, runPSJson } from '../lib/ps';
import type { ActionResult, SafetyCheck } from '../../src/shared/types';

// ------------------------------------------------------- Internet safety
/** Hosts-file redirects and proxy settings: both are common adware tricks. */
export async function safetyCheck(): Promise<SafetyCheck> {
  const hostsPath = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts');
  let entries: string[] = [];
  try {
    entries = (await fs.readFile(hostsPath, 'utf8'))
      .split(/\r?\n/)
      .map((l) => l.replace(/#.*/, '').trim())
      .filter((l) => l && !/^(127\.0\.0\.1|::1)\s+localhost$/i.test(l));
  } catch {
    /* unreadable: report none */
  }
  const [proxy] = await runPSJson<{ enabled: number | null; server: string | null; pac: string | null }>(String.raw`
    $p = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
    [pscustomobject]@{ enabled = $p.ProxyEnable; server = $p.ProxyServer; pac = $p.AutoConfigURL }`);
  return {
    hostsEntries: entries,
    proxyEnabled: !!proxy?.enabled,
    proxyServer: proxy?.server ?? null,
    autoConfigUrl: proxy?.pac ?? null,
  };
}

export async function turnOffProxy(): Promise<ActionResult> {
  await runPS(String.raw`
    $k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
    Set-ItemProperty -Path $k -Name ProxyEnable -Value 0 -Type DWord
    Remove-ItemProperty -Path $k -Name AutoConfigURL -ErrorAction SilentlyContinue`);
  return { ok: true, message: 'Proxy turned off. Your PC now connects to the internet directly.' };
}

// ------------------------------------------------------- Visual effects
const VISUAL = [
  { path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects', name: 'VisualFXSetting', fast: 2, normal: 0 },
  { path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'TaskbarAnimations', fast: 0, normal: 1 },
  { path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'ListviewShadow', fast: 0, normal: 1 },
  { path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'ListviewAlphaSelect', fast: 0, normal: 1 },
  { path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', name: 'EnableTransparency', fast: 0, normal: 1 },
];

export async function visualEffectsReduced(): Promise<boolean> {
  const out = await runPS(
    String.raw`$v = (Get-ItemProperty -LiteralPath $Data.path -Name $Data.name -ErrorAction SilentlyContinue).($Data.name); [string]($v -eq 2)`,
    VISUAL[0],
  );
  return out.trim().toLowerCase() === 'true';
}

export async function setVisualEffectsReduced(on: boolean): Promise<ActionResult> {
  await runPS(
    String.raw`
    foreach ($v in $Data.values) {
      if (-not (Test-Path -LiteralPath $v.path)) { New-Item -Path $v.path -Force | Out-Null }
      New-ItemProperty -LiteralPath $v.path -Name $v.name -PropertyType DWord -Value ($(if ($Data.on) { $v.fast } else { $v.normal })) -Force | Out-Null
    }`,
    { values: VISUAL, on },
  );
  return { ok: true, message: on ? 'Animations and transparency reduced. Sign out and back in to see the full effect.' : 'Visual effects back to Windows defaults. Sign out and back in to apply.' };
}

// ------------------------------------------------------- Weekly auto-clean
const TASK = 'Clearwise weekly clean';

function launchCommand(): { exe: string; args: string } {
  // In development the Electron binary needs the app folder as first argument.
  return app.isPackaged ? { exe: process.execPath, args: '--auto-clean' } : { exe: process.execPath, args: `"${app.getAppPath()}" --auto-clean` };
}

export async function autoCleanEnabled(): Promise<boolean> {
  // schtasks answers in ~0.1 s; Get-ScheduledTask loads a whole module (~2.5 s).
  const r = await runCmd('schtasks.exe', ['/Query', '/TN', TASK], 15_000);
  return r.code === 0;
}

export async function setAutoClean(on: boolean): Promise<ActionResult> {
  if (!on) {
    await runPS(`Unregister-ScheduledTask -TaskName $Data.name -Confirm:$false -ErrorAction SilentlyContinue`, { name: TASK });
    return { ok: true, message: 'Automatic cleaning turned off' };
  }
  const { exe, args } = launchCommand();
  try {
    await runPS(
      String.raw`
      $a = New-ScheduledTaskAction -Execute $Data.exe -Argument $Data.args
      $t = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '12:00'
      $s = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
      Register-ScheduledTask -TaskName $Data.name -Action $a -Trigger $t -Settings $s -Description 'Deletes safe junk files once a week and warns when the system drive is nearly full.' -Force | Out-Null`,
      { exe, args, name: TASK },
    );
    return { ok: true, message: 'Clearwise will clean safe junk files every Sunday and warn you if your drive gets full' };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
