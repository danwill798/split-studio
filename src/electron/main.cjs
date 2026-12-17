const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

if (process.env.SPLIT_STUDIO_USER_DATA_DIR) {
  app.setPath('userData', process.env.SPLIT_STUDIO_USER_DATA_DIR);
}

// macOS 从 Finder / Dock 启动 GUI 应用时环境变量 PATH 仅含 /usr/bin:/bin，提前补齐 Homebrew 与常用路径
if (process.platform !== 'win32') {
  const extraDirs = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'];
  const curParts = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of extraDirs) {
    if (!curParts.includes(d)) curParts.push(d);
  }
  process.env.PATH = curParts.join(path.delimiter);
}

let mainWindow = null;
let stillWindow = null;
let serverHandle = null;
let boundOrigin = '';

function setupMacMenu() {
  if (process.platform !== 'darwin') return;
  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: '关于 Split Studio' },
        { type: 'separator' },
        { role: 'hide', label: '隐藏' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: '退出 Split Studio' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '刷新' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '切换全屏' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'close', label: '关闭窗口' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function configureRuntimeEnv() {
  const isPackaged = app.isPackaged;
  const resourcesDir = isPackaged
    ? process.resourcesPath
    : path.resolve(__dirname, '..');
  const exeDir = isPackaged
    ? path.dirname(app.getPath('exe'))
    : path.resolve(__dirname, '..');
  const userDataDir = app.getPath('userData');
  const cacheDir = path.join(userDataDir, 'cache');
  const defaultOutputDir = path.join(app.getPath('videos'), 'Split Studio');

  process.env.SPLIT_STUDIO_RESOURCES_DIR = resourcesDir;
  process.env.SPLIT_STUDIO_USER_DATA_DIR = userDataDir;
  process.env.SPLIT_STUDIO_CACHE_DIR = cacheDir;
  process.env.SPLIT_STUDIO_EXE_DIR = exeDir;
  process.env.SPLIT_STUDIO_DEFAULT_OUTPUT_DIR = defaultOutputDir;
  process.env.SPLIT_STUDIO_APP_VERSION = app.getVersion();
  process.env.SPLIT_STUDIO_PACKAGED = isPackaged ? '1' : '0';

  return { isPackaged, resourcesDir, exeDir, userDataDir, cacheDir, defaultOutputDir };
}

async function destroyStillWindow() {
  if (stillWindow && !stillWindow.isDestroyed()) {
    try {
      if (stillWindow.webContents.debugger.isAttached()) {
        stillWindow.webContents.debugger.detach();
      }
    } catch {
      // ignore
    }
    try {
      stillWindow.destroy();
    } catch {
      // ignore
    }
  }
  stillWindow = null;
}

async function ensureStillWindow(origin) {
  if (stillWindow && !stillWindow.isDestroyed()) {
    return stillWindow;
  }

  const win = new BrowserWindow({
    width: 1080,
    height: 1920,
    show: false,
    transparent: true,
    frame: false,
    enableLargerThanScreen: true,
    backgroundColor: '#00000000',
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  win.on('closed', () => {
    if (stillWindow === win) {
      stillWindow = null;
    }
  });

  await win.loadURL(`${origin}/still-renderer.html`);
  if (!win.webContents.debugger.isAttached()) {
    win.webContents.debugger.attach('1.3');
  }
  await win.webContents.debugger.sendCommand('Emulation.setDefaultBackgroundColorOverride', {
    color: { r: 0, g: 0, b: 0, a: 0 },
  });

  stillWindow = win;
  return win;
}

function createElectronStillRenderer() {
  return async (req) => {
    if (!boundOrigin) {
      throw new Error('Server origin not initialized');
    }
    const w = Math.max(16, Math.round(req.width || 1080));
    const h = Math.max(16, Math.round(req.height || 1920));

    try {
      const win = await ensureStillWindow(boundOrigin);
      await win.webContents.debugger.sendCommand('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 0, g: 0, b: 0, a: 0 },
      });
      await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        width: w,
        height: h,
        deviceScaleFactor: 1,
        mobile: false,
      });
      win.setSize(w, h);

      const serialized = JSON.stringify({
        kind: req.kind,
        width: w,
        height: h,
        payload: req.payload,
      });

      await win.webContents.executeJavaScript(`window.__renderStill(${serialized})`, true);

      const shot = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        clip: { x: 0, y: 0, width: w, height: h, scale: 1 },
      });
      return Buffer.from(shot.data, 'base64');
    } catch (err) {
      await destroyStillWindow();
      throw err;
    }
  };
}

async function createApp() {
  setupMacMenu();
  const envInfo = configureRuntimeEnv();

  const serverEntry = path.resolve(__dirname, '../dist-server/server.mjs');
  const distDir = path.resolve(__dirname, '../dist');
  const { startServer } = await import(pathToFileURL(serverEntry).href);

  const requestedPort = Number(process.env.SPLIT_STUDIO_PORT) || 0;
  serverHandle = await startServer({
    port: requestedPort,
    distDir,
    resourcesDir: envInfo.resourcesDir,
    stillRenderer: createElectronStillRenderer(),
  });
  boundOrigin = `http://127.0.0.1:${serverHandle.port}`;

  if (process.env.SPLIT_STUDIO_HEADLESS_TEST === '1') {
    console.log(`[Electron] Headless test mode active on ${boundOrigin}`);
    return;
  }

  const appIconPath = path.join(envInfo.resourcesDir, 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    title: `Split Studio v${app.getVersion()} - 批量上下分屏视频工具`,
    backgroundColor: '#090d16',
    autoHideMenuBar: true,
    ...(fs.existsSync(appIconPath) ? { icon: appIconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  let shown = false;
  const revealMaximized = () => {
    if (shown || !mainWindow || mainWindow.isDestroyed()) return;
    shown = true;
    mainWindow.maximize();
    mainWindow.show();
  };
  mainWindow.once('ready-to-show', revealMaximized);
  setTimeout(revealMaximized, 4000);

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.webContents.on('before-input-event', (event, input) => {
    const accel = input.control || input.meta;
    if (input.key === 'F12' || (accel && input.shift && input.key.toUpperCase() === 'I')) {
      mainWindow.webContents.toggleDevTools();
    }
    if (input.key === 'F5' || (accel && input.key.toUpperCase() === 'R')) {
      mainWindow.webContents.reloadIgnoringCache();
    }
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    let isLocalApp = false;
    if (typeof url === 'string' && boundOrigin) {
      try {
        isLocalApp = new URL(url).origin === boundOrigin;
      } catch {
        isLocalApp = false;
      }
    }
    if (!isLocalApp) {
      event.preventDefault();
    }
  });

  await mainWindow.loadURL(boundOrigin);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('dialog:openDirectories', async () => {
  if (!mainWindow) return [];
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'multiSelections'],
    title: '选择素材文件夹（可按住 Ctrl / Cmd / Shift 多选多个文件夹）',
  });
  if (result.canceled || result.filePaths.length === 0) {
    return [];
  }
  return result.filePaths;
});

ipcMain.handle('dialog:openDirectory', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: '选择素材文件夹',
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

const FILE_FILTERS = {
  video: [{ name: '视频文件', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] }],
  audio: [{ name: '音频文件', extensions: ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg'] }],
  image: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  media: [
    {
      name: '媒体文件',
      extensions: ['mp4', 'mov', 'mkv', 'webm', 'mp3', 'wav', 'aac', 'm4a', 'png', 'jpg', 'jpeg', 'webp'],
    },
  ],
  table: [{ name: '表格文件', extensions: ['xlsx', 'xls', 'csv', 'tsv'] }],
  executable:
    process.platform === 'win32'
      ? [{ name: '可执行文件', extensions: ['exe'] }]
      : [{ name: '所有文件', extensions: ['*'] }],
};

ipcMain.handle('dialog:openFiles', async (event, options = {}) => {
  if (!mainWindow) return [];
  const multiple = options.multiple !== false;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    title: options.title || (multiple ? '选择文件（可多选）' : '选择文件'),
    filters: [...(FILE_FILTERS[options.kind] || FILE_FILTERS.media), { name: '所有文件', extensions: ['*'] }],
  });
  if (result.canceled) return [];
  return [...result.filePaths].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );
});

ipcMain.handle('shell:openPath', async (event, targetPath) => {
  if (!targetPath || typeof targetPath !== 'string') return 'Invalid path';
  const trimmed = targetPath.trim().replace(/^"+|"+$/g, '').trim();
  if (!trimmed || /[\x00-\x1F]/.test(trimmed) || /^(\\\\|\/\/)/.test(trimmed)) {
    return 'Invalid or network path';
  }
  const resolved = path.resolve(trimmed);
  if (/^(\\\\|\/\/)/.test(resolved)) {
    return 'Invalid or network path';
  }
  try {
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return 'Invalid or non-directory path';
    }
  } catch {
    return 'Invalid or non-directory path';
  }
  return shell.openPath(resolved);
});

ipcMain.handle('app:openExternal', async (event, rawUrl) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  if (typeof rawUrl !== 'string' || rawUrl.length > 2048) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    await shell.openExternal(parsed.toString());
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('app:relaunch', () => {
  app.relaunch();
  app.exit(0);
});

app.whenReady().then(createApp).catch((err) => {
  console.error('[Electron] Startup failed:', err);
  app.quit();
});

app.on('will-quit', async () => {
  await destroyStillWindow();
  if (serverHandle) {
    try {
      await serverHandle.close();
    } catch {
      // ignore
    }
    serverHandle = null;
  }
});

app.on('window-all-closed', () => {
  if (process.env.SPLIT_STUDIO_HEADLESS_TEST === '1') return;
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (process.env.SPLIT_STUDIO_HEADLESS_TEST !== '1' && BrowserWindow.getAllWindows().length === 0) {
    createApp();
  }
});
