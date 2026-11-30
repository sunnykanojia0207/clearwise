import { runPS } from '../lib/ps';

/**
 * Refresh rate of the main display (e.g. 144 Hz <-> 60 Hz). A lower rate
 * saves noticeable battery on laptops. Uses EnumDisplaySettings /
 * ChangeDisplaySettingsEx at the current resolution, and only ever sets a
 * rate the display itself lists, so it cannot pick an unsupported mode.
 */
const TYPE = String.raw`
if (-not ('Clearwise.Display' -as [type])) {
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
namespace Clearwise {
public static class Display {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra; public int dmFields;
    public int dmPositionX, dmPositionY; public int dmDisplayOrientation, dmDisplayFixedOutput;
    public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels; public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency;
    public int dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string dev, int mode, ref DEVMODE dm);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string dev, ref DEVMODE dm, IntPtr hwnd, uint flags, IntPtr param);
  static DEVMODE New() { var d = new DEVMODE(); d.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE)); return d; }
  public static int Current() { var d = New(); return EnumDisplaySettings(null, -1, ref d) ? d.dmDisplayFrequency : 0; }
  // Rates offered at the current resolution and colour depth.
  public static int[] Rates() {
    var cur = New(); if (!EnumDisplaySettings(null, -1, ref cur)) return new int[0];
    var set = new SortedSet<int>(); var d = New();
    for (int i = 0; EnumDisplaySettings(null, i, ref d); i++)
      if (d.dmPelsWidth == cur.dmPelsWidth && d.dmPelsHeight == cur.dmPelsHeight && d.dmBitsPerPel == cur.dmBitsPerPel && d.dmDisplayFrequency > 1) set.Add(d.dmDisplayFrequency);
    return new List<int>(set).ToArray();
  }
  // 0 = changed. Only rates from Rates() are accepted.
  public static int SetRate(int hz) {
    if (Array.IndexOf(Rates(), hz) < 0) return -100;
    var d = New(); if (!EnumDisplaySettings(null, -1, ref d)) return -101;
    d.dmDisplayFrequency = hz; d.dmFields = 0x400000; // DM_DISPLAYFREQUENCY
    return ChangeDisplaySettingsEx(null, ref d, IntPtr.Zero, 0x01, IntPtr.Zero); // CDS_UPDATEREGISTRY
  }
}}
'@
}
`;

export async function displayRates(): Promise<{ current: number; rates: number[] }> {
  try {
    const out = await runPS(`${TYPE}\n[pscustomobject]@{ current = [Clearwise.Display]::Current(); rates = @([Clearwise.Display]::Rates()) } | ConvertTo-Json -Compress`, undefined, 30_000);
    const r = JSON.parse(out.trim()) as { current: number; rates: number[] | number };
    return { current: Number(r.current) || 0, rates: (Array.isArray(r.rates) ? r.rates : [r.rates]).map(Number).filter((n) => n > 1) };
  } catch {
    return { current: 0, rates: [] };
  }
}

export async function setRefreshRate(hz: number): Promise<boolean> {
  if (!Number.isInteger(hz) || hz < 24 || hz > 600) throw new Error('Unsupported refresh rate');
  const out = await runPS(`${TYPE}\n[Clearwise.Display]::SetRate([int]$Data.hz)`, { hz }, 30_000);
  return Number(out.trim()) === 0;
}
