import os from 'node:os';
import path from 'node:path';
import { subdirs } from '../lib/fsutil';
import { runPS } from '../lib/ps';
import { promises as fsp } from 'node:fs';
import type { CategoryInfo } from '../../src/shared/types';

/**
 * Where junk lives. Each category resolves to targets; a target is a folder
 * whose *contents* are removed (the folder itself is kept so apps don't
 * break), optionally filtered by name or age.
 *
 * Only caches, temp files, logs and dumps are listed: data that the owning
 * program rebuilds on its own. Cookies, history, saved passwords and
 * documents are never included.
 */

export interface Target {
  dir: string;
  match?: RegExp;
  olderThanDays?: number;
}

export interface CategoryDef extends Omit<CategoryInfo, 'usedBy' | 'afterClean'> {
  targets: () => Promise<Target[]>;
  /** Windows service to stop while cleaning (admin categories only). */
  stopServices?: string[];
  /** Special handling instead of path deletion. */
  special?: 'recycle-bin' | 'delivery-optimization';
}

const env = (k: string, fallback: string) => process.env[k] || fallback;
const HOME = os.homedir();
const LOCAL = env('LOCALAPPDATA', path.join(HOME, 'AppData', 'Local'));
const ROAMING = env('APPDATA', path.join(HOME, 'AppData', 'Roaming'));
const WIN = env('SystemRoot', 'C:\\Windows');
const PD = env('ProgramData', 'C:\\ProgramData');
const TEMP = os.tmpdir();

const dirs = (...list: string[]): Target[] => list.map((dir) => ({ dir }));
const fixed = (...list: string[]) => async () => dirs(...list);

/** Cache folders inside every Chromium profile (Chrome, Edge, Brave…). */
async function chromium(userData: string): Promise<Target[]> {
  const profiles = (await subdirs(userData)).filter((p) => /^(Default|Profile \d+|Guest Profile|System Profile)$/i.test(path.basename(p)));
  const perProfile = ['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker\\CacheStorage', 'Service Worker\\ScriptCache'];
  const root = ['ShaderCache', 'GrShaderCache', 'GraphiteDawnCache', 'component_crx_cache', 'Crashpad\\reports'];
  return [
    ...profiles.flatMap((p) => perProfile.map((sub) => ({ dir: path.join(p, sub) }))),
    ...root.map((sub) => ({ dir: path.join(userData, sub) })),
  ];
}

/** Cache folders of an Electron app (VS Code, Discord, Slack…). */
const electronApp = (base: string, extra: string[] = []) =>
  fixed(...['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker\\CacheStorage', 'Crashpad\\completed', ...extra].map((s) => path.join(base, s)));

const DAYS = (n: number) => n;

/** Steam install folder from the registry. */
async function steamRoot(): Promise<string | null> {
  try {
    const out = (await runPS(`(Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue).SteamPath`)).trim();
    return out ? path.win32.normalize(out) : null;
  } catch {
    return null;
  }
}

/** Every Steam library folder (games can live on several drives). */
export async function steamLibraries(root: string): Promise<string[]> {
  const libs = new Set([root]);
  try {
    const vdf = await fsp.readFile(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8');
    for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.win32.normalize(m[1].replace(/\\\\/g, '\\')));
  } catch {
    /* no library file */
  }
  return [...libs];
}

export const CATALOG: CategoryDef[] = [
  // ---------------------------------------------------------------- System
  {
    id: 'user-temp',
    group: 'system',
    label: 'Temporary files',
    description: 'Files apps and installers leave in your Temp folder. Files still in use are skipped.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: fixed(TEMP),
  },
  {
    id: 'windows-temp',
    group: 'system',
    label: 'Windows temporary files',
    description: 'Leftovers from Windows itself and from setup programs.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: true,
    targets: fixed(path.join(WIN, 'Temp')),
  },
  {
    id: 'recycle-bin',
    group: 'system',
    label: 'Recycle Bin',
    description: 'Files you already deleted. Once emptied they cannot be restored.',
    risk: 'review',
    defaultSelected: false,
    requiresAdmin: false,
    special: 'recycle-bin',
    targets: async () => [],
  },
  {
    id: 'windows-update',
    group: 'system',
    label: 'Windows Update downloads',
    description: 'Update files that are already installed. Windows downloads again anything it still needs.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: true,
    stopServices: ['wuauserv', 'bits'],
    targets: fixed(path.join(WIN, 'SoftwareDistribution', 'Download')),
  },
  {
    id: 'delivery-optimization',
    group: 'system',
    label: 'Delivery Optimization cache',
    description: 'Update pieces Windows keeps to share with other PCs. Cleared with the official Windows command.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: true,
    special: 'delivery-optimization',
    targets: fixed(path.join(WIN, 'ServiceProfiles', 'NetworkService', 'AppData', 'Local', 'Microsoft', 'Windows', 'DeliveryOptimization', 'Cache')),
  },
  {
    id: 'thumbnails',
    group: 'system',
    label: 'Thumbnail and icon cache',
    description: 'Picture previews File Explorer rebuilds when needed. Files Explorer is using are skipped.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: async () => [{ dir: path.join(LOCAL, 'Microsoft', 'Windows', 'Explorer'), match: /^(thumbcache|iconcache)_.*\.db$/i }],
  },
  {
    id: 'shader-cache',
    group: 'system',
    label: 'Graphics shader cache',
    description: 'DirectX, NVIDIA, AMD and Intel shader caches. Games rebuild them on first launch.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: fixed(
      path.join(LOCAL, 'D3DSCache'),
      path.join(LOCAL, 'NVIDIA', 'DXCache'),
      path.join(LOCAL, 'NVIDIA', 'GLCache'),
      path.join(LOCAL, 'NVIDIA Corporation', 'NV_Cache'),
      path.join(LOCAL, 'AMD', 'DxCache'),
      path.join(LOCAL, 'AMD', 'DxcCache'),
      path.join(LOCAL, 'AMD', 'VkCache'),
      path.join(LOCAL, 'AMD', 'GLCache'),
      path.join(LOCAL, 'Intel', 'ShaderCache'),
    ),
  },
  {
    id: 'crash-dumps',
    group: 'system',
    label: 'Crash dumps and error reports',
    description: 'Memory dumps and reports saved after apps or Windows crashed.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: fixed(
      path.join(LOCAL, 'CrashDumps'),
      path.join(LOCAL, 'Microsoft', 'Windows', 'WER', 'ReportArchive'),
      path.join(LOCAL, 'Microsoft', 'Windows', 'WER', 'ReportQueue'),
    ),
  },
  {
    id: 'system-dumps',
    group: 'system',
    label: 'System crash dumps',
    description: 'Blue-screen dumps and system error reports. Keep them only if you are troubleshooting crashes.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: true,
    targets: async () => [
      { dir: path.join(WIN, 'Minidump') },
      { dir: path.join(WIN, 'LiveKernelReports') },
      { dir: WIN, match: /^MEMORY\.DMP$/i },
      { dir: path.join(PD, 'Microsoft', 'Windows', 'WER', 'ReportArchive') },
      { dir: path.join(PD, 'Microsoft', 'Windows', 'WER', 'ReportQueue') },
    ],
  },
  {
    id: 'windows-logs',
    group: 'system',
    label: 'Old Windows log files',
    description: 'Setup and servicing logs older than 14 days.',
    risk: 'safe',
    defaultSelected: false,
    requiresAdmin: true,
    targets: async () => [
      { dir: path.join(WIN, 'Logs', 'CBS'), olderThanDays: DAYS(14) },
      { dir: path.join(WIN, 'Logs', 'DISM'), olderThanDays: DAYS(14) },
      { dir: path.join(WIN, 'Logs', 'WindowsUpdate'), olderThanDays: DAYS(14) },
      { dir: path.join(WIN, 'Logs', 'MoSetup'), olderThanDays: DAYS(14) },
    ],
  },
  {
    id: 'old-installers',
    group: 'system',
    label: 'Old installers in Downloads',
    description: 'Setup files (.exe, .msi, .msix) in Downloads that are more than 30 days old.',
    risk: 'review',
    defaultSelected: false,
    requiresAdmin: false,
    targets: async () => [{ dir: path.join(HOME, 'Downloads'), match: /\.(exe|msi|msix|msixbundle|appx|appxbundle)$/i, olderThanDays: DAYS(30) }],
  },

  // -------------------------------------------------------------- Browsers
  {
    id: 'chrome',
    group: 'browsers',
    label: 'Google Chrome',
    description: 'Cached web pages, images and scripts. History, passwords and sign-ins are kept.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: () => chromium(path.join(LOCAL, 'Google', 'Chrome', 'User Data')),
  },
  {
    id: 'edge',
    group: 'browsers',
    label: 'Microsoft Edge',
    description: 'Cached web pages, images and scripts. History, passwords and sign-ins are kept.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: () => chromium(path.join(LOCAL, 'Microsoft', 'Edge', 'User Data')),
  },
  {
    id: 'brave',
    group: 'browsers',
    label: 'Brave',
    description: 'Cached web pages, images and scripts. History, passwords and sign-ins are kept.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: () => chromium(path.join(LOCAL, 'BraveSoftware', 'Brave-Browser', 'User Data')),
  },
  {
    id: 'vivaldi',
    group: 'browsers',
    label: 'Vivaldi',
    description: 'Cached web pages, images and scripts. History, passwords and sign-ins are kept.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: () => chromium(path.join(LOCAL, 'Vivaldi', 'User Data')),
  },
  {
    id: 'opera',
    group: 'browsers',
    label: 'Opera',
    description: 'Cached web pages, images and scripts. History, passwords and sign-ins are kept.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: fixed(
      path.join(LOCAL, 'Opera Software', 'Opera Stable', 'Cache'),
      path.join(LOCAL, 'Opera Software', 'Opera GX Stable', 'Cache'),
      path.join(ROAMING, 'Opera Software', 'Opera Stable', 'Code Cache'),
      path.join(ROAMING, 'Opera Software', 'Opera Stable', 'GPUCache'),
      path.join(ROAMING, 'Opera Software', 'Opera GX Stable', 'Code Cache'),
      path.join(ROAMING, 'Opera Software', 'Opera GX Stable', 'GPUCache'),
    ),
  },
  {
    id: 'firefox',
    group: 'browsers',
    label: 'Firefox',
    description: 'Cached web content and startup cache. History, passwords and sign-ins are kept.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: async () => {
      const profiles = await subdirs(path.join(LOCAL, 'Mozilla', 'Firefox', 'Profiles'));
      return profiles.flatMap((p) => dirs(path.join(p, 'cache2'), path.join(p, 'startupCache'), path.join(p, 'thumbnails'), path.join(p, 'jumpListCache')));
    },
  },

  // ------------------------------------------------------------------ Apps
  {
    id: 'vscode',
    group: 'apps',
    label: 'VS Code and Cursor',
    description: 'Editor caches, old extension downloads and logs. Settings and extensions are kept.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: async () => [
      ...(await electronApp(path.join(ROAMING, 'Code'), ['CachedData', 'CachedExtensionVSIXs', 'logs'])()),
      ...(await electronApp(path.join(ROAMING, 'Code - Insiders'), ['CachedData', 'CachedExtensionVSIXs', 'logs'])()),
      ...(await electronApp(path.join(ROAMING, 'Cursor'), ['CachedData', 'CachedExtensionVSIXs', 'logs'])()),
      ...(await electronApp(path.join(ROAMING, 'Windsurf'), ['CachedData', 'CachedExtensionVSIXs', 'logs'])()),
    ],
  },
  {
    id: 'discord',
    group: 'apps',
    label: 'Discord',
    description: 'Cached images, videos and app code. Your account and messages are not affected.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: electronApp(path.join(ROAMING, 'discord')),
  },
  {
    id: 'slack',
    group: 'apps',
    label: 'Slack',
    description: 'Cached files and app code. Workspaces and messages are not affected.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: electronApp(path.join(ROAMING, 'Slack')),
  },
  {
    id: 'teams',
    group: 'apps',
    label: 'Microsoft Teams (classic)',
    description: 'Cached files from classic Teams. Chats and files live in the cloud.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: electronApp(path.join(ROAMING, 'Microsoft', 'Teams'), ['blob_storage', 'tmp']),
  },
  {
    id: 'spotify',
    group: 'apps',
    label: 'Spotify',
    description: 'Streaming cache. Downloaded playlists may need to download again.',
    risk: 'review',
    defaultSelected: false,
    requiresAdmin: false,
    targets: fixed(path.join(LOCAL, 'Spotify', 'Data'), path.join(LOCAL, 'Spotify', 'Browser', 'Cache')),
  },
  {
    id: 'steam',
    group: 'apps',
    label: 'Steam web cache',
    description: 'Store and community page cache. Games are not affected.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: fixed(path.join(LOCAL, 'Steam', 'htmlcache')),
  },
  {
    id: 'game-caches',
    group: 'apps',
    label: 'Game shader caches and logs',
    description: 'Steam shader caches in every game library, Steam crash dumps and logs, Epic Games Launcher web cache and logs. Games rebuild shaders on first launch.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: async () => {
      const steam = await steamRoot();
      const libs = steam ? await steamLibraries(steam) : [];
      return [
        ...libs.map((l) => ({ dir: path.join(l, 'steamapps', 'shadercache') })),
        ...(steam ? dirs(path.join(steam, 'appcache', 'httpcache'), path.join(steam, 'dumps'), path.join(steam, 'logs')) : []),
        { dir: path.join(LOCAL, 'EpicGamesLauncher', 'Saved'), match: /^webcache/i },
        { dir: path.join(LOCAL, 'EpicGamesLauncher', 'Saved', 'Logs') },
      ];
    },
  },
  {
    id: 'telegram',
    group: 'apps',
    label: 'Telegram media cache',
    description: 'Photos and videos Telegram stored while you scrolled. Chats stay; media downloads again when opened.',
    risk: 'review',
    defaultSelected: false,
    requiresAdmin: false,
    targets: fixed(path.join(ROAMING, 'Telegram Desktop', 'tdata', 'user_data'), path.join(ROAMING, 'Telegram Desktop', 'tdata', 'emoji')),
  },
  {
    id: 'whatsapp',
    group: 'apps',
    label: 'WhatsApp received files',
    description: 'Photos, videos and documents WhatsApp saved on this PC. Chats stay, but files only kept here are gone. Check WhatsApp > Settings > Storage first.',
    risk: 'review',
    defaultSelected: false,
    requiresAdmin: false,
    targets: async () => {
      const pkgs = (await subdirs(path.join(LOCAL, 'Packages'))).filter((p) => /WhatsAppDesktop/i.test(p));
      return pkgs.flatMap((p) => dirs(path.join(p, 'LocalState', 'shared', 'transfers'), path.join(p, 'LocalCache')));
    },
  },
  {
    id: 'iphone-backups',
    group: 'apps',
    label: 'iPhone and iPad backups',
    description: 'Full device backups made by iTunes or Apple Devices. Often 10 to 60 GB each. This may be your only copy: delete only if the phone is backed up to iCloud or you no longer need it.',
    risk: 'review',
    defaultSelected: false,
    requiresAdmin: false,
    targets: fixed(path.join(ROAMING, 'Apple Computer', 'MobileSync', 'Backup'), path.join(HOME, 'Apple', 'MobileSync', 'Backup')),
  },
  {
    id: 'store-apps',
    group: 'apps',
    label: 'Microsoft Store app caches',
    description: 'Temporary and cache folders inside installed Store apps. App data is kept.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: async () => {
      const pkgs = await subdirs(path.join(LOCAL, 'Packages'));
      return pkgs.flatMap((p) => dirs(path.join(p, 'AC', 'Temp'), path.join(p, 'AC', 'INetCache'), path.join(p, 'TempState')));
    },
  },
  {
    id: 'inet-cache',
    group: 'apps',
    label: 'Windows web cache',
    description: 'Internet cache used by Windows widgets, Office add-ins and older apps.',
    risk: 'safe',
    defaultSelected: true,
    requiresAdmin: false,
    targets: fixed(path.join(LOCAL, 'Microsoft', 'Windows', 'INetCache'), path.join(LOCAL, 'Microsoft', 'Windows', 'WebCache.old')),
  },

  // ------------------------------------------------------------- Developer
  { id: 'npm', group: 'developer', label: 'npm cache', description: 'Downloaded package tarballs. npm fetches them again when needed.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'npm-cache')) },
  { id: 'yarn', group: 'developer', label: 'Yarn cache', description: 'Yarn classic and Berry global caches.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'Yarn', 'Cache'), path.join(LOCAL, 'Yarn', 'Berry', 'cache')) },
  { id: 'pnpm', group: 'developer', label: 'pnpm store', description: 'Shared package store. Projects keep working; the next install downloads packages again.', risk: 'review', defaultSelected: false, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'pnpm', 'store'), path.join(LOCAL, 'pnpm-cache')) },
  { id: 'bun', group: 'developer', label: 'Bun cache', description: 'Bun install cache.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(HOME, '.bun', 'install', 'cache')) },
  { id: 'pip', group: 'developer', label: 'Python caches', description: 'pip, uv and Poetry download caches.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'pip', 'Cache'), path.join(LOCAL, 'uv', 'cache'), path.join(LOCAL, 'pypoetry', 'Cache')) },
  { id: 'nuget', group: 'developer', label: 'NuGet caches', description: 'HTTP and plugin caches. Global packages are kept.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'NuGet', 'v3-cache'), path.join(LOCAL, 'NuGet', 'plugins-cache'), path.join(TEMP, 'NuGetScratch')) },
  { id: 'nuget-packages', group: 'developer', label: 'NuGet global packages', description: 'Every package version ever restored. The next restore downloads what is needed.', risk: 'review', defaultSelected: false, requiresAdmin: false, targets: fixed(path.join(HOME, '.nuget', 'packages')) },
  { id: 'go', group: 'developer', label: 'Go build cache', description: 'Compiled build outputs from go build.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'go-build')) },
  { id: 'cargo', group: 'developer', label: 'Cargo download cache', description: 'Downloaded crate archives. Sources are re-extracted when needed.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(HOME, '.cargo', 'registry', 'cache')) },
  { id: 'gradle', group: 'developer', label: 'Gradle and Maven caches', description: 'Dependency caches. The next build downloads them again, which can take a while.', risk: 'review', defaultSelected: false, requiresAdmin: false, targets: fixed(path.join(HOME, '.gradle', 'caches'), path.join(HOME, '.m2', 'repository')) },
  { id: 'electron-caches', group: 'developer', label: 'Electron download cache', description: 'Electron and electron-builder binaries downloaded during installs.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'electron', 'Cache'), path.join(LOCAL, 'electron-builder', 'Cache')) },
  { id: 'browsers-testing', group: 'developer', label: 'Playwright and Puppeteer browsers', description: 'Test browsers. Run the install command again before your next test run.', risk: 'review', defaultSelected: false, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'ms-playwright'), path.join(HOME, '.cache', 'puppeteer')) },
  { id: 'typescript', group: 'developer', label: 'TypeScript type cache', description: 'Type definitions editors download automatically.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'Microsoft', 'TypeScript')) },
  {
    id: 'jetbrains',
    group: 'developer',
    label: 'JetBrains IDE caches',
    description: 'Index caches and logs. The IDE re-indexes your projects on next open.',
    risk: 'review',
    defaultSelected: false,
    requiresAdmin: false,
    targets: async () => {
      const products = [...(await subdirs(path.join(LOCAL, 'JetBrains'))), ...(await subdirs(path.join(LOCAL, 'Google')))].filter((p) => /JetBrains|AndroidStudio/i.test(p));
      return products.flatMap((p) => dirs(path.join(p, 'caches'), path.join(p, 'log')));
    },
  },
  { id: 'android', group: 'developer', label: 'Android SDK cache', description: 'Android tooling download cache.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(HOME, '.android', 'cache')) },
  { id: 'dart', group: 'developer', label: 'Dart and Flutter pub cache', description: 'Downloaded packages. The next pub get downloads them again.', risk: 'review', defaultSelected: false, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'Pub', 'Cache')) },
  { id: 'huggingface', group: 'developer', label: 'Hugging Face model cache', description: 'Downloaded AI models and datasets. Often very large; they download again when used.', risk: 'review', defaultSelected: false, requiresAdmin: false, targets: fixed(path.join(HOME, '.cache', 'huggingface')) },
  { id: 'composer', group: 'developer', label: 'Composer cache', description: 'PHP package download cache.', risk: 'safe', defaultSelected: true, requiresAdmin: false, targets: fixed(path.join(LOCAL, 'Composer')) },
];

export const toInfo = ({ targets: _t, stopServices: _s, special: _p, ...info }: CategoryDef): Omit<CategoryInfo, 'usedBy' | 'afterClean'> => info;

/** Builds the filter for a target's children. */
export function targetFilter(t: Target, now = Date.now()): ((name: string, mtimeMs: number) => boolean) | undefined {
  if (!t.match && !t.olderThanDays) return undefined;
  const cutoff = t.olderThanDays ? now - t.olderThanDays * 86_400_000 : Infinity;
  return (name, mtime) => (!t.match || t.match.test(name)) && (!t.olderThanDays || mtime < cutoff);
}
