import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { subdirs } from '../lib/fsutil';
import { runPSJson } from '../lib/ps';
import type { BrowserReport } from '../../src/shared/types';

/**
 * Read-only browser check: installed extensions, sites allowed to send
 * notifications (the usual source of fake "virus" pop-ups), and policies
 * that force extensions or a search engine (a common hijack trick).
 * Nothing is edited here; the person is sent to the browser's own pages.
 */

const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const ROAMING = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

const CHROMIUM = [
  { id: 'chrome', name: 'Google Chrome', data: path.join(LOCAL, 'Google', 'Chrome', 'User Data'), exe: 'chrome.exe', page: 'chrome://extensions', notif: 'chrome://settings/content/notifications', policy: 'Google\\Chrome' },
  { id: 'edge', name: 'Microsoft Edge', data: path.join(LOCAL, 'Microsoft', 'Edge', 'User Data'), exe: 'msedge.exe', page: 'edge://extensions', notif: 'edge://settings/content/notifications', policy: 'Microsoft\\Edge' },
  { id: 'brave', name: 'Brave', data: path.join(LOCAL, 'BraveSoftware', 'Brave-Browser', 'User Data'), exe: 'brave.exe', page: 'brave://extensions', notif: 'brave://settings/content/notifications', policy: 'BraveSoftware\\Brave' },
  { id: 'vivaldi', name: 'Vivaldi', data: path.join(LOCAL, 'Vivaldi', 'User Data'), exe: 'vivaldi.exe', page: 'vivaldi://extensions', notif: 'vivaldi://settings/content/notifications', policy: 'Vivaldi' },
];

async function readJson<T>(p: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(p, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Extension display name, resolving "__MSG_name__" from its locale files. */
async function extensionName(dir: string): Promise<string | null> {
  const manifest = await readJson<{ name?: string; default_locale?: string; theme?: unknown }>(path.join(dir, 'manifest.json'));
  if (!manifest?.name || manifest.theme) return null;
  const m = manifest.name.match(/^__MSG_(.+)__$/);
  if (!m) return manifest.name;
  for (const loc of [manifest.default_locale, 'en', 'en_US'].filter(Boolean) as string[]) {
    const msgs = await readJson<Record<string, { message: string }>>(path.join(dir, '_locales', loc, 'messages.json'));
    const hit = msgs && Object.entries(msgs).find(([k]) => k.toLowerCase() === m[1].toLowerCase());
    if (hit) return hit[1].message;
  }
  return null;
}

export async function browserReport(): Promise<BrowserReport[]> {
  const policies = await runPSJson<{ key: string; forced: number; search: boolean }>(String.raw`
    foreach ($b in $Data) {
      foreach ($hive in 'HKLM','HKCU') {
        $k = "$($hive):\SOFTWARE\Policies\$b"
        if (-not (Test-Path $k)) { continue }
        $forced = 0; $f = Join-Path $k 'ExtensionInstallForcelist'
        if (Test-Path $f) { $forced = @((Get-Item $f).GetValueNames() | Where-Object { $_ }).Count }
        $p = Get-ItemProperty $k -ErrorAction SilentlyContinue
        [pscustomobject]@{ key = $b; forced = $forced; search = [bool]($p.DefaultSearchProviderSearchURL -or $p.DefaultSearchProviderEnabled) }
      }
    }`, CHROMIUM.map((b) => b.policy)).catch(() => []);

  const out: BrowserReport[] = [];
  for (const b of CHROMIUM) {
    const profiles = (await subdirs(b.data)).filter((p) => /^(Default|Profile \d+)$/i.test(path.basename(p)));
    if (!profiles.length) continue;
    const ext = new Map<string, string>();
    const notif = new Set<string>();
    for (const prof of profiles) {
      for (const idDir of await subdirs(path.join(prof, 'Extensions'))) {
        const versions = await subdirs(idDir);
        const latest = versions.sort().pop();
        const name = latest ? await extensionName(latest) : null;
        if (name) ext.set(path.basename(idDir), name);
      }
      const prefs = await readJson<{ profile?: { content_settings?: { exceptions?: { notifications?: Record<string, { setting?: number }> } } } }>(path.join(prof, 'Preferences'));
      for (const [site, v] of Object.entries(prefs?.profile?.content_settings?.exceptions?.notifications ?? {})) {
        if (v?.setting === 1) notif.add(site.split(',')[0].replace(/:443$/, ''));
      }
    }
    const pol = policies.filter((p) => p.key === b.policy);
    out.push({
      id: b.id,
      name: b.name,
      extensions: [...ext.values()].filter((n) => !/^(Chrome Web Store Payments|Google Docs Offline|Edge relevant text changes|Microsoft Clipboard Extension)$/i.test(n)).sort(),
      notificationSites: [...notif].sort(),
      forcedExtensions: pol.reduce((a, p) => a + Number(p.forced), 0),
      searchLocked: pol.some((p) => p.search),
      canOpen: true,
    });
  }

  // Firefox: extensions.json in each profile.
  const ffProfiles = await subdirs(path.join(ROAMING, 'Mozilla', 'Firefox', 'Profiles'));
  if (ffProfiles.length) {
    const names = new Set<string>();
    for (const p of ffProfiles) {
      const j = await readJson<{ addons?: { type: string; active: boolean; location: string; defaultLocale?: { name?: string } }[] }>(path.join(p, 'extensions.json'));
      for (const a of j?.addons ?? []) if (a.type === 'extension' && a.location === 'app-profile' && a.defaultLocale?.name) names.add(a.defaultLocale.name);
    }
    out.push({ id: 'firefox', name: 'Firefox', extensions: [...names].sort(), notificationSites: [], forcedExtensions: 0, searchLocked: false, canOpen: false });
  }
  return out;
}

/** Opens a browser on its own extensions or notification settings page. */
export async function openBrowserPage(id: string, page: 'extensions' | 'notifications'): Promise<boolean> {
  const b = CHROMIUM.find((x) => x.id === id);
  if (!b) return false;
  const [row] = await runPSJson<{ path: string | null }>(
    String.raw`[pscustomobject]@{ path = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$($Data.exe)", "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$($Data.exe)" -ErrorAction SilentlyContinue | Select-Object -First 1).'(default)' }`,
    { exe: b.exe },
  );
  if (!row?.path) return false;
  spawn(row.path, [page === 'extensions' ? b.page : b.notif], { detached: true, stdio: 'ignore' }).unref();
  return true;
}
