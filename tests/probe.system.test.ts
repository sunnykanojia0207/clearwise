import { describe, expect, it } from 'vitest';
import { activitySnapshot } from '../electron/features/processes';
import { scanCategories } from '../electron/features/junk';

/**
 * Read-only integration probes against the real Windows APIs.
 * Run with: PROBE=1 npx vitest run tests/probe.system.test.ts
 */
describe.skipIf(!process.env.PROBE)('system probes (read-only)', () => {
  it('takes an activity snapshot', async () => {
    const t0 = Date.now();
    const snap = await activitySnapshot(async () => null, new Set());
    const top = [...snap.processes].sort((a, b) => b.memBytes - a.memBytes).slice(0, 5);
    console.log(`snapshot in ${Date.now() - t0} ms, ${snap.processes.length} processes, cpu ${snap.cpuPct}%`);
    console.log(top.map((p) => `${p.name} ${(p.memBytes / 1e6).toFixed(0)}MB cpu=${p.cpuPct}% ${p.description} | ${p.company}`).join('\n'));
    console.log(snap.memory);
    expect(snap.processes.length).toBeGreaterThan(20);
    expect(snap.memory.total).toBeGreaterThan(0);
    expect(snap.processes.find((p) => p.name.toLowerCase() === 'lsass')?.critical).toBe(true);
  }, 60_000);

  it('reports locations and file ages for a category', async () => {
    const [r] = await scanCategories(['user-temp'], () => undefined);
    console.log(r.locations, r.newest && new Date(r.newest), r.oldest && new Date(r.oldest));
    expect(r.usedBy.length).toBeGreaterThan(10);
    if ((r.bytes ?? 0) > 0) expect(r.locations[0].files).toBeGreaterThan(0);
  }, 120_000);
});

describe.skipIf(!process.env.PROBE)('feature probes (read-only)', () => {
  it('lists installed apps, privacy state and health', async () => {
    const { listApps } = await import('../electron/features/apps');
    const { listPrivacy } = await import('../electron/features/privacy');
    const { health } = await import('../electron/features/health');
    const apps = await listApps(async () => null);
    const priv = await listPrivacy();
    const h = await health(false);
    console.log(`${apps.length} apps; biggest:`, [...apps].sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0)).slice(0, 3).map((a) => `${a.name} ${a.sizeBytes}`));
    console.log('privacy:', priv.map((p) => `${p.id}=${p.on}`).join(' '));
    console.log('health:', JSON.stringify(h));
    expect(apps.length).toBeGreaterThan(5);
    expect(priv.length).toBeGreaterThan(5);
  }, 120_000);
});

describe.skipIf(!process.env.PROBE)('gpu probe (read-only)', () => {
  it('reads GPUs, usage and apps', async () => {
    const { gpuSnapshot } = await import('../electron/features/gpu');
    const s = await gpuSnapshot(async () => null);
    console.log(JSON.stringify(s.gpus, null, 1));
    console.log('apps:', s.apps.slice(0, 5).map((a) => `${a.name} ${a.usagePct}% ${a.gpus.join('+')} pref=${a.preference}`), 'hags:', s.hardwareScheduling);
    expect(s.gpus.length).toBeGreaterThan(0);
  }, 60_000);
});

describe.skipIf(!process.env.PROBE)('user-issue probes (read-only)', () => {
  it('storage, browsers, health extras and lock finder', async () => {
    const { storageOverview } = await import('../electron/features/storage');
    const { browserReport } = await import('../electron/features/browsers');
    const { health } = await import('../electron/features/health');
    const { whoIsLocking } = await import('../electron/features/locks');
    const { promises: fs } = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const t0 = Date.now();
    const s = await storageOverview(() => undefined);
    console.log(`storage in ${Date.now() - t0} ms:`, JSON.stringify({ ...s, folders: s.folders.map((f) => `${f.label}=${(f.bytes / 1e9).toFixed(1)}GB`) }));
    const b = await browserReport();
    console.log('browsers:', b.map((x) => `${x.name}: ${x.extensions.length} ext, ${x.notificationSites.length} notif, forced=${x.forcedExtensions}, locked=${x.searchLocked}`).join(' | '));
    const h = await health(false);
    console.log('health extras:', JSON.stringify({ av: h.antivirus, defCpu: h.defenderCpuLimit, ram: h.ramBytes, media: h.systemDriveMedia, devices: h.problemDevices, updates: h.recentUpdates.slice(0, 2), failed: h.failedUpdates }));
    const f = path.join(os.tmpdir(), `clearwise-lock-${Date.now()}.txt`);
    await fs.writeFile(f, 'x');
    const fh = await fs.open(f, 'r+');
    const locks = await whoIsLocking(f);
    await fh.close();
    await fs.rm(f);
    console.log('locks (own process excluded):', JSON.stringify(locks));
    expect(s.total).toBeGreaterThan(0);
  }, 300_000);
});
