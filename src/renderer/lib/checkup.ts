import { api } from './api';
import type { PageId } from '../components/Shell';
import type { CategoryScan, ActionResult } from '../../shared/types';
import { formatBytes, formatDuration, plural } from '../../shared/format';

/** "5 years" / "14 months" without "ago". */
const timeAgoPlain = (ms: number) => {
  const months = Math.floor((Date.now() - ms) / (30 * 86_400_000));
  return months >= 24 ? `${Math.floor(months / 12)} years` : `${months} months`;
};

/**
 * "Check my PC": runs every read-only check and turns the results into
 * plain-language findings, each with a reason and (where safe) a fix.
 */

export interface Finding {
  id: string;
  level: 'problem' | 'tip';
  title: string;
  /** Why it matters, in everyday words. */
  explain: string;
  /** One-click fix. `auto` fixes are included in "Fix recommended". */
  fix?: { label: string; run: () => Promise<ActionResult>; confirm?: string; auto?: boolean };
  /** Or a page where the person can decide. */
  go?: { page: PageId; label: string };
}

export interface CheckStep {
  id: string;
  label: string;
}

export const STEPS: CheckStep[] = [
  { id: 'junk', label: 'Looking for files you can safely delete' },
  { id: 'drive', label: 'Checking free space' },
  { id: 'memory', label: 'Checking memory and running programs' },
  { id: 'startup', label: 'Checking programs that start with Windows' },
  { id: 'power', label: 'Checking power settings' },
  { id: 'internet', label: 'Checking your internet connection' },
  { id: 'health', label: 'Checking drive and battery health' },
  { id: 'gpu', label: 'Checking graphics cards' },
  { id: 'apps', label: 'Looking for unwanted apps' },
  { id: 'browsers', label: 'Checking your browsers' },
  { id: 'updates', label: 'Checking for app updates' },
  { id: 'privacy', label: 'Checking privacy settings' },
];

const BALANCED = '381b4222-f694-41f0-9685-ff5bb260df2e';

export async function runCheckup(
  scanJunk: () => Promise<CategoryScan[]>,
  cleanJunk: (ids: string[]) => Promise<{ freedBytes: number } | null>,
  onStep: (id: string) => void,
): Promise<Finding[]> {
  const f: Finding[] = [];
  const step = async (id: string, fn: () => Promise<void>) => {
    onStep(id);
    try {
      await fn();
    } catch {
      /* one failed check never stops the others */
    }
  };

  await step('junk', async () => {
    const res = await scanJunk();
    const safe = res.filter((r) => r.defaultSelected && r.risk === 'safe' && (r.bytes ?? 0) > 0);
    const bytes = safe.reduce((a, r) => a + (r.bytes ?? 0), 0);
    if (bytes > 200 * 1024 ** 2) {
      f.push({
        id: 'junk',
        level: bytes > 1024 ** 3 ? 'problem' : 'tip',
        title: `${formatBytes(bytes)} of junk files can be deleted`,
        explain: 'Leftover temporary files, browser and app caches, and old update downloads. Deleting them is safe: programs create new ones when they need them.',
        fix: {
          label: `Delete ${formatBytes(bytes)}`,
          auto: true,
          run: async () => {
            const s = await cleanJunk(safe.map((r) => r.id));
            return { ok: !!s, message: s ? `Freed ${formatBytes(s.freedBytes)}` : 'Cleaning stopped' };
          },
        },
        go: { page: 'junk', label: 'See what' },
      });
    }
    const bin = res.find((r) => r.id === 'recycle-bin');
    if ((bin?.bytes ?? 0) > 1024 ** 3)
      f.push({
        id: 'bin',
        level: 'tip',
        title: `The Recycle Bin holds ${formatBytes(bin!.bytes)}`,
        explain: 'Deleted files keep using space until the Recycle Bin is emptied. Check it first if you might want something back.',
        fix: { label: 'Empty it', confirm: 'Files in the Recycle Bin are deleted for good.', run: () => api.system.emptyRecycleBin() },
      });
  });

  await step('drive', async () => {
    const s = await api.system.stats();
    const freePct = s.diskFree / s.diskTotal;
    if (freePct < 0.15)
      f.push({
        id: 'disk',
        level: 'problem',
        title: `Your ${s.systemDrive} drive is almost full`,
        explain: `Only ${formatBytes(s.diskFree)} is free. When the main drive is nearly full, Windows gets slow and updates can fail to install.`,
        go: { page: 'large', label: 'Find big files' },
      });
    if (s.uptimeSec > 7 * 86400)
      f.push({
        id: 'uptime',
        level: 'tip',
        title: `Your PC hasn't restarted in ${formatDuration(s.uptimeSec)}`,
        explain: 'Restarting clears memory that programs forgot to give back and finishes updates. Shutting down with Fast Startup on does not count as a restart.',
      });
  });

  await step('memory', async () => {
    const snap = await api.system.activity();
    const used = (snap.memory.total - snap.memory.available) / snap.memory.total;
    const byName = new Map<string, { label: string; mem: number }>();
    for (const p of snap.processes) {
      if (p.critical || p.self) continue;
      const k = p.name.toLowerCase();
      const g = byName.get(k) ?? { label: p.description || p.name, mem: 0 };
      g.mem += p.memBytes;
      byName.set(k, g);
    }
    const top = [...byName.values()].sort((a, b) => b.mem - a.mem)[0];
    if (used > 0.85)
      f.push({
        id: 'memory',
        level: 'problem',
        title: 'Your memory (RAM) is almost full',
        explain: `${Math.round(used * 100)}% is in use${top ? `, and ${top.label} uses the most (${formatBytes(top.mem)})` : ''}. When memory runs out, Windows has to use the much slower drive instead. Closing programs you aren't using helps right away.`,
        go: { page: 'activity', label: 'See what’s running' },
      });
  });

  await step('startup', async () => {
    const list = await api.startup.list();
    const on = list.filter((s) => s.enabled).length;
    if (on > 6)
      f.push({
        id: 'startup',
        level: 'tip',
        title: `${plural(on, 'program')} open every time you start your PC`,
        explain: 'Each one makes startup slower and keeps running in the background. You can switch off the ones you don’t need straight away; you can still open them yourself.',
        go: { page: 'startup', label: 'Choose' },
      });
  });

  await step('power', async () => {
    const [plans, hib] = await Promise.all([api.system.powerPlans(), api.system.hibernation()]);
    const active = plans.find((p) => p.active);
    if (active && /saver|economi|ahorro|spar/i.test(active.name) && plans.some((p) => p.guid === BALANCED))
      f.push({
        id: 'power',
        level: 'problem',
        title: 'The power saver plan is slowing your PC down',
        explain: '“Power saver” keeps the processor slow to save energy. “Balanced” is fast when you need it and still saves power when idle.',
        fix: { label: 'Switch to Balanced', auto: true, run: () => api.system.setPowerPlan(BALANCED) },
      });
    if (hib.enabled && hib.bytes > 2 * 1024 ** 3)
      f.push({
        id: 'hib',
        level: 'tip',
        title: `Hibernation reserves ${formatBytes(hib.bytes)} of space`,
        explain: 'If you never choose “Hibernate” from the power menu, turning it off gives this space back. Sleep and shut down keep working.',
        fix: { label: `Free ${formatBytes(hib.bytes)}`, confirm: 'Hibernate and Fast Startup are turned off. Windows asks for permission once.', run: () => api.system.runMaintenance('hibernate-off') },
      });
  });

  await step('internet', async () => {
    const n = await api.network.status();
    if (!n.connected) {
      f.push({ id: 'offline', level: 'problem', title: 'You’re not connected to the internet', explain: 'Check that Wi-Fi is on or the cable is plugged in.', go: { page: 'network', label: 'Open Internet' } });
      return;
    }
    if (n.tcpAutoTuning && !/normal/i.test(n.tcpAutoTuning))
      f.push({
        id: 'tcp',
        level: 'problem',
        title: 'A Windows setting is limiting your download speed',
        explain: 'A network setting called auto-tuning has been restricted, which can cap fast connections. Setting it back to normal is safe. Windows asks for permission once.',
        fix: { label: 'Fix it', auto: true, run: () => api.network.fixAutoTuning() },
      });
    if (n.wifiPowerSaving)
      f.push({
        id: 'wifi-power',
        level: 'tip',
        title: 'Windows can switch off your Wi-Fi to save power',
        explain: 'This is a common reason Wi-Fi drops for a few seconds. Turning it off keeps the connection steady. Windows asks for permission once.',
        fix: { label: 'Keep Wi-Fi on', run: () => api.network.stopWifiPowerSaving() },
      });
    if (n.wifi && n.wifi.signal < 50)
      f.push({
        id: 'wifi',
        level: 'tip',
        title: `Your Wi-Fi signal is weak (${n.wifi.signal}%)`,
        explain: `A weak signal is the most common reason for slow Wi-Fi. Move closer to the router, keep it off the floor and away from walls${/2\.4/.test(n.wifi.band) ? ', or connect to its 5 GHz network if it has one' : ''}.`,
      });
  });

  await step('health', async () => {
    const h = await api.system.health(false);
    for (const d of h.disks.filter((d) => !/healthy/i.test(d.health)))
      f.push({ id: `disk-${d.name}`, level: 'problem', title: `The drive “${d.name}” reports a problem`, explain: 'Drives can warn before they fail. Back up your important files soon.' });
    if (h.battery && h.battery.full / h.battery.design < 0.75)
      f.push({
        id: 'battery',
        level: 'tip',
        title: `Your battery holds ${Math.round((h.battery.full / h.battery.design) * 100)}% of its original charge`,
        explain: 'Batteries wear out with age, so it runs out sooner than when it was new. Below about 70% a replacement is worth considering. This is normal wear, not a fault. If your laptop is usually plugged in, a charge limit of 80% slows further wear.',
        go: { page: 'hardware', label: 'Charge limit' },
      });
    if (h.pendingReboot.length)
      f.push({ id: 'reboot', level: 'tip', title: 'A restart is needed to finish updates', explain: 'Some updates or files are waiting to be replaced. Restart when you have a moment.' });
    const av = h.antivirus.filter((a) => a.active);
    if (av.length > 1)
      f.push({ id: 'two-av', level: 'problem', title: 'Two antivirus programs are running', explain: `${av.map((a) => a.name).join(' and ')} both scan every file, which slows the PC down a lot. Uninstall one; Windows Security alone is enough for most people.`, go: { page: 'apps', label: 'Open Apps' } });
    if (/hdd/i.test(h.systemDriveMedia ?? ''))
      f.push({ id: 'hdd', level: 'tip', title: 'Windows is on a hard disk (HDD)', explain: 'Hard disks are many times slower than SSDs, which makes startup and opening apps slow no matter what you clean. Moving to an SSD is the biggest upgrade for this PC.' });
    if (h.ramBytes && h.ramBytes < 8.5 * 1024 ** 3)
      f.push({ id: 'ram', level: 'tip', title: `Your PC has ${Math.round(h.ramBytes / 1024 ** 3)} GB of memory`, explain: 'That fills up quickly with a browser and a few apps open. Keeping fewer apps open helps, and adding memory helps most.' });
    if (h.problemDevices.length)
      f.push({ id: 'devices', level: 'tip', title: `${plural(h.problemDevices.length, 'device')} need a driver fix`, explain: `${h.problemDevices.map((d) => d.name).slice(0, 2).join(', ')}. Windows Update's optional updates or the manufacturer's site usually has the driver.`, go: { page: 'performance', label: 'Details' } });
    if (h.failedUpdates.length)
      f.push({ id: 'upd-fail', level: 'problem', title: 'A Windows update keeps failing', explain: 'Failed updates waste space and leave security holes open. Speed & health explains the error and has a one-click repair.', go: { page: 'performance', label: 'Fix it' } });
    if (!h.pagefileAutomatic && h.pagefileBytes > 0)
      f.push({
        id: 'pagefile',
        level: h.pagefileBytes > 16 * 1024 ** 3 ? 'problem' : 'tip',
        title: `The page file was set by hand to ${formatBytes(h.pagefileBytes)}`,
        explain: 'The page file is drive space Windows uses as extra memory. Someone (or a “tweak” guide) fixed its size by hand; letting Windows manage it is safer and usually frees a lot of space. Takes effect after a restart.',
        fix: { label: 'Let Windows manage it', confirm: 'Windows will size the page file automatically from the next restart. Windows asks for permission once.', run: () => api.storage.automaticPagefile() },
      });
    if (h.windowsOld)
      f.push({
        id: 'winold',
        level: 'tip',
        title: 'A copy of your old Windows is still taking space',
        explain: 'After a big Windows update, the previous version is kept so you can go back. If everything works, removing it often frees 10 GB or more.',
        fix: { label: 'Remove it', confirm: 'You will not be able to go back to the previous version of Windows. This can take 10 to 30 minutes.', run: () => api.system.runMaintenance('disk-cleanup') },
      });
  });

  await step('gpu', async () => {
    const g = await api.gpu.snapshot();
    for (const gpu of g.gpus) {
      const vendor = gpu.vendor === 'nvidia' ? 'NVIDIA' : gpu.vendor === 'intel' ? 'Intel' : gpu.vendor === 'amd' ? 'AMD' : '';
      if (gpu.driverDate && Date.now() - gpu.driverDate > 365 * 86_400_000)
        f.push({
          id: `driver-${gpu.luid}`,
          level: 'tip',
          title: `The ${vendor} graphics driver is ${timeAgoPlain(gpu.driverDate)} old`,
          explain: `Graphics drivers control how ${gpu.name} draws everything on screen. Newer ones fix bugs and often make games and video smoother.`,
          go: { page: 'gpu', label: 'Get the latest' },
        });
      if (gpu.tempC != null && gpu.tempC >= 85)
        f.push({
          id: `hot-${gpu.luid}`,
          level: 'problem',
          title: `${gpu.name} is running hot (${Math.round(gpu.tempC)} °C)`,
          explain: 'Heat makes the graphics card slow itself down. Make sure the vents are not blocked or full of dust, and keep a laptop on a hard surface.',
          go: { page: 'gpu', label: 'See graphics' },
        });
    }
  });

  await step('apps', async () => {
    const apps = await api.apps.list();
    const bad = apps.filter((a) => a.unwanted);
    if (bad.length)
      f.push({
        id: 'unwanted',
        level: bad.some((a) => /antivirus|security/i.test(a.unwanted ?? '')) ? 'problem' : 'tip',
        title: `${plural(bad.length, 'app')} you probably don't need`,
        explain: `${bad.slice(0, 3).map((a) => a.name).join(', ')}${bad.length > 3 ? ' and more' : ''}. These came preinstalled or bundled and often show pop-ups or run in the background.`,
        go: { page: 'apps', label: 'Review' },
      });
  });

  await step('browsers', async () => {
    const b = await api.browsers.report();
    const hijacked = b.filter((x) => x.forcedExtensions > 0 || x.searchLocked);
    if (hijacked.length)
      f.push({ id: 'hijack', level: 'problem', title: `${hijacked.map((x) => x.name).join(' and ')} settings are locked by a policy`, explain: 'Something forced extensions or a search engine onto your browser. On a work PC that can be normal; otherwise it is a common sign of adware.', go: { page: 'privacy', label: 'See details' } });
    const noisy = b.filter((x) => x.notificationSites.length >= 5);
    if (noisy.length)
      f.push({ id: 'notif', level: 'tip', title: `${noisy[0].notificationSites.length} websites can send you notifications in ${noisy[0].name}`, explain: 'Fake “virus found” or “your PC is slow” pop-ups usually come from sites you once clicked “Allow” on. Remove the ones you don’t recognise.', go: { page: 'privacy', label: 'Review' } });
  });

  await step('updates', async () => {
    const u = await api.apps.updates();
    if (u.available && u.updates.length)
      f.push({
        id: 'updates',
        level: 'tip',
        title: `${plural(u.updates.length, 'app')} ${u.updates.length === 1 ? 'has' : 'have'} an update`,
        explain: 'Updates fix bugs and security holes, and often make apps faster.',
        go: { page: 'apps', label: 'Update' },
      });
  });

  await step('privacy', async () => {
    const p = await api.privacy.list();
    const off = p.filter((x) => !x.on).length;
    if (off >= 3)
      f.push({
        id: 'privacy',
        level: 'tip',
        title: `${off} privacy protections are off`,
        explain: 'Windows shows you ads and suggestions and shares how you use your PC with Microsoft. You can switch these off.',
        go: { page: 'privacy', label: 'Review' },
      });
  });

  return f.sort((a, b) => (a.level === b.level ? 0 : a.level === 'problem' ? -1 : 1));
}
