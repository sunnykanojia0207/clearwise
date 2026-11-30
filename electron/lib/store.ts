import { app } from 'electron';
import { promises as fs, readFileSync } from 'node:fs';
import path from 'node:path';
import type { AppSettings, CleanupRecord } from '../../src/shared/types';

/**
 * Small JSON files in the app's own data folder: user settings and the
 * cleanup history. Nothing here leaves the PC.
 */

const file = (name: string) => path.join(app.getPath('userData'), name);

async function readJson<T>(name: string, fallback: T): Promise<T> {
  try {
    return { ...fallback, ...(JSON.parse(await fs.readFile(file(name), 'utf8')) as T) };
  } catch {
    return fallback;
  }
}

async function writeJson(name: string, value: unknown) {
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  const tmp = file(`${name}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
  await fs.rename(tmp, file(name));
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  tray: false,
  alerts: { disk: true, heat: true, memory: true },
};

let settings: AppSettings | null = null;

export async function getSettings(): Promise<AppSettings> {
  if (!settings) {
    const s = await readJson<AppSettings>('settings.json', DEFAULT_SETTINGS);
    settings = { ...DEFAULT_SETTINGS, ...s, alerts: { ...DEFAULT_SETTINGS.alerts, ...s.alerts } };
  }
  return settings;
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const cur = await getSettings();
  settings = { ...cur, ...patch, alerts: { ...cur.alerts, ...(patch.alerts ?? {}) } };
  await writeJson('settings.json', settings);
  return settings;
}

/* ---------------------------------------------------------- cleanup history */

const MAX_HISTORY = 500;

export async function readHistory(): Promise<CleanupRecord[]> {
  const h = await readJson<{ items: CleanupRecord[] }>('history.json', { items: [] });
  return Array.isArray(h.items) ? h.items : [];
}

export async function addHistory(rec: Omit<CleanupRecord, 'at'>): Promise<void> {
  if (rec.freedBytes <= 0 && rec.items <= 0) return;
  const items = await readHistory();
  items.unshift({ ...rec, at: Date.now() });
  await writeJson('history.json', { items: items.slice(0, MAX_HISTORY) });
}

export async function clearHistory(): Promise<void> {
  await writeJson('history.json', { items: [] });
}

/* ------------------------------------------------------------ window bounds */

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

/** Read synchronously: the window is created before anything async can run. */
export function readBoundsSync(): WindowBounds | null {
  try {
    const b = JSON.parse(readFileSync(file('window.json'), 'utf8')) as WindowBounds;
    return [b.x, b.y, b.width, b.height].every(Number.isFinite) ? b : null;
  } catch {
    return null;
  }
}

export function saveBounds(b: WindowBounds): void {
  void writeJson('window.json', b).catch(() => undefined);
}
