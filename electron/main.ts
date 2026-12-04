import { app, BrowserWindow, dialog, ipcMain, nativeTheme, powerMonitor, screen, shell, type IpcMainInvokeEvent } from 'electron';
import { CHARGE_LIMITS, KEYBOARD_LEVELS, PERF_MODES, laptopSupport, setChargeLimit, setKeyboardLight, setPerformanceMode, type PerfMode } from './features/asus';
import { displayRates, setRefreshRate } from './features/display';
import { fullScan, listRecycleBin, liveResults, recoverDeleted, restoreFromRecycleBin, stopScan } from './features/recovery';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { cleanCategories, emptyRecycleBin, fixedDrives, listCategories, recycleBinBytes, scanCategories } from './features/junk';
import { findProjectJunk } from './features/projects';
import { findLargeFiles } from './features/large';
import { listStartup, setStartupEnabled } from './features/startup';
import * as net from './features/network';
import * as sys from './features/system';
import { activitySnapshot, endProcesses } from './features/processes';
import { listApps, listUpdates, uninstallApp, updateApp } from './features/apps';
import { findBrokenShortcuts, findDuplicates, findEmptyFolders, removeEmptyTree } from './features/tidy';
import { clearTraces, listPrivacy, setPrivacy } from './features/privacy';
import { gentleScans, health } from './features/health';
import { appDataSize, automaticPagefile, folderSizes, freeUpOneDrive, limitRestorePoints, oneDriveFolders, storageOverview, systemStorage } from './features/storage';
import { whoIsLocking } from './features/locks';
import { browserReport, openBrowserPage } from './features/browsers';
import { diskSensors, hardwareInventory, hardwareSensors } from './features/hardware';
import { DRIVER_PAGES, gpuSnapshot, setGpuPreference, setHardwareScheduling } from './features/gpu';
import { autoCleanEnabled, safetyCheck, setAutoClean, setVisualEffectsReduced, turnOffProxy, visualEffectsReduced } from './features/extras';
import { CATALOG } from './features/junkCatalog';
import { Notification } from 'electron';
import { addHistory, clearHistory, getSettings, readBoundsSync, readHistory, saveBounds, saveSettings } from './lib/store';
import { setStartWithWindows, setTray, startedHidden, startMonitor, startsWithWindows, trayActive } from './features/tray';
import { installUpdates, pendingUpdates, updateHistory } from './features/winupdate';
import { assertDeletable } from './lib/safety';
import { deleteTree, createLimiter } from './lib/fsutil';
import { isAdmin, warmPowerShell } from './lib/ps';
import type { CleanSummary, DnsPresetId, MaintenanceTask, ProgressEvent } from '../src/shared/types';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
let win: BrowserWindow | null = null;
let quitting = false;

/** Shows the window (creating it if needed) and optionally opens a page. */
function showWindow(page?: string, action?: string) {
  if (!win || win.isDestroyed()) createWindow();
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (page) {
    const send = () => win?.webContents.send('navigate', { page, action });
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
    else send();
  }
}

/** Safe, non-admin junk cleanup used by the weekly task and the tray. */
async function quickClean(kind: 'auto' | 'quick', label?: string): Promise<{ freed: number; message: string }> {
  const ids = CATALOG.filter((c) => c.defaultSelected && c.risk === 'safe' && !c.requiresAdmin).map((c) => c.id);
  const s = await cleanCategories(ids, () => undefined).catch(() => null);
  const freed = s?.freedBytes ?? 0;
  await addHistory({ kind, label: label ?? (kind === 'auto' ? 'Weekly automatic clean' : 'Quick clean from the tray'), freedBytes: freed, items: s?.deletedFiles ?? 0 }).catch(() => undefined);
  return { freed, message: freed > 0 ? `Freed ${(freed / 1024 ** 3).toFixed(2)} GB of junk files.` : 'Nothing needed cleaning.' };
}

// Test tours run beside a normal copy, so they skip the one-copy rule.
if (!process.env.CLEARWISE_TOUR && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => showWindow());

const overlay = () => ({
  color: '#00000000',
  symbolColor: nativeTheme.shouldUseDarkColors ? '#f5f5f7' : '#1d1d1f',
  height: 52,
});

/** Last window size and place, if it still fits on a connected screen. */
function savedBounds() {
  const b = readBoundsSync();
  if (!b) return null;
  const area = screen.getDisplayMatching(b).workArea;
  const visible = b.x < area.x + area.width - 80 && b.x + b.width > area.x + 80 && b.y >= area.y - 8 && b.y < area.y + area.height - 80;
  return visible ? b : null;
}

function createWindow() {
  const saved = savedBounds();
  win = new BrowserWindow({
    width: Math.max(960, saved?.width ?? 1200),
    height: Math.max(640, saved?.height ?? 800),
    ...(saved ? { x: saved.x, y: saved.y } : {}),
    minWidth: 960,
    minHeight: 640,
    title: 'Clearwise',
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(),
    backgroundMaterial: 'mica',
    backgroundColor: '#00000000',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  // 'ready-to-show' sometimes never fires for a hidden, transparent (Mica)
  // window, which left Clearwise running with no window. Show on whichever
  // comes first: ready-to-show, page loaded, or a 4-second fallback.
  let shown = false;
  const firstShow = () => {
    if (shown || !win || win.isDestroyed()) return;
    shown = true;
    // Launched at sign-in with the tray on: stay in the tray until clicked.
    if (!(startedHidden() && trayActive())) {
      if (saved?.maximized) win.maximize();
      win.show();
    }
  };
  // Remember size and place for next time.
  let boundsTimer: NodeJS.Timeout | undefined;
  const rememberBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!win || win.isDestroyed() || win.isMinimized()) return;
      saveBounds({ ...win.getNormalBounds(), maximized: win.isMaximized() });
    }, 600);
  };
  win.on('resize', rememberBounds);
  win.on('move', rememberBounds);
  win.on('maximize', rememberBounds);
  win.on('unmaximize', rememberBounds);
  win.once('ready-to-show', firstShow);
  win.webContents.once('did-finish-load', firstShow);
  setTimeout(firstShow, 4000);
  win.on('close', (e) => {
    if (!quitting && trayActive()) {
      e.preventDefault();
      win?.hide();
    }
  });
  const tourDir = process.env.CLEARWISE_TOUR;
  if (tourDir && !app.isPackaged) {
    win.webContents.once('did-finish-load', () => {
      void import('./devtour').then(({ runTour }) => runTour(win!, tourDir)).then(() => app.quit());
    });
  }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (!DEV_URL || !url.startsWith(DEV_URL)) e.preventDefault();
  });
  nativeTheme.on('updated', () => win?.setTitleBarOverlay(overlay()));
  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

// ------------------------------------------------------------ Validation
const ids = (v: unknown): string[] => {
  if (!Array.isArray(v) || v.length > 5000 || !v.every((x) => typeof x === 'string' && x.length < 200)) throw new Error('Invalid ids');
  return v as string[];
};
const str = (v: unknown, max = 1000): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error('Invalid argument');
  return v;
};
const absPaths = (v: unknown): string[] => {
  if (!Array.isArray(v) || v.length > 50) throw new Error('Invalid folders');
  return v.map((p) => {
    const s = str(p, 1024);
    if (!path.win32.isAbsolute(s)) throw new Error('Folder must be an absolute path');
    return path.win32.resolve(s);
  });
};

const emit = (e: ProgressEvent) => {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('progress', e);
};
const handle = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => ipcMain.handle(channel, fn);

// Items found by the last scans. Deletes are by ID only, so the renderer can
// never ask for an arbitrary path to be deleted.
const projectPaths = new Map<string, string[]>();
const largePaths = new Map<string, string>();
let projectScan: AbortController | null = null;
let largeScan: AbortController | null = null;
let tidyScan: AbortController | null = null;
// Files / shortcuts / folders found by the last tidy scans, by ID.
const tidyPaths = new Map<string, string>();
const emptyPaths = new Map<string, string>();

async function deletePaths(groups: Map<string, string[]>, wanted: string[], task: ProgressEvent['task']): Promise<CleanSummary> {
  const summary: CleanSummary = { freedBytes: 0, deletedFiles: 0, skippedFiles: 0, adminDeclined: false, perItem: {} };
  let i = 0;
  for (const id of wanted) {
    const paths = groups.get(id);
    if (!paths) continue;
    emit({ task, message: path.basename(paths[0]), fraction: i++ / wanted.length });
    const item = { freedBytes: 0, skippedFiles: 0 };
    for (const p of paths) {
      try {
        const r = await deleteTree(p);
        item.freedBytes += r.freedBytes;
        item.skippedFiles += r.skippedFiles;
        summary.deletedFiles += r.deletedFiles;
      } catch {
        item.skippedFiles++;
      }
    }
    summary.perItem[id] = item;
    summary.freedBytes += item.freedBytes;
    summary.skippedFiles += item.skippedFiles;
    groups.delete(id);
  }
  emit({ task, message: 'Done', fraction: 1 });
  return summary;
}

const iconCache = new Map<string, string | null>();
/**
 * Program icons as data URLs. Lookups run 8 at a time, a lookup already in
 * progress is shared, and results are saved to disk so later launches show
 * icons instantly instead of asking Windows for each one again.
 */
const iconLimit = createLimiter(8);
const iconPending = new Map<string, Promise<string | null>>();
let iconsLoaded: Promise<void> | null = null;
let iconSaveTimer: NodeJS.Timeout | undefined;
const iconFile = () => path.join(app.getPath('userData'), 'icon-cache.json');
function loadIcons() {
  iconsLoaded ??= fs
    .readFile(iconFile(), 'utf8')
    .then((t) => {
      for (const [k, v] of Object.entries(JSON.parse(t) as Record<string, string | null>)) if (!iconCache.has(k)) iconCache.set(k, v);
    })
    .catch(() => undefined);
  return iconsLoaded;
}
function saveIconsSoon() {
  clearTimeout(iconSaveTimer);
  iconSaveTimer = setTimeout(() => {
    const obj = Object.fromEntries([...iconCache].slice(-1500));
    void fs.writeFile(iconFile(), JSON.stringify(obj), 'utf8').catch(() => undefined);
  }, 3000);
}
async function fileIcon(exe: string): Promise<string | null> {
  await loadIcons();
  if (iconCache.has(exe)) return iconCache.get(exe)!;
  let p = iconPending.get(exe);
  if (!p) {
    p = iconLimit(async () => {
      const img = await app.getFileIcon(exe, { size: 'normal' }).catch(() => null);
      const url = img && !img.isEmpty() ? img.toDataURL() : null;
      iconCache.set(exe, url);
      iconPending.delete(exe);
      saveIconsSoon();
      return url;
    });
    iconPending.set(exe, p);
  }
  return p;
}

/* ------------------------------------------------------------ data warm-up */

/**
 * Slow page data is fetched quietly in the background after launch, one item
 * at a time, so a page usually opens with its data ready. A warmed result is
 * used once, and only if it is under 3 minutes old: every later refresh asks
 * Windows again, so nothing stale is shown after the user changes something.
 * A request that arrives while warm-up is still fetching shares that fetch.
 */
const WARM_MAX_AGE = 180_000;
const warmed = new Map<string, { at: number; p: Promise<unknown> }>();
const warmers: { key: string; run: () => Promise<unknown> }[] = [];
function warmable<T>(key: string, fn: () => Promise<T>): () => Promise<T> {
  warmers.push({
    key,
    run: () => {
      if (warmed.has(key)) return warmed.get(key)!.p;
      const p = fn();
      warmed.set(key, { at: Date.now(), p });
      p.catch(() => warmed.delete(key));
      return p;
    },
  });
  return () => {
    const w = warmed.get(key);
    if (w) {
      warmed.delete(key);
      if (Date.now() - w.at < WARM_MAX_AGE) return w.p as Promise<T>;
    }
    return fn();
  };
}
/** Order: the pages people open most first; the heavy storage scan last. */
async function warmUp() {
  if (process.env.CLEARWISE_NO_WARM) return;
  const order = [...warmers.filter((w) => w.key !== 'storage'), ...warmers.filter((w) => w.key === 'storage')];
  for (const w of order) await w.run().catch(() => undefined);
}

function registerIpc() {
  handle('app:isAdmin', () => isAdmin());
  handle('app:drives', () => fixedDrives());
  // Safe, no-admin junk categories only (the same set as the tray's quick clean).
  handle('app:quickClean', async () => {
    const r = await quickClean('quick', 'Quick clean from Home');
    return { ok: true, message: r.message, freedBytes: r.freed };
  });
  handle('app:pickFolder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  handle('app:reveal', (_e, p) => {
    const s = str(p, 1024);
    if (path.win32.isAbsolute(s)) shell.showItemInFolder(s);
  });
  handle('app:defaultRoots', async () => {
    // Dev screenshot tour only: scan a small folder so the tour finishes quickly.
    if (process.env.CLEARWISE_TOUR_ROOT && !app.isPackaged) return [process.env.CLEARWISE_TOUR_ROOT];
    const sysDrive = (process.env.SystemDrive || 'C:').toUpperCase();
    const others = (await fixedDrives().catch(() => [])).map((d) => d.letter.toUpperCase()).filter((l) => l !== sysDrive);
    return [os.homedir(), ...others.map((l) => `${l}\\`)];
  });

  handle('junk:list', () => listCategories());
  const scopeOf = (v: unknown) => (v === 'dev' ? 'dev' : 'main');
  handle('junk:scan', (_e, v, scope) => scanCategories(ids(v), emit, scopeOf(scope)));
  handle('junk:clean', async (_e, v, scope) => {
    const sc = scopeOf(scope);
    const s = await cleanCategories(ids(v), emit, sc);
    await addHistory({ kind: sc === 'dev' ? 'dev' : 'junk', label: sc === 'dev' ? 'Developer caches' : 'Junk files', freedBytes: s.freedBytes, items: s.deletedFiles }).catch(() => undefined);
    return s;
  });

  handle('projects:scan', async (_e, v) => {
    projectScan?.abort();
    projectScan = new AbortController();
    const items = await findProjectJunk(absPaths(v), { signal: projectScan.signal, emit });
    projectPaths.clear();
    for (const it of items) projectPaths.set(it.id, it.paths);
    return items;
  });
  handle('projects:clean', async (_e, v) => {
    const s = await deletePaths(projectPaths, ids(v), 'clean');
    await addHistory({ kind: 'projects', label: 'Project build folders', freedBytes: s.freedBytes, items: Object.keys(s.perItem).length }).catch(() => undefined);
    return s;
  });
  handle('projects:cancel', () => projectScan?.abort());

  handle('large:scan', async (_e, roots, min) => {
    const minBytes = typeof min === 'number' && min >= 10 * 1024 * 1024 ? min : 500 * 1024 * 1024;
    largeScan?.abort();
    largeScan = new AbortController();
    const items = await findLargeFiles(absPaths(roots), minBytes, { signal: largeScan.signal, emit });
    largePaths.clear();
    for (const it of items) largePaths.set(it.id, it.path);
    return items;
  });
  handle('large:remove', (_e, v) => deletePaths(new Map([...largePaths].map(([k, p]) => [k, [p]])), ids(v), 'clean').then(async (s) => {
    for (const id of Object.keys(s.perItem)) largePaths.delete(id);
    await addHistory({ kind: 'large', label: 'Big files', freedBytes: s.freedBytes, items: s.deletedFiles }).catch(() => undefined);
    return s;
  }));
  handle('large:cancel', () => largeScan?.abort());

  handle('settings:get', async () => ({ ...(await getSettings()), startWithWindows: startsWithWindows(), canStartWithWindows: app.isPackaged, version: app.getVersion() }));
  handle('settings:set', async (_e, raw) => {
    const p = (raw ?? {}) as Record<string, unknown>;
    const patch: Parameters<typeof saveSettings>[0] = {};
    if (p.theme === 'system' || p.theme === 'light' || p.theme === 'dark') patch.theme = p.theme;
    if (typeof p.tray === 'boolean') patch.tray = p.tray;
    if (p.alerts && typeof p.alerts === 'object') {
      const a = p.alerts as Record<string, unknown>;
      patch.alerts = {} as never;
      for (const k of ['disk', 'heat', 'memory'] as const) if (typeof a[k] === 'boolean') (patch.alerts as Record<string, boolean>)[k] = a[k] as boolean;
    }
    const s = await saveSettings(patch);
    if (patch.theme) nativeTheme.themeSource = s.theme;
    if (patch.tray !== undefined) setTray(s.tray, trayHooks);
    if (typeof p.startWithWindows === 'boolean') setStartWithWindows(p.startWithWindows);
    return s;
  });
  handle('history:list', () => readHistory());
  handle('history:clear', () => clearHistory());
  handle('wu:pending', () => pendingUpdates());
  handle('wu:history', warmable('wu:history', () => updateHistory()));
  handle('wu:install', (_e, v) => installUpdates(ids(v)));
  handle('wu:openSettings', () => shell.openExternal('ms-settings:windowsupdate'));
  handle('app:saveReport', async (_e, html, name) => {
    const body = str(html, 5_000_000);
    const fileName = str(name, 120).replace(/[^\w .-]/g, '') || 'Clearwise report.html';
    const r = await dialog.showSaveDialog(win!, { title: 'Save PC report', defaultPath: path.join(app.getPath('documents'), fileName), filters: [{ name: 'Web page', extensions: ['html'] }] });
    if (r.canceled || !r.filePath) return null;
    await fs.writeFile(r.filePath, body, 'utf8');
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });

  handle('startup:list', warmable('startup', () => listStartup(fileIcon)));
  handle('startup:set', (_e, id, enabled) => setStartupEnabled(str(id, 64), enabled === true));

  let lastStatus: Awaited<ReturnType<typeof net.networkStatus>> | null = null;
  const status = async () => (lastStatus = await net.networkStatus());
  handle('net:status', warmable('net:status', () => status()));
  handle('net:ping', async () => net.pingTests((lastStatus ?? (await status())).gateway));
  handle('net:dns', async () => net.dnsBenchmark((lastStatus ?? (await status())).dnsServers));
  handle('net:setDns', async (_e, preset) => {
    const p = str(preset, 20) as DnsPresetId | 'auto';
    if (p !== 'auto' && !(p in net.DNS_PRESETS)) throw new Error('Unknown DNS provider');
    const s = await status();
    return net.setDns(s.interfaceIndex, p);
  });
  handle('net:flushDns', () => net.flushDns());
  handle('net:repair', () => net.repairConnection());
  handle('net:resetStack', () => net.resetNetworkStack());
  handle('net:fixAutoTuning', () => net.fixAutoTuning());
  handle('net:safety', warmable('net:safety', () => safetyCheck()));
  handle('net:wifiPower', async () => net.stopWifiPowerSaving((lastStatus ?? (await status())).interfaceAlias));
  handle('net:proxyOff', () => turnOffProxy());
  handle('net:speed', () => net.speedTest());

  // Hardware inventory is slow (~15 s of Windows queries) and rarely changes:
  // read it once in the background after launch and reuse it.
  let baseMhz = 0;
  let inventory: ReturnType<typeof hardwareInventory> | null = null;
  const getInventory = () =>
    (inventory ??= hardwareInventory().then(
      (inv) => {
        baseMhz = inv.cpu.baseMhz;
        return inv;
      },
      (e) => {
        inventory = null;
        throw e;
      },
    ));
  setTimeout(() => void getInventory().catch(() => undefined), 8000);
  // File recovery: the renderer sends IDs from the last listing, never paths to read.
  handle('rec:recycle', () => listRecycleBin());
  handle('rec:restore', (_e, v) => restoreFromRecycleBin(ids(v)));
  handle('rec:scan', (_e, drive, mode, opts) => {
    const o = (opts && typeof opts === 'object' ? opts : {}) as Record<string, unknown>;
    const cats = Array.isArray(o.categories) ? o.categories.filter((c): c is 'pictures' | 'videos' | 'documents' | 'music' | 'archives' => ['pictures', 'videos', 'documents', 'music', 'archives'].includes(String(c))) : [];
    const exts = Array.isArray(o.extensions) ? o.extensions.slice(0, 50).map((e) => str(e, 12)) : [];
    const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
    return fullScan(str(drive, 4), mode === 'quick' ? 'quick' : 'full', { categories: cats, extensions: exts, since: time(o.since), until: time(o.until), name: typeof o.name === 'string' ? o.name : '' }, emit);
  });
  handle('rec:live', (_e, have) => liveResults(Math.max(0, Number(have) || 0)));
  handle('rec:stop', () => stopScan());
  handle('rec:recover', async (_e, v, dest) => {
    const folder = str(dest, 1024);
    if (!path.win32.isAbsolute(folder)) throw new Error('Choose a folder to save the recovered files in.');
    await fs.access(folder);
    return recoverDeleted(ids(v), folder);
  });
  handle('hw:inventory', () => getInventory());
  handle('hw:sensors', () => hardwareSensors(baseMhz));
  handle('hw:disks', () => diskSensors());
  handle('hw:laptop', async () => {
    const [support, display, s] = await Promise.all([laptopSupport(), displayRates(), getSettings()]);
    return { support, display, onBattery: powerMonitor.isOnBatteryPower(), saved: s.laptop ?? {} };
  });
  // Laptop controls: the renderer names a choice; only allow-listed values reach the firmware.
  handle('hw:mode', async (_e, v) => {
    const mode = str(v, 12) as PerfMode;
    if (!(mode in PERF_MODES)) throw new Error('Unknown performance mode');
    if (!(await setPerformanceMode(mode))) return { ok: false, message: 'The laptop did not accept the change.' };
    await saveLaptop({ mode });
    return { ok: true, message: `${mode[0].toUpperCase()}${mode.slice(1)} mode is on.` };
  });
  handle('hw:charge', async (_e, v) => {
    const limit = Number(v);
    if (!CHARGE_LIMITS.includes(limit as 60 | 80 | 100)) throw new Error('Unsupported charge limit');
    if (!(await setChargeLimit(limit))) return { ok: false, message: 'The laptop did not accept the change.' };
    await saveLaptop({ chargeLimit: limit as 60 | 80 | 100 });
    return { ok: true, message: limit === 100 ? 'The battery charges fully again.' : `The battery now stops charging at ${limit}%.` };
  });
  handle('hw:keyboard', async (_e, v) => {
    const level = Number(v);
    if (!KEYBOARD_LEVELS.includes(level as 0 | 1 | 2 | 3)) throw new Error('Unsupported brightness');
    if (!(await setKeyboardLight(level))) return { ok: false, message: 'The laptop did not accept the change.' };
    await saveLaptop({ keyboard: level as 0 | 1 | 2 | 3 });
    return { ok: true, message: level === 0 ? 'Keyboard light is off.' : 'Keyboard light changed.' };
  });
  handle('hw:refresh', async (_e, v) => {
    const hz = Number(v);
    const { rates } = await displayRates();
    if (!rates.includes(hz)) throw new Error('This screen does not offer that refresh rate.');
    const ok = await setRefreshRate(hz);
    return ok ? { ok: true, message: `The screen now runs at ${hz} Hz.` } : { ok: false, message: 'Windows did not accept that refresh rate.' };
  });
  handle('hw:batteryRefresh', async (_e, v) => {
    const on = v === true;
    await saveLaptop({ batteryRefresh: on });
    if (on) await applyBatteryRefresh();
    return { ok: true, message: on ? 'The screen will use its lowest refresh rate on battery.' : 'Automatic refresh rate is off.' };
  });
  handle('gpu:snapshot', warmable('gpu', () => gpuSnapshot(fileIcon)));
  handle('gpu:pref', (_e, p, pref) => {
    const v = str(pref, 10);
    if (!['auto', 'saving', 'high'].includes(v)) throw new Error('Invalid preference');
    return setGpuPreference(str(p, 1024), v as 'auto' | 'saving' | 'high');
  });
  handle('gpu:pickApp', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Choose a program', properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  handle('gpu:hags', (_e, on) => setHardwareScheduling(on === true));
  handle('gpu:driverPage', (_e, vendor) => {
    // Only the three official driver pages can be opened.
    const url = DRIVER_PAGES[str(vendor, 10) as keyof typeof DRIVER_PAGES];
    if (url) void shell.openExternal(url);
  });

  handle('apps:list', warmable('apps', () => listApps(fileIcon)));
  handle('apps:uninstall', (_e, id) => uninstallApp(str(id, 64)));
  handle('apps:updates', () => listUpdates());
  handle('apps:update', (_e, id) => updateApp(str(id, 128)));

  const tidyCtx = () => {
    tidyScan?.abort();
    tidyScan = new AbortController();
    return { signal: tidyScan.signal, emit };
  };
  handle('tidy:duplicates', async (_e, roots, min) => {
    const minBytes = typeof min === 'number' && min >= 1024 ? min : 1024 * 1024;
    const groups = await findDuplicates(absPaths(roots), minBytes, tidyCtx());
    tidyPaths.clear();
    for (const g of groups) for (const f of g.files) tidyPaths.set(f.id, f.path);
    return groups;
  });
  handle('tidy:empty', async (_e, roots) => {
    const list = await findEmptyFolders(absPaths(roots), tidyCtx());
    emptyPaths.clear();
    for (const f of list) emptyPaths.set(f.id, f.path);
    return list;
  });
  handle('tidy:shortcuts', async () => {
    const list = await findBrokenShortcuts((p) => {
      try {
        return shell.readShortcutLink(p).target || null;
      } catch {
        return null;
      }
    });
    tidyPaths.clear();
    for (const s of list) tidyPaths.set(s.id, s.path);
    return list;
  });
  handle('tidy:recycle', async (_e, v) => {
    const summary: CleanSummary = { freedBytes: 0, deletedFiles: 0, skippedFiles: 0, adminDeclined: false, perItem: {} };
    for (const id of ids(v)) {
      const p = tidyPaths.get(id);
      if (!p) continue;
      try {
        assertDeletable(p);
        const size = (await fs.stat(p)).size;
        await shell.trashItem(p);
        summary.freedBytes += size;
        summary.deletedFiles++;
        summary.perItem[id] = { freedBytes: size, skippedFiles: 0 };
        tidyPaths.delete(id);
      } catch {
        summary.skippedFiles++;
        summary.perItem[id] = { freedBytes: 0, skippedFiles: 1 };
      }
    }
    await addHistory({ kind: 'duplicates', label: 'Duplicates and shortcuts (to Recycle Bin)', freedBytes: summary.freedBytes, items: summary.deletedFiles }).catch(() => undefined);
    return summary;
  });
  handle('tidy:removeEmpty', async (_e, v) => {
    let removed = 0;
    let failed = 0;
    for (const id of ids(v)) {
      const p = emptyPaths.get(id);
      if (!p) continue;
      try {
        if (await removeEmptyTree(p)) {
          removed++;
          emptyPaths.delete(id);
        } else failed++;
      } catch {
        failed++;
      }
    }
    return { ok: removed > 0 || failed === 0, message: failed ? `Removed ${removed}. ${failed} were no longer empty or are protected.` : `Removed ${removed} empty folder${removed === 1 ? '' : 's'}` };
  });
  handle('tidy:cancel', () => tidyScan?.abort());

  handle('privacy:list', warmable('privacy', () => listPrivacy()));
  handle('privacy:set', (_e, id, on) => setPrivacy(str(id, 40), on === true));
  handle('privacy:traces', (_e, k) => {
    const kind = str(k, 20);
    if (!['recent', 'run', 'clipboard'].includes(kind)) throw new Error('Unknown item');
    return clearTraces(kind as 'recent' | 'run' | 'clipboard');
  });
  const healthWarm = warmable('health', () => health(false));
  handle('sys:health', (_e, elevated) => (elevated === true ? health(true) : healthWarm()));
  handle('sys:gentleScans', () => gentleScans());

  let storageScan: AbortController | null = null;
  let oneDriveKnown: string[] = [];
  handle(
    'storage:overview',
    warmable('storage', async () => {
      const o = await storageOverview(emit);
      oneDriveKnown = o.oneDrive.map((d) => d.folder);
      return o;
    }),
  );
  handle('storage:system', () => systemStorage());
  handle('storage:appData', () => appDataSize());
  handle('storage:limitRestore', (_e, pct) => limitRestorePoints(Number(pct)));
  handle('storage:pagefile', () => automaticPagefile());
  handle('storage:onedrive', async (_e, folder) => {
    if (!oneDriveKnown.length) oneDriveKnown = (await oneDriveFolders()).map((d) => d.folder);
    return freeUpOneDrive(str(folder, 1024), oneDriveKnown);
  });
  handle('storage:folder', async (_e, p) => {
    const dir = absPaths([p])[0];
    storageScan?.abort();
    storageScan = new AbortController();
    return folderSizes(dir, storageScan.signal, emit);
  });
  handle('storage:cancel', () => storageScan?.abort());

  // Processes found holding a file; only these can be ended from the lock finder.
  const lockPids = new Set<number>();
  handle('locks:pick', async (_e, folder) => {
    const r = await dialog.showOpenDialog(win!, { title: folder ? 'Choose the folder that won’t delete' : 'Choose the file that won’t delete', properties: [folder ? 'openDirectory' : 'openFile'] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  handle('locks:find', async (_e, p) => {
    const list = await whoIsLocking(absPaths([p])[0]);
    lockPids.clear();
    for (const l of list) lockPids.add(l.pid);
    return list;
  });
  handle('locks:end', async (_e, v) => {
    if (!Array.isArray(v) || !v.every((x) => Number.isInteger(x) && lockPids.has(x))) throw new Error('Unknown process');
    // Refresh the activity snapshot so critical processes stay protected.
    await activitySnapshot(fileIcon, selfPids());
    return endProcesses(v as number[], selfPids());
  });

  handle('browsers:report', warmable('browsers', () => browserReport()));
  handle('browsers:open', (_e, id, page) => openBrowserPage(str(id, 20), page === 'notifications' ? 'notifications' : 'extensions'));

  handle('sys:stats', () => sys.systemStats());
  handle('sys:processes', () => sys.topProcesses());
  const selfPids = () => new Set(app.getAppMetrics().map((m) => m.pid));
  handle('sys:activity', () => activitySnapshot(fileIcon, selfPids()));
  handle('sys:endProcesses', (_e, v) => {
    if (!Array.isArray(v) || v.length > 500 || !v.every((x) => Number.isInteger(x) && x > 0)) throw new Error('Invalid process list');
    return endProcesses(v as number[], selfPids());
  });
  handle('sys:powerPlans', () => sys.powerPlans());
  handle('sys:setPowerPlan', (_e, g) => sys.setPowerPlan(str(g, 40)));
  handle('sys:addUltimate', () => sys.addUltimatePlan());
  handle('sys:recycleSize', async () => (await recycleBinBytes()).bytes);
  handle('sys:emptyRecycle', async () => {
    const freed = await emptyRecycleBin();
    return { ok: true, message: freed > 0 ? `Recycle Bin emptied` : 'Recycle Bin was already empty' };
  });
  handle('sys:hibernation', warmable('hibernation', () => sys.hibernation()));
  handle('sys:visual', warmable('visual', () => visualEffectsReduced()));
  handle('sys:setVisual', (_e, v) => setVisualEffectsReduced(v === true));
  handle('sys:autoClean', warmable('autoClean', () => autoCleanEnabled()));
  handle('sys:setAutoClean', (_e, v) => setAutoClean(v === true));
  const TASKS: MaintenanceTask[] = ['disk-cleanup', 'windows-update-reset', 'store-reset', 'print-queue', 'check-disk', 'search-rebuild', 'trim', 'component-cleanup', 'repair-system', 'restore-point', 'hibernate-off', 'hibernate-on'];
  handle('sys:maintenance', (_e, t) => {
    const task = str(t, 40) as MaintenanceTask;
    if (!TASKS.includes(task)) throw new Error('Unknown task');
    return sys.runMaintenance(task);
  });
}

/**
 * Headless weekly run started by Task Scheduler (`--auto-clean`): cleans only
 * the safe, non-admin categories selected by default, warns when the system
 * drive is nearly full, then exits. No window is shown.
 */
async function autoCleanRun() {
  const { freed } = await quickClean('auto');
  const s = { freedBytes: freed };
  const stats = await sys.systemStats().catch(() => null);
  const low = stats && stats.diskFree / stats.diskTotal < 0.1;
  const body = [
    s && s.freedBytes > 0 ? `Freed ${(s.freedBytes / 1024 ** 3).toFixed(1)} GB of junk files.` : 'Nothing needed cleaning.',
    low ? `Drive ${stats!.systemDrive} is almost full: open Clearwise to find big files.` : '',
  ].join(' ').trim();
  if (Notification.isSupported()) new Notification({ title: low ? 'Your drive is almost full' : 'Weekly clean done', body }).show();
  setTimeout(() => app.quit(), 6000);
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.clearwise.app');
  if (process.argv.includes('--auto-clean')) {
    void autoCleanRun();
    return;
  }
  registerIpc();
  createWindow();
  warmPowerShell();
  // Let the window paint and settle first, then fetch slow page data in the background.
  setTimeout(() => void warmUp(), 4000);
  void getSettings().then((s) => {
    nativeTheme.themeSource = s.theme;
    setTray(s.tray, trayHooks);
    if (startedHidden() && !s.tray) win?.show();
  });
  startMonitor(trayHooks);
  setTimeout(() => void restoreLaptop().catch(() => undefined), 5000);
  powerMonitor.on('on-battery', () => void applyBatteryRefresh().catch(() => undefined));
  powerMonitor.on('on-ac', () => void applyBatteryRefresh().catch(() => undefined));
});

async function saveLaptop(patch: NonNullable<Awaited<ReturnType<typeof getSettings>>['laptop']>) {
  const cur = await getSettings();
  await saveSettings({ laptop: { ...(cur.laptop ?? {}), ...patch } });
}

/** Lowest refresh rate on battery, highest plugged in (when the user turned it on). */
async function applyBatteryRefresh() {
  const s = await getSettings();
  if (!s.laptop?.batteryRefresh) return;
  const { current, rates } = await displayRates();
  if (rates.length < 2) return;
  const want = powerMonitor.isOnBatteryPower() ? rates[0] : rates[rates.length - 1];
  if (want !== current) await setRefreshRate(want).catch(() => false);
}

/**
 * Many ASUS laptops forget the charge limit after a restart; Clearwise sets
 * it again when it starts. Performance mode and keyboard light persist in
 * firmware, so they are not re-sent.
 */
async function restoreLaptop() {
  const s = await getSettings();
  const limit = s.laptop?.chargeLimit;
  if (limit && limit < 100) await setChargeLimit(limit).catch(() => false);
  await applyBatteryRefresh();
}

const trayHooks = {
  show: (page?: string, action?: string) => showWindow(page, action),
  quickClean: async () => (await quickClean('quick')).message,
  quit: () => {
    quitting = true;
    app.quit();
  },
  getWindow: () => win,
};
app.on('before-quit', () => {
  quitting = true;
});
app.on('window-all-closed', () => {
  if (process.argv.includes('--auto-clean') || trayActive()) return;
  projectScan?.abort();
  largeScan?.abort();
  tidyScan?.abort();
  app.quit();
});
