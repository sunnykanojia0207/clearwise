import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runPS } from '../electron/lib/ps';
import { CARVER_SOURCE } from '../electron/features/carver';
import { NTFS_RECOVER_SOURCE } from '../electron/features/ntfsRecover';
import { FULL_SCAN_SCRIPT } from '../electron/features/recovery';

/**
 * Signature carving against a disk image with real JPEG, PNG, PDF, DOCX, ZIP
 * and MP4 files at known offsets, surrounded by random junk. Opt-in
 * (PROBE=1): needs Windows PowerShell and Python with Pillow.
 */
describe.skipIf(!process.env.PROBE)('file carving', () => {
  it('finds every planted file with its exact length and type', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cw-carve-'));
    const img = path.join(dir, 'disk.img');
    const exp = path.join(dir, 'expected.json');
    execFileSync('python', [path.join(__dirname, 'fixtures', 'make-carve-image.py'), img, exp]);
    const expected = JSON.parse(await fs.readFile(exp, 'utf8')) as { offset: number; length: number; ext: string }[];
    const out = path.join(dir, 'found.tsv');
    await runPS(`Add-Type -TypeDefinition $Data.src -Language CSharp; [Clearwise.Carver]::Scan($Data.img, $Data.out, $Data.progress, $null) | Out-Null`, { src: CARVER_SOURCE, img, out, progress: path.join(dir, 'p.txt') }, 120_000, undefined, { isolated: true });
    const found = (await fs.readFile(out, 'utf8'))
      .trim()
      .split(/\r?\n/)
      .map((l) => l.split('\t'))
      .map(([off, len, ext, , , taken]) => ({ offset: Number(off), length: Number(len), ext, taken: Number(taken) }));
    for (const e of expected) {
      const hit = found.find((f) => f.offset === e.offset);
      expect(hit, `missing ${e.ext} at ${e.offset}`).toBeTruthy();
      expect(hit!.ext).toBe(e.ext);
      expect(hit!.length).toBe(e.length);
    }
    // The JPEG carries a camera-style date, read for sorting and naming.
    expect(found.find((f) => f.ext === 'jpg')!.taken).toBeGreaterThan(0);

    // Recovered copies are byte-for-byte the planted files.
    const dest = path.join(dir, 'out');
    await runPS(
      `Add-Type -TypeDefinition $Data.src -Language CSharp; [Clearwise.Carver]::Recover($Data.img, [long[]]@($Data.offs), [long[]]@($Data.lens), [string[]]@($Data.names), $Data.dest) | Out-Null`,
      { src: CARVER_SOURCE, img, dest, offs: expected.map((e) => e.offset), lens: expected.map((e) => e.length), names: expected.map((e, i) => `f${i}.${e.ext}`) },
      120_000,
      undefined,
      { isolated: true },
    );
    const image = await fs.readFile(img);
    for (const [i, e] of expected.entries()) {
      const got = await fs.readFile(path.join(dest, `f${i}.${e.ext}`));
      expect(got.equals(image.subarray(e.offset, e.offset + e.length)), `${e.ext} differs`).toBe(true);
    }
    await fs.rm(dir, { recursive: true, force: true });
  }, 180_000);

  it('applies type and date filters inside the scan', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cw-filter-'));
    const img = path.join(dir, 'disk.img');
    execFileSync('python', [path.join(__dirname, 'fixtures', 'make-carve-image.py'), img, path.join(dir, 'exp.json')]);
    const scan = async (cats: number[], sinceFt: string) => {
      const out = path.join(dir, `f${cats.join('')}-${sinceFt}.tsv`);
      await runPS(
        `Add-Type -TypeDefinition $Data.src -Language CSharp; [Clearwise.Carver]::Scan($Data.img, $Data.out, $Data.p, $null, [int[]]@($Data.cats), [long]$Data.since, [long]0) | Out-Null`,
        { src: CARVER_SOURCE, img, out, p: path.join(dir, 'p.txt'), cats, since: sinceFt },
        120_000,
        undefined,
        { isolated: true },
      );
      return (await fs.readFile(out, 'utf8').catch(() => '')).trim().split(/\r?\n/).filter(Boolean).map((l) => l.split('\t')[2]);
    };
    // Pictures only: the JPEG and the PNG, nothing else.
    expect((await scan([0], '0')).sort()).toEqual(['jpg', 'png']);
    // Photos taken after 2025 only: the 2024 JPEG drops out; the PNG has no date and stays ("date unknown").
    const after2025 = String(BigInt(Date.UTC(2025, 0, 1)) * 10000n + 116444736000000000n);
    expect(await scan([0], after2025)).toEqual(['png']);
    await fs.rm(dir, { recursive: true, force: true });
  }, 180_000);

  it('runs the full-scan script end to end on an image (file table and restore points skipped)', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cw-full-'));
    const img = path.join(dir, 'disk.img');
    execFileSync('python', [path.join(__dirname, 'fixtures', 'make-carve-image.py'), img, path.join(dir, 'exp.json')]);
    const outFile = path.join(dir, 'out.json');
    const files = { table: path.join(dir, 'table.tsv'), shadowOut: path.join(dir, 'shadow.tsv'), shadowInfo: path.join(dir, 'shadows.json'), carve: path.join(dir, 'carve.tsv'), progress: path.join(dir, 'progress.txt'), stop: path.join(dir, 'stop') };
    await runPS(`$OutFile = $Data.outFile\n${FULL_SCAN_SCRIPT}`, { ntfs: NTFS_RECOVER_SOURCE, carver: CARVER_SOURCE, vol: img, letter: 'Z', mode: 'full', roots: ['\\'], outFile, ...files }, 120_000, undefined, { isolated: true });
    const summary = JSON.parse((await fs.readFile(outFile, 'utf8')).replace(/^﻿/, ''));
    expect(summary.ntfs).toBe(false);
    expect(summary.stopped).toBe(false);
    const carved = (await fs.readFile(files.carve, 'utf8')).trim().split(/\r?\n/);
    expect(carved.length).toBe(6);
    expect((await fs.readFile(files.progress, 'utf8')).startsWith('carve ')).toBe(true);
    await fs.rm(dir, { recursive: true, force: true });
  }, 180_000);
});
