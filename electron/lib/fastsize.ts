import { runPS } from './ps';

/**
 * Fast folder sizes for very large trees (hundreds of thousands of files).
 * Uses FindFirstFileEx with large fetch: sizes and attributes come straight
 * from the directory listing, with no per-file stat call. Junctions and
 * symbolic links are not followed; cloud placeholders are counted, with
 * `local` excluding files that are not stored on this PC.
 */
const TYPE = String.raw`
if (-not ('Clearwise.FastSize' -as [type])) {
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
namespace Clearwise {
public class SizeResult { public long Bytes; public long Local; public long Files; public bool Denied; }
public static class FastSize {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct FIND { public uint Attr; public uint C1, C2, A1, A2, W1, W2; public uint SizeHigh; public uint SizeLow; public uint Tag; public uint R1;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string Alt; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindFirstFileExW(string name, int level, out FIND data, int op, IntPtr filter, int flags);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool FindNextFileW(IntPtr h, out FIND data);
  [DllImport("kernel32.dll")] static extern bool FindClose(IntPtr h);
  public static SizeResult Measure(string root) {
    var r = new SizeResult(); var stack = new Stack<string>(); stack.Push(root.TrimEnd('\\'));
    while (stack.Count > 0) {
      string dir = stack.Pop(); FIND d;
      IntPtr h = FindFirstFileExW(@"\\?\" + dir + @"\*", 1, out d, 0, IntPtr.Zero, 2);
      if (h == new IntPtr(-1)) { r.Denied = true; continue; }
      try {
        do {
          if (d.Name == "." || d.Name == "..") continue;
          bool reparse = (d.Attr & 0x400) != 0;
          // Skip junctions (0xA0000003) and symbolic links (0xA000000C); follow cloud placeholders.
          bool link = reparse && (d.Tag == 0xA0000003 || d.Tag == 0xA000000C);
          if ((d.Attr & 0x10) != 0) { if (!link) stack.Push(dir + "\\" + d.Name); }
          else if (!link) {
            long s = ((long)d.SizeHigh << 32) | d.SizeLow;
            r.Bytes += s; r.Files++;
            if ((d.Attr & 0x401000) == 0) r.Local += s;
          }
        } while (FindNextFileW(h, out d));
      } finally { FindClose(h); }
    }
    return r;
  }
}}
'@
}
`;

export interface FastSize {
  bytes: number;
  local: number;
  files: number;
  denied: boolean;
}

export async function fastMeasure(paths: string[], timeoutMs = 10 * 60_000): Promise<FastSize[]> {
  if (!paths.length) return [];
  const out = await runPS(
    `${TYPE}
$res = foreach ($p in @($Data)) { $r = [Clearwise.FastSize]::Measure([string]$p); [pscustomobject]@{ bytes = $r.Bytes; local = $r.Local; files = $r.Files; denied = $r.Denied } }
@($res) | ConvertTo-Json -Compress`,
    paths,
    timeoutMs,
  );
  const parsed = JSON.parse(out.trim());
  const rows = (Array.isArray(parsed) ? parsed : [parsed]) as FastSize[];
  return rows.map((r) => ({ bytes: Number(r.bytes), local: Number(r.local), files: Number(r.files), denied: !!r.denied }));
}
