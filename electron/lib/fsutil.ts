import { promises as fs } from 'node:fs';
import path from 'node:path';
import { assertDeletable } from './safety';

/** Limits concurrent fs calls. Only wraps leaf calls, never recursion, so it cannot deadlock. */
export function createLimiter(max: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const release = () => {
    active--;
    queue.shift()?.();
  };
  return async function limit<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= max) await new Promise<void>((r) => queue.push(r));
    active++;
    try {
      return await fn();
    } finally {
      release();
    }
  };
}

const limit = createLimiter(48);

export interface SizeResult {
  bytes: number;
  files: number;
  /** True if part of the tree could not be read (permissions). */
  denied: boolean;
  /** Epoch ms of the newest / oldest file modification, null when no files. */
  newest: number | null;
  oldest: number | null;
}

function noteTime(acc: SizeResult, ms: number) {
  if (acc.newest === null || ms > acc.newest) acc.newest = ms;
  if (acc.oldest === null || ms < acc.oldest) acc.oldest = ms;
}

const isDenied = (e: unknown) => {
  const code = (e as NodeJS.ErrnoException)?.code;
  return code === 'EPERM' || code === 'EACCES';
};

/** Total size of a file or folder. Never follows symlinks or junctions. */
export async function measure(target: string, signal?: AbortSignal): Promise<SizeResult> {
  const out: SizeResult = { bytes: 0, files: 0, denied: false, newest: null, oldest: null };
  let st;
  try {
    st = await limit(() => fs.lstat(target));
  } catch (e) {
    if (isDenied(e)) out.denied = true;
    return out;
  }
  if (st.isSymbolicLink()) return out;
  if (!st.isDirectory()) {
    out.bytes = st.size;
    out.files = 1;
    noteTime(out, st.mtimeMs);
    return out;
  }
  await walkSize(target, out, signal);
  return out;
}

async function walkSize(dir: string, acc: SizeResult, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  let entries;
  try {
    entries = await limit(() => fs.readdir(dir, { withFileTypes: true }));
  } catch (e) {
    if (isDenied(e)) acc.denied = true;
    return;
  }
  await Promise.all(
    entries.map(async (ent) => {
      const p = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) return;
      if (ent.isDirectory()) return walkSize(p, acc, signal);
      try {
        const st = await limit(() => fs.lstat(p));
        acc.bytes += st.size;
        acc.files += 1;
        noteTime(acc, st.mtimeMs);
      } catch (e) {
        if (isDenied(e)) acc.denied = true;
      }
    }),
  );
}

export interface DeleteResult {
  freedBytes: number;
  deletedFiles: number;
  skippedFiles: number;
}

/**
 * Deletes a file or folder tree file-by-file so one locked file does not stop
 * the rest. Links are removed without following them. Returns exact counts.
 */
export async function deleteTree(target: string): Promise<DeleteResult> {
  assertDeletable(target);
  const res: DeleteResult = { freedBytes: 0, deletedFiles: 0, skippedFiles: 0 };
  let st;
  try {
    st = await fs.lstat(target);
  } catch {
    return res;
  }
  if (st.isSymbolicLink()) {
    await removeLink(target);
    return res;
  }
  if (!st.isDirectory()) {
    await unlinkFile(target, st.size, res);
    return res;
  }
  await deleteDir(target, res);
  return res;
}

async function removeLink(p: string) {
  try {
    await fs.unlink(p);
  } catch {
    try {
      await fs.rmdir(p);
    } catch {
      /* leave it */
    }
  }
}

async function unlinkFile(p: string, size: number, res: DeleteResult) {
  try {
    await limit(() => fs.unlink(p));
    res.freedBytes += size;
    res.deletedFiles++;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return;
    if (code === 'EPERM') {
      // Read-only attribute: clear it and retry once.
      try {
        await fs.chmod(p, 0o666);
        await fs.unlink(p);
        res.freedBytes += size;
        res.deletedFiles++;
        return;
      } catch {
        /* fall through */
      }
    }
    res.skippedFiles++;
  }
}

async function deleteDir(dir: string, res: DeleteResult): Promise<void> {
  let entries;
  try {
    entries = await limit(() => fs.readdir(dir, { withFileTypes: true }));
  } catch {
    res.skippedFiles++;
    return;
  }
  await Promise.all(
    entries.map(async (ent) => {
      const p = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) return removeLink(p);
      if (ent.isDirectory()) return deleteDir(p, res);
      let size = 0;
      try {
        size = (await limit(() => fs.lstat(p))).size;
      } catch {
        return;
      }
      return unlinkFile(p, size, res);
    }),
  );
  try {
    await fs.rmdir(dir);
  } catch {
    /* not empty because something was locked: fine */
  }
}

/** Deletes the children of a folder (keeping the folder) that pass the filter. */
export async function deleteContents(
  dir: string,
  filter?: (name: string, mtimeMs: number) => boolean,
): Promise<DeleteResult> {
  const total: DeleteResult = { freedBytes: 0, deletedFiles: 0, skippedFiles: 0 };
  for (const child of await listChildren(dir, filter)) {
    const r = await deleteTree(child);
    total.freedBytes += r.freedBytes;
    total.deletedFiles += r.deletedFiles;
    total.skippedFiles += r.skippedFiles;
  }
  return total;
}

export async function listChildren(dir: string, filter?: (name: string, mtimeMs: number) => boolean): Promise<string[]> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of names) {
    const p = path.join(dir, name);
    if (filter) {
      try {
        const st = await fs.lstat(p);
        if (!filter(name, st.mtimeMs)) continue;
      } catch {
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

export async function exists(p: string): Promise<boolean> {
  try {
    await fs.lstat(p);
    return true;
  } catch {
    return false;
  }
}

export async function subdirs(dir: string): Promise<string[]> {
  try {
    const ents = await fs.readdir(dir, { withFileTypes: true });
    return ents.filter((e) => e.isDirectory() && !e.isSymbolicLink()).map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}
