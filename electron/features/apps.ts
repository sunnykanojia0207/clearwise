import crypto from 'node:crypto';
import { runCmd, runElevated, runPS, runPSJson } from '../lib/ps';
import type { ActionResult, AppUpdate, InstalledApp } from '../../src/shared/types';

/**
 * Installed programs (desktop apps from the Uninstall registry keys, plus
 * removable Microsoft Store apps) and updates through winget, Microsoft's
 * own package manager. Uninstalling runs the program's own uninstaller.
 */

interface RawDesktop {
  key: string;
  DisplayName: string;
  Publisher: string | null;
  DisplayVersion: string | null;
  EstimatedSize: number | null;
  InstallDate: string | null;
  DisplayIcon: string | null;
  InstallLocation: string | null;
  UninstallString: string | null;
  QuietUninstallString: string | null;
}
interface RawStore {
  Name: string;
  PackageFullName: string;
  Publisher: string;
  Version: string;
  InstallLocation: string | null;
  InstallDate: number | null;
}

const DESKTOP = String.raw`
$keys = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
Get-ItemProperty $keys -ErrorAction SilentlyContinue |
  Where-Object { $_.DisplayName -and -not $_.SystemComponent -and -not $_.ParentKeyName -and ($_.UninstallString -or $_.QuietUninstallString) } |
  Select-Object @{n='key';e={$_.PSPath -replace '^Microsoft\.PowerShell\.Core\\Registry::',''}}, DisplayName, Publisher, DisplayVersion, EstimatedSize, InstallDate, DisplayIcon, InstallLocation, UninstallString, QuietUninstallString
`;

const STORE = String.raw`
Get-AppxPackage -PackageTypeFilter Main -ErrorAction SilentlyContinue |
  Where-Object { -not $_.IsFramework -and -not $_.NonRemovable -and $_.SignatureKind -eq 'Store' } |
  Select-Object Name, PackageFullName, Publisher, Version, InstallLocation, @{n='InstallDate';e={ try { ([DateTimeOffset](Get-Item -LiteralPath $_.InstallLocation -ErrorAction Stop).CreationTime).ToUnixTimeMilliseconds() } catch { $null } }}
`;

/** "Microsoft.WindowsCalculator" -> "Windows Calculator". */
export function prettyStoreName(name: string): string {
  const last = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
  return last
    .replace(/[._]/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "20240115" -> epoch ms. */
export function parseInstallDate(s: string | null): number | null {
  const m = s?.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) ? t : null;
}

/** Path to an icon file from a DisplayIcon value like `"C:\x\app.exe",0`. */
export function iconPath(displayIcon: string | null): string | null {
  if (!displayIcon) return null;
  const p = displayIcon.replace(/^"/, '').replace(/"?,\s*-?\d+$/, '').replace(/"$/, '').trim();
  return /\.(exe|ico|dll)$/i.test(p) ? p : null;
}

/** Trialware and promoted apps people commonly remove. Manufacturer support tools are deliberately not listed. */
const UNWANTED: [RegExp, string][] = [
  [/mcafee|webadvisor/i, 'Antivirus trial that shows renewal pop-ups. Windows Security already protects your PC.'],
  [/norton|avast|avg (antivirus|tuneup)/i, 'Security trial that shows upgrade pop-ups. Windows Security already protects your PC.'],
  [/wildtangent/i, 'Preinstalled game store.'],
  [/expressvpn|dropbox promotion|booking\.com|amazon alexa|disney|tiktok|instagram|facebook|linkedin|spotify promo/i, 'Preinstalled promotional app.'],
  [/candy crush|bubble witch|march of empires|hidden city|farm heroes|royal revolt|asphalt|cooking fever|seekers notes/i, 'Game installed automatically by Windows.'],
  [/driver ?(booster|easy|updater)|pc ?(cleaner|optimizer)|reimage|restoro|segurazo|systweak|advanced systemcare|iobit uninstaller/i, 'Optimizer or driver-updater that often pushes paid upgrades. Clearwise covers this.'],
];
export const unwantedReason = (name: string, publisher = ''): string | null => UNWANTED.find(([re]) => re.test(`${name} ${publisher}`))?.[1] ?? null;

const known = new Map<string, { kind: 'desktop'; raw: RawDesktop } | { kind: 'store'; raw: RawStore }>();

export async function listApps(getIcon: (p: string) => Promise<string | null>): Promise<InstalledApp[]> {
  const [desktop, store] = await Promise.all([runPSJson<RawDesktop>(DESKTOP, undefined, 60_000), runPSJson<RawStore>(STORE, undefined, 60_000).catch(() => [])]);
  // Fetch every icon in parallel first; the row loop below then reads them from the cache.
  await Promise.all([...new Set(desktop.map((r) => iconPath(r.DisplayIcon)).filter((x): x is string => !!x))].map((p) => getIcon(p).catch(() => null)));
  known.clear();
  const seen = new Set<string>();
  const out: InstalledApp[] = [];
  for (const r of desktop) {
    const dedupe = `${r.DisplayName}|${r.DisplayVersion ?? ''}`.toLowerCase();
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const id = crypto.createHash('sha1').update(r.key).digest('hex').slice(0, 16);
    known.set(id, { kind: 'desktop', raw: r });
    const icon = iconPath(r.DisplayIcon);
    out.push({
      id,
      name: r.DisplayName.trim(),
      publisher: (r.Publisher ?? '').trim(),
      version: (r.DisplayVersion ?? '').trim(),
      sizeBytes: r.EstimatedSize ? Number(r.EstimatedSize) * 1024 : null,
      installDate: parseInstallDate(r.InstallDate),
      kind: 'desktop',
      icon: icon ? await getIcon(icon).catch(() => null) : null,
      location: r.InstallLocation ?? '',
      machineWide: /^HKEY_LOCAL_MACHINE/i.test(r.key),
      unwanted: unwantedReason(r.DisplayName, r.Publisher ?? ''),
    });
  }
  for (const r of store) {
    const id = crypto.createHash('sha1').update(r.PackageFullName).digest('hex').slice(0, 16);
    known.set(id, { kind: 'store', raw: r });
    out.push({
      id,
      name: prettyStoreName(r.Name),
      publisher: (r.Publisher.match(/CN=([^,]+)/)?.[1] ?? '').trim(),
      version: r.Version,
      sizeBytes: null,
      installDate: r.InstallDate ? Number(r.InstallDate) : null,
      kind: 'store',
      icon: null,
      location: r.InstallLocation ?? '',
      machineWide: false,
      unwanted: unwantedReason(r.Name, r.Publisher),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const UNINSTALL = String.raw`
$cmd = [string]$Data.cmd
if ($cmd -match '(?i)msiexec') {
  $guid = [regex]::Match($cmd, '\{[0-9A-Fa-f-]{36}\}').Value
  $p = Start-Process -FilePath 'msiexec.exe' -ArgumentList "/x $guid" -Wait -PassThru
} else {
  if ($cmd.StartsWith('"')) { $end = $cmd.IndexOf('"', 1); $exe = $cmd.Substring(1, $end - 1); $argList = $cmd.Substring($end + 1).Trim() }
  else { $m = [regex]::Match($cmd, '^(.+?\.exe)\s*(.*)$', 'IgnoreCase'); if ($m.Success) { $exe = $m.Groups[1].Value; $argList = $m.Groups[2].Value } else { $exe = $cmd; $argList = '' } }
  if ($argList) { $p = Start-Process -FilePath $exe -ArgumentList $argList -Wait -PassThru } else { $p = Start-Process -FilePath $exe -Wait -PassThru }
}
$gone = -not (Test-Path -LiteralPath ('Registry::' + $Data.key))
@{ gone = $gone; code = $p.ExitCode } | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutFile -Encoding UTF8
`;

export async function uninstallApp(id: string): Promise<ActionResult> {
  const app = known.get(id);
  if (!app) return { ok: false, message: 'This app is no longer listed. Refresh and try again.' };
  if (app.kind === 'store') {
    try {
      await runPS('Remove-AppxPackage -Package $Data.pkg', { pkg: app.raw.PackageFullName }, 5 * 60_000);
      known.delete(id);
      return { ok: true, message: `${prettyStoreName(app.raw.Name)} was uninstalled` };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }
  const cmd = app.raw.UninstallString || app.raw.QuietUninstallString || '';
  const res = await runElevated<{ gone: boolean; code: number }>(UNINSTALL, { cmd, key: app.raw.key }, 60 * 60_000);
  if (res.cancelled) return { ok: false, cancelled: true, message: 'Administrator permission was declined.' };
  if (!res.ok) return { ok: false, message: res.error ?? 'The uninstaller could not be started.' };
  if (res.result?.gone) {
    known.delete(id);
    return { ok: true, message: `${app.raw.DisplayName} was uninstalled` };
  }
  return { ok: true, message: `The uninstaller for ${app.raw.DisplayName} closed. If it is still listed after refreshing, it was cancelled or needs a restart.` };
}

/**
 * Parses `winget upgrade` table output. Columns are located from the header
 * line, which works in any language because only positions are used.
 */
export function parseWingetTable(text: string): AppUpdate[] {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/^.*\r/, ''));
  const dashIdx = lines.findIndex((l) => /^-{10,}\s*$/.test(l.trim()));
  if (dashIdx < 1) return [];
  const header = lines[dashIdx - 1];
  const starts = [...header.matchAll(/\S+/g)].map((m) => m.index ?? 0);
  if (starts.length < 4) return [];
  const out: AppUpdate[] = [];
  for (const line of lines.slice(dashIdx + 1)) {
    if (!line.trim() || line.length < starts[3]) break;
    const col = (i: number) => line.slice(starts[i], starts[i + 1] ?? line.length).trim();
    const id = col(1);
    if (!/^[\w.+-]+$/.test(id)) continue;
    out.push({ name: col(0).replace(/…$/, ''), id, current: col(2), available: col(3), source: starts[4] !== undefined ? col(4) : '' });
  }
  return out;
}

export async function listUpdates(): Promise<{ available: boolean; updates: AppUpdate[] }> {
  const r = await runCmd('winget', ['upgrade', '--accept-source-agreements', '--disable-interactivity'], 120_000);
  const hasTable = /-{10,}/.test(r.out);
  if (!hasTable && (r.code !== 0 && !r.out.trim() || /not recognized|cannot find|ENOENT/i.test(r.out))) return { available: false, updates: [] };
  return { available: true, updates: parseWingetTable(r.out) };
}

export async function updateApp(id: string): Promise<ActionResult> {
  if (!/^[\w.+-]{2,128}$/.test(id)) return { ok: false, message: 'Invalid package id.' };
  const r = await runCmd(
    'winget',
    ['upgrade', '--id', id, '--exact', '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'],
    60 * 60_000,
  );
  if (r.code === 0) return { ok: true, message: `${id} is up to date` };
  const line = r.out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^[-\\|/ ]+$/.test(l)).pop();
  return { ok: false, message: line ?? 'The update failed.' };
}
