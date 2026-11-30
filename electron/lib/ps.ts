import { execFile } from 'node:child_process';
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

export async function runPS(script: string, data?: unknown, timeoutMs = 120_000, signal?: AbortSignal): Promise<string> {
  const full = PRELUDE + dataLine(data) + script;
  const encoded = Buffer.from(full, 'utf16le').toString('base64');
  // Windows caps a command line at ~32k characters; big inputs go through a temp script file.
  if (encoded.length > 24_000) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clearwise-'));
    const file = path.join(dir, 'run.ps1');
    await fs.writeFile(file, '﻿' + full, 'utf8');
    try {
      return await execPS(['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], timeoutMs, signal);
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  return execPS(['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], timeoutMs, signal);
}

/** `signal` stops the PowerShell process (e.g. the user pressed Stop). */
function execPS(args: string[], timeoutMs: number, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      args,
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, signal },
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
        await runPS(launcher, { script: scriptPath }, timeoutMs);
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
