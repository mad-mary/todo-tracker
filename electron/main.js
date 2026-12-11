const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, screen, nativeImage, Notification } = require('electron');
const secrets = require('./secrets');
const { createClient, parsePageId } = require('./notion');
const { ensureDatabases, checkPage, runSync } = require('./sync');
const calendar = require('./calendar');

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

// 구글 캘린더(비공개 iCal 주소, 암호화 저장). 마지막으로 받은 캘린더도 암호화해 둔다
const CAL_FILE = 'calendar-ical.bin';
const CAL_CACHE_FILE = 'calendar-cache.bin';
calendar.setStore({
  load: () => secrets.loadSecret(dataDir(), CAL_CACHE_FILE),
  save: (text) => secrets.saveSecret(dataDir(), CAL_CACHE_FILE, text),
});
// 일정 출처: 'mac'(맥 캘린더 앱) 또는 'ical'(비공개 iCal 주소)
const calConfigPath = () => path.join(dataDir(), 'calendar-config.json');
function readCalConfig() {
  try { return JSON.parse(fs.readFileSync(calConfigPath(), 'utf8')); } catch { return {}; }
}
function writeCalConfig(cfg) { fs.writeFileSync(calConfigPath(), JSON.stringify(cfg, null, 2), { mode: 0o600 }); }

const { execFile } = require('node:child_process');
const helperPath = () => (app.isPackaged
  ? path.join(process.resourcesPath, 'cal-helper')
  : path.join(ROOT, 'build', 'bin', 'cal-helper'));
function runHelper(args, timeout = 20000) {
  return new Promise((resolve) => {
    execFile(helperPath(), args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      try { resolve(JSON.parse(String(stdout).trim().split('\n').pop())); }
      catch { resolve({ status: 'error', error: err ? err.message : '맥 캘린더를 읽지 못했어요' }); }
    });
  });
}
const MAC_DENIED = '맥 캘린더 접근이 꺼져 있어요. 시스템 설정 → 개인정보 보호 및 보안 → 캘린더에서 todo-tracker를 켜요.';
const macError = (r) => (r.status === 'error' ? r.error : r.status === 'notDetermined' ? '"맥 캘린더 연결"을 눌러 접근을 허용해요.' : MAC_DENIED);

ipcMain.handle('cal:status', async () => {
  const cfg = readCalConfig();
  if (cfg.source === 'mac') {
    const r = await runHelper(['status']);
    return { connected: true, source: 'mac', macStatus: r.status };
  }
  return { connected: Boolean(await secrets.loadSecret(dataDir(), CAL_FILE)), source: 'ical' };
});
ipcMain.handle('cal:mac-connect', async () => {
  const r = await runHelper(['request'], 130000);
  if (r.status !== 'authorized') return { ok: false, status: r.status, error: macError(r) === MAC_DENIED ? MAC_DENIED : macError(r) };
  const list = await runHelper(['calendars']);
  const cfg = readCalConfig();
  const calendars = list.calendars || [];
  const ids = cfg.source === 'mac' && Array.isArray(cfg.calendars)
    ? cfg.calendars
    : calendars.filter((c) => !c.subscribed).map((c) => c.id);
  writeCalConfig({ source: 'mac', calendars: ids });
  return { ok: true, calendars, selected: ids };
});
ipcMain.handle('cal:mac-calendars', async () => {
  const list = await runHelper(['calendars']);
  return { ok: list.status === 'authorized', calendars: list.calendars || [], selected: readCalConfig().calendars || [] };
});
ipcMain.handle('cal:set-calendars', (_e, ids) => {
  const cfg = readCalConfig();
  writeCalConfig({ ...cfg, calendars: Array.isArray(ids) ? ids : [] });
  return { ok: true };
});
ipcMain.handle('cal:connect', async (_e, rawUrl) => {
  const url = calendar.validateUrl(rawUrl);
  if (!url) return { ok: false, error: 'https로 시작하는 iCal 주소를 붙여넣어요.' };
  calendar.clearCache();
  secrets.clearSecret(dataDir(), CAL_CACHE_FILE);
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = new Date(from.getTime() + 7 * 86400000);
  try {
    const r = await calendar.loadEvents(url, from, to, true);
    await secrets.saveSecret(dataDir(), CAL_FILE, url);
    writeCalConfig({ source: 'ical' });
    return { ok: true, weekCount: r.events.length };
  } catch (err) {
    // 구글이 잠시 막은 경우(429)는 주소를 저장해 두고 나중에 다시 시도한다
    if (err.status === 429 && /google\.com$/.test(new URL(url).hostname)) {
      await secrets.saveSecret(dataDir(), CAL_FILE, url);
      writeCalConfig({ source: 'ical' });
      return { ok: true, pending: true, error: err.message };
    }
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('cal:disconnect', () => {
  secrets.clearSecret(dataDir(), CAL_FILE);
  secrets.clearSecret(dataDir(), CAL_CACHE_FILE);
  calendar.clearCache();
  fs.rmSync(calConfigPath(), { force: true });
  return { ok: true };
});
ipcMain.handle('cal:events', async (_e, fromIso, toIso, fresh) => {
  const cfg = readCalConfig();
  if (cfg.source === 'mac') {
    const ids = Array.isArray(cfg.calendars) ? cfg.calendars : [];
    if (!ids.length) return { ok: true, connected: true, source: 'mac', events: [], error: '가져올 캘린더를 하나 이상 골라요.' };
    const r = await runHelper(['events', fromIso, toIso, ids.join(',')]);
    if (r.status !== 'authorized') return { ok: false, connected: true, source: 'mac', error: macError(r), events: [] };
    return { ok: true, connected: true, source: 'mac', events: r.events || [] };
  }
  const url = await secrets.loadSecret(dataDir(), CAL_FILE);
  if (!url) return { ok: false, connected: false, events: [] };
  try {
    const r = await calendar.loadEvents(url, new Date(fromIso), new Date(toIso), Boolean(fresh));
    return { ok: true, connected: true, events: r.events, error: r.error, stale: r.stale };
  } catch (err) {
    return { ok: false, connected: true, error: err.message, events: [] };
  }
});

// 로그인 시 자동 실행
// Claude 작업 요약 받은함: inbox/claude-YYYY-MM-DD.json 을 읽어 넘기고 done/으로 옮긴다
ipcMain.handle('inbox:take', async () => {
  const dir = path.join(dataDir(), 'inbox');
  const done = path.join(dir, 'done');
  let names = [];
  try { names = await fs.promises.readdir(dir); } catch { return []; }
  const out = [];
  for (const name of names.filter((n) => /^claude-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort()) {
    const file = path.join(dir, name);
    try {
      const data = JSON.parse(await fs.promises.readFile(file, 'utf8'));
      const date = name.slice(7, 17);
      const items = (Array.isArray(data.items) ? data.items : []).slice(0, 20)
        .map((i) => ({ project: String(i.project || '').slice(0, 60), summary: String(i.summary || '').slice(0, 500) }))
        .filter((i) => i.project && i.summary);
      out.push({ date, generatedAt: String(data.generatedAt || ''), items });
      await fs.promises.mkdir(done, { recursive: true });
      await fs.promises.rename(file, path.join(done, name));
    } catch { /* 쓰는 중이거나 깨진 파일은 다음에 다시 본다 */ }
  }
  return out;
});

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
        cmd('집중 화면', 'CmdOrCtrl+Shift+F', 'focus-screen'),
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
