import path from 'node:path';
import os from 'node:os';

/**
 * Last line of defence before anything is deleted. Every path passed to a
 * delete routine goes through `assertDeletable`. It refuses drive roots,
 * well-known folders themselves, anything under Program Files, and anything
 * under the Windows folder except a short list of cache/temp locations.
 */

export interface SafetyEnv {
  systemRoot: string;
  programFiles: string[];
  programData: string;
  home: string;
}

export function defaultSafetyEnv(): SafetyEnv {
  const e = process.env;
  return {
    systemRoot: e.SystemRoot ?? 'C:\\Windows',
    programFiles: [e.ProgramFiles ?? 'C:\\Program Files', e['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'],
    programData: e.ProgramData ?? 'C:\\ProgramData',
    home: os.homedir(),
  };
}

const norm = (p: string) => path.win32.resolve(p).replace(/[\\/]+$/, '').toLowerCase();

export function isInside(parent: string, child: string): boolean {
  const a = norm(parent);
  const b = norm(child);
  return b === a || b.startsWith(a + '\\');
}

/** Folders under the Windows directory that may be cleaned. */
const WINDOWS_ALLOWED = ['Temp', 'SoftwareDistribution\\Download', 'Minidump', 'LiveKernelReports', 'Logs'];
/** Single files under the Windows directory that may be deleted. */
const WINDOWS_ALLOWED_FILES = ['MEMORY.DMP'];

export function assertDeletable(target: string, env: SafetyEnv = defaultSafetyEnv()): void {
  if (!path.win32.isAbsolute(target)) throw new Error(`Refusing relative path: ${target}`);
  const n = norm(target);
  const parsed = path.win32.parse(path.win32.resolve(target));
  if (n === norm(parsed.root) || n.length <= 3) throw new Error(`Refusing drive root: ${target}`);

  const home = env.home;
  const protectedExact = [
    env.systemRoot,
    env.programData,
    ...env.programFiles,
    home,
    path.win32.dirname(home),
    ...['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'OneDrive', 'AppData', 'AppData\\Local', 'AppData\\Roaming', 'AppData\\LocalLow'].map((d) =>
      path.win32.join(home, d),
    ),
  ].map(norm);
  if (protectedExact.includes(n)) throw new Error(`Refusing protected folder: ${target}`);

  for (const pf of env.programFiles) {
    // Only Steam's regenerable caches are allowed inside Program Files.
    const steamCache = /\\steam\\(steamapps\\shadercache|appcache\\httpcache|dumps|logs)\\.+/i.test(n);
    if (isInside(pf, n) && !steamCache) throw new Error(`Refusing path inside Program Files: ${target}`);
  }

  if (isInside(env.systemRoot, n)) {
    const ok = WINDOWS_ALLOWED.some((sub) => {
      const allowed = path.win32.join(env.systemRoot, sub);
      return isInside(allowed, n) && norm(allowed) !== n;
    });
    const okFile = WINDOWS_ALLOWED_FILES.some((f) => norm(path.win32.join(env.systemRoot, f)) === n);
    // The Delivery Optimization cache is cleaned only via the dedicated
    // Windows cmdlet, never by path.
    if (!ok && !okFile) throw new Error(`Refusing path inside the Windows folder: ${target}`);
  }

  // Never touch Git metadata or source in a project, only known junk folders.
  if (/\\\.git(\\|$)/i.test(n)) throw new Error(`Refusing .git folder: ${target}`);
}
