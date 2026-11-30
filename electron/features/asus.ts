import { app } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { runPS } from '../lib/ps';

/**
 * Fan speeds on ASUS laptops (TUF, ROG, Zenbook, Vivobook), the same values
 * Armoury Crate shows. They come from ASUS's own ACPI driver (\\.\ATKACPI),
 * which answers "get device status" (DSTS) queries from normal users.
 *
 * Read-only by design: only DSTS is ever sent, never DEVS (set). On PCs
 * without the ASUS driver the device does not open and fans stay "not
 * reported".
 *
 * The C# helper is compiled once into the app's data folder, so the
 * 3-second sensor refresh loads it instead of compiling every time.
 */

const SOURCE = String.raw`
using System; using System.Runtime.InteropServices;
namespace Clearwise {
public static class Atk {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern IntPtr CreateFile(string name, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool DeviceIoControl(IntPtr h, uint code, byte[] inBuf, int inLen, byte[] outBuf, int outLen, ref uint ret, IntPtr ov);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  const uint DSTS = 0x53545344; // "get device status" (read-only)
  // Returns one value per id, or -1 where the query failed; null if there is no ASUS driver.
  public static long[] Get(uint[] ids) {
    IntPtr h = CreateFile(@"\\.\ATKACPI", 0xC0000000, 3, IntPtr.Zero, 3, 0x80, IntPtr.Zero);
    if (h == new IntPtr(-1)) return null;
    try {
      var res = new long[ids.Length];
      for (int i = 0; i < ids.Length; i++) {
        byte[] args = new byte[8]; BitConverter.GetBytes(ids[i]).CopyTo(args, 0);
        byte[] buf = new byte[8 + args.Length];
        BitConverter.GetBytes(DSTS).CopyTo(buf, 0); BitConverter.GetBytes((uint)args.Length).CopyTo(buf, 4); args.CopyTo(buf, 8);
        byte[] outBuf = new byte[16]; uint n = 0;
        res[i] = DeviceIoControl(h, 0x0022240C, buf, buf.Length, outBuf, outBuf.Length, ref n, IntPtr.Zero) ? (long)BitConverter.ToUInt32(outBuf, 0) : -1L;
      }
      return res;
    } finally { CloseHandle(h); }
  }
  const uint DEVS = 0x53564544; // "set device state"
  // Sets one firmware value. Only called with ids and values from the allow-list in asus.ts.
  public static long Set(uint id, uint value) {
    IntPtr h = CreateFile(@"\\.\ATKACPI", 0xC0000000, 3, IntPtr.Zero, 3, 0x80, IntPtr.Zero);
    if (h == new IntPtr(-1)) return -2;
    try {
      byte[] args = new byte[8]; BitConverter.GetBytes(id).CopyTo(args, 0); BitConverter.GetBytes(value).CopyTo(args, 4);
      byte[] buf = new byte[8 + args.Length];
      BitConverter.GetBytes(DEVS).CopyTo(buf, 0); BitConverter.GetBytes((uint)args.Length).CopyTo(buf, 4); args.CopyTo(buf, 8);
      byte[] outBuf = new byte[16]; uint n = 0;
      return DeviceIoControl(h, 0x0022240C, buf, buf.Length, outBuf, outBuf.Length, ref n, IntPtr.Zero) ? (long)BitConverter.ToUInt32(outBuf, 0) : -1L;
    } finally { CloseHandle(h); }
  }
}}
`;

/** Firmware ids for the fan tachometers; values are in hundreds of RPM. */
export const ASUS_FANS = [
  { id: 0x00110013, name: 'Processor fan' },
  { id: 0x00110014, name: 'Graphics fan' },
  { id: 0x00110031, name: 'Middle fan' },
] as const;

let dll: Promise<string | null> | null = null;

/** Path of the compiled helper, built on first use. Null when it can't be built. */
export function atkHelper(): Promise<string | null> {
  dll ??= (async () => {
    const file = path.join(app.getPath('userData'), 'clearwise-atk-2.dll');
    try {
      await fs.access(file);
      return file;
    } catch {
      /* build it */
    }
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await runPS(`Add-Type -TypeDefinition $Data.src -OutputAssembly $Data.out -OutputType Library`, { src: SOURCE, out: file }, 60_000);
      await fs.access(file);
      return file;
    } catch {
      return null;
    }
  })();
  return dll;
}

/**
 * Raw firmware values to fan readings. 0 means the fan is stopped (normal at
 * idle); the middle fan is only listed when it reports a speed, because most
 * laptops don't have one and report 0.
 */
export function parseAsusFans(raw: unknown): { name: string; rpm: number }[] {
  if (!Array.isArray(raw) || raw.length !== ASUS_FANS.length) return [];
  return ASUS_FANS.flatMap((f, i) => {
    const v = Number(raw[i]);
    if (!Number.isFinite(v) || v < 0 || v >= 0xfffe) return [];
    const rpm = (v & 0xffff) * 100;
    if (rpm > 12_000) return [];
    if (f.id === 0x00110031 && rpm === 0) return [];
    return [{ name: f.name, rpm }];
  });
}

/** PowerShell fragment for the sensor script: sets $asusFans (or $null). */
export const ASUS_FANS_PS = String.raw`
$asusFans = $null
if ($Data -and $Data.atk) { try { Add-Type -Path $Data.atk; $asusFans = [Clearwise.Atk]::Get([uint32[]]@(${ASUS_FANS.map((f) => f.id).join(',')})) } catch { } }
`;

/* ------------------------------------------------------------ laptop controls */

/**
 * Firmware settings Clearwise may change, and the only values it may write.
 * Performance modes are the BIOS's own (same as Armoury Crate / G-Helper):
 * fan curves and power limits are built in. Nothing outside this table is
 * ever sent to the firmware.
 */
export const PERF_MODES = { balanced: 0, turbo: 1, silent: 2 } as const;
export type PerfMode = keyof typeof PERF_MODES;
export const CHARGE_LIMITS = [60, 80, 100] as const;
export type ChargeLimit = (typeof CHARGE_LIMITS)[number];
export const KEYBOARD_LEVELS = [0, 1, 2, 3] as const;

const ID = { perf: 0x00120075, charge: 0x00120057, keyboard: 0x00050021 } as const;

export interface LaptopSupport {
  asus: boolean;
  perfMode: boolean;
  chargeLimit: boolean;
  keyboard: boolean;
}

/** Which controls this laptop's firmware offers (0x10000 = "present"). */
export async function laptopSupport(): Promise<LaptopSupport> {
  const dllPath = await atkHelper();
  const none = { asus: false, perfMode: false, chargeLimit: false, keyboard: false };
  if (!dllPath) return none;
  try {
    const out = await runPS(
      `Add-Type -Path $Data.atk; $r = [Clearwise.Atk]::Get([uint32[]]@(${ID.perf}, ${ID.charge}, ${ID.keyboard})); if ($r) { ConvertTo-Json -InputObject @($r) -Compress } else { 'null' }`,
      { atk: dllPath },
      20_000,
    );
    const v = JSON.parse(out.trim()) as number[] | null;
    if (!v) return none;
    const present = (x: number) => x >= 0 && x < 0xfffffffe && (x & 0x10000) !== 0;
    return { asus: true, perfMode: present(v[0]), chargeLimit: present(v[1]), keyboard: present(v[2]) };
  } catch {
    return none;
  }
}

async function devs(id: number, value: number): Promise<boolean> {
  const dllPath = await atkHelper();
  if (!dllPath) throw new Error('This PC has no ASUS firmware controls.');
  const out = await runPS(`Add-Type -Path $Data.atk; [Clearwise.Atk]::Set([uint32]$Data.id, [uint32]$Data.value)`, { atk: dllPath, id, value }, 20_000);
  return Number(out.trim()) >= 0;
}

export async function setPerformanceMode(mode: PerfMode): Promise<boolean> {
  if (!(mode in PERF_MODES)) throw new Error('Unknown performance mode');
  return devs(ID.perf, PERF_MODES[mode]);
}

export async function setChargeLimit(limit: number): Promise<boolean> {
  if (!CHARGE_LIMITS.includes(limit as ChargeLimit)) throw new Error('Unsupported charge limit');
  return devs(ID.charge, limit);
}

/** Keyboard backlight 0 (off) to 3 (bright); 0x80 tells the firmware to apply it. */
export async function setKeyboardLight(level: number): Promise<boolean> {
  if (!KEYBOARD_LEVELS.includes(level as 0 | 1 | 2 | 3)) throw new Error('Unsupported brightness');
  return devs(ID.keyboard, 0x80 | level);
}
