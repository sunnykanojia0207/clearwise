import { app, Menu, nativeImage, Notification, Tray, type BrowserWindow } from 'electron';
import path from 'node:path';
import { runPS } from '../lib/ps';
import { getSettings } from '../lib/store';
import { systemStats } from './system';
import type { NavPage } from '../../src/shared/types';

/**
 * Tray icon and background alerts. Checks every two minutes; each kind of
 * alert is sent at most once per cooldown so it never nags.
 */

let tray: Tray | null = null;
let timer: NodeJS.Timeout | null = null;
const lastSent: Record<string, number> = {};
let hotStreak = 0;
let memStreak = 0;

type Hooks = { show: (page?: NavPage, action?: string) => void; quickClean: () => Promise<string>; quit: () => void; getWindow: () => BrowserWindow | null };

function iconImage() {
  const img = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.ico'));
  return img.isEmpty() ? img : img.resize({ width: 16, height: 16 });
}

function notify(key: string, cooldownMs: number, title: string, body: string, onClick: () => void) {
  const now = Date.now();
  if (lastSent[key] && now - lastSent[key] < cooldownMs) return;
  lastSent[key] = now;
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: path.join(__dirname, '..', 'build', 'icon.png') });
  n.on('click', onClick);
  n.show();
}

async function hottestZone(): Promise<number | null> {
  try {
    const out = await runPS(`[math]::Round(((Get-Counter '\\Thermal Zone Information(*)\\High Precision Temperature' -ErrorAction Stop).CounterSamples | Measure-Object CookedValue -Maximum).Maximum / 10 - 273.15, 1)`, undefined, 20_000);
    const v = Number(out.trim());
    return Number.isFinite(v) && v > -50 && v < 150 ? v : null;
  } catch {
    return null;
  }
}

async function check(h: Hooks) {
  const s = await getSettings();
  const stats = await systemStats().catch(() => null);
  if (stats && tray) {
    tray.setToolTip(`Clearwise\n${stats.systemDrive} ${(stats.diskFree / 1024 ** 3).toFixed(0)} GB free · memory ${Math.round((stats.memUsed / stats.memTotal) * 100)}%`);
  }
  if (!stats) return;
  if (s.alerts.disk && stats.diskFree / stats.diskTotal < 0.08) {
    notify('disk', 24 * 3600_000, `Drive ${stats.systemDrive} is almost full`, `Only ${(stats.diskFree / 1024 ** 3).toFixed(1)} GB left. Click to see what is using the space.`, () => h.show('storage'));
  }
  const memPct = stats.memUsed / stats.memTotal;
  memStreak = memPct > 0.92 ? memStreak + 1 : 0;
  if (s.alerts.memory && memStreak >= 3) {
    notify('memory', 3 * 3600_000, 'Memory has been full for a while', 'Your PC may feel slow. Click to see which programs use the most.', () => h.show('activity'));
  }
  if (s.alerts.heat) {
    const c = await hottestZone();
    hotStreak = c != null && c >= 95 ? hotStreak + 1 : 0;
    if (hotStreak >= 3) {
      notify('heat', 3 * 3600_000, `Your PC is running very hot (${Math.round(c!)} °C)`, 'It has stayed this hot for several minutes. Check the vents are clear and keep the laptop on a hard surface.', () => h.show('hardware'));
    }
  }
}

export function startMonitor(h: Hooks) {
  if (timer) return;
  timer = setInterval(() => void check(h), 2 * 60_000);
  setTimeout(() => void check(h), 30_000);
}

export function setTray(enabled: boolean, h: Hooks) {
  if (!enabled) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (tray) return;
  tray = new Tray(iconImage());
  tray.setToolTip('Clearwise');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Clearwise', click: () => h.show() },
      { label: 'Check my PC', click: () => h.show('overview', 'check') },
      {
        label: 'Quick clean (safe items)',
        click: async () => {
          const msg = await h.quickClean();
          if (Notification.isSupported()) new Notification({ title: 'Quick clean done', body: msg }).show();
        },
      },
      { type: 'separator' },
      { label: 'Quit', click: () => h.quit() },
    ]),
  );
  tray.on('click', () => h.show());
}

export const trayActive = () => !!tray;

/** Start hidden in the tray when Windows launches the app at sign-in. */
export const startedHidden = () => process.argv.includes('--hidden');

export function setStartWithWindows(on: boolean) {
  if (!app.isPackaged) return false;
  app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
  return true;
}

export const startsWithWindows = () => (app.isPackaged ? app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin : false);
