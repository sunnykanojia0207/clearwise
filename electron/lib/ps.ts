import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * PowerShell runner. Data is never interpolated into script text: it is
 * passed as base64-encoded JSON and decoded inside the script into `$Data`,
 * so names from the registry or file system cannot inject commands.
 */

const PRELUDE =
  "$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;";

function dataLine(data: unknown): string {
  if (data === undefined) return '';
  const b64 = Buffer.from(JSON.stringify(data), 'utf8').toString('base64');
  return `$Data=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))|ConvertFrom-Json;`;
}

/**
 * Runs a PowerShell script and returns what it printed.
 *
 * Scripts run in a small pool of long-lived PowerShell processes instead of a
 * new process each time: starting powershell.exe costs 0.5-1 s, and helper
 * types compiled with Add-Type stay loaded for the next call. Each script runs
 * in its own child scope, so variables never leak between calls. `isolated`
 * forces a one-off process (for scripts that call `exit`).
 */
export async function runPS(script: string, data?: unknown, timeoutMs = 120_000, signal?: AbortSignal, opts?: { isolated?: boolean }): Promise<string> {
  const full = PRELUDE + dataLine(data) + script;
  if (!opts?.isolated && pool.enabled) return pool.run(full, timeoutMs, signal);
  return runIsolated(full, timeoutMs, signal);
}

async function runIsolated(full: string, timeoutMs: number, signal?: AbortSignal): Promise<string> {
  const encoded = Buffer.from(full, 'utf16le').toString('base64');
  // Windows caps a command line at ~32k characters; big inputs go through a temp script file.
  if (encoded.length > 24_000) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clearwise-'));
    const file = path.join(dir, 'run.ps1');
    await fs.writeFile(file, '\uFEFF' + full, 'utf8');
    try {
      return await execPS(['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], timeoutMs, signal);
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  return execPS(['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], timeoutMs, signal);
}

/* ------------------------------------------------------------ worker pool */

/**
 * The loop each worker runs: read one base64 JSON request per line, run it as
 * a script block in a child scope, answer with one marked base64 JSON line.
 * Anything else a script prints straight to the console is ignored.
 */
const WORKER = String.raw`
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Console]::InputEncoding = [Text.Encoding]::UTF8
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $ok = $true; $out = ''; $err = ''
  try {
    $src = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line))
    $out = (& ([scriptblock]::Create($src)) | Out-String -Width 32767)
  } catch {
    $ok = $false; $err = $_.Exception.Message
  }
  $json = [pscustomobject]@{ ok = $ok; out = [string]$out; err = [string]$err } | ConvertTo-Json -Compress
  [Console]::Out.WriteLine('@@CW@@' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
  [Console]::Out.Flush()
}
`;

interface Job {
  src: string;
  timeoutMs: number;
  signal?: AbortSignal;
  resolve: (v: string) => void;
  reject: (e: Error) => void;
}

class Worker {
  private proc: ChildProcess;
  private buf = '';
  busy: Job | null = null;
  private timer: NodeJS.Timeout | undefined;
  private onAbort: (() => void) | undefined;
  lastUsed = Date.now();
  dead = false;

  constructor(private readonly onFree: (w: Worker) => void) {
    const encoded = Buffer.from(WORKER, 'utf16le').toString('base64');
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.proc.stdout!.setEncoding('utf8');
    this.proc.stdout!.on('data', (chunk: string) => this.onData(chunk));
    this.proc.on('exit', () => this.die(new Error('PowerShell stopped unexpectedly')));
    this.proc.on('error', (e) => this.die(e));
  }

  run(job: Job) {
    this.busy = job;
    this.lastUsed = Date.now();
    this.timer = setTimeout(() => this.die(new Error('PowerShell timed out')), job.timeoutMs);
    if (job.signal) {
      this.onAbort = () => this.die(new Error('Cancelled'));
      job.signal.addEventListener('abort', this.onAbort, { once: true });
    }
    this.proc.stdin!.write(Buffer.from(job.src, 'utf8').toString('base64') + '\n');
  }

  private onData(chunk: string) {
    this.buf += chunk;
    let nl: number;
    while ((nl = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, nl).trim();
      this.buf = this.buf.slice(nl + 1);
      if (!line.startsWith('@@CW@@') || !this.busy) continue;
      const job = this.busy;
      this.finish();
      try {
        const r = JSON.parse(Buffer.from(line.slice(6), 'base64').toString('utf8')) as { ok: boolean; out: string; err: string };
        if (r.ok) job.resolve(r.out ?? '');
        else job.reject(new Error((r.err || 'PowerShell error').trim().split('\n')[0]));
      } catch (e) {
        job.reject(e as Error);
      }
      this.onFree(this);
    }
  }

  private finish() {
    clearTimeout(this.timer);
    if (this.busy?.signal && this.onAbort) this.busy.signal.removeEventListener('abort', this.onAbort);
    this.busy = null;
    this.lastUsed = Date.now();
  }

  die(e: Error) {
    if (this.dead) return;
    this.dead = true;
    const job = this.busy;
    this.finish();
    try {
      this.proc.kill();
    } catch {
      /* already gone */
    }
    job?.reject(e);
    this.onFree(this);
  }
}

class Pool {
  enabled = process.platform === 'win32' && !process.env.CLEARWISE_NO_PS_POOL;
  private workers: Worker[] = [];
  private queue: Job[] = [];
  /** Two workers: parallel enough for a page's calls, light on memory (~60 MB each). */
  private readonly size = 2;

  constructor() {
    // Workers idle for 3 minutes are closed; the next call starts one again.
    setInterval(() => {
      for (const w of this.workers) if (!w.busy && Date.now() - w.lastUsed > 180_000) w.die(new Error('idle'));
    }, 60_000).unref();
  }

  run(src: string, timeoutMs: number, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) return Promise.reject(new Error('Cancelled'));
    return new Promise((resolve, reject) => {
      this.queue.push({ src, timeoutMs, signal, resolve, reject });
      this.pump();
    });
  }

  /** Starts a worker ahead of time so the first real call does not wait for it. */
  warm() {
    if (this.enabled && this.workers.length === 0) this.workers.push(new Worker((w) => this.freed(w)));
  }

  private freed(w: Worker) {
    if (w.dead) this.workers = this.workers.filter((x) => x !== w);
    this.pump();
  }

  private pump() {
    while (this.queue.length) {
      const job = this.queue[0];
      if (job.signal?.aborted) {
        this.queue.shift();
        job.reject(new Error('Cancelled'));
        continue;
      }
      let w = this.workers.find((x) => !x.busy && !x.dead);
      if (!w && this.workers.length < this.size) {
        w = new Worker((x) => this.freed(x));
        this.workers.push(w);
      }
      this.queue.shift();
      if (!w) {
        // Both workers busy (e.g. a long storage scan): never make a quick call
        // wait behind it; run this one in its own process as before.
        runIsolated(job.src, job.timeoutMs, job.signal).then(job.resolve, job.reject);
        continue;
      }
      w.run(job);
    }
  }
}

const pool = new Pool();
/** Start a PowerShell worker early (called once the window is up). */
export const warmPowerShell = () => pool.warm();

/** `signal` stops the PowerShell process (e.g. the user pressed Stop). */
function execPS(args: string[], timeoutMs: number, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      args,
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024, signal },
      (err, stdout, stderr) => {
        if (err) reject(new Error((stderr || err.message).trim().split('\n')[0]));
        else resolve(stdout);
      },
    );
  });
}

/** Runs a script whose output pipeline is converted to JSON; always returns an array. */
export async function runPSJson<T>(script: string, data?: unknown, timeoutMs?: number): Promise<T[]> {
  const out = await runPS(`@(${script}) | ConvertTo-Json -Depth 6 -Compress`, data, timeoutMs);
  const text = out.trim();
  if (!text) return [];
  const parsed = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [parsed];
}

export function runCmd(file: string, args: string[], timeoutMs = 60_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? Number(err.code) : 1) : 0;
      resolve({ code, out: `${stdout}${stderr}` });
    });
  });
}

let adminCache: boolean | null = null;
export async function isAdmin(): Promise<boolean> {
  if (adminCache !== null) return adminCache;
  try {
    const out = await runPS(
      '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
    );
    adminCache = out.trim().toLowerCase() === 'true';
  } catch {
    adminCache = false;
  }
  return adminCache;
}

export interface ElevatedResult<T> {
  ok: boolean;
  cancelled: boolean;
  result: T | null;
  error?: string;
}

/**
 * Runs a script with administrator rights. If the app already runs elevated
 * it runs directly; otherwise Windows shows one UAC prompt. The script writes
 * its JSON result to `$OutFile`.
 */
export async function runElevated<T = unknown>(script: string, data?: unknown, timeoutMs = 45 * 60_000): Promise<ElevatedResult<T>> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clearwise-'));
  const id = crypto.randomUUID();
  const scriptPath = path.join(dir, `${id}.ps1`);
  const outPath = path.join(dir, `${id}.json`);
  const body =
    PRELUDE.replace("$ErrorActionPreference='Stop';", "$ErrorActionPreference='Continue';") +
    dataLine(data) +
    `$OutFile='${outPath.replace(/'/g, "''")}';\n` +
    'try {\n' +
    script +
    "\n} catch { @{ error = $_.Exception.Message } | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutFile -Encoding UTF8 }\n";
  // UTF-8 with BOM so Windows PowerShell 5.1 reads non-ASCII paths correctly.
  await fs.writeFile(scriptPath, '﻿' + body, 'utf8');

  try {
    if (await isAdmin()) {
      await runCmd('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], timeoutMs);
    } else {
      const launcher =
        `$p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -WindowStyle Hidden -Wait -PassThru ` +
        `-ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',$Data.script); exit $p.ExitCode`;
      try {
        await runPS(launcher, { script: scriptPath }, timeoutMs, undefined, { isolated: true });
      } catch (e) {
        const msg = String((e as Error).message);
        if (/cancel/i.test(msg)) return { ok: false, cancelled: true, result: null };
        // Non-zero exit codes still may have produced a result file.
        if (!(await fileExists(outPath))) return { ok: false, cancelled: false, result: null, error: msg };
      }
    }
    if (!(await fileExists(outPath))) return { ok: true, cancelled: false, result: null };
    const raw = (await fs.readFile(outPath, 'utf8')).replace(/^﻿/, '').trim();
    const parsed = raw ? (JSON.parse(raw) as T & { error?: string }) : null;
    if (parsed && typeof parsed === 'object' && 'error' in parsed && parsed.error) {
      return { ok: false, cancelled: false, result: parsed, error: String(parsed.error) };
    }
    return { ok: true, cancelled: false, result: parsed };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function fileExists(p: string) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
