import { app, shell, BrowserWindow, ipcMain, Tray, Menu, nativeImage } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { HidService } from './hid-service';
import { AgentController } from './agent-controller';
import {
  isLinuxAutostartEnabled,
  resolveAutostartLaunch,
  setLinuxAutostartEnabled,
  type AutostartLaunch,
} from './autostart';
import { saveProfile, loadProfile, backupProfile } from './profile-store';
import type { AgentIntegrationId, AgentRuntimeStatus, LightingState, ProfileFile } from '../shared/types';

// Keep the Electron userData directory aligned with the OpenCode plugin's
// journal path in both development (electron out/main/index.js) and packaged runs.
app.setPath('userData', join(app.getPath('appData'), 'kick75-control'));

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let agent: AgentController | undefined;
let isQuitting = false;
let cleaningUp = false;
const demo = process.env.KICK75_DEMO === '1' || process.argv.includes('--demo') ||
  (process.env.ELECTRON_RENDERER_URL && new URL(process.env.ELECTRON_RENDERER_URL).searchParams.get('demo') === '1');
const launchHidden = process.argv.includes('--hidden');

function detectAppImagePath(): string | undefined {
  if (process.env.APPIMAGE && existsSync(process.env.APPIMAGE)) return process.env.APPIMAGE;
  if (process.platform !== 'linux') return undefined;
  let pid = process.ppid;
  for (let depth = 0; depth < 4 && pid > 1; depth += 1) {
    try {
      const cmdline = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean);
      const candidate = cmdline[0];
      if (candidate && /\.appimage$/i.test(basename(candidate)) && existsSync(candidate)) return candidate;
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      const close = stat.lastIndexOf(')');
      if (close < 0) break;
      const fields = stat.slice(close + 2).split(' ');
      const ppid = Number.parseInt(fields[1] ?? '', 10);
      if (!Number.isFinite(ppid) || ppid <= 1) break;
      pid = ppid;
    } catch {
      break;
    }
  }
  return undefined;
}

function currentAutostartLaunch(): AutostartLaunch {
  return resolveAutostartLaunch({
    platform: process.platform,
    appImage: detectAppImagePath(),
    execPath: process.execPath,
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
  });
}

async function getAutostartEnabled(): Promise<boolean> {
  if (process.platform === 'linux') return isLinuxAutostartEnabled(app.getPath('appData'));
  if (process.platform === 'win32' || process.platform === 'darwin') {
    const launch = currentAutostartLaunch();
    return app.getLoginItemSettings({ path: launch.command, args: launch.args }).openAtLogin;
  }
  return false;
}

async function setAutostartEnabled(enabled: boolean): Promise<boolean> {
  const launch = currentAutostartLaunch();
  if (process.platform === 'linux') {
    return setLinuxAutostartEnabled(app.getPath('appData'), enabled, launch);
  }
  if (process.platform === 'win32' || process.platform === 'darwin') {
    app.setLoginItemSettings({ openAtLogin: enabled, path: launch.command, args: launch.args });
    return app.getLoginItemSettings({ path: launch.command, args: launch.args }).openAtLogin;
  }
  return false;
}

async function refreshAutostartIfEnabled(): Promise<void> {
  try {
    const launch = currentAutostartLaunch();
    if (process.platform === 'linux') {
      if (await isLinuxAutostartEnabled(app.getPath('appData'))) {
        await setLinuxAutostartEnabled(app.getPath('appData'), true, launch);
      }
    } else if (process.platform === 'win32' || process.platform === 'darwin') {
      if (app.getLoginItemSettings({ path: launch.command, args: launch.args }).openAtLogin) {
        app.setLoginItemSettings({ openAtLogin: true, path: launch.command, args: launch.args });
      }
    }
  } catch {
    // Best effort; the user can toggle autostart again from the UI.
  }
}

const hid = new HidService((message) => mainWindow?.webContents.send('device:disconnect', message), backupProfile);
hid.onConnectionChange = (connection) => {
  mainWindow?.webContents.send('device:connection', connection);
  agent?.notifyConnectionChanged();
};

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray(): void {
  try {
    const iconPath = app.isPackaged
      ? join(process.resourcesPath, 'icon.png')
      : join(import.meta.dirname, '../../build/icon.png');
    const image = nativeImage.createFromPath(iconPath);
    tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 18, height: 18 }));
    tray.setToolTip('Kick75 Control');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示 Kick75 Control', click: showWindow },
      { type: 'separator' },
      { label: '退出', click: () => { isQuitting = true; app.quit(); } },
    ]));
    tray.on('click', showWindow);
  } catch {
    tray = null;
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1080,
    minHeight: 720,
    show: false,
    backgroundColor: '#f5f6f8',
    title: 'Kick75 Control',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.on('ready-to-show', () => {
    if (!launchHidden || !tray) mainWindow?.show();
  });
  mainWindow.on('close', (event) => {
    if (!isQuitting && tray && agent?.getBackgroundEnabled()) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    const url = new URL(process.env.ELECTRON_RENDERER_URL);
    if (demo) url.searchParams.set('demo', '1');
    void mainWindow.loadURL(url.href);
  } else void mainWindow.loadFile(join(import.meta.dirname, '../renderer/index.html'), demo ? { search: 'demo=1' } : undefined);
}

function registerIpc(): void {
  const ownerWindow = () => {
    if (!mainWindow) throw new Error('窗口不可用');
    return mainWindow;
  };
  ipcMain.handle('device:list', () => hid.listDevices());
  ipcMain.handle('device:connect', (_event, path?: string) => {
    agent?.resumeAutoConnect();
    return hid.connect(path);
  });
  ipcMain.handle('device:disconnect', () => {
    agent?.suppressAutoConnect();
    return hid.disconnect();
  });
  ipcMain.handle('device:connection', () => hid.getConnection());
  ipcMain.handle('keymap:get', (_event, layer: number) => hid.getKeymap(layer));
  ipcMain.handle('keymap:set', (_event, layer: number, row: number, col: number, keycode: number) => hid.setKey(layer, row, col, keycode));
  ipcMain.handle('encoder:get', (_event, layer: number) => hid.getEncoders(layer));
  ipcMain.handle('encoder:set', (_event, layer: number, id: number, clockwise: boolean, keycode: number) => hid.setEncoder(layer, id, clockwise, keycode));
  ipcMain.handle('lighting:get', () => hid.getLighting());
  ipcMain.handle('lighting:set', (_event, patch: Partial<LightingState>) => hid.setLighting(patch));
  ipcMain.handle('macros:get', () => hid.getMacros());
  ipcMain.handle('macros:set', (_event, macros: string[], sessionId: number) => hid.setMacros(macros, sessionId));
  ipcMain.handle('status:get', () => hid.getStatus());
  ipcMain.handle('matrix:get', () => hid.getMatrixState());
  ipcMain.handle('snapshot:read', (_event, layerCount: number) => hid.readSnapshot(layerCount));
  ipcMain.handle('profile:restore', (_event, profile: ProfileFile, sessionId: number) => hid.restoreProfile(profile, sessionId));
  ipcMain.handle('profile:save', (_event, profile: ProfileFile, format: 'kick75-control' | 'via', protocol: number) => saveProfile(ownerWindow(), profile, format, protocol));
  ipcMain.handle('profile:load', (_event, protocol: number) => loadProfile(ownerWindow(), protocol));
  ipcMain.handle('device:reset', (_event, sessionId: number) => hid.resetEeprom(sessionId));
  ipcMain.handle('agent:status', () => agent?.getStatus());
  ipcMain.handle('agent:settings', (_event, patch) => agent ? agent.setSettings(patch) : null);
  ipcMain.handle('agent:manual', (_event, state) => agent ? agent.setManualState(state) : null);
  ipcMain.handle('agent:install-integration', (_event, id: AgentIntegrationId) => agent ? agent.installIntegration(id) : null);
  ipcMain.handle('autostart:get', () => getAutostartEnabled());
  ipcMain.handle('autostart:set', (_event, enabled: boolean) => setAutostartEnabled(Boolean(enabled)));
  ipcMain.handle('caps-light:get', () => hid.getCapsBrightness());
  ipcMain.handle('caps-light:set', (_event, value: number) => hid.setCapsBrightness(value));
}

if (!demo && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (app.isReady()) showWindow(); });
  void app.whenReady().then(async () => {
    if (demo) { createWindow(); return; }
    app.setAppUserModelId('app.kick75.control');
    registerIpc();
    await refreshAutostartIfEnabled();
    createTray();
    createWindow();
    agent = new AgentController(hid);
    agent.on('change', (status: AgentRuntimeStatus) => {
      mainWindow?.webContents.send('agent:status', status);
    });
    await agent.start().catch(() => undefined);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else showWindow();
    });
  });
}

app.on('before-quit', (event) => {
  if (cleaningUp) return;
  isQuitting = true;
  event.preventDefault();
  cleaningUp = true;
  void (async () => {
    try { await agent?.shutdown(); } catch { /* Best effort. */ }
    try { await hid.disconnect(); } catch { /* Best effort. */ }
    tray?.destroy();
    app.quit();
  })();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
