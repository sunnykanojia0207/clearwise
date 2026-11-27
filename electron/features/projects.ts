import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { measure, createLimiter } from '../lib/fsutil';
import type { ProgressEvent, ProjectItem, Risk } from '../../src/shared/types';

/**
 * Finds rebuildable folders inside code projects: dependency folders, build
 * output and tool caches. A folder only counts when the project marker that
 * proves what it is sits next to it (node_modules needs package.json, target
 * needs Cargo.toml, and so on), so a random folder named "build" is ignored.
 */

export interface Rule {
  name: string;
  kind: string;
  risk: Risk;
  /** At least one of these must exist next to the folder. Regex strings match file names. */
  siblings?: (string | RegExp)[];
  /** At least one of these must exist inside the folder. */
  inside?: string[];
  /** Merge all matches of this rule within a project into one row. */
  aggregate?: boolean;
}

export const RULES: Rule[] = [
  { name: 'node_modules', kind: 'node_modules', risk: 'safe', siblings: ['package.json'] },
  { name: '.next', kind: 'Next.js build', risk: 'safe', siblings: ['package.json'] },
  { name: '.nuxt', kind: 'Nuxt build', risk: 'safe', siblings: ['package.json'] },
  { name: '.output', kind: 'Nitro output', risk: 'safe', siblings: ['package.json'] },
  { name: '.svelte-kit', kind: 'SvelteKit build', risk: 'safe', siblings: ['package.json'] },
  { name: '.turbo', kind: 'Turborepo cache', risk: 'safe', siblings: ['package.json', 'turbo.json'] },
  { name: '.parcel-cache', kind: 'Parcel cache', risk: 'safe', siblings: ['package.json'] },
  { name: '.angular', kind: 'Angular cache', risk: 'safe', siblings: ['angular.json', 'package.json'] },
  { name: '.expo', kind: 'Expo cache', risk: 'safe', siblings: ['package.json'] },
  { name: '.vercel', kind: 'Vercel build output', risk: 'safe', inside: ['output'] },
  { name: 'dist', kind: 'Build output', risk: 'review', siblings: ['package.json'] },
  { name: 'build', kind: 'Build output', risk: 'review', siblings: ['package.json', 'build.gradle', 'build.gradle.kts', 'pubspec.yaml'] },
  { name: 'coverage', kind: 'Test coverage', risk: 'safe', siblings: ['package.json', 'pyproject.toml'] },
  { name: 'target', kind: 'Rust/Maven build', risk: 'safe', siblings: ['Cargo.toml', 'pom.xml'] },
  { name: '.gradle', kind: 'Gradle cache', risk: 'safe', siblings: ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'] },
  { name: 'obj', kind: '.NET intermediate', risk: 'safe', siblings: [/\.(cs|fs|vb)proj$/i] },
  { name: 'bin', kind: '.NET build output', risk: 'review', siblings: [/\.(cs|fs|vb)proj$/i] },
  { name: '.dart_tool', kind: 'Dart tool cache', risk: 'safe', siblings: ['pubspec.yaml'] },
  { name: '__pycache__', kind: 'Python bytecode', risk: 'safe', aggregate: true },
  { name: '.pytest_cache', kind: 'pytest cache', risk: 'safe', aggregate: true },
  { name: '.mypy_cache', kind: 'mypy cache', risk: 'safe' },
  { name: '.ruff_cache', kind: 'Ruff cache', risk: 'safe' },
  { name: '.tox', kind: 'tox environments', risk: 'safe', siblings: ['tox.ini', 'pyproject.toml', 'setup.cfg'] },
  { name: '.venv', kind: 'Python virtualenv', risk: 'review', inside: ['pyvenv.cfg'] },
  { name: 'venv', kind: 'Python virtualenv', risk: 'review', inside: ['pyvenv.cfg'] },
];

const RULE_BY_NAME = new Map(RULES.map((r) => [r.name.toLowerCase(), r]));

/** Folders never descended into. */
export const SKIP_DIRS = new Set(
  [
    '.git', '.hg', '.svn', 'appdata', 'windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin',
    'system volume information', 'recovery', '$winreagent', '$windows.~bt', '$windows.~ws', 'perflogs', 'msocache',
    'windows.old', 'config.msi', '.cache', '.nuget', '.gradle', '.m2', '.cargo', '.rustup', '.npm', '.pnpm-store',
    '.vscode', '.cursor', 'scoop', 'onedrivetemp',
  ].map((s) => s.toLowerCase()),
);

export const PROJECT_MARKERS = /^(package\.json|pyproject\.toml|setup\.py|requirements\.txt|cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?|pubspec\.yaml|composer\.json|.*\.(sln|csproj|fsproj))$/i;

export function ruleMatches(rule: Rule, siblingNames: string[], insideNames: () => Promise<string[]>): Promise<boolean> | boolean {
  if (rule.siblings && !rule.siblings.some((s) => siblingNames.some((n) => (typeof s === 'string' ? n.toLowerCase() === s.toLowerCase() : s.test(n))))) {
    return false;
  }
  if (rule.inside) {
    return insideNames().then((names) => rule.inside!.some((x) => names.some((n) => n.toLowerCase() === x.toLowerCase())));
  }
  return true;
}

const limit = createLimiter(32);

export interface ProjectScanCtx {
  signal: AbortSignal;
  emit: (e: ProgressEvent) => void;
}

export async function findProjectJunk(roots: string[], ctx: ProjectScanCtx): Promise<ProjectItem[]> {
  const found = new Map<string, { project: string; rule: Rule; paths: string[] }>();
  let lastEmit = 0;

  async function walk(dir: string, project: string | null, depth: number): Promise<void> {
    if (ctx.signal.aborted || depth > 24) return;
    let ents;
    try {
      ents = await limit(() => fs.readdir(dir, { withFileTypes: true }));
    } catch {
      return;
    }
    const now = Date.now();
    if (now - lastEmit > 150) {
      lastEmit = now;
      ctx.emit({ task: 'projects', message: dir });
    }
    const names = ents.map((e) => e.name);
    const isProject = names.some((n) => PROJECT_MARKERS.test(n));
    const owner = isProject ? dir : project;

    await Promise.all(
      ents.map(async (ent) => {
        if (!ent.isDirectory() || ent.isSymbolicLink()) return;
        const lower = ent.name.toLowerCase();
        const full = path.join(dir, ent.name);
        const rule = RULE_BY_NAME.get(lower);
        if (rule) {
          const ok = await ruleMatches(rule, names, () => fs.readdir(full).catch(() => []));
          if (ok) {
            const projectDir = rule.aggregate ? (owner ?? dir) : dir;
            const key = rule.aggregate ? `${projectDir}|${rule.name}` : full;
            const entry = found.get(key) ?? { project: projectDir, rule, paths: [] };
            entry.paths.push(full);
            found.set(key, entry);
            return; // never descend into a match
          }
        }
        if (SKIP_DIRS.has(lower) || lower.startsWith('$')) return;
        await walk(full, owner, depth + 1);
      }),
    );
  }

  for (const root of roots) await walk(root, null, 0);
  ctx.emit({ task: 'projects', message: `Measuring ${found.size} folders…`, fraction: 0 });

  const items: ProjectItem[] = [];
  let i = 0;
  for (const { project, rule, paths } of found.values()) {
    if (ctx.signal.aborted) break;
    let bytes = 0;
    let files = 0;
    let modified = 0;
    for (const p of paths) {
      const r = await measure(p, ctx.signal);
      bytes += r.bytes;
      files += r.files;
      try {
        modified = Math.max(modified, (await fs.lstat(p)).mtimeMs);
      } catch {
        /* ignore */
      }
    }
    ctx.emit({ task: 'projects', message: path.basename(project), fraction: ++i / found.size });
    if (bytes === 0) continue;
    items.push({
      id: crypto.createHash('sha1').update(paths.join('|')).digest('hex').slice(0, 16),
      project,
      kind: rule.kind,
      risk: rule.risk,
      paths,
      bytes,
      files,
      modified,
    });
  }
  return items.sort((a, b) => b.bytes - a.bytes);
}
