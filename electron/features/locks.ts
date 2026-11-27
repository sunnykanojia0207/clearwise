import { promises as fs } from 'node:fs';
import path from 'node:path';
import { runPSJson } from '../lib/ps';
import type { LockingProcess } from '../../src/shared/types';

/**
 * "This file is open in another program": asks Windows' Restart Manager
 * which processes hold a file (the same API PowerToys File Locksmith uses).
 * Works without admin for the user's own processes.
 */
const SCRIPT = String.raw`
if (-not ('Clearwise.RM' -as [type])) {
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
namespace Clearwise {
public static class RM {
  [StructLayout(LayoutKind.Sequential)] struct FILETIME { public uint L; public uint H; }
  [StructLayout(LayoutKind.Sequential)] struct RM_UNIQUE_PROCESS { public int dwProcessId; public FILETIME ProcessStartTime; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct RM_PROCESS_INFO {
    public RM_UNIQUE_PROCESS Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string strAppName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string strServiceShortName;
    public int ApplicationType; public uint AppStatus; public uint TSSessionId; [MarshalAs(UnmanagedType.Bool)] public bool bRestartable; }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint h, int f, string key);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint h);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint h, uint nFiles, string[] files, uint nApps, RM_UNIQUE_PROCESS[] apps, uint nSvc, string[] svc);
  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint h, out uint needed, ref uint n, [In, Out] RM_PROCESS_INFO[] info, ref uint reasons);
  public static List<string> Who(string[] files) {
    var result = new List<string>(); uint h; string key = Guid.NewGuid().ToString();
    if (RmStartSession(out h, 0, key) != 0) return result;
    try {
      if (RmRegisterResources(h, (uint)files.Length, files, 0, null, 0, null) != 0) return result;
      uint needed = 0, n = 0, reasons = 0;
      int rc = RmGetList(h, out needed, ref n, null, ref reasons);
      if (rc == 234 && needed > 0) {
        var info = new RM_PROCESS_INFO[needed]; n = needed;
        if (RmGetList(h, out needed, ref n, info, ref reasons) == 0)
          for (int i = 0; i < n; i++) result.Add(info[i].Process.dwProcessId + "|" + info[i].strAppName + "|" + info[i].strServiceShortName);
      }
    } finally { RmEndSession(h); }
    return result;
  }
}}
'@
}
$files = @($Data.files)
$seen = @{}
for ($i = 0; $i -lt $files.Count; $i += 200) {
  $chunk = $files[$i..([math]::Min($i + 199, $files.Count - 1))]
  foreach ($row in [Clearwise.RM]::Who([string[]]$chunk)) {
    $p = $row.Split('|'); $id = [int]$p[0]
    if ($seen.ContainsKey($id)) { continue }; $seen[$id] = 1
    $gp = Get-Process -Id $id -ErrorAction SilentlyContinue
    [pscustomobject]@{ pid = $id; app = $p[1]; service = $p[2]; name = $(if ($gp) { $gp.ProcessName } else { '' }); path = $(try { $gp.Path } catch { $null }) }
  }
}
`;

async function collectFiles(target: string, max = 2000): Promise<string[]> {
  const st = await fs.stat(target);
  if (!st.isDirectory()) return [target];
  const out: string[] = [];
  async function walk(dir: string) {
    if (out.length >= max) return;
    const ents = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of ents) {
      if (out.length >= max) return;
      const p = path.join(dir, e.name);
      if (e.isDirectory() && !e.isSymbolicLink()) await walk(p);
      else if (e.isFile()) out.push(p);
    }
  }
  await walk(target);
  return out;
}

export async function whoIsLocking(target: string): Promise<LockingProcess[]> {
  const files = await collectFiles(target);
  if (!files.length) return [];
  const rows = await runPSJson<{ pid: number; app: string; service: string; name: string; path: string | null }>(SCRIPT, { files }, 120_000);
  return rows
    .filter((r) => r.pid !== process.pid)
    .map((r) => ({ pid: r.pid, name: r.app || r.name, exe: r.name, path: r.path ?? '', service: r.service || null }));
}
