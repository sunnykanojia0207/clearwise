import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createLimiter } from '../lib/fsutil';
import { SKIP_DIRS } from './projects';
import type { LargeFileItem, ProgressEvent } from '../../src/shared/types';

const KINDS: [LargeFileItem['kind'], RegExp][] = [
  ['video', /\.(mp4|mkv|mov|avi|wmv|webm|m4v|flv|ts)$/i],
  ['disk-image', /\.(iso|img|vhd|vhdx|vmdk|vdi|qcow2|wim|esd)$/i],
  ['archive', /\.(zip|rar|7z|tar|gz|tgz|xz|bz2|zst)$/i],
  ['installer', /\.(exe|msi|msix|msixbundle|appx|dmg|pkg|apk)$/i],
  ['audio', /\.(mp3|wav|flac|aac|m4a|ogg|aiff)$/i],
  ['image', /\.(psd|raw|cr2|nef|arw|tif|tiff|png|jpg|jpeg|heic)$/i],
  ['document', /\.(pdf|pptx?|docx?|xlsx?|csv|sql|db|sqlite|bak|log)$/i],
];

export const kindOf = (name: string): LargeFileItem['kind'] => KINDS.find(([, re]) => re.test(name))?.[0] ?? 'other';

/** Files the system needs; never listed even if huge. */
const SYSTEM_FILES = new Set(['pagefile.sys', 'hiberfil.sys', 'swapfile.sys', 'dumpstack.log.tmp']);

const limit = createLimiter(32);

export async function findLargeFiles(
  roots: string[],
  minBytes: number,
  ctx: { signal: AbortSignal; emit: (e: ProgressEvent) => void },
  maxResults = 400,
): Promise<LargeFileItem[]> {
  const out: LargeFileItem[] = [];
  let lastEmit = 0;

  async function walk(dir: string, depth: number): Promise<void> {
    if (ctx.signal.aborted || depth > 30) return;
    let ents;
    try {
      ents = await limit(() => fs.readdir(dir, { withFileTypes: true }));
    } catch {
      return;
    }
    const now = Date.now();
    if (now - lastEmit > 150) {
      lastEmit = now;
      ctx.emit({ task: 'large', message: dir });
    }
    await Promise.all(
      ents.map(async (ent) => {
        if (ent.isSymbolicLink()) return;
        const full = path.join(dir, ent.name);
        const lower = ent.name.toLowerCase();
        if (ent.isDirectory()) {
          if (SKIP_DIRS.has(lower) || lower === 'node_modules' || lower.startsWith('$')) return;
          return walk(full, depth + 1);
        }
        if (!ent.isFile() || SYSTEM_FILES.has(lower)) return;
        try {
          const st = await limit(() => fs.lstat(full));
          if (st.size >= minBytes) {
            out.push({
              id: crypto.createHash('sha1').update(full).digest('hex').slice(0, 16),
              path: full,
              name: ent.name,
              bytes: st.size,
              modified: st.mtimeMs,
              kind: kindOf(ent.name),
            });
          }
        } catch {
          /* unreadable */
        }
      }),
    );
  }

  for (const r of roots) await walk(r, 0);
  return out.sort((a, b) => b.bytes - a.bytes).slice(0, maxResults);
}
