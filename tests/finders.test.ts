import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findProjectJunk } from '../electron/features/projects';
import { findLargeFiles, kindOf } from '../electron/features/large';

let root: string;
const ctx = () => ({ signal: new AbortController().signal, emit: () => undefined });

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'clearwise-find-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function write(rel: string, bytes = 10) {
  const p = path.join(root, rel);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, Buffer.alloc(bytes, 1));
}

describe('findProjectJunk', () => {
  it('finds node_modules only next to package.json and never descends into it', async () => {
    await write('web/package.json');
    await write('web/node_modules/react/index.js', 500);
    await write('web/node_modules/dep/node_modules/inner/x.js', 300);
    await write('random/node_modules/x.js', 100); // no package.json: ignored
    const items = await findProjectJunk([root], ctx());
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'node_modules', bytes: 800, project: path.join(root, 'web') });
  });

  it('matches build folders by their marker and marks them for review', async () => {
    await write('rust/Cargo.toml');
    await write('rust/target/debug/app.exe', 1000);
    await write('js/package.json');
    await write('js/dist/main.js', 200);
    await write('notes/build/readme.txt', 50); // no marker
    const items = await findProjectJunk([root], ctx());
    const kinds = items.map((i) => [i.kind, i.risk]).sort();
    expect(kinds).toEqual([
      ['Build output', 'review'],
      ['Rust/Maven build', 'safe'],
    ]);
  });

  it('aggregates __pycache__ folders per project', async () => {
    await write('py/pyproject.toml');
    await write('py/pkg/__pycache__/a.pyc', 10);
    await write('py/pkg/sub/__pycache__/b.pyc', 20);
    const items = await findProjectJunk([root], ctx());
    expect(items).toHaveLength(1);
    expect(items[0].paths).toHaveLength(2);
    expect(items[0].bytes).toBe(30);
  });

  it('detects virtualenvs by pyvenv.cfg and skips .git', async () => {
    await write('svc/.venv/pyvenv.cfg');
    await write('svc/.venv/Lib/site.py', 100);
    await write('svc/.git/node_modules/x', 100);
    await write('svc/.git/package.json');
    const items = await findProjectJunk([root], ctx());
    expect(items.map((i) => i.kind)).toEqual(['Python virtualenv']);
  });
});

describe('findLargeFiles', () => {
  it('lists files over the threshold, biggest first, skipping node_modules', async () => {
    await write('videos/movie.mp4', 5000);
    await write('isos/win.iso', 9000);
    await write('small.txt', 10);
    await write('app/node_modules/huge.bin', 50_000);
    const items = await findLargeFiles([root], 1000, ctx());
    expect(items.map((i) => i.name)).toEqual(['win.iso', 'movie.mp4']);
    expect(items[0].kind).toBe('disk-image');
  });

  it('classifies file kinds', () => {
    expect(kindOf('a.MKV')).toBe('video');
    expect(kindOf('b.vhdx')).toBe('disk-image');
    expect(kindOf('c.7z')).toBe('archive');
    expect(kindOf('setup.msi')).toBe('installer');
    expect(kindOf('d.xyz')).toBe('other');
  });
});
