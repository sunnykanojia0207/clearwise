import { api } from './api';
import type { Finding } from './checkup';
import { formatBytes, timeAgo } from '../../shared/format';

/**
 * Builds a self-contained HTML report of the PC (hardware, health, findings)
 * that a person can keep or send to someone helping them. Every value is
 * escaped; no scripts, no external resources.
 */

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const table = (rows: [string, unknown][]) =>
  `<table>${rows
    .filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join('')}</table>`;

export async function buildReport(findings?: Finding[]): Promise<{ html: string; fileName: string }> {
  const [inv, health, stats] = await Promise.all([api.hardware.inventory(), api.system.health(false), api.system.stats()]);
  const now = new Date();
  const ram = inv.memory.modules.reduce((a, m) => a + m.size, 0);
  const sections: string[] = [];

  sections.push(`<h2>Summary</h2>${table([
    ['PC', `${inv.system.maker} ${inv.system.model}`],
    ['Windows', `${inv.system.os.replace('Microsoft ', '')} ${inv.system.version} (build ${inv.system.build})`],
    ['Processor', `${inv.cpu.name} (${inv.cpu.cores} cores, ${inv.cpu.threads} threads)`],
    ['Memory', `${formatBytes(ram, 0)} ${inv.memory.modules[0]?.type ?? ''}, ${Math.round((stats.memUsed / stats.memTotal) * 100)}% in use`],
    ['System drive', `${formatBytes(stats.diskFree)} free of ${formatBytes(stats.diskTotal, 0)} on ${stats.systemDrive}`],
    ['Up since last restart', `${Math.round(stats.uptimeSec / 3600)} hours`],
  ])}`);

  if (findings?.length) {
    sections.push(
      `<h2>What Clearwise found</h2><ul class="findings">${findings
        .map((f) => `<li class="${f.level}"><strong>${esc(f.title)}</strong><br>${esc(f.explain)}</li>`)
        .join('')}</ul>`,
    );
  }

  sections.push(
    `<h2>Health</h2>${table([
      ['Antivirus', health.antivirus.filter((a) => a.active).map((a) => a.name).join(', ') || 'None active'],
      ['Boot time', health.boots?.[0] ? `${(health.boots[0].ms / 1000).toFixed(1)} s` : 'Needs administrator to read'],
      ['Battery', inv.battery ? `${Math.round((inv.battery.fullMwh / inv.battery.designMwh) * 100)}% of original capacity` : 'No battery'],
      ['Pending restart', health.pendingReboot.join(', ') || 'No'],
      ['Reliability (1-10)', health.stability?.toFixed(1) ?? ''],
      ['Devices with driver problems', health.problemDevices.map((d) => d.name).join(', ') || 'None'],
      ['Failed Windows updates (30 days)', health.failedUpdates.map((f) => `${f.title} ${f.code}`).join('; ') || 'None'],
      ['Page file', `${formatBytes(health.pagefileBytes)} (${health.pagefileAutomatic ? 'managed by Windows' : 'set by hand'})`],
    ])}`,
  );

  sections.push(
    `<h2>Drives</h2>${inv.disks
      .map((d) =>
        table([
          ['Drive', d.name],
          ['Type', `${d.media} ${d.bus}`],
          ['Size', formatBytes(d.size, 0)],
          ['Health', d.health],
          ['Volumes', d.volumes.map((v) => `${v.letter} ${formatBytes(v.free)} free of ${formatBytes(v.size, 0)}`).join(', ')],
        ]),
      )
      .join('')}`,
  );

  sections.push(
    `<h2>Hardware</h2>${table([
      ['Motherboard', `${inv.board.maker} ${inv.board.product}`],
      ['BIOS', `${inv.board.bios} (${inv.board.biosDate ? timeAgo(inv.board.biosDate) : 'date unknown'})`],
      ['Memory modules', inv.memory.modules.map((m) => `${formatBytes(m.size, 0)} ${m.maker} ${m.part} @ ${m.runningMts} MT/s`).join('; ')],
      ['Displays', inv.displays.map((d) => `${d.name} ${d.width}x${d.height} ${d.hz} Hz`).join('; ')],
      ['Network', inv.network.map((n) => n.chip).join('; ')],
      ['Audio', inv.audio.join('; ')],
      ['Camera', inv.cameras.join('; ')],
      ['Bluetooth', inv.bluetooth.join('; ')],
    ])}`,
  );

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PC report: ${esc(inv.system.model)}</title>
<style>
  :root { color-scheme: light; --accent: #2b66e4; --text: #15171c; --muted: #5b626e; --line: #e5e7eb; }
  body { font-family: 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; color: var(--text); background: #f3f4f6; margin: 0; padding: 32px 16px; }
  main { max-width: 860px; margin: 0 auto; background: #fff; border-radius: 16px; padding: 32px 36px; box-shadow: 0 0 0 1px rgba(15,23,42,.07), 0 8px 30px -12px rgba(15,23,42,.2); }
  h1 { margin: 0; font-size: 26px; letter-spacing: -0.02em; }
  .meta { color: var(--muted); margin: 6px 0 24px; }
  h2 { font-size: 16px; margin: 28px 0 10px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 14px; }
  th, td { text-align: left; padding: 8px 0; border-top: 1px solid var(--line); vertical-align: top; }
  th { width: 34%; color: var(--muted); font-weight: 500; padding-right: 16px; }
  .findings { padding: 0; list-style: none; }
  .findings li { padding: 10px 14px; border-radius: 10px; margin-bottom: 8px; background: #f6f7f9; font-size: 14px; line-height: 1.45; }
  .findings li.problem { background: #fff4e5; }
  footer { color: var(--muted); font-size: 12px; margin-top: 28px; }
  @media print { body { background: #fff; padding: 0; } main { box-shadow: none; } }
</style></head>
<body><main>
<h1>${esc(inv.system.family || inv.system.model)}</h1>
<p class="meta">PC report made with Clearwise on ${esc(now.toLocaleString())}</p>
${sections.join('\n')}
<footer>This report lists hardware and health details only. It contains no files, passwords or browsing history.</footer>
</main></body></html>`;

  const fileName = `PC report ${now.toISOString().slice(0, 10)}.html`;
  return { html, fileName };
}
