import { runElevated, runPS } from '../lib/ps';
import type { ActionResult, UpdateHistoryItem, WindowsUpdateItem } from '../../src/shared/types';

/**
 * Windows Update through Windows' own update service (Microsoft.Update.Session).
 * Searching works without admin; installing asks for permission once.
 */

const SEARCH = String.raw`
$s = New-Object -ComObject Microsoft.Update.Session
$r = $s.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0")
$out = foreach ($u in $r.Updates) {
  [pscustomobject]@{
    id = $u.Identity.UpdateID; title = $u.Title; kind = $(if ($u.Type -eq 2) { 'driver' } else { 'software' })
    size = [int64]$u.MaxDownloadSize; downloaded = [bool]$u.IsDownloaded; mandatory = [bool]$u.IsMandatory
    reboot = [int]$u.InstallationBehavior.RebootBehavior -ne 0
    kb = (@($u.KBArticleIDs) -join ',')
    categories = (@($u.Categories | ForEach-Object { $_.Name }) -join ', ')
    description = [string]$u.Description
  }
}
ConvertTo-Json -InputObject @($out) -Depth 3 -Compress
`;

const HISTORY = String.raw`
$h = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
$n = $h.GetTotalHistoryCount()
$items = if ($n -gt 0) { $h.QueryHistory(0, [Math]::Min(40, $n)) } else { @() }
$out = foreach ($e in $items) {
  if (-not $e.Title) { continue }
  [pscustomobject]@{ title = $e.Title; at = ([DateTimeOffset]$e.Date).ToUnixTimeMilliseconds(); result = [int]$e.ResultCode; code = ('0x{0:X8}' -f $e.HResult) }
}
ConvertTo-Json -InputObject @($out) -Compress
`;

const INSTALL = String.raw`
$s = New-Object -ComObject Microsoft.Update.Session
$all = $s.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0").Updates
$sel = New-Object -ComObject Microsoft.Update.UpdateColl
foreach ($u in $all) { if (@($Data.ids) -contains $u.Identity.UpdateID) { if (-not $u.EulaAccepted) { $u.AcceptEula() }; [void]$sel.Add($u) } }
if ($sel.Count -eq 0) { @{ installed = 0; failed = 0; reboot = $false; note = 'none' } | ConvertTo-Json | Set-Content -LiteralPath $OutFile; return }
$d = $s.CreateUpdateDownloader(); $d.Updates = $sel; [void]$d.Download()
$i = $s.CreateUpdateInstaller(); $i.Updates = $sel; $res = $i.Install()
$ok = 0; $bad = 0
for ($k = 0; $k -lt $sel.Count; $k++) { $rc = $res.GetUpdateResult($k).ResultCode; if ($rc -eq 2 -or $rc -eq 3) { $ok++ } else { $bad++ } }
@{ installed = $ok; failed = $bad; reboot = [bool]$res.RebootRequired } | ConvertTo-Json | Set-Content -LiteralPath $OutFile
`;

const arr = <T>(v: T[] | T | null | undefined): T[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
const known = new Set<string>();

export async function pendingUpdates(): Promise<WindowsUpdateItem[]> {
  const out = (await runPS(SEARCH, undefined, 6 * 60_000)).trim();
  const rows = arr(out ? (JSON.parse(out) as WindowsUpdateItem[]) : []);
  known.clear();
  for (const r of rows) known.add(r.id);
  return rows.map((r) => ({ ...r, size: Number(r.size) }));
}

/** Store app updates also appear in the history; keep only Windows, Defender and driver entries. */
export function isWindowsHistoryEntry(title: string): boolean {
  return !/^[0-9A-Z]{12}-/.test(title);
}

export async function updateHistory(): Promise<UpdateHistoryItem[]> {
  const out = (await runPS(HISTORY, undefined, 2 * 60_000)).trim();
  return arr(out ? (JSON.parse(out) as UpdateHistoryItem[]) : []).filter((h) => isWindowsHistoryEntry(h.title)).slice(0, 15);
}

export async function installUpdates(ids: string[]): Promise<ActionResult & { reboot?: boolean }> {
  const wanted = ids.filter((id) => known.has(id));
  if (!wanted.length) return { ok: false, message: 'Those updates are no longer listed. Check again.' };
  const res = await runElevated<{ installed: number; failed: number; reboot: boolean }>(INSTALL, { ids: wanted }, 2 * 60 * 60_000);
  if (res.cancelled) return { ok: false, cancelled: true, message: 'Administrator permission was declined.' };
  if (!res.ok || !res.result) return { ok: false, message: res.error ?? 'Windows Update did not finish.' };
  const { installed, failed, reboot } = res.result;
  const msg = `${installed} update${installed === 1 ? '' : 's'} installed${failed ? `, ${failed} failed` : ''}${reboot ? '. Restart your PC to finish.' : ''}`;
  return { ok: installed > 0, message: msg, reboot };
}
