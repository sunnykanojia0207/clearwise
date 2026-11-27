import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLimiter, deleteContents, deleteTree, measure } from '../electron/lib/fsutil';
import { targetFilter } from '../electron/features/junkCatalog';

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'clearwise-test-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function write(rel: string, bytes: number) {
  const p = path.join(root, rel);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, Buffer.alloc(bytes, 1));
  return p;
}

describe('measure', () => {
  it('sums file sizes recursively', async () => {
    await write('a/1.bin', 1000);
    await write('a/b/2.bin', 2500);
    await write('a/b/c/3.bin', 500);
    const r = await measure(path.join(root, 'a'));
    expect(r).toMatchObject({ bytes: 4000, files: 3, denied: false });
  });

  it('returns zero for a missing path', async () => {
    expect(await measure(path.join(root, 'nope'))).toMatchObject({ bytes: 0, files: 0 });
  });

  it('does not follow junctions', async () => {
    await write('outside/big.bin', 10_000);
    await fs.mkdir(path.join(root, 'cache'));
    await fs.symlink(path.join(root, 'outside'), path.join(root, 'cache', 'link'), 'junction');
    await write('cache/own.bin', 100);
    expect((await measure(path.join(root, 'cache'))).bytes).toBe(100);
  });
});

describe('deleteTree', () => {
  it('deletes a tree and reports freed bytes', async () => {
    await write('junk/x.bin', 300);
    await write('junk/sub/y.bin', 700);
    const r = await deleteTree(path.join(root, 'junk'));
    expect(r).toEqual({ freedBytes: 1000, deletedFiles: 2, skippedFiles: 0 });
    await expect(fs.access(path.join(root, 'junk'))).rejects.toThrow();
  });

  it('removes a junction without touching its target', async () => {
    const target = await write('precious/keep.txt', 50);
    await fs.mkdir(path.join(root, 'junk'));
    await fs.symlink(path.join(root, 'precious'), path.join(root, 'junk', 'link'), 'junction');
    await write('junk/tmp.bin', 10);
    const r = await deleteTree(path.join(root, 'junk'));
    expect(r.freedBytes).toBe(10);
    await expect(fs.access(target)).resolves.toBeUndefined();
  });

  it('deletes read-only files', async () => {
    const p = await write('ro/locked.txt', 20);
    await fs.chmod(p, 0o444);
    const r = await deleteTree(path.join(root, 'ro'));
    expect(r.deletedFiles).toBe(1);
  });

  it('skips files that are open and keeps going', async () => {
    const held = await write('busy/held.bin', 40);
    await write('busy/free.bin', 60);
    // Opening with exclusive sharing is not possible from Node, but an open
    // handle is enough on Windows to block deletion of some files; if the
    // platform allows deletion anyway, both are simply removed.
    const fh = await fs.open(held, 'r+');
    try {
      const r = await deleteTree(path.join(root, 'busy'));
      expect(r.freedBytes).toBeGreaterThanOrEqual(60);
      expect(r.deletedFiles + r.skippedFiles).toBe(2);
    } finally {
      await fh.close();
    }
  });

  it('refuses protected paths', async () => {
    await expect(deleteTree(os.homedir())).rejects.toThrow(/protected/i);
    await expect(deleteTree('C:\\')).rejects.toThrow();
  });
});

describe('deleteContents with filters', () => {
  it('keeps the folder and only removes matching, old enough entries', async () => {
    const dir = path.join(root, 'Explorer');
    await write('Explorer/thumbcache_256.db', 100);
    await write('Explorer/iconcache_32.db', 100);
    await write('Explorer/ExplorerStartupLog.etl', 100);
    const r = await deleteContents(dir, targetFilter({ dir, match: /^(thumbcache|iconcache)_.*\.db$/i }));
    expect(r.freedBytes).toBe(200);
    expect(await fs.readdir(dir)).toEqual(['ExplorerStartupLog.etl']);
  });

  it('respects olderThanDays', async () => {
    const dir = path.join(root, 'Downloads');
    const oldFile = await write('Downloads/old-setup.exe', 10);
    await write('Downloads/new-setup.exe', 10);
    await write('Downloads/photo.jpg', 10);
    const past = new Date(Date.now() - 60 * 86_400_000);
    await fs.utimes(oldFile, past, past);
    await deleteContents(dir, targetFilter({ dir, match: /\.exe$/i, olderThanDays: 30 }));
    expect((await fs.readdir(dir)).sort()).toEqual(['new-setup.exe', 'photo.jpg']);
  });
});

describe('createLimiter', () => {
  it('never runs more than the limit at once', async () => {
    const limit = createLimiter(3);
    let active = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 20 }, () =>
        limit(async () => {
          active++;
          peak = Math.max(peak, active);
          await new Promise((r) => setTimeout(r, 5));
          active--;
        }),
      ),
    );
    expect(peak).toBe(3);
  });
});
