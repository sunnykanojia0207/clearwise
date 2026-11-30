import { screen } from 'electron';
import { runElevated, runPS } from '../lib/ps';
import { nvidiaSmi } from './gpu';
import { ASUS_FANS_PS, atkHelper, parseAsusFans } from './asus';
import type { DiskSensor, HardwareInventory, HardwareSensors } from '../../src/shared/types';

/**
 * Hardware inventory and live sensors, from the sources Windows exposes
 * without third-party kernel drivers: SMBIOS (via CIM), ACPI thermal zones
 * and processor counters, the battery driver, monitor EDID, Plug and Play,
 * and nvidia-smi. Readings Windows does not expose are reported as missing,
 * never estimated.
 */

const INVENTORY = String.raw`
$cs = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$nt = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction SilentlyContinue
$bb = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
$bios = Get-CimInstance Win32_BIOS | Select-Object -First 1
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$enc = Get-CimInstance Win32_SystemEnclosure | Select-Object -First 1
$arr = Get-CimInstance Win32_PhysicalMemoryArray | Select-Object -First 1
$dec = { param($a) if ($a) { (($a | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }) -join '').Trim() } else { '' } }
$ids = @(Get-CimInstance -Namespace root\wmi WmiMonitorID -ErrorAction SilentlyContinue)
$par = @(Get-CimInstance -Namespace root\wmi WmiMonitorBasicDisplayParams -ErrorAction SilentlyContinue)
$con = @(Get-CimInstance -Namespace root\wmi WmiMonitorConnectionParams -ErrorAction SilentlyContinue)
$monitors = for ($i = 0; $i -lt $ids.Count; $i++) {
  $m = $ids[$i]; $p = $par | Where-Object InstanceName -eq $m.InstanceName | Select-Object -First 1; $c = $con | Where-Object InstanceName -eq $m.InstanceName | Select-Object -First 1
  [pscustomobject]@{ name = (& $dec $m.UserFriendlyName); maker = (& $dec $m.ManufacturerName); year = [int]$m.YearOfManufacture; wcm = [int]$p.MaxHorizontalImageSize; hcm = [int]$p.MaxVerticalImageSize; tech = $(if ($c) { [int64]$c.VideoOutputTechnology } else { $null }) }
}
$parts = @(Get-Partition -ErrorAction SilentlyContinue | Where-Object DriveLetter)
$disks = @(Get-PhysicalDisk -ErrorAction SilentlyContinue | ForEach-Object {
  $d = $_
  $vols = @($parts | Where-Object DiskNumber -eq ([int]$d.DeviceId) | ForEach-Object { $v = Get-Volume -DriveLetter $_.DriveLetter -ErrorAction SilentlyContinue; if ($v) { [pscustomobject]@{ letter = "$($_.DriveLetter):"; label = $v.FileSystemLabel; size = [int64]$v.Size; free = [int64]$v.SizeRemaining } } })
  [pscustomobject]@{ id = [string]$d.DeviceId; name = $d.FriendlyName; media = [string]$d.MediaType; bus = [string]$d.BusType; size = [int64]$d.Size; health = [string]$d.HealthStatus; firmware = [string]$d.FirmwareVersion; volumes = $vols }
})
$bstat = Get-CimInstance -Namespace root\wmi BatteryStaticData -ErrorAction SilentlyContinue | Select-Object -First 1
$bfull = Get-CimInstance -Namespace root\wmi BatteryFullChargedCapacity -ErrorAction SilentlyContinue | Select-Object -First 1
# One Plug and Play query instead of several slow Get-PnpDevice calls.
$all = @(Get-CimInstance Win32_PnPEntity -Property Name,PNPClass,PNPDeviceID,Status -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'OK' -and $_.Name })
$pnp = { param($cls) @($all | Where-Object { $_.PNPClass -in $cls } | Select-Object -ExpandProperty Name -Unique) }
$usb = @($all | Where-Object { $_.PNPDeviceID -like 'USB\*' -and $_.PNPClass -notin 'USB','HIDClass' -and $_.Name -notmatch 'Composite|Hub|Root' } | Select-Object @{n='Class';e={$_.PNPClass}}, @{n='FriendlyName';e={$_.Name}} -Unique)
if (-not $bstat -and (Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue)) {
  # Battery details are restricted in root\wmi for normal users; Windows' own battery report has them.
  $tmp = Join-Path $env:TEMP ('clearwise-bat-' + [guid]::NewGuid() + '.xml')
  powercfg /batteryreport /xml /output $tmp | Out-Null
  if (Test-Path $tmp) { [xml]$x = Get-Content -Raw $tmp; Remove-Item $tmp -Force; $bt = @($x.BatteryReport.Batteries.Battery)[0]
    $bstat = [pscustomobject]@{ DeviceName = [string]$bt.Id; ManufactureName = [string]$bt.Manufacturer; Chemistry = [string]$bt.Chemistry; DesignedCapacity = [int64]$bt.DesignCapacity }
    $bfull = [pscustomobject]@{ FullChargedCapacity = [int64]$bt.FullChargeCapacity } }
}
[pscustomobject]@{
  system = [pscustomobject]@{ maker = $cs.Manufacturer; model = $cs.Model; family = $cs.SystemFamily; chassis = @($enc.ChassisTypes); os = $os.Caption; version = [string]$nt.DisplayVersion; build = "$($os.BuildNumber).$($nt.UBR)"; installed = ([DateTimeOffset]$os.InstallDate).ToUnixTimeMilliseconds() }
  board = [pscustomobject]@{ maker = $bb.Manufacturer; product = $bb.Product; version = $bb.Version; biosMaker = $bios.Manufacturer; bios = $bios.SMBIOSBIOSVersion; biosDate = $(if ($bios.ReleaseDate) { ([DateTimeOffset]$bios.ReleaseDate).ToUnixTimeMilliseconds() } else { $null }) }
  cpu = [pscustomobject]@{ name = $cpu.Name.Trim(); maker = $cpu.Manufacturer; cores = [int]$cpu.NumberOfCores; threads = [int]$cpu.NumberOfLogicalProcessors; baseMhz = [int]$cpu.MaxClockSpeed; l2 = [int]$cpu.L2CacheSize; l3 = [int]$cpu.L3CacheSize; socket = $cpu.SocketDesignation; voltage = [int]$cpu.CurrentVoltage; virt = [bool]$cpu.VirtualizationFirmwareEnabled }
  memory = [pscustomobject]@{ slots = [int]$arr.MemoryDevices; maxKb = [int64]$arr.MaxCapacityEx; modules = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object { [pscustomobject]@{ slot = $_.DeviceLocator; bank = $_.BankLabel; size = [int64]$_.Capacity; rated = [int]$_.Speed; running = [int]$_.ConfiguredClockSpeed; maker = ([string]$_.Manufacturer).Trim(); part = ([string]$_.PartNumber).Trim(); type = [int]$_.SMBIOSMemoryType; form = [int]$_.FormFactor; mv = [int]$_.ConfiguredVoltage } }) }
  disks = $disks
  monitors = @($monitors)
  battery = $(if ($bstat) { [pscustomobject]@{ name = $bstat.DeviceName; maker = $bstat.ManufactureName; chemistry = [string]$bstat.Chemistry; design = [int64]$bstat.DesignedCapacity; full = [int64]$bfull.FullChargedCapacity } } else { $null })
  keyboards = @(Get-CimInstance Win32_Keyboard | Select-Object -ExpandProperty Description -Unique)
  pointing = @(Get-CimInstance Win32_PointingDevice | Select-Object -ExpandProperty Name -Unique)
  audio = (& $pnp @('AudioEndpoint'))
  cameras = (& $pnp @('Camera','Image'))
  bluetooth = @((& $pnp @('Bluetooth')) | Where-Object { $_ -match 'Adapter|Radio|Wireless' })
  network = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Select-Object @{n='name';e={$_.Name}}, @{n='chip';e={$_.InterfaceDescription}}, @{n='status';e={[string]$_.Status}}, @{n='speed';e={[string]$_.LinkSpeed}}, @{n='media';e={[string]$_.PhysicalMediaType}})
  usb = @($usb | ForEach-Object { [pscustomobject]@{ kind = [string]$_.Class; name = $_.FriendlyName } })
  fans = @(Get-CimInstance Win32_Fan -ErrorAction SilentlyContinue).Count
} | ConvertTo-Json -Depth 5 -Compress
`;

const SENSORS = ASUS_FANS_PS + String.raw`
# One counter read: clocks per thread, load, heat, throttling and Intel/AMD power meters (RAPL). No admin needed.
$s = (Get-Counter -Counter '\Processor Information(*)\% Processor Performance','\Processor Information(_Total)\% Processor Utility','\Processor Information(_Total)\% Performance Limit','\Thermal Zone Information(*)\High Precision Temperature','\Thermal Zone Information(*)\% Passive Limit','\Thermal Zone Information(*)\Throttle Reasons','\Energy Meter(*)\Power' -ErrorAction SilentlyContinue).CounterSamples
$perfAll = @($s | Where-Object { $_.Path -like '*% processor performance' })
$perf = ($perfAll | Where-Object { $_.InstanceName -eq '_total' } | Select-Object -First 1).CookedValue
$cores = @($perfAll | Where-Object { $_.InstanceName -match '^\d+,\d+$' } | Sort-Object { [int]($_.InstanceName -split ',')[1] } | ForEach-Object { [math]::Round($_.CookedValue, 1) })
$util = ($s | Where-Object { $_.Path -like '*% processor utility' } | Select-Object -First 1).CookedValue
$limit = ($s | Where-Object { $_.Path -like '*% performance limit' } | Select-Object -First 1).CookedValue
$zones = @($s | Where-Object { $_.Path -like '*high precision temperature' } | ForEach-Object { [pscustomobject]@{ name = $_.InstanceName; c = [math]::Round($_.CookedValue / 10 - 273.15, 1) } })
$passive = @($s | Where-Object { $_.Path -like '*% passive limit' } | ForEach-Object { $_.CookedValue })
$reasons = @($s | Where-Object { $_.Path -like '*throttle reasons' } | ForEach-Object { [int]$_.CookedValue })
$rapl = @{}; $s | Where-Object { $_.Path -like '*energy meter*' -and $_.InstanceName -like 'rapl_*' } | ForEach-Object { $rapl[$_.InstanceName] = [math]::Round($_.CookedValue / 1000, 2) }
$b = Get-CimInstance -Namespace root\wmi BatteryStatus -ErrorAction SilentlyContinue | Select-Object -First 1
$br = Get-CimInstance -Namespace root\wmi WmiMonitorBrightness -ErrorAction SilentlyContinue | Select-Object -First 1
$os = Get-CimInstance Win32_OperatingSystem
[pscustomobject]@{
  perf = [double]$perf; util = [double]$util; zones = $zones; cores = $cores
  perfLimit = $(if ($limit -ne $null) { [double]$limit } else { $null })
  passive = $(if ($passive.Count) { [double]($passive | Measure-Object -Minimum).Minimum } else { $null })
  reasons = $(if ($reasons.Count) { [int]($reasons | Measure-Object -Maximum).Maximum } else { 0 })
  rapl = $(if ($rapl.Count) { [pscustomobject]$rapl } else { $null })
  brightness = $(if ($br) { [int]$br.CurrentBrightness } else { $null })
  battery = $(if ($b) { [pscustomobject]@{ mv = [int]$b.Voltage; charge = [int]$b.ChargeRate; discharge = [int]$b.DischargeRate; remaining = [int64]$b.RemainingCapacity; online = [bool]$b.PowerOnline; charging = [bool]$b.Charging; discharging = [bool]$b.Discharging } } else { $null })
  memTotalKb = [int64]$os.TotalVisibleMemorySize; memFreeKb = [int64]$os.FreePhysicalMemory
  asusFans = $asusFans
} | ConvertTo-Json -Depth 4 -Compress
`;

const arr = <T>(v: T[] | T | null | undefined): T[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** SMBIOS memory type codes to names. */
export const memoryType = (code: number): string => ({ 20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4', 27: 'LPDDR', 28: 'LPDDR2', 29: 'LPDDR3', 30: 'LPDDR4', 34: 'DDR5', 35: 'LPDDR5' })[code] ?? 'RAM';

/** Win32_Processor.CurrentVoltage: bit 7 clear means tenths of a volt. */
export const cpuVolts = (v: number): number | null => (v > 0 && (v & 0x80) === 0 ? v / 10 : null);

/** Monitor VideoOutputTechnology to a plain connection name. */
export function connectionName(tech: number | null): string {
  if (tech == null) return '';
  if (tech === -2147483648 || tech === 0x80000000 || tech === 11 || tech === 13) return 'Built-in';
  return ({ 0: 'VGA', 4: 'DVI', 5: 'HDMI', 6: 'Laptop panel', 10: 'DisplayPort', 15: 'Miracast (wireless)', 16: 'Wireless' } as Record<number, string>)[tech] ?? 'External';
}

/** Battery chemistry code (BatteryStaticData) to a name. */
/** Battery chemistry from a numeric code (root\wmi) or a report string ("LIon", "LiP"). */
export const chemistry = (c: string | number): string => {
  const byCode: Record<string, string> = { '1': 'Other', '3': 'Lead acid', '4': 'Nickel-cadmium', '5': 'Nickel-metal hydride', '6': 'Lithium-ion', '8': 'Lithium-polymer' };
  const key = String(c).trim();
  if (byCode[key]) return byCode[key];
  if (/^li-?i?on$/i.test(key)) return 'Lithium-ion';
  if (/^li-?p(oly)?$/i.test(key)) return 'Lithium-polymer';
  return key || 'Lithium';
};

export async function hardwareInventory(): Promise<HardwareInventory> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = JSON.parse((await runPS(INVENTORY, undefined, 120_000)).trim()) as any;
  const displays = screen.getAllDisplays();
  const mons = arr(r.monitors) as { name: string; maker: string; year: number; wcm: number; hcm: number; tech: number | null }[];
  const laptop = arr<number>(r.system.chassis).some((c) => [8, 9, 10, 14, 30, 31, 32].includes(c)) || !!r.battery;
  return {
    system: { maker: r.system.maker, model: r.system.model, family: r.system.family ?? '', laptop, os: r.system.os, version: r.system.version, build: r.system.build, installed: r.system.installed },
    board: r.board,
    cpu: { ...r.cpu, voltage: cpuVolts(Number(r.cpu.voltage)) },
    memory: {
      slots: Number(r.memory.slots) || arr(r.memory.modules).length,
      maxBytes: Number(r.memory.maxKb) * 1024,
      modules: arr(r.memory.modules).map((m: { slot: string; bank: string; size: number; rated: number; running: number; maker: string; part: string; type: number; form: number; mv: number }) => ({
        slot: m.slot,
        size: Number(m.size),
        ratedMts: m.rated,
        runningMts: m.running,
        maker: m.maker,
        part: m.part,
        type: memoryType(m.type),
        form: m.form === 12 ? 'SO-DIMM' : m.form === 8 ? 'DIMM' : m.form === 0x23 ? 'Soldered' : '',
        volts: m.mv ? m.mv / 1000 : null,
      })),
    },
    disks: arr(r.disks).map((d: { id: string; name: string; media: string; bus: string; size: number; health: string; firmware: string; volumes: unknown }) => ({
      ...d,
      size: Number(d.size),
      volumes: arr(d.volumes as { letter: string; label: string; size: number; free: number }[]).map((v) => ({ ...v, size: Number(v.size), free: Number(v.free) })),
    })),
    displays: displays.map((d, i) => {
      const m = mons.find((x) => (d.internal ? connectionName(x.tech) === 'Built-in' : connectionName(x.tech) !== 'Built-in')) ?? mons[i];
      const inches = m && m.wcm && m.hcm ? Math.round((Math.sqrt(m.wcm ** 2 + m.hcm ** 2) / 2.54) * 10) / 10 : null;
      return {
        name: m?.name || (d.internal ? 'Built-in display' : 'External display'),
        maker: m?.maker ?? '',
        width: Math.round(d.size.width * d.scaleFactor),
        height: Math.round(d.size.height * d.scaleFactor),
        hz: Math.round(d.displayFrequency),
        scale: Math.round(d.scaleFactor * 100),
        inches,
        connection: d.internal ? 'Built-in' : connectionName(m?.tech ?? null) || 'External',
        year: m?.year || null,
      };
    }),
    battery: r.battery ? { name: r.battery.name, maker: r.battery.maker, chemistry: chemistry(r.battery.chemistry), designMwh: Number(r.battery.design), fullMwh: Number(r.battery.full) } : null,
    keyboards: arr(r.keyboards),
    pointing: arr(r.pointing),
    audio: arr(r.audio),
    cameras: arr(r.cameras),
    bluetooth: arr(r.bluetooth),
    network: arr(r.network),
    usb: arr(r.usb),
    fans: Number(r.fans) || 0,
  };
}

export async function hardwareSensors(baseMhz: number): Promise<HardwareSensors> {
  const atk = await atkHelper();
  const [raw, smi] = await Promise.all([runPS(SENSORS, { atk }, 20_000), nvidiaSmi()]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = JSON.parse(raw.trim()) as any;
  const b = r.battery as { mv: number; charge: number; discharge: number; remaining: number; online: boolean; charging: boolean; discharging: boolean } | null;
  const powerMw = b ? (b.charging ? b.charge : b.discharging ? -b.discharge : 0) : 0;
  return {
    cpuUsage: Math.min(100, Math.round(Number(r.util) || 0)),
    cpuMhz: baseMhz && r.perf ? Math.round((baseMhz * Number(r.perf)) / 100) : null,
    thermalZones: arr(r.zones as { name: string; c: number }[]).filter((z) => z.c > -50 && z.c < 150),
    battery: b
      ? {
          volts: b.mv / 1000,
          watts: powerMw / 1000,
          amps: b.mv ? powerMw / b.mv : 0,
          remainingMwh: Number(b.remaining),
          pluggedIn: b.online,
          charging: b.charging,
          discharging: b.discharging,
        }
      : null,
    memUsedBytes: (Number(r.memTotalKb) - Number(r.memFreeKb)) * 1024,
    memTotalBytes: Number(r.memTotalKb) * 1024,
    gpus: smi.map((g) => ({ name: g.name, tempC: g.temp, usage: g.util, watts: g.powerW, clockMhz: g.clockMhz, fanPct: g.fanPct, memUsedMb: g.memUsedMb, memTotalMb: g.memTotalMb, memClockMhz: g.memClockMhz, maxClockMhz: g.maxClockMhz, pstate: g.pstate })),
    fans: parseAsusFans(r.asusFans),
    coreMhz: baseMhz ? arr(r.cores as number[]).map((p) => Math.round((baseMhz * Number(p)) / 100)) : [],
    throttle: parseThrottle(r.perfLimit, r.passive, r.reasons),
    power: parseRapl(r.rapl),
    brightness: r.brightness == null ? null : Number(r.brightness),
  };
}

/**
 * Is the processor being held back? "% Performance Limit" below 100 means
 * power or firmware limits; the thermal zone's "% Passive Limit" below 100
 * means it is slowed down to cool off.
 */
export function parseThrottle(perfLimit: unknown, passive: unknown, reasons: unknown): HardwareSensors['throttle'] {
  const lim = perfLimit == null ? null : Number(perfLimit);
  const pas = passive == null ? null : Number(passive);
  const heat = (pas != null && pas < 100) || (Number(reasons) & 1) === 1;
  return {
    limitPct: lim != null && Number.isFinite(lim) ? Math.round(lim) : null,
    passivePct: pas != null && Number.isFinite(pas) ? Math.round(pas) : null,
    byHeat: heat,
    limited: heat || (lim != null && lim < 95),
  };
}

/** Intel/AMD RAPL power meters (watts): whole processor, cores, built-in graphics, memory. */
export function parseRapl(r: unknown): HardwareSensors['power'] {
  if (!r || typeof r !== 'object') return null;
  const v = r as Record<string, number>;
  const get = (k: string) => {
    const hit = Object.entries(v).find(([name]) => name.toLowerCase() === k);
    return hit && Number.isFinite(Number(hit[1])) ? Number(hit[1]) : null;
  };
  const cpu = get('rapl_package0_pkg');
  if (cpu == null) return null;
  return { cpuW: cpu, coresW: get('rapl_package0_pp0'), igpuW: get('rapl_package0_pp1'), ramW: get('rapl_package0_dram') };
}

/** Drive temperature, wear and lifetime counters: Windows only allows reading these as administrator. */
export async function diskSensors(): Promise<{ disks: DiskSensor[]; cancelled?: boolean }> {
  const res = await runElevated<DiskSensor[] | DiskSensor>(
    String.raw`
    $out = @(Get-PhysicalDisk | ForEach-Object { $r = $_ | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue
      [pscustomobject]@{ id = [string]$_.DeviceId; tempC = $r.Temperature; tempMax = $r.TemperatureMax; wear = $r.Wear; powerOnHours = $r.PowerOnHours; readErrors = $r.ReadErrorsTotal; writeErrors = $r.WriteErrorsTotal; startStops = $r.StartStopCycleCount } })
    ConvertTo-Json -InputObject $out -Compress | Set-Content -LiteralPath $OutFile -Encoding UTF8`,
    undefined,
    60_000,
  );
  if (res.cancelled) return { disks: [], cancelled: true };
  return { disks: arr(res.result) };
}
