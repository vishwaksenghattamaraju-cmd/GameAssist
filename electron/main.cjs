const { app, BrowserWindow, ipcMain, dialog, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const crypto = require('crypto');

const { PythonBridge } = require('./pythonBridge.cjs');
const storage = require('./storage.cjs');

let mainWindow = null;
const bridge = new PythonBridge();

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#07090e',
    title: 'GameAssist – Smart Gaming Assistant',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: isDev,
    },
  });

  // Prevent arbitrary in-app navigation; open safe https links externally.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowedOrigin = isDev ? process.env.VITE_DEV_SERVER_URL : 'file://';
    if (!url.startsWith(allowedOrigin)) {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc() {
  // --- App utilities ---
  ipcMain.handle('app:getInfo', () => ({
    name: 'GameAssist',
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    dataDir: storage.getDataDir(),
    backendReady: bridge.ready,
    backendError: bridge.lastError,
  }));

  ipcMain.handle('app:openDataFolder', async () => {
    await shell.openPath(storage.getDataDir());
    return { ok: true };
  });

  ipcMain.handle('app:openExternal', async (_e, url) => {
    if (typeof url === 'string' && url.startsWith('https://')) {
      await shell.openExternal(url);
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('app:exportReport', async (_e, payload) => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export GameAssist System Report',
      defaultPath: `gameassist-report-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON Report', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf-8');
    return { ok: true, filePath: res.filePath };
  });

  ipcMain.handle('app:notify', (_e, { title, body }) => {
    const settings = storage.getSettings();
    if (!settings.notifications || !Notification.isSupported()) return { ok: false };
    try {
      new Notification({ title: String(title || 'GameAssist'), body: String(body || '') }).show();
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  // --- System monitoring via Python bridge ---
  ipcMain.handle('sys:getHardware', async (_e, { refresh } = {}) => {
    return bridge.request('get_hardware', { refresh: Boolean(refresh) }, 25000);
  });

  ipcMain.handle('sys:getMetrics', async () => {
    return bridge.request('get_metrics', {}, 12000);
  });

  ipcMain.handle('sys:getHistory', () => storage.getHistory());
  ipcMain.handle('sys:saveHistory', (_e, points) => storage.saveHistory(points));
  ipcMain.handle('sys:clearHistory', () => storage.clearHistory());

  // --- Process Monitor ---
  ipcMain.handle('proc:list', async (_e, opts = {}) => {
    return bridge.request(
      'get_processes',
      {
        limit: Number(opts.limit) || 120,
        sortBy: ['cpu', 'memory', 'name'].includes(opts.sortBy) ? opts.sortBy : 'cpu',
      },
      12000
    );
  });

  ipcMain.handle('proc:terminate', async (_e, opts = {}) => {
    if (!opts || opts.confirmed !== true) {
      return { ok: false, error: 'Explicit user confirmation is required.' };
    }
    return bridge.request(
      'terminate_process',
      { pid: Number(opts.pid), force: Boolean(opts.force), confirmed: true },
      10000
    );
  });

  // --- Game Compatibility ---
  ipcMain.handle('games:database', async () => bridge.request('get_games', {}, 10000));
  ipcMain.handle('games:checkCompatibility', async (_e, opts = {}) => {
    return bridge.request(
      'check_compatibility',
      { query: String(opts.query || ''), gameId: opts.gameId || null },
      12000
    );
  });

  // --- Analyzer & Assistant ---
  ipcMain.handle('ai:analyze', async () => bridge.request('analyze_performance', {}, 15000));
  ipcMain.handle('ai:ask', async (_e, { question }) => {
    const settings = storage.getSettings();
    return bridge.request(
      'ask_assistant',
      {
        question: String(question || '').slice(0, 2000),
        aiConfig: settings.externalAI,
      },
      25000
    );
  });

  // --- Personal Game Library ---
  ipcMain.handle('library:list', () => storage.getLibrary());

  ipcMain.handle('library:pickExe', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Game Executable',
      properties: ['openFile'],
      filters: [
        { name: 'Executables & Shortcuts', extensions: ['exe', 'lnk', 'bat'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const exePath = res.filePaths[0];
    let iconDataUrl = null;
    try {
      const icon = await app.getFileIcon(exePath, { size: 'large' });
      if (icon && !icon.isEmpty()) {
        iconDataUrl = icon.toDataURL();
      }
    } catch {
      iconDataUrl = null;
    }
    const baseName = path
      .basename(exePath, path.extname(exePath))
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    return { canceled: false, exePath, suggestedName: baseName, iconDataUrl };
  });

  ipcMain.handle('library:add', async (_e, game) => {
    const lib = storage.getLibrary();
    let iconDataUrl = game.iconDataUrl || null;
    if (!iconDataUrl && game.exePath && fs.existsSync(game.exePath)) {
      try {
        const icon = await app.getFileIcon(game.exePath, { size: 'large' });
        if (icon && !icon.isEmpty()) iconDataUrl = icon.toDataURL();
      } catch {
        // ignore
      }
    }
    const entry = {
      id: crypto.randomUUID(),
      name: String(game.name || 'Untitled Game').trim(),
      exePath: String(game.exePath || '').trim(),
      launchArgs: String(game.launchArgs || '').trim(),
      genre: String(game.genre || 'Game').trim(),
      iconDataUrl,
      notes: String(game.notes || '').trim(),
      profile: {
        targetFps: Number(game.profile?.targetFps) || 60,
        resolution: String(game.profile?.resolution || '1920x1080'),
        preset: String(game.profile?.preset || 'Balanced'),
        refreshIntervalMs: Number(game.profile?.refreshIntervalMs) || 1000,
        recordSession: game.profile?.recordSession !== false,
      },
      launchCount: 0,
      lastLaunchedAt: null,
      addedAt: new Date().toISOString(),
    };
    const next = [entry, ...lib];
    storage.saveLibrary(next);
    return { entry, library: next };
  });

  ipcMain.handle('library:update', async (_e, game) => {
    const lib = storage.getLibrary();
    const idx = lib.findIndex((g) => g.id === game.id);
    if (idx === -1) return { ok: false, error: 'Game profile not found.' };
    let iconDataUrl = game.iconDataUrl ?? lib[idx].iconDataUrl;
    if (game.exePath && game.exePath !== lib[idx].exePath && fs.existsSync(game.exePath)) {
      try {
        const icon = await app.getFileIcon(game.exePath, { size: 'large' });
        if (icon && !icon.isEmpty()) iconDataUrl = icon.toDataURL();
      } catch {
        // ignore
      }
    }
    lib[idx] = {
      ...lib[idx],
      name: String(game.name ?? lib[idx].name).trim(),
      exePath: String(game.exePath ?? lib[idx].exePath).trim(),
      launchArgs: String(game.launchArgs ?? lib[idx].launchArgs).trim(),
      genre: String(game.genre ?? lib[idx].genre).trim(),
      notes: String(game.notes ?? lib[idx].notes).trim(),
      iconDataUrl,
      profile: { ...lib[idx].profile, ...(game.profile || {}) },
    };
    storage.saveLibrary(lib);
    return { ok: true, entry: lib[idx], library: lib };
  });

  ipcMain.handle('library:remove', (_e, id) => {
    const lib = storage.getLibrary().filter((g) => g.id !== id);
    storage.saveLibrary(lib);
    return { ok: true, library: lib };
  });

  ipcMain.handle('library:launch', async (_e, id) => {
    const lib = storage.getLibrary();
    const game = lib.find((g) => g.id === id);
    if (!game) return { ok: false, error: 'Game profile not found.' };
    if (!game.exePath || !fs.existsSync(game.exePath)) {
      return {
        ok: false,
        error: `Executable not found: ${game.exePath || '(empty path)'}. Edit the profile to update the path.`,
      };
    }

    try {
      const stat = fs.statSync(game.exePath);
      if (!stat.isFile()) {
        return { ok: false, error: 'Selected launch path must point to a file, not a directory.' };
      }
      const ext = path.extname(game.exePath).toLowerCase();
      if (!['.exe', '.lnk', '.url', '.bat'].includes(ext)) {
        return { ok: false, error: `Unsupported executable type '${ext}'. Allowed: .exe, .lnk, .url, .bat.` };
      }
      if (ext === '.lnk' || ext === '.url') {
        const errMsg = await shell.openPath(game.exePath);
        if (errMsg) return { ok: false, error: errMsg };
      } else {
        const args = game.launchArgs ? game.launchArgs.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((s) => s.replace(/^"|"$/g, '')) || [] : [];
        const child = spawn(game.exePath, args, {
          cwd: path.dirname(game.exePath),
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
      }

      game.launchCount = (game.launchCount || 0) + 1;
      game.lastLaunchedAt = new Date().toISOString();
      storage.saveLibrary(lib);
      return { ok: true, game, library: lib };
    } catch (err) {
      return { ok: false, error: `Failed to launch ${game.name}: ${err.message}` };
    }
  });

  // --- Settings ---
  ipcMain.handle('settings:get', () => storage.getSettings());
  ipcMain.handle('settings:save', (_e, partial) => {
    const saved = storage.saveSettings(partial || {});
    try {
      if (typeof partial?.launchAtStartup === 'boolean' && app.isPackaged) {
        app.setLoginItemSettings({ openAtLogin: partial.launchAtStartup });
      }
    } catch {
      // ignore if unsupported in dev mode
    }
    return saved;
  });
  ipcMain.handle('settings:reset', () => storage.resetSettings());
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  // Pre-warm Python backend in the background (renderer handles loading state cleanly)
  bridge.start().catch(() => {
    // Error is surfaced through getInfo() and IPC requests
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  bridge.stop();
});

app.on('window-all-closed', () => {
  bridge.stop();
  if (process.platform !== 'darwin') app.quit();
});
