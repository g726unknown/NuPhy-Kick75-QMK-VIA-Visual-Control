import { app, shell, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import { HidService } from './hid-service';
import { saveProfile, loadProfile, backupProfile } from './profile-store';
import type { KeyboardSnapshot, LightingState, ProfileFile } from '../shared/types';

let mainWindow: BrowserWindow | null = null;
const hid = new HidService((message) => mainWindow?.webContents.send('device:disconnect', message));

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
  mainWindow.on('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  if (process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void mainWindow.loadFile(join(import.meta.dirname, '../renderer/index.html'), process.env.KICK75_DEMO === '1' ? { search: 'demo=1' } : undefined);
}

function registerIpc(): void {
  const ownerWindow = () => {
    if (!mainWindow) throw new Error('窗口不可用');
    return mainWindow;
  };
  ipcMain.handle('device:list', () => hid.listDevices());
  ipcMain.handle('device:connect', (_event, path?: string) => hid.connect(path));
  ipcMain.handle('device:disconnect', () => hid.disconnect());
  ipcMain.handle('device:connection', () => hid.getConnection());
  ipcMain.handle('keymap:get', (_event, layer: number) => hid.getKeymap(layer));
  ipcMain.handle('keymap:set', (_event, layer: number, row: number, col: number, keycode: number) => hid.setKey(layer, row, col, keycode));
  ipcMain.handle('encoder:get', (_event, layer: number) => hid.getEncoders(layer));
  ipcMain.handle('encoder:set', (_event, layer: number, id: number, clockwise: boolean, keycode: number) => hid.setEncoder(layer, id, clockwise, keycode));
  ipcMain.handle('lighting:get', () => hid.getLighting());
  ipcMain.handle('lighting:set', (_event, patch: Partial<LightingState>) => hid.setLighting(patch));
  ipcMain.handle('macros:get', () => hid.getMacros());
  ipcMain.handle('macros:set', (_event, macros: string[]) => hid.setMacros(macros));
  ipcMain.handle('status:get', () => hid.getStatus());
  ipcMain.handle('matrix:get', () => hid.getMatrixState());
  ipcMain.handle('snapshot:read', (_event, layerCount: number) => hid.readSnapshot(layerCount));
  ipcMain.handle('snapshot:restore', (_event, snapshot: KeyboardSnapshot) => hid.restoreSnapshot(snapshot));
  ipcMain.handle('profile:save', (_event, profile: ProfileFile, format: 'kick75-control' | 'via', protocol: number) => saveProfile(ownerWindow(), profile, format, protocol));
  ipcMain.handle('profile:load', (_event, protocol: number) => loadProfile(ownerWindow(), protocol));
  ipcMain.handle('profile:backup', (_event, profile: ProfileFile) => backupProfile(profile));
  ipcMain.handle('device:reset', () => hid.resetEeprom());
}

app.whenReady().then(() => {
  app.setAppUserModelId('app.kick75.control');
  registerIpc();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => {
  void hid.disconnect();
  if (process.platform !== 'darwin') app.quit();
});
