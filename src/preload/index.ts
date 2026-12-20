import { contextBridge, ipcRenderer } from 'electron';
import type { KeyboardApi } from '../shared/types';

const api: KeyboardApi = {
  listDevices: () => ipcRenderer.invoke('device:list'),
  connect: (path?: string) => ipcRenderer.invoke('device:connect', path),
  disconnect: () => ipcRenderer.invoke('device:disconnect'),
  getConnection: () => ipcRenderer.invoke('device:connection'),
  getKeymap: (layer) => ipcRenderer.invoke('keymap:get', layer),
  setKey: (layer, row, col, keycode) => ipcRenderer.invoke('keymap:set', layer, row, col, keycode),
  getEncoders: (layer) => ipcRenderer.invoke('encoder:get', layer),
  setEncoder: (layer, id, clockwise, keycode) => ipcRenderer.invoke('encoder:set', layer, id, clockwise, keycode),
  getLighting: () => ipcRenderer.invoke('lighting:get'),
  setLighting: (patch) => ipcRenderer.invoke('lighting:set', patch),
  getMacros: () => ipcRenderer.invoke('macros:get'),
  setMacros: (macros) => ipcRenderer.invoke('macros:set', macros),
  getStatus: () => ipcRenderer.invoke('status:get'),
  getMatrixState: () => ipcRenderer.invoke('matrix:get'),
  readSnapshot: (layerCount) => ipcRenderer.invoke('snapshot:read', layerCount),
  restoreSnapshot: (snapshot) => ipcRenderer.invoke('snapshot:restore', snapshot),
  saveProfile: (profile, format, protocolVersion) => ipcRenderer.invoke('profile:save', profile, format, protocolVersion),
  loadProfile: (protocolVersion) => ipcRenderer.invoke('profile:load', protocolVersion),
  backupProfile: (profile) => ipcRenderer.invoke('profile:backup', profile),
  resetEeprom: () => ipcRenderer.invoke('device:reset'),
  getAgentStatus: () => ipcRenderer.invoke('agent:status'),
  setAgentSettings: (patch) => ipcRenderer.invoke('agent:settings', patch),
  setAgentManualState: (state) => ipcRenderer.invoke('agent:manual', state),
  installAgentIntegration: (id) => ipcRenderer.invoke('agent:install-integration', id),
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  setAutostart: (enabled) => ipcRenderer.invoke('autostart:set', enabled),
  getCapsBrightness: () => ipcRenderer.invoke('caps-light:get'),
  setCapsBrightness: (value) => ipcRenderer.invoke('caps-light:set', value),
  onAgentStatus: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, status: Parameters<typeof callback>[0]) => callback(status);
    ipcRenderer.on('agent:status', listener);
    return () => ipcRenderer.removeListener('agent:status', listener);
  },
  onConnection: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, connection: Parameters<typeof callback>[0]) => callback(connection);
    ipcRenderer.on('device:connection', listener);
    return () => ipcRenderer.removeListener('device:connection', listener);
  },
  onDisconnect: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, message: string) => callback(message);
    ipcRenderer.on('device:disconnect', listener);
    return () => ipcRenderer.removeListener('device:disconnect', listener);
  },
};

contextBridge.exposeInMainWorld('keyboard', api);
