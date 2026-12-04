import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { iconPath, parseInstallDate, parseWingetTable, prettyStoreName } from '../electron/features/apps';
import { findDuplicates, findEmptyFolders, removeEmptyTree } from '../electron/features/tidy';
import { toHealth } from '../electron/features/health';
import { DEFS } from '../electron/features/privacy';

describe('apps helpers', () => {
  it('parses winget upgrade tables by column position', () => {
    const out = `   - \\ |
Name                         Id                        Version      Available    Source
------------------------------------------------------------------------------------------
Google Chrome                Google.Chrome             130.0.1      131.0.2      winget
Microsoft Visual Studio Code Microsoft.VisualStudioCode 1.94.0      1.95.3       winget
2 upgrades available.`;
    expect(parseWingetTable(out)).toEqual([
      { name: 'Google Chrome', id: 'Google.Chrome', current: '130.0.1', available: '131.0.2', source: 'winget' },
      { name: 'Microsoft Visual Studio Code', id: 'Microsoft.VisualStudioCode', current: '1.94.0', available: '1.95.3', source: 'winget' },
    ]);
  });
  it('returns nothing when winget prints no table', () => {
    expect(parseWingetTable('No installed package found matching input criteria.')).toEqual([]);
  });
  it('makes Store package names readable', () => {
    expect(prettyStoreName('Microsoft.WindowsCalculator')).toBe('Windows Calculator');
    expect(prettyStoreName('5319275A.WhatsAppDesktop')).toBe('Whats App Desktop');
  });
  it('parses install dates and icon paths', () => {
    expect(parseInstallDate('20240115')).toBe(Date.UTC(2024, 0, 15));
    expect(parseInstallDate('')).toBeNull();
    expect(iconPath('"C:\\Program Files\\App\\app.exe",0')).toBe('C:\\Program Files\\App\\app.exe');
    expect(iconPath('C:\\x\\icon.ico')).toBe('C:\\x\\icon.ico');
    expect(iconPath('C:\\x\\readme.txt')).toBeNull();
  });
});

describe('tidy finders', () => {
  let root: string;
  const ctx = () => ({ signal: new AbortController().signal, emit: () => undefined });
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'clearwise-tidy-'));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });
  const write = async (rel: string, content: Buffer) => {
    const p = path.join(root, rel);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, content);
    return p;
  };

  it('groups identical files by content, not name, and skips hard links', async () => {
    const a = Buffer.alloc(200_000, 7);
    const b = Buffer.from(a);
    b[150_000] = 8; // same size, same first 64 KB, different content
    await write('one/photo.jpg', a);
    await write('two/copy of photo.jpg', a);
    await write('three/different.jpg', b);
    const original = await write('four/original.bin', Buffer.alloc(150_000, 3));
    await fs.link(original, path.join(root, 'four', 'hardlink.bin'));
    const groups = await findDuplicates([root], 1024, ctx());
    expect(groups).toHaveLength(1);
    expect(groups[0].files.map((f) => path.basename(f.path)).sort()).toEqual(['copy of photo.jpg', 'photo.jpg']);
    expect(groups[0].bytes).toBe(200_000);
  });

  it('finds folders that are empty or contain only empty folders', async () => {
    await fs.mkdir(path.join(root, 'empty'), { recursive: true });
    await fs.mkdir(path.join(root, 'nested', 'deeper', 'deepest'), { recursive: true });
    await write('full/file.txt', Buffer.from('x'));
    await fs.mkdir(path.join(root, 'full', 'inner-empty'));
    const found = (await findEmptyFolders([root], ctx())).map((f) => path.relative(root, f.path)).sort();
    expect(found).toEqual(['empty', path.join('full', 'inner-empty'), 'nested']);
  });

  it('refuses to remove a folder that is not empty', async () => {
    await write('keep/doc.txt', Buffer.from('important'));
    expect(await removeEmptyTree(path.join(root, 'keep'))).toBe(false);
    await expect(fs.access(path.join(root, 'keep', 'doc.txt'))).resolves.toBeUndefined();
    await fs.mkdir(path.join(root, 'gone', 'sub'), { recursive: true });
    expect(await removeEmptyTree(path.join(root, 'gone'))).toBe(true);
  });
});

describe('health and privacy', () => {
  it('normalises PowerShell single-object JSON into arrays', () => {
    const h = toHealth({
      boots: { t: 1, ms: 21000 },
      disks: { name: 'NVMe', media: 'SSD', bus: 'NVMe', health: 'Healthy', size: 512e9, wear: 3, temp: 41 },
      battery: { design: 50000, full: 41000, cycles: 210 },
      reboot: 'Windows Update',
      stability: 7.2,
      windowsOld: false,
    });
    expect(h.boots).toEqual([{ t: 1, ms: 21000 }]);
    expect(h.disks).toHaveLength(1);
    expect(h.pendingReboot).toEqual(['Windows Update']);
    expect(toHealth({ boots: null, disks: null, battery: { design: 0, full: 0, cycles: 0 }, reboot: null, stability: null, windowsOld: false })).toMatchObject({ boots: null, disks: [], battery: null, pendingReboot: [] });
  });

  it('privacy settings are unique and machine-wide ones are marked admin', () => {
    expect(new Set(DEFS.map((d) => d.id)).size).toBe(DEFS.length);
    for (const d of DEFS) {
      const hklm = d.values.some((v) => v.path.startsWith('HKLM:'));
      expect(d.requiresAdmin, d.id).toBe(hklm);
    }
  });
});

describe('gpu helpers', async () => {
  const { parseNvidiaSmi, parsePreference, vendorOf } = await import('../electron/features/gpu');
  it('parses nvidia-smi csv, treating [N/A] as missing', () => {
    expect(parseNvidiaSmi('NVIDIA GeForce GTX 1650, 62.80, 3, 467, 4096, 3.18, 300, [N/A], 621.40, 405, 1785, P8\r\n')).toEqual([
      { name: 'NVIDIA GeForce GTX 1650', temp: 62.8, util: 3, memUsedMb: 467, memTotalMb: 4096, powerW: 3.18, clockMhz: 300, fanPct: null, driver: '621.40', memClockMhz: 405, maxClockMhz: 1785, pstate: 'P8' },
    ]);
    expect(parseNvidiaSmi('')).toEqual([]);
  });
  it('reads Windows per-app GPU preferences and vendor ids', () => {
    expect(parsePreference('GpuPreference=2;')).toBe('high');
    expect(parsePreference('SwapEffectUpgradeEnable=1;GpuPreference=1;')).toBe('saving');
    expect(parsePreference(undefined)).toBe('auto');
    expect(vendorOf('10de')).toBe('nvidia');
    expect(vendorOf('8086')).toBe('intel');
    expect(vendorOf('1002')).toBe('amd');
  });
});

describe('hardware helpers', async () => {
  const { memoryType, cpuVolts, connectionName } = await import('../electron/features/hardware');
  it('decodes SMBIOS memory types, processor voltage and display connections', () => {
    expect(memoryType(26)).toBe('DDR4');
    expect(memoryType(34)).toBe('DDR5');
    expect(memoryType(999)).toBe('RAM');
    expect(cpuVolts(8)).toBe(0.8);
    expect(cpuVolts(0)).toBeNull();
    expect(cpuVolts(0x80 | 3)).toBeNull(); // bit 7 set: a capability mask, not a reading
    expect(connectionName(-2147483648)).toBe('Built-in');
    expect(connectionName(5)).toBe('HDMI');
    expect(connectionName(10)).toBe('DisplayPort');
    expect(connectionName(null)).toBe('');
  });
});

describe('battery chemistry', async () => {
  const { chemistry } = await import('../electron/features/hardware');
  it('maps report strings and codes', () => {
    expect(chemistry('LiON')).toBe('Lithium-ion');
    expect(chemistry('LIon')).toBe('Lithium-ion');
    expect(chemistry('LiP')).toBe('Lithium-polymer');
    expect(chemistry(6)).toBe('Lithium-ion');
  });
});

describe('windows update history filter', async () => {
  const { isWindowsHistoryEntry } = await import('../electron/features/winupdate');
  it('keeps Windows and Defender entries, drops Store app entries', () => {
    expect(isWindowsHistoryEntry('Security Intelligence Update for Microsoft Defender Antivirus - KB2267602')).toBe(true);
    expect(isWindowsHistoryEntry('2026-11 Cumulative Update for Windows 11 (KB5050000)')).toBe(true);
    expect(isWindowsHistoryEntry('9NRZT3Q9R3DL-Microsoft.WindowsAppRuntime.2')).toBe(false);
  });
});

describe('ASUS fan readings', async () => {
  const { parseAsusFans } = await import('../electron/features/asus');
  it('turns firmware values (hundreds of RPM) into fans', () => {
    // Values read on an ASUS TUF F15: 44 and 41 -> 4400 / 4100 RPM, no middle fan.
    expect(parseAsusFans([44, 41, 0])).toEqual([
      { name: 'Processor fan', rpm: 4400 },
      { name: 'Graphics fan', rpm: 4100 },
    ]);
    expect(parseAsusFans([0, 0, 0])).toEqual([
      { name: 'Processor fan', rpm: 0 },
      { name: 'Graphics fan', rpm: 0 },
    ]);
  });
  it('drops failed or missing readings', () => {
    expect(parseAsusFans(null)).toEqual([]);
    expect(parseAsusFans([-1, 0xfffffffe, 0])).toEqual([]);
    expect(parseAsusFans([44])).toEqual([]);
  });
});

describe('laptop controls allow-list', async () => {
  const { setChargeLimit, setPerformanceMode, setKeyboardLight } = await import('../electron/features/asus');
  const { setRefreshRate } = await import('../electron/features/display');
  it('refuses values outside the allow-list before touching the firmware', async () => {
    await expect(setChargeLimit(70)).rejects.toThrow('Unsupported charge limit');
    await expect(setChargeLimit(0)).rejects.toThrow();
    await expect(setPerformanceMode('overclock' as never)).rejects.toThrow('Unknown performance mode');
    await expect(setKeyboardLight(9)).rejects.toThrow('Unsupported brightness');
    await expect(setRefreshRate(5000)).rejects.toThrow('Unsupported refresh rate');
  });
});

describe('fast file listing', async () => {
  const { parseFoundFiles } = await import('../electron/lib/fastsize');
  it('reads size, Windows file time and path lines', () => {
    // 133000000000000000 FILETIME = 2022-06-15T...; paths may contain spaces.
    expect(parseFoundFiles('2097152\t116444736000000000\tC:\\Users\\me\\a b.iso\r\n')).toEqual([{ path: 'C:\\Users\\me\\a b.iso', bytes: 2097152, modified: 0 }]);
    expect(parseFoundFiles('')).toEqual([]);
    expect(parseFoundFiles('garbage line\n')).toEqual([]);
  });
});

describe('processor power and throttling', async () => {
  const { parseThrottle, parseRapl } = await import('../electron/features/hardware');
  it('reads RAPL power meters (watts)', () => {
    expect(parseRapl({ rapl_package0_pkg: 28.19, rapl_package0_pp0: 23.67, rapl_package0_pp1: 0.67, rapl_package0_dram: 2.26 })).toEqual({ cpuW: 28.19, coresW: 23.67, igpuW: 0.67, ramW: 2.26 });
    expect(parseRapl(null)).toBeNull();
    expect(parseRapl({ something: 1 })).toBeNull();
  });
  it('tells heat slowdown from power limits', () => {
    expect(parseThrottle(100, 100, 0)).toEqual({ limitPct: 100, passivePct: 100, byHeat: false, limited: false });
    expect(parseThrottle(100, 60, 1)).toMatchObject({ byHeat: true, limited: true, passivePct: 60 });
    expect(parseThrottle(70, 100, 0)).toMatchObject({ byHeat: false, limited: true, limitPct: 70 });
    expect(parseThrottle(null, null, 0)).toMatchObject({ limited: false });
  });
});

describe('file recovery', async () => {
  const { parseRecycleIndex, categoryOf } = await import('../electron/features/recovery');
  it('reads Recycle Bin $I index files (version 2)', () => {
    const p = 'C:\\Users\\me\\Pictures\\trip.jpg';
    const buf = Buffer.alloc(28 + (p.length + 1) * 2);
    buf.writeBigInt64LE(2n, 0);
    buf.writeBigInt64LE(123456n, 8);
    buf.writeBigInt64LE(116444736000000000n + 10000n * 1700000000000n, 16);
    buf.writeUInt32LE(p.length + 1, 24);
    buf.write(p, 28, 'utf16le');
    expect(parseRecycleIndex(buf)).toEqual({ original: p, size: 123456, deleted: 1700000000000 });
    expect(parseRecycleIndex(Buffer.alloc(4))).toBeNull();
  });
  it('sorts files into categories', () => {
    expect(categoryOf('IMG_0001.HEIC')).toBe('pictures');
    expect(categoryOf('clip.mp4')).toBe('videos');
    expect(categoryOf('Report final.docx')).toBe('documents');
    expect(categoryOf('song.flac')).toBe('music');
    expect(categoryOf('backup.7z')).toBe('archives');
    expect(categoryOf('setup.exe')).toBe('other');
  });
});

describe('recovery scan filters', async () => {
  const { scanFilterData } = await import('../electron/features/recovery');
  it('turns chosen types, extensions and dates into engine filters', () => {
    const d = scanFilterData({ categories: ['pictures'], extensions: ['PSD', '*.dwg', 'bad ext!'], since: 1000, until: null, name: '  invoice ' });
    expect(d.exts.split(',')).toEqual(expect.arrayContaining(['jpg', 'png', 'heic', 'psd', 'dwg']));
    expect(d.exts.split(',')).not.toContain('bad ext!');
    expect(d.cats).toBe('0');
    expect(d.sinceMs).toBe(1000);
    expect(d.untilMs).toBe(0);
    expect(d.name).toBe('invoice');
  });
  it('means everything when nothing is chosen, and skips carving for extra extensions only', () => {
    expect(scanFilterData({ categories: [], extensions: [], since: null, until: null, name: '' })).toEqual({ exts: '', cats: '', sinceMs: 0, untilMs: 0, name: '' });
    expect(scanFilterData({ categories: [], extensions: ['dwg'], since: null, until: null, name: '' }).cats).toBe('-1');
  });
});
