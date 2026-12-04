import { nativeTheme, type BrowserWindow } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * Development-only screenshot tour, enabled by CLEARWISE_TOUR=<folder>.
 * Clicks through every page and triggers only read-only actions (scans,
 * tests). It never presses a clean, delete, or change button.
 */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runTour(win: BrowserWindow, dir: string) {
  await fs.mkdir(dir, { recursive: true });
  // Collect every renderer warning/error and crash so the run doubles as an E2E check.
  const problems: string[] = [];
  let current = 'start';
  win.webContents.on('console-message', (e) => {
    const ev = e as unknown as { level: string | number; message: string; sourceId?: string; lineNumber?: number };
    const lvl = String(ev.level);
    if (lvl === 'warning' || lvl === 'error' || lvl === '2' || lvl === '3') problems.push(`[${current}] ${lvl}: ${ev.message} (${ev.sourceId ?? ''}:${ev.lineNumber ?? ''})`);
  });
  win.webContents.on('render-process-gone', (_e, d) => problems.push(`[${current}] renderer gone: ${d.reason}`));
  const flush = () => fs.writeFile(path.join(dir, 'problems.txt'), problems.join('\n') || 'none');
  process.on('unhandledRejection', (r) => problems.push(`[${current}] main unhandledRejection: ${String(r)}`));
  const js = (code: string) => win.webContents.executeJavaScript(code);
  const nav = (label: string) => (current = label, js(`[...document.querySelectorAll('.nav-item')].find(b => b.textContent.includes(${JSON.stringify(label)}))?.click()`));
  const clickButton = (text: string) =>
    js(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)}) && !b.disabled); b?.click(); return !!b; })()`);
  const waitFor = async (expr: string, timeout: number) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await js(expr)) return true;
      await sleep(500);
    }
    return false;
  };
  // Full-page capture through the DevTools protocol: always renders a fresh frame.
  const dbg = win.webContents.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  const shot = async (name: string, fullPage = false) => {
    // A window behind others may hand back its last frame; force a repaint first.
    win.webContents.invalidate();
    await sleep(400);
    let cssKey: string | null = null;
    if (fullPage) {
      cssKey = await win.webContents.insertCSS(
        'html,body,#root,.app{height:auto!important;overflow:visible!important}.scroll{overflow:visible!important}.main{min-height:100vh}.sidebar{position:sticky;top:0;height:100vh}',
      );
      await sleep(300);
    }
    const metrics = (await Promise.race([dbg.sendCommand('Page.getLayoutMetrics'), new Promise((r) => setTimeout(() => r({ cssContentSize: { width: 1200, height: 800 } }), 10_000))])) as { cssContentSize: { width: number; height: number } };
    const { width, height } = metrics.cssContentSize;
    const timeout = <T,>(pr: Promise<T>, ms: number) => Promise.race([pr, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('capture timeout')), ms))]);
    const res = (await timeout(dbg.sendCommand('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: fullPage,
      clip: { x: 0, y: 0, width, height: fullPage ? Math.min(height, 5000) : win.getContentSize()[1], scale: 1 },
    }), 20_000).catch(async () => ({ data: (await win.webContents.capturePage()).toPNG().toString('base64') }))) as { data: string };
    await fs.writeFile(path.join(dir, `${name}.png`), Buffer.from(res.data, 'base64'));
    if (cssKey) await win.webContents.removeInsertedCSS(cssKey);
    console.log(`[tour] ${name}`);
  };

  await sleep(2500);
  // Chromium pauses animations in a window hidden behind others, which left
  // fading sections invisible in captures. Screenshots show final states.
  await win.webContents.insertCSS('*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important}');
  const only = process.env.CLEARWISE_TOUR_ONLY;
  if (only) {
    // Selected pages: CLEARWISE_TOUR_ONLY="Storage,Privacy". "Check" runs Check my PC first.
    for (const page of only.split(',')) {
      if (page === 'Palette') {
        await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))`);
        await sleep(400);
        await js(`(() => { const i = document.querySelector('.palette input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'battery'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await sleep(600);
        await shot('only-palette');
        await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))`);
        continue;
      }
      if (page.includes('>')) {
        // "Big files>Find large files~Search again": open page, press a read-only
        // button, wait until the text appears (or 5 min), then capture.
        const [label, rest] = page.split('>');
        const [button, until] = rest.split('~');
        await nav(label);
        await sleep(1200);
        // Buttons are often disabled until the page has loaded what they need.
        await waitFor(`[...document.querySelectorAll('.page-slot:not([hidden]) button')].some(b => b.textContent.trim().startsWith(${JSON.stringify(button)}) && !b.disabled)`, 30_000);
        const pressed = await clickButton(button);
        if (!pressed) problems.push(`[${label}] button not found: ${button}`);
        const ok = until ? await waitFor(`document.body.innerText.includes(${JSON.stringify(until)})`, 300_000) : (await sleep(8000), true);
        if (!ok) problems.push(`[${label}] never showed: ${until}`);
        await sleep(1200);
        await shot(`act-${label.toLowerCase().replace(/\W+/g, '-')}`);
        continue;
      }
      if (page === 'Perf') {
        // Startup timing as the renderer saw it: script parse/run, first paint, Home ready.
        const r = await js(`(() => {
          const n = performance.getEntriesByType('navigation')[0];
          const fcp = performance.getEntriesByName('first-contentful-paint')[0];
          const scripts = performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.js')).map((e) => Math.round(e.transferSize || e.encodedBodySize || 0));
          return JSON.stringify({ domInteractive: Math.round(n.domInteractive), domContentLoaded: Math.round(n.domContentLoadedEventEnd), firstPaint: Math.round(fcp ? fcp.startTime : -1), homeReady: Math.round(window.__cwHomeReady || -1), jsKB: Math.round(scripts.reduce((a, b) => a + b, 0) / 1024), jsFiles: scripts.length });
        })()`);
        problems.push(`[perf] ${r}`);
        continue;
      }
      if (page.startsWith('Wait ')) {
        // "Wait 60": idle like a person reading Home, letting background warm-up run.
        await sleep(Number(page.slice(5)) * 1000);
        continue;
      }
      if (page === 'Timing') {
        // Times each read-only data call a page makes on first open, one after another.
        const calls = ['system.stats()', 'startup.list()', 'network.status()', 'network.safetyCheck()', 'apps.list()', 'privacy.list()', 'system.health(false)', 'system.powerPlans()', 'system.hibernation()', 'system.visualEffects()', 'system.autoClean()', 'system.recycleBinSize()', 'gpu.snapshot()', 'hardware.inventory()', 'hardware.sensors()', 'hardware.laptopStatus()', 'storage.overview()', 'browsers.report()', 'updates.history()', 'system.activity()', 'system.activity()', 'system.processes()', 'junk.list()'];
        let total = 0;
        for (const c of calls) {
          const ms = await js(`(async () => { const t = performance.now(); try { await window.clearwise.${c}; } catch (e) { return -1; } return Math.round(performance.now() - t); })()`);
          problems.push(`[timing] ${c.padEnd(26)} ${ms} ms`);
          if (ms > 0) total += ms;
        }
        problems.push(`[timing] TOTAL ${total} ms`);
        continue;
      }
      if (page === 'Sensors') {
        // Calls the live-sensor API directly and logs the result or the error.
        const r = await js(`window.clearwise.hardware.sensors().then((r) => 'OK ' + JSON.stringify(r).slice(-500), (e) => 'ERR ' + String(e && e.message || e))`);
        problems.push(`[sensors] ${r}`);
        continue;
      }
      if (page === 'Keepalive') {
        // Start Check my PC, switch away mid-check, come back: it must still be running or finished.
        await nav('Home');
        await sleep(1500);
        await clickButton('Check my PC');
        await sleep(2500);
        await nav('Junk files');
        await sleep(4000);
        await nav('Home');
        await sleep(800);
        const state = await js(`(() => { const t = document.querySelector('.page-slot:not([hidden])')?.innerText ?? ''; return t.includes('Check again') ? 'finished' : t.includes('Is your PC running well') ? 'RESET' : 'running'; })()`);
        problems.push(`[keepalive] after switching pages the check was: ${state}`);
        await shot('keepalive-home');
        continue;
      }
      if (page === 'Error test') {
        await js(`console.error('clearwise-e2e-probe')`);
        await sleep(300);
        continue;
      }
      if (page === 'Light' || page === 'Dark') {
        nativeTheme.themeSource = page === 'Light' ? 'light' : 'dark';
        await sleep(800);
        continue;
      }
      if (page.startsWith('Scrolled ')) {
        // "Scrolled Hardware": opens the page, scrolls down, captures the frosted toolbar.
        await nav(page.slice(9));
        await sleep(3000);
        // Wait for live readings (Hardware) instead of a fixed time; busy PCs are slow.
        await waitFor(
          page.endsWith('Hardware')
            ? `!!document.querySelector('.fan-list') || /\\d+ ?% busy/.test(document.querySelector('.hw-live')?.textContent ?? '')`
            : 'true',
          120_000,
        );
        await sleep(2500);
        await js(`document.querySelector('.page-slot:not([hidden]) .scroll')?.scrollTo({ top: 420 })`);
        await sleep(700);
        await shot(`only-scrolled-${page.slice(9).toLowerCase().replace(/\W+/g, '-')}`);
        continue;
      }
      if (page === 'Check') {
        await nav('Home');
        await clickButton('Check my PC');
        await waitFor(`document.body.innerText.includes('Check again')`, 300_000);
        await sleep(1500);
        await shot('only-check', true);
        continue;
      }
      await nav(page);
      await sleep(page === 'Storage' ? 45_000 : page === 'Hardware' ? 25_000 : 12_000);
      // CLEARWISE_TOUR_VIEWPORT=1 captures only the visible window, as a person sees it.
      await shot(`only-${page.toLowerCase().replace(/\W+/g, '-')}`, !process.env.CLEARWISE_TOUR_VIEWPORT);
    }
    await flush();
    return;
  }
  await shot('01-home-idle');
  await clickButton('Check my PC');
  await sleep(2500);
  await shot('02-home-checking');
  await waitFor(`document.body.innerText.includes('Check again')`, 240_000);
  await sleep(1200);
  await shot('03-home-results', true);

  await nav('Junk files');
  await sleep(800);
  await js(`[...document.querySelectorAll('.disclosure')].slice(0, 1).forEach(b => b.click())`);
  await sleep(600);
  await shot('04-junk', true);

  await nav('Big files');
  await sleep(500);
  await clickButton('Find large files');
  await waitFor(`document.body.innerText.includes('Search again')`, 300_000);
  await sleep(800);
  await shot('05-bigfiles', true);

  await nav('Duplicate files');
  await sleep(500);
  await clickButton('Find');
  await waitFor(`document.body.innerText.includes('Search again')`, 300_000);
  await sleep(800);
  await shot('06-duplicates', true);

  await nav('Apps');
  await waitFor(`document.body.innerText.includes('Uninstall')`, 90_000);
  await waitFor(`!document.querySelector('[aria-label="Checking for updates"]')`, 120_000);
  await sleep(800);
  await shot('07-apps');

  await nav('running');
  await waitFor(`document.body.innerText.includes('Where your memory is going')`, 60_000);
  await sleep(800);
  await js(`document.querySelector('.row-block .row.clickable')?.click()`);
  await sleep(600);
  await shot('08-running', true);

  await nav('Startup apps');
  await waitFor(`document.body.innerText.includes('start with Windows')`, 60_000);
  await sleep(600);
  await shot('09-startup');

  await nav('Internet');
  await waitFor(`!!document.querySelector('.kv') || document.body.innerText.includes('Not connected')`, 30_000);
  await sleep(1500);
  await shot('10-internet', true);

  await nav('Speed');
  await waitFor(`document.body.innerText.includes('Boot time')`, 60_000);
  await sleep(1500);
  await shot('11-speed', true);

  await nav('Privacy');
  await waitFor(`document.body.innerText.includes('protections on')`, 60_000);
  await sleep(600);
  await shot('12-privacy', true);

  await js(`document.querySelector('.adv-toggle .switch')?.click()`);
  await sleep(400);
  await nav('Developer files');
  await sleep(500);
  await clickButton('Find folders');
  await waitFor(`!!document.querySelector('.segmented') || document.body.innerText.includes('No project junk')`, 300_000);
  await sleep(1500);
  await shot('13-developer', true);
  await js(`document.querySelector('.adv-toggle .switch')?.click()`);

  // Pages added after the first tour.
  await nav('Storage');
  await waitFor(`!document.body.innerText.includes('Measuring your folders')`, 120_000);
  await sleep(1500);
  await shot('16-storage', true);

  await nav('Graphics');
  await sleep(6000);
  await shot('17-graphics', true);

  await nav('Windows updates');
  await sleep(1500);
  await clickButton('Check for updates');
  await waitFor(`document.body.innerText.includes('Check again') || document.body.innerText.includes("Couldn't check")`, 240_000);
  await sleep(1000);
  await shot('18-updates', true);

  await nav('Hardware');
  await waitFor(`document.body.innerText.includes('Components')`, 90_000);
  await sleep(4000);
  await shot('19-hardware', true);

  await nav('Settings');
  await sleep(1500);
  await shot('20-settings', true);

  current = 'palette';
  await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))`);
  await sleep(500);
  await js(`(() => { const i = document.querySelector('.palette input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'wifi'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(600);
  await shot('21-palette');
  await js(`document.querySelector('.palette input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  await sleep(1500);
  await shot('22-palette-opened');

  nativeTheme.themeSource = 'light';
  await nav('Home');
  await sleep(1500);
  await shot('14-home-light', true);
  await nav('Privacy');
  await sleep(1500);
  await shot('15-privacy-light');
  nativeTheme.themeSource = 'system';
  await flush();
  console.log('[tour] done');
}
