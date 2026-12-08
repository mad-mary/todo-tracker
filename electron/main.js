const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, screen, nativeImage, Notification } = require('electron');
const secrets = require('./secrets');
const { createClient, parsePageId } = require('./notion');
const { ensureDatabases, checkPage, runSync } = require('./sync');

const ROOT = path.join(__dirname, '..');
// 개발용: 별도 데이터 폴더로 실행(실제 앱 데이터와 섞이지 않게)
if (process.env.TODO_TRACKER_USER_DATA) app.setPath('userData', process.env.TODO_TRACKER_USER_DATA);
const FULL_SYNC_EVERY_MS = 30 * 60 * 1000; // 노션에서 지운 항목은 전체 동기화 때만 알 수 있다

let win = null;
let chain = Promise.resolve();
let lastFullAt = 0;
let flushed = false;
let quitting = false;
let closeTimer = null; // ⌘Q 등으로 앱 종료 중이면 창을 닫은 뒤 앱도 끝낸다

const dataDir = () => app.getPath('userData');
const configPath = () => path.join(dataDir(), 'notion-config.json');
const statePath = () => path.join(dataDir(), 'notion-sync-state.json');
const windowStatePath = () => path.join(dataDir(), 'window-state.json');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, value) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const loadConfig = () => readJson(configPath(), {});
const loadSyncState = () => readJson(statePath(), { items: {}, lastPullAt: null });

async function status() {
  const config = loadConfig();
  const hasToken = Boolean(await secrets.loadToken(dataDir()));
  return {
    hasToken,
    pageId: config.pageId || null,
    pageTitle: config.pageTitle || '',
    connected: hasToken && Boolean(config.pageId && config.dbIds),
  };
}

async function connect({ token, pageInput }) {
  if (token) await secrets.saveToken(dataDir(), token.trim());
  const saved = await secrets.loadToken(dataDir());
  if (!saved) return { ok: false, message: '노션 토큰을 입력해 주세요.' };
  const config = loadConfig();
  const pageId = pageInput ? parsePageId(pageInput) : config.pageId;
  if (!pageId) return { ok: false, message: '노션 페이지 주소를 확인해 주세요.' };
  const client = createClient({ token: saved });
  try {
    const { title } = await checkPage(client, pageId);
    const samePage = config.pageId === pageId;
    const dbIds = await ensureDatabases(client, pageId, samePage ? config.dbIds || {} : {});
    if (!samePage) {
      // 다른 페이지로 바꾸면 기록을 비우고 전체 동기화부터 다시 한다(내용이 같은 페이지는 자동으로 다시 연결됨)
      writeJson(statePath(), { items: {}, lastPullAt: null });
    }
    writeJson(configPath(), { pageId, pageTitle: title, dbIds });
    lastFullAt = 0;
    return { ok: true, title };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

function disconnect() {
  secrets.clearToken(dataDir());
  fs.rmSync(configPath(), { force: true });
  fs.rmSync(statePath(), { force: true });
  return { ok: true };
}

async function syncOnce(snapshot, opts = {}) {
  const config = loadConfig();
  const token = await secrets.loadToken(dataDir());
  if (!token || !config.dbIds) return { ok: false, message: '노션에 연결되어 있지 않아요.' };
  const full = Boolean(opts.full) || Date.now() - lastFullAt > FULL_SYNC_EVERY_MS;
  try {
    const result = await runSync({
      client: createClient({ token }),
      dbIds: config.dbIds,
      state: loadSyncState(),
      snapshot,
      full,
    });
    writeJson(statePath(), result.state);
    if (full) lastFullAt = Date.now();
    return { ok: true, changes: result.changes, stats: result.stats, full };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

// 동기화는 한 번에 하나씩
function sync(snapshot, opts) {
  const run = chain.then(() => syncOnce(snapshot, opts));
  chain = run.catch(() => {});
  return run;
}

async function importJson() {
  const res = await dialog.showOpenDialog(win, {
    title: '가져올 데이터(JSON) 선택',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8')) };
  } catch {
    return { ok: false, message: 'JSON 파일을 읽을 수 없어요.' };
  }
}

// 창 크기·위치 기억. 저장된 위치가 지금 연결된 화면 밖이면 기본 위치로
function loadWindowBounds() {
  const saved = readJson(windowStatePath(), null);
  const base = { width: 1280, height: 860 };
  if (!saved || !saved.width || !saved.height) return base;
  const visible = screen.getAllDisplays().some(({ workArea: a }) =>
    saved.x >= a.x - 50 && saved.y >= a.y - 50 && saved.x + 100 <= a.x + a.width && saved.y + 50 <= a.y + a.height);
  return visible ? saved : { width: saved.width, height: saved.height };
}

function saveWindowBounds() {
  if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
  try { writeJson(windowStatePath(), win.getNormalBounds()); } catch { /* 저장 실패는 무시 */ }
}

// 메뉴 단축키 → 렌더러 명령
function sendCommand(name) {
  if (win && !win.isDestroyed()) win.webContents.send('app:command', name);
}

function showWindow() {
  if (!win || win.isDestroyed()) { flushed = false; createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// 알림은 메인 프로세스에서 띄운다: 창이 숨어 있어도 누르면 창을 띄우고 렌더러에 알려준다
const liveNotifications = new Set();
ipcMain.on('app:notify', (_e, { id, title, body }) => {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: false });
  liveNotifications.add(n);
  const done = () => liveNotifications.delete(n);
  n.on('click', () => {
    done();
    showWindow();
    if (win && !win.isDestroyed()) win.webContents.send('app:notification-click', id);
  });
  n.on('close', done);
  n.show();
});

// 로그인 시 자동 실행
ipcMain.handle('app:login-item', (_e, value) => {
  if (!app.isPackaged) return { supported: false, openAtLogin: false };
  if (typeof value === 'boolean') app.setLoginItemSettings({ openAtLogin: value, openAsHidden: true });
  return { supported: true, openAtLogin: app.getLoginItemSettings().openAtLogin };
});

function buildMenu() {
  const cmd = (label, accelerator, name) => ({ label, accelerator, click: () => sendCommand(name) });
  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: 'todo-tracker 정보' },
        { type: 'separator' },
        cmd('설정…', 'CmdOrCtrl+,', 'settings'),
        { type: 'separator' },
        { role: 'hide', label: '가리기' },
        { role: 'hideOthers', label: '다른 앱 가리기' },
        { type: 'separator' },
        { role: 'quit', label: '종료' },
      ],
    },
    {
      label: '할일',
      submenu: [
        cmd('새 할일', 'CmdOrCtrl+N', 'new-task'),
        cmd('새 생각 기록', 'CmdOrCtrl+Shift+N', 'new-thought'),
        { type: 'separator' },
        cmd('이전 날', 'CmdOrCtrl+[', 'prev-day'),
        cmd('다음 날', 'CmdOrCtrl+]', 'next-day'),
        cmd('오늘로', 'CmdOrCtrl+T', 'today'),
        { type: 'separator' },
        cmd('오늘 마무리…', 'CmdOrCtrl+Shift+E', 'wrap-up'),
        { type: 'separator' },
        cmd('지금 동기화', 'CmdOrCtrl+R', 'sync'),
      ],
    },
    { role: 'editMenu', label: '편집' },
    {
      label: '보기',
      submenu: [
        cmd('할일', 'CmdOrCtrl+1', 'view-daily'),
        cmd('매일습관', 'CmdOrCtrl+2', 'view-calendar'),
        cmd('매일생각', 'CmdOrCtrl+3', 'view-diary'),
        cmd('포트폴리오', 'CmdOrCtrl+4', 'view-weekly'),
        { type: 'separator' },
        { role: 'togglefullscreen', label: '전체 화면' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools', label: '개발자 도구' }]),
      ],
    },
    { role: 'windowMenu', label: '윈도우' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    ...loadWindowBounds(),
    minWidth: 380,
    minHeight: 500,
    title: 'todo-tracker',
    backgroundColor: '#121212',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false, // 창을 숨겨도 알림 타이머가 늦어지지 않게
    },
  });
  win.loadFile(path.join(ROOT, 'index.html'));

  let boundsTimer = null;
  const queueSave = () => { clearTimeout(boundsTimer); boundsTimer = setTimeout(saveWindowBounds, 400); };
  win.on('resize', queueSave);
  win.on('move', queueSave);

  // 바깥 링크는 기본 브라우저로
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:')) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });

  // 닫기 전에 아직 안 올린 변경을 노션에 올린다(최대 8초)
  win.on('close', (e) => {
    saveWindowBounds();
    // 종료(⌘Q)가 아니면 창만 숨기고 백그라운드에서 계속 돈다(알림용)
    if (!quitting && process.platform === 'darwin' && !process.env.TODO_TRACKER_SMOKE) {
      e.preventDefault();
      win.hide();
      return;
    }
    if (flushed || process.env.TODO_TRACKER_NO_FLUSH) return;
    e.preventDefault();
    win.webContents.send('cloud:flush');
    closeTimer = setTimeout(finishClose, 8000);
  });
  win.on('closed', () => { win = null; });

  // 개발용: TODO_TRACKER_SMOKE=<png 경로> 면 로드 후 상태를 출력하고 화면을 저장한 뒤 종료
  if (process.env.TODO_TRACKER_SMOKE) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1500));
      const info = await win.webContents.executeJavaScript(process.env.TODO_TRACKER_SMOKE_JS || `JSON.stringify({
        cloud: !!window.todoCloud, app: !!window.app, connected: window.app && window.app.cloudConnected,
        todos: window.app && Object.values(window.app.todos).flat().length,
        modal: !!document.getElementById('notionSettingsModal'), title: document.title })`);
      process.stdout.write(`[smoke] ${info}\n`);
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.TODO_TRACKER_SMOKE, img.toPNG());
      flushed = true;
      app.exit(0);
    });
  }

  if (process.env.TODO_TRACKER_DEBUG) {
    win.webContents.on('console-message', (event) => {
      process.stdout.write(`[renderer] ${event.message}\n`);
    });
  }
}

ipcMain.handle('cloud:status', () => status());
ipcMain.handle('cloud:connect', (_e, payload) => connect(payload || {}));
ipcMain.handle('cloud:disconnect', () => disconnect());
ipcMain.handle('cloud:sync', (_e, snapshot, opts) => sync(snapshot, opts));
ipcMain.handle('cloud:import-json', () => importJson());
function finishClose() {
  clearTimeout(closeTimer);
  if (flushed) return;
  flushed = true;
  if (win && !win.isDestroyed()) win.close();
  if (quitting) app.quit();
}
ipcMain.on('cloud:flushed', finishClose);
app.on('before-quit', () => { quitting = true; });

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(() => {
    buildMenu();
    if (process.platform === 'darwin' && !app.isPackaged) {
      const icon = nativeImage.createFromPath(path.join(ROOT, 'build', 'icon.png'));
      if (!icon.isEmpty()) app.dock.setIcon(icon);
    }
    createWindow();
    app.on('activate', () => showWindow());
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
