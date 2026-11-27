import { runElevated, runPS, runPSJson } from '../lib/ps';
import type { ActionResult, PrivacySetting, TraceKind } from '../../src/shared/types';

/**
 * Privacy switches. Each one writes documented Windows registry values; "on"
 * means the protection is on (tracking or ads turned off). Turning it off
 * writes Windows' default back, or removes the policy value we added.
 */

interface RegValue {
  path: string; // PowerShell registry path, e.g. HKCU:\Software\...
  name: string;
  on: number;
  /** Value for "off"; null removes the value (policies). */
  off: number | null;
}

interface Def extends Omit<PrivacySetting, 'on'> {
  values: RegValue[];
}

const CDM = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager';

export const DEFS: Def[] = [
  {
    id: 'ads',
    label: 'Advertising ID',
    description: 'Stops apps from using a personal ID to show you targeted ads.',
    group: 'Ads and suggestions',
    requiresAdmin: false,
    values: [{ path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo', name: 'Enabled', on: 0, off: 1 }],
  },
  {
    id: 'tailored',
    label: 'Tailored experiences',
    description: 'Stops Microsoft from using your diagnostic data for personalised tips and offers.',
    group: 'Ads and suggestions',
    requiresAdmin: false,
    values: [{ path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy', name: 'TailoredExperiencesWithDiagnosticDataEnabled', on: 0, off: 1 }],
  },
  {
    id: 'start-suggestions',
    label: 'Start menu suggestions and promoted apps',
    description: 'Removes app suggestions in Start and stops Windows silently installing promoted apps.',
    group: 'Ads and suggestions',
    requiresAdmin: false,
    values: [
      { path: CDM, name: 'SystemPaneSuggestionsEnabled', on: 0, off: 1 },
      { path: CDM, name: 'SubscribedContent-338388Enabled', on: 0, off: 1 },
      { path: CDM, name: 'SilentInstalledAppsEnabled', on: 0, off: 1 },
    ],
  },
  {
    id: 'tips',
    label: 'Tips and “get even more out of Windows”',
    description: 'Stops tip notifications and the setup reminders after updates.',
    group: 'Ads and suggestions',
    requiresAdmin: false,
    values: [
      { path: CDM, name: 'SoftLandingEnabled', on: 0, off: 1 },
      { path: CDM, name: 'SubscribedContent-338389Enabled', on: 0, off: 1 },
      { path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\UserProfileEngagement', name: 'ScoobeSystemSettingEnabled', on: 0, off: 1 },
    ],
  },
  {
    id: 'lockscreen',
    label: 'Lock screen fun facts and ads',
    description: 'Removes the tips and promotions shown on the lock screen.',
    group: 'Ads and suggestions',
    requiresAdmin: false,
    values: [
      { path: CDM, name: 'RotatingLockScreenOverlayEnabled', on: 0, off: 1 },
      { path: CDM, name: 'SubscribedContent-338387Enabled', on: 0, off: 1 },
    ],
  },
  {
    id: 'settings-suggestions',
    label: 'Suggested content in Settings',
    description: 'Removes suggestions and offers inside the Settings app.',
    group: 'Ads and suggestions',
    requiresAdmin: false,
    values: [
      { path: CDM, name: 'SubscribedContent-338393Enabled', on: 0, off: 1 },
      { path: CDM, name: 'SubscribedContent-353694Enabled', on: 0, off: 1 },
      { path: CDM, name: 'SubscribedContent-353696Enabled', on: 0, off: 1 },
    ],
  },
  {
    id: 'web-search',
    label: 'Bing results in Start search',
    description: 'Keeps Start search on your PC instead of sending what you type to Bing. Takes effect after you sign out.',
    group: 'Search and activity',
    requiresAdmin: false,
    values: [{ path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search', name: 'BingSearchEnabled', on: 0, off: 1 }],
  },
  {
    id: 'track-launches',
    label: 'App launch tracking',
    description: 'Stops Windows recording which apps you open to personalise Start and search.',
    group: 'Search and activity',
    requiresAdmin: false,
    values: [{ path: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'Start_TrackProgs', on: 0, off: 1 }],
  },
  {
    id: 'activity-history',
    label: 'Activity history',
    description: 'Stops Windows keeping and uploading a timeline of the files, sites and apps you used.',
    group: 'Search and activity',
    requiresAdmin: true,
    values: [
      { path: 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System', name: 'PublishUserActivities', on: 0, off: null },
      { path: 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System', name: 'UploadUserActivities', on: 0, off: null },
      { path: 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System', name: 'EnableActivityFeed', on: 0, off: null },
    ],
  },
  {
    id: 'recall',
    label: 'Recall snapshots',
    description: 'Stops Recall saving snapshots of your screen. Only applies to Copilot+ PCs.',
    group: 'Search and activity',
    requiresAdmin: true,
    values: [{ path: 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsAI', name: 'DisableAIDataAnalysis', on: 1, off: null }],
  },
  {
    id: 'diagnostics',
    label: 'Send only required diagnostic data',
    description: 'Limits the data Windows sends to Microsoft to the required minimum.',
    group: 'Diagnostics',
    requiresAdmin: true,
    values: [{ path: 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection', name: 'AllowTelemetry', on: 1, off: null }],
  },
  {
    id: 'feedback',
    label: 'Feedback requests',
    description: 'Stops Windows asking you to rate it or give feedback.',
    group: 'Diagnostics',
    requiresAdmin: false,
    values: [{ path: 'HKCU:\\Software\\Microsoft\\Siuf\\Rules', name: 'NumberOfSIUFInPeriod', on: 0, off: null }],
  },
  {
    id: 'p2p-updates',
    label: 'Don’t share updates with other PCs',
    description: 'Stops Windows uploading update files to other computers, which uses your upload bandwidth.',
    group: 'Diagnostics',
    requiresAdmin: true,
    values: [{ path: 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization', name: 'DODownloadMode', on: 0, off: null }],
  },
];

const READ = String.raw`
foreach ($d in $Data) {
  $on = $true
  foreach ($v in $d.values) {
    $cur = (Get-ItemProperty -LiteralPath $v.path -Name $v.name -ErrorAction SilentlyContinue).($v.name)
    if ($null -eq $cur -or [int]$cur -ne [int]$v.on) { $on = $false }
  }
  [pscustomobject]@{ id = $d.id; on = $on }
}
`;

const WRITE = String.raw`
foreach ($v in $Data.values) {
  if ($Data.turnOn -or $null -ne $v.off) {
    if (-not (Test-Path -LiteralPath $v.path)) { New-Item -Path $v.path -Force | Out-Null }
    $val = if ($Data.turnOn) { [int]$v.on } else { [int]$v.off }
    New-ItemProperty -LiteralPath $v.path -Name $v.name -PropertyType DWord -Value $val -Force | Out-Null
  } else {
    Remove-ItemProperty -LiteralPath $v.path -Name $v.name -ErrorAction SilentlyContinue
  }
}
if ($OutFile) { @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile }
`;

export async function listPrivacy(): Promise<PrivacySetting[]> {
  const state = await runPSJson<{ id: string; on: boolean }>(READ, DEFS.map((d) => ({ id: d.id, values: d.values })));
  const on = new Map(state.map((s) => [s.id, !!s.on]));
  return DEFS.map(({ values: _v, ...d }) => ({ ...d, on: on.get(d.id) ?? false }));
}

export async function setPrivacy(id: string, turnOn: boolean): Promise<ActionResult> {
  const def = DEFS.find((d) => d.id === id);
  if (!def) return { ok: false, message: 'Unknown setting.' };
  const data = { values: def.values, turnOn };
  if (def.requiresAdmin) {
    const res = await runElevated(WRITE, data, 60_000);
    if (res.cancelled) return { ok: false, cancelled: true, message: 'Administrator permission was declined.' };
    if (!res.ok) return { ok: false, message: res.error ?? 'Could not change the setting.' };
  } else {
    await runPS(`$OutFile = $null; ${WRITE}`, data);
  }
  return { ok: true, message: `${def.label}: ${turnOn ? 'protection on' : 'back to Windows default'}` };
}

const TRACES: Record<TraceKind, { script: string; ok: string }> = {
  recent: {
    script: String.raw`Get-ChildItem -LiteralPath (Join-Path $env:APPDATA 'Microsoft\Windows\Recent') -Filter *.lnk -File -Force -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue`,
    ok: 'Recent files list cleared',
  },
  run: {
    script: String.raw`
      foreach ($k in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\RunMRU','HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\TypedPaths','HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\WordWheelQuery') {
        if (Test-Path -LiteralPath $k) { $i = Get-Item -LiteralPath $k; foreach ($n in $i.GetValueNames()) { if ($n) { Remove-ItemProperty -LiteralPath $k -Name $n -ErrorAction SilentlyContinue } } }
      }`,
    ok: 'Run box, address bar and File Explorer search history cleared',
  },
  clipboard: {
    script: String.raw`
      $null = [Windows.ApplicationModel.DataTransfer.Clipboard, Windows.ApplicationModel.DataTransfer, ContentType = WindowsRuntime]
      $null = [Windows.ApplicationModel.DataTransfer.Clipboard]::ClearHistory()`,
    ok: 'Clipboard history cleared',
  },
};

export async function clearTraces(kind: TraceKind): Promise<ActionResult> {
  const t = TRACES[kind];
  if (!t) return { ok: false, message: 'Unknown item.' };
  try {
    await runPS(t.script);
    return { ok: true, message: t.ok };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
