import { runElevated, runPS } from '../lib/ps';
import type { HealthInfo } from '../../src/shared/types';

/**
 * Read-only health check: measured boot times, drive health and wear,
 * battery capacity, pending restarts and the Windows reliability index.
 */
const HEALTH = String.raw`
$r = [ordered]@{}
try {
  $ev = Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Diagnostics-Performance/Operational'; Id = 100 } -MaxEvents 6 -ErrorAction Stop
  $r.boots = @($ev | ForEach-Object { $x = [xml]$_.ToXml(); [pscustomobject]@{ t = ([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds(); ms = [int](($x.Event.EventData.Data | Where-Object Name -eq 'BootTime').'#text') } })
} catch { $r.boots = $null }
$r.disks = @(Get-PhysicalDisk -ErrorAction SilentlyContinue | ForEach-Object {
  $rel = $null; try { $rel = $_ | Get-StorageReliabilityCounter -ErrorAction Stop } catch {}
  [pscustomobject]@{ name = $_.FriendlyName; media = [string]$_.MediaType; bus = [string]$_.BusType; health = [string]$_.HealthStatus; size = [int64]$_.Size;
    wear = $(if ($rel) { $rel.Wear } else { $null }); temp = $(if ($rel) { $rel.Temperature } else { $null }) }
})
$r.battery = $null
if (Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue) {
  $tmp = Join-Path $env:TEMP ('clearwise-battery-' + [guid]::NewGuid() + '.xml')
  powercfg /batteryreport /xml /output $tmp | Out-Null
  if (Test-Path $tmp) {
    [xml]$b = Get-Content -Raw $tmp; Remove-Item $tmp -Force
    $bat = @($b.BatteryReport.Batteries.Battery)[0]
    $r.battery = [pscustomobject]@{ design = [int64]$bat.DesignCapacity; full = [int64]$bat.FullChargeCapacity; cycles = [int]$bat.CycleCount }
  }
}
$reasons = @()
if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') { $reasons += 'Windows Update' }
if (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') { $reasons += 'Windows component servicing' }
if ((Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager' -Name PendingFileRenameOperations -ErrorAction SilentlyContinue).PendingFileRenameOperations) { $reasons += 'Files waiting to be replaced' }
$r.reboot = @($reasons)
try { $r.stability = [double](Get-CimInstance Win32_ReliabilityStabilityMetrics -ErrorAction Stop | Select-Object -First 1).SystemStabilityIndex } catch { $r.stability = $null }
$r.windowsOld = [bool](Test-Path -LiteralPath "$env:SystemDrive\Windows.old")
$r.av = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction SilentlyContinue | ForEach-Object {
  # productState bits 12-13 = 01 means the real-time scanner is on.
  [pscustomobject]@{ name = $_.displayName; active = ((([int]$_.productState) -shr 12) -band 3) -eq 1 } })
try { $r.defCpu = [int](Get-MpPreference -ErrorAction Stop).ScanAvgCPULoadFactor } catch { $r.defCpu = $null }
$cs = Get-CimInstance Win32_ComputerSystem
$r.ram = [int64]$cs.TotalPhysicalMemory
$r.pfAuto = [bool]$cs.AutomaticManagedPagefile
$r.pfMb = [int64]((@(Get-CimInstance Win32_PageFileUsage -ErrorAction SilentlyContinue) | Measure-Object AllocatedBaseSize -Sum).Sum)
try { $dn = (Get-Partition -DriveLetter $env:SystemDrive.Substring(0,1) -ErrorAction Stop).DiskNumber; $r.media = [string](Get-PhysicalDisk | Where-Object DeviceId -eq "$dn").MediaType } catch { $r.media = $null }
$r.devices = @(Get-CimInstance Win32_PnPEntity -Filter 'ConfigManagerErrorCode <> 0' -ErrorAction SilentlyContinue | Where-Object { $_.Name -and $_.ConfigManagerErrorCode -notin 22, 45 } | Select-Object -First 10 @{n='name';e={$_.Name}}, @{n='code';e={[int]$_.ConfigManagerErrorCode}})
$r.updates = @(Get-HotFix -ErrorAction SilentlyContinue | Where-Object InstalledOn | Sort-Object InstalledOn -Descending | Select-Object -First 5 @{n='id';e={$_.HotFixID}}, @{n='installed';e={([DateTimeOffset]$_.InstalledOn).ToUnixTimeMilliseconds()}})
$r.failed = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WindowsUpdateClient'; Id = 20; StartTime = (Get-Date).AddDays(-30) } -MaxEvents 5 -ErrorAction SilentlyContinue | ForEach-Object {
  $m = [regex]::Match($_.Message, '0x[0-9A-Fa-f]{8}'); $t = [regex]::Match($_.Message, ':\s*(.+?)\.?\s*$', 'Multiline')
  [pscustomobject]@{ title = $(if ($_.Properties.Count -gt 1) { [string]$_.Properties[1].Value } else { $t.Groups[1].Value }); code = $m.Value; at = ([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds() } })
[pscustomobject]$r | ConvertTo-Json -Depth 4 -Compress
`;

interface RawHealth {
  boots: { t: number; ms: number }[] | { t: number; ms: number } | null;
  disks: HealthInfo['disks'] | HealthInfo['disks'][number] | null;
  battery: { design: number; full: number; cycles: number } | null;
  reboot: string[] | string | null;
  stability: number | null;
  windowsOld: boolean;
  av?: { name: string; active: boolean }[] | { name: string; active: boolean } | null;
  defCpu?: number | null;
  ram?: number;
  pfAuto?: boolean;
  pfMb?: number;
  media?: string | null;
  devices?: { name: string; code: number }[] | { name: string; code: number } | null;
  updates?: { id: string; installed: number | null }[] | { id: string; installed: number | null } | null;
  failed?: { title: string; code: string; at: number }[] | { title: string; code: string; at: number } | null;
}

const arr = <T>(v: T[] | T | null | undefined): T[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

export function toHealth(r: RawHealth): HealthInfo {
  return {
    boots: r.boots == null ? null : arr(r.boots).filter((b) => b.ms > 0),
    disks: arr(r.disks).map((d) => ({ ...d, size: Number(d.size) })),
    battery: r.battery && r.battery.design > 0 ? r.battery : null,
    pendingReboot: arr(r.reboot),
    stability: r.stability ?? null,
    windowsOld: !!r.windowsOld,
    antivirus: arr(r.av),
    defenderCpuLimit: r.defCpu ?? null,
    ramBytes: Number(r.ram ?? 0),
    systemDriveMedia: r.media || null,
    problemDevices: arr(r.devices),
    recentUpdates: arr(r.updates),
    // Store apps that could not update because they were open (0x80073D02) retry on their own: not a real failure.
    failedUpdates: arr(r.failed).filter((f) => f.code.toUpperCase() !== '0X80073D02' && !/^[0-9A-Z]{12}-/.test(f.title)),
    pagefileAutomatic: r.pfAuto ?? true,
    pagefileBytes: Number(r.pfMb ?? 0) * 1024 * 1024,
  };
}

/** Plain meaning of common Windows Update error codes. */
export const UPDATE_ERRORS: Record<string, string> = {
  '0x800F0922': 'Not enough space, or the small system partition is full. Free up space and try again.',
  '0x80070070': 'The drive is full. Free up space and try again.',
  '0x800F081F': 'Windows files are damaged. Run "Repair system files", then try again.',
  '0x80073712': 'Windows files are damaged. Run "Repair system files", then try again.',
  '0x800F0831': 'An earlier update is missing or damaged. Run "Repair system files", then reset Windows Update.',
  '0x80070002': 'Update files went missing. Reset Windows Update and try again.',
  '0x80240034': 'The download failed. Reset Windows Update and try again.',
  '0x8024402C': 'Windows could not reach the update server. Check your internet connection or proxy.',
  '0x80072EFE': 'The connection dropped during download. Check your internet connection.',
  '0x80070643': 'An installer failed (often the recovery partition is too small). Microsoft usually re-releases these updates.',
  '0x8007000D': 'Update files are corrupted. Reset Windows Update and try again.',
};

export async function gentleScans(): Promise<import('../../src/shared/types').ActionResult> {
  const res = await runElevated(String.raw`
    Set-MpPreference -ScanAvgCPULoadFactor 30 -ScanOnlyIfIdleEnabled $true -ErrorAction Stop
    @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile`, undefined, 60_000);
  if (res.cancelled) return { ok: false, cancelled: true, message: 'Administrator permission was declined.' };
  if (!res.ok) return { ok: false, message: res.error ?? 'Windows Security did not allow the change.' };
  return { ok: true, message: 'Microsoft Defender scans now use at most 30% of the processor and run when you are not using the PC.' };
}

/** With `elevated`, reruns as admin so boot times and drive wear can be read. */
export async function health(elevated = false): Promise<HealthInfo & { cancelled?: boolean }> {
  if (!elevated) return toHealth(JSON.parse((await runPS(HEALTH, undefined, 90_000)).trim()) as RawHealth);
  const res = await runElevated<RawHealth>(`$json = & { ${HEALTH} }\n$json | Set-Content -LiteralPath $OutFile -Encoding UTF8`, undefined, 120_000);
  if (res.cancelled || !res.result) return { ...(await health(false)), cancelled: res.cancelled };
  return toHealth(res.result);
}
