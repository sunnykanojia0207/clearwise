/**
 * Renders build/logo.svg to build/icon.png and build/logo-small.svg to
 * build/icon-small.png (1024 px) with Electron, so icons come from the SVGs. Run: npx electron scripts/make-icons.cjs
 * Then scripts/make-ico.py builds build/icon.ico (16-256 px) from the PNG.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const SIZE = 1024;
// Full logo, and a simplified one used for the 16-24 px icon sizes.
const JOBS = [
  ['logo.svg', 'icon.png'],
  ['logo-small.svg', 'icon-small.png'],
];

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: SIZE, height: SIZE, show: false, transparent: true, frame: false, useContentSize: true, enableLargerThanScreen: true, webPreferences: { offscreen: true } });
  win.setContentSize(SIZE, SIZE);
  win.webContents.setZoomFactor(1);
  for (const [src, dest] of JOBS) {
    const svg = fs.readFileSync(path.join(root, 'build', src), 'utf8');
    const html = `<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden;width:${SIZE}px;height:${SIZE}px">${svg.replace('<svg ', `<svg style="display:block;width:${SIZE}px;height:${SIZE}px" `)}</body></html>`;
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((r) => setTimeout(r, 500));
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE });
    const out = img.resize({ width: SIZE, height: SIZE, quality: 'best' });
    fs.writeFileSync(path.join(root, 'build', dest), out.toPNG());
    console.log(`wrote build/${dest}`, out.getSize());
  }
  app.quit();
});
