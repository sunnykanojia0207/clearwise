import crypto from 'node:crypto';
import { runElevated, runPS, runPSJson } from '../lib/ps';
import type { ActionResult, StartupItem } from '../../src/shared/types';

/**
 * Startup apps are read from the Run registry keys and Startup folders.
 * Enabling/disabling uses the same "StartupApproved" switch that Task Manager
 * and Settings use, so it is fully reversible and nothing is deleted.
 */

const LIST_SCRIPT = String.raw`
$sources = @(
  @{ key='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'; approved='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'; scope='user' },
  @{ key='HKLM:\Software\Microsoft\Windows\CurrentVersion\Run'; approved='HKLM:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'; scope='machine' },
  @{ key='HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run'; approved='HKLM:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32'; scope='machine' }
)
function Get-Enabled($approvedKey, $name) {
  $v = (Get-ItemProperty -LiteralPath $approvedKey -Name $name -ErrorAction SilentlyContinue).$name
  if ($v -is [byte[]] -and $v.Length -gt 0) { return (($v[0] -band 1) -eq 0) }
  return $true
}
function Get-ExePath([string]$cmd) {
  $c = [Environment]::ExpandEnvironmentVariables($cmd).Trim()
  if ($c.StartsWith('"')) { $end = $c.IndexOf('"', 1); if ($end -gt 1) { return $c.Substring(1, $end - 1) } }
  $m = [regex]::Match($c, '^(.+?\.(exe|bat|cmd|com|lnk))', 'IgnoreCase')
  if ($m.Success) { return $m.Groups[1].Value }
  return ($c -split ' ')[0]
}
$shell = New-Object -ComObject WScript.Shell
$out = @()
foreach ($s in $sources) {
  if (-not (Test-Path -LiteralPath $s.key)) { continue }
  $item = Get-Item -LiteralPath $s.key
  foreach ($name in $item.GetValueNames()) {
    if (-not $name) { continue }
    $cmd = [string]$item.GetValue($name)
    $out += [pscustomobject]@{ name=$name; command=$cmd; exe=(Get-ExePath $cmd); approved=$s.approved; source=$s.key; scope=$s.scope; enabled=(Get-Enabled $s.approved $name); kind='registry' }
  }
}
$folders = @(
  @{ dir=[Environment]::GetFolderPath('Startup'); approved='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'; scope='user' },
  @{ dir=[Environment]::GetFolderPath('CommonStartup'); approved='HKLM:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'; scope='machine' }
)
foreach ($f in $folders) {
  if (-not $f.dir -or -not (Test-Path -LiteralPath $f.dir)) { continue }
  foreach ($file in Get-ChildItem -LiteralPath $f.dir -File -Force -ErrorAction SilentlyContinue) {
    if ($file.Name -ieq 'desktop.ini') { continue }
    $target = $file.FullName
    if ($file.Extension -ieq '.lnk') { try { $t = $shell.CreateShortcut($file.FullName).TargetPath; if ($t) { $target = $t } } catch {} }
    $out += [pscustomobject]@{ name=$file.Name; command=$target; exe=$target; approved=$f.approved; source=$f.dir; scope=$f.scope; enabled=(Get-Enabled $f.approved $file.Name); kind='folder' }
  }
}
foreach ($o in $out) {
  $company = ''; $desc = ''
  try { if ($o.exe -and (Test-Path -LiteralPath $o.exe)) { $vi = (Get-Item -LiteralPath $o.exe -Force).VersionInfo; $company = [string]$vi.CompanyName; $desc = [string]$vi.FileDescription } } catch {}
  $o | Add-Member -NotePropertyName publisher -NotePropertyValue $company.Trim()
  $o | Add-Member -NotePropertyName description -NotePropertyValue $desc.Trim()
}
$out
`;

const SET_SCRIPT = String.raw`
if (-not (Test-Path -LiteralPath $Data.approved)) { New-Item -Path $Data.approved -Force | Out-Null }
if ($Data.enabled) { $bytes = [byte[]](2,0,0,0,0,0,0,0,0,0,0,0) }
else { $bytes = [byte[]](@(3,0,0,0) + [BitConverter]::GetBytes((Get-Date).ToFileTime())) }
New-ItemProperty -LiteralPath $Data.approved -Name $Data.name -PropertyType Binary -Value $bytes -Force | Out-Null
`;

interface RawEntry {
  name: string;
  command: string;
  exe: string;
  approved: string;
  source: string;
  scope: 'user' | 'machine';
  enabled: boolean;
  kind: 'registry' | 'folder';
  publisher: string;
  description: string;
}

const known = new Map<string, RawEntry>();

export async function listStartup(getIcon: (exe: string) => Promise<string | null>): Promise<StartupItem[]> {
  const rows = await runPSJson<RawEntry>(LIST_SCRIPT, undefined, 60_000);
  // Fetch every icon in parallel first; the loop below then reads them from the cache.
  await Promise.all([...new Set(rows.map((r) => r.exe).filter((x): x is string => !!x))].map((p) => getIcon(p).catch(() => null)));
  known.clear();
  const items: StartupItem[] = [];
  for (const r of rows) {
    const id = crypto.createHash('sha1').update(`${r.approved}|${r.name}`).digest('hex').slice(0, 16);
    known.set(id, r);
    items.push({
      id,
      name: r.description || r.name.replace(/\.lnk$/i, ''),
      command: r.command,
      publisher: r.publisher,
      description: r.description,
      location: r.kind === 'folder' ? 'Startup folder' : r.scope === 'user' ? 'Registry (this user)' : 'Registry (all users)',
      scope: r.scope,
      enabled: !!r.enabled,
      requiresAdmin: r.scope === 'machine',
      icon: r.exe ? await getIcon(r.exe).catch(() => null) : null,
    });
  }
  return items.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
}

export async function setStartupEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  const r = known.get(id);
  if (!r) return { ok: false, message: 'This startup item is no longer listed. Refresh and try again.' };
  const data = { approved: r.approved, name: r.name, enabled };
  if (r.scope === 'user') {
    await runPS(SET_SCRIPT, data);
  } else {
    const res = await runElevated(SET_SCRIPT, data, 60_000);
    if (res.cancelled) return { ok: false, cancelled: true, message: 'Administrator permission was declined.' };
    if (!res.ok) return { ok: false, message: res.error ?? 'Could not change this item.' };
  }
  r.enabled = enabled;
  return { ok: true, message: enabled ? 'Will start with Windows' : 'Will no longer start with Windows' };
}
