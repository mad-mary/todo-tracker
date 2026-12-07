// build/icon.svg → build/icon.png(1024). 실행: npm run icon
const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow } = require('electron');

const root = path.join(__dirname, '..');

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(root, 'build', 'icon.svg'), 'utf8');
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  await win.loadURL(`data:text/html,<style>html,body{margin:0;background:transparent}svg{display:block}</style>${encodeURIComponent(svg)}`);
  await new Promise((r) => setTimeout(r, 300));
  const image = await win.webContents.capturePage();
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), image.resize({ width: 1024, height: 1024 }).toPNG());
  win.destroy();
  app.quit();
});
