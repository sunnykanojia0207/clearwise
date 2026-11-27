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
  const js = (code: string) => win.webContents.executeJavaScript(code);
  const nav = (label: string) => js(`[...document.querySelectorAll('.nav-item')].find(b => b.textContent.includes(${JSON.stringify(label)}))?.click()`);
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
      await shot(`only-${page.toLowerCase().replace(/\W+/g, '-')}`, true);
    }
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

  nativeTheme.themeSource = 'light';
  await nav('Home');
  await sleep(1500);
  await shot('14-home-light', true);
  await nav('Privacy');
  await sleep(1500);
  await shot('15-privacy-light');
  nativeTheme.themeSource = 'system';
  console.log('[tour] done');
}
