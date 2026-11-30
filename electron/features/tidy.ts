import { promises as fs, createReadStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createLimiter } from '../lib/fsutil';
import { assertDeletable } from '../lib/safety';
import { SKIP_DIRS } from './projects';
import { fastFindLarge } from '../lib/fastsize';
import { DEPENDENCY_DIRS } from './large';
import type { BrokenShortcut, DuplicateGroup, EmptyFolder, ProgressEvent } from '../../src/shared/types';

/**
 * Duplicate files, empty folders and broken shortcuts. Duplicates are found
 * by size, then a hash of the first 64 KB, then a full SHA-256, so files are
 * only grouped when their contents are identical. Hard links (the same file
 * under two names) are not counted as duplicates.
 */

const limit = createLimiter(24);
type Ctx = { signal: AbortSignal; emit: (e: ProgressEvent) => void };

interface FileEntry {
  path: string;
  size: number;
  mtime: number;
  key: string; // dev:ino, to skip hard links
}

async function walkFiles(roots: string[], minBytes: number, ctx: Ctx): Promise<FileEntry[]> {
  const out: FileEntry[] = [];
  let last = 0;
  async function walk(dir: string, depth: number): Promise<void> {
    if (ctx.signal.aborted || depth > 30) return;
    let ents;
    try {
      ents = await limit(() => fs.readdir(dir, { withFileTypes: true }));
    } catch {
      return;
    }
    if (Date.now() - last > 150) {
      last = Date.now();
      ctx.emit({ task: 'tidy', message: dir });
    }
    await Promise.all(
      ents.map(async (e) => {
        if (e.isSymbolicLink()) return;
        const full = path.join(dir, e.name);
        const lower = e.name.toLowerCase();
        if (e.isDirectory()) {
          if (SKIP_DIRS.has(lower) || DEPENDENCY_DIRS.includes(lower) || lower.startsWith('$')) return;
          return walk(full, depth + 1);
        }
        if (!e.isFile()) return;
        try {
          const st = await limit(() => fs.stat(full, { bigint: true }));
          if (st.size >= BigInt(minBytes)) out.push({ path: full, size: Number(st.size), mtime: Number(st.mtimeMs), key: `${st.dev}:${st.ino}` });
        } catch {
          /* unreadable */
        }
      }),
    );
  }
  ctx.emit({ task: 'tidy', message: `Looking in ${roots.join(' and ')}` });
  await Promise.all(roots.map(async (r) => {
    if (ctx.signal.aborted) return;
    try {
      // Fast listing (sizes from the directory, cloud-only files skipped so
      // nothing gets downloaded); only candidates get a stat for hard links.
      const found = await fastFindLarge(r, minBytes, [...SKIP_DIRS, ...DEPENDENCY_DIRS], 200_000, ctx.signal);
      ctx.emit({ task: 'tidy', message: `Found ${found.length} files of ${Math.round(minBytes / 1048576)} MB or more in ${r}` });
      await Promise.all(
        found.map(async (f) => {
          try {
            const st = await limit(() => fs.stat(f.path, { bigint: true }));
            out.push({ path: f.path, size: Number(st.size), mtime: Number(st.mtimeMs), key: `${st.dev}:${st.ino}` });
          } catch {
            /* gone or unreadable */
          }
        }),
      );
    } catch {
      if (ctx.signal.aborted) return;
      await walk(r, 0); // PowerShell unavailable: slower Node walk.
    }
  }));
  return out;
}

async function hashFile(p: string, bytes?: number): Promise<string> {
  return limit(
    () =>
      new Promise<string>((resolve, reject) => {
        const h = crypto.createHash('sha256');
        const s = createReadStream(p, bytes ? { start: 0, end: bytes - 1 } : undefined);
        s.on('data', (c) => h.update(c));
        s.on('error', reject);
        s.on('end', () => resolve(h.digest('hex')));
      }),
  );
}

async function groupBy<T>(items: T[], keyOf: (t: T) => Promise<string | null>): Promise<T[][]> {
  const map = new Map<string, T[]>();
  await Promise.all(
    items.map(async (it) => {
      const k = await keyOf(it).catch(() => null);
      if (k === null) return;
      const arr = map.get(k) ?? [];
      arr.push(it);
      map.set(k, arr);
    }),
  );
  return [...map.values()].filter((g) => g.length > 1);
}

export async function findDuplicates(roots: string[], minBytes: number, ctx: Ctx): Promise<DuplicateGroup[]> {
  const files = await walkFiles(roots, minBytes, ctx);
  // Drop hard links: keep one entry per physical file.
  const unique = [...new Map(files.map((f) => [f.key, f])).values()];
  const bySize = await groupBy(unique, async (f) => String(f.size));
  const candidates = bySize.flat();
  ctx.emit({ task: 'tidy', message: `Comparing ${candidates.length} files with matching sizes…`, fraction: 0 });

  let done = 0;
  const groups: DuplicateGroup[] = [];
  for (const sizeGroup of bySize) {
    if (ctx.signal.aborted) break;
    const byHead = await groupBy(sizeGroup, (f) => hashFile(f.path, 65536));
    for (const g of byHead) {
      const byFull = g[0].size <= 65536 ? [g] : await groupBy(g, (f) => hashFile(f.path));
      for (const dup of byFull) {
        const sorted = [...dup].sort((a, b) => b.mtime - a.mtime);
        groups.push({
          id: crypto.createHash('sha1').update(sorted.map((f) => f.path).join('|')).digest('hex').slice(0, 16),
          bytes: sorted[0].size,
          files: sorted.map((f) => ({ id: crypto.createHash('sha1').update(f.path).digest('hex').slice(0, 16), path: f.path, modified: f.mtime })),
        });
      }
    }
    done += sizeGroup.length;
    ctx.emit({ task: 'tidy', message: `Compared ${done} of ${candidates.length} files`, fraction: done / Math.max(1, candidates.length) });
  }
  return groups.sort((a, b) => b.bytes * (b.files.length - 1) - a.bytes * (a.files.length - 1));
}

export async function findEmptyFolders(roots: string[], ctx: Ctx): Promise<EmptyFolder[]> {
  const out: EmptyFolder[] = [];
  /** Returns true when the folder contains nothing but (recursively) empty folders. */
  async function walk(dir: string, depth: number): Promise<boolean> {
    if (ctx.signal.aborted || depth > 30) return false;
    let ents;
    try {
      ents = await limit(() => fs.readdir(dir, { withFileTypes: true }));
    } catch {
      return false;
    }
    let empty = true;
    const childEmpty: string[] = [];
    for (const e of ents) {
      const lower = e.name.toLowerCase();
      if (!e.isDirectory() || e.isSymbolicLink() || SKIP_DIRS.has(lower) || lower === 'node_modules' || lower.startsWith('$') || lower.startsWith('.')) {
        empty = false;
        continue;
      }
      const full = path.join(dir, e.name);
      if (await walk(full, depth + 1)) childEmpty.push(full);
      else empty = false;
    }
    if (!empty || depth === 0) {
      for (const c of childEmpty) out.push({ id: crypto.createHash('sha1').update(c).digest('hex').slice(0, 16), path: c });
    }
    return empty && depth > 0;
  }
  for (const r of roots) {
    ctx.emit({ task: 'tidy', message: r });
    await walk(r, 0);
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Removes an empty folder tree. Refuses if anything other than empty folders is inside. */
export async function removeEmptyTree(dir: string): Promise<boolean> {
  assertDeletable(dir);
  const ents = await fs.readdir(dir, { withFileTypes: true });
  for (const e of ents) {
    if (!e.isDirectory() || e.isSymbolicLink()) return false;
    if (!(await removeEmptyTree(path.join(dir, e.name)))) return false;
  }
  await fs.rmdir(dir);
  return true;
}

export function shortcutFolders(): string[] {
  const home = os.homedir();
  const pd = process.env.ProgramData || 'C:\\ProgramData';
  const pub = process.env.PUBLIC || 'C:\\Users\\Public';
  const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  return [
    path.join(home, 'Desktop'),
    path.join(home, 'OneDrive', 'Desktop'),
    path.join(pub, 'Desktop'),
    path.join(appdata, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(pd, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ];
}

export async function findBrokenShortcuts(readLink: (p: string) => string | null): Promise<BrokenShortcut[]> {
  const out: BrokenShortcut[] = [];
  async function walk(dir: string, depth: number) {
    let ents;
    try {
      ents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && depth < 4) await walk(full, depth + 1);
      else if (e.isFile() && /\.lnk$/i.test(e.name)) {
        const target = readLink(full);
        // Only plain file-system targets can be checked; shell items and URLs are skipped.
        if (!target || !/^[a-z]:\\/i.test(target)) continue;
        try {
          await fs.access(target);
        } catch {
          out.push({ id: crypto.createHash('sha1').update(full).digest('hex').slice(0, 16), path: full, target });
        }
      }
    }
  }
  for (const d of shortcutFolders()) await walk(d, 0);
  return out;
}
