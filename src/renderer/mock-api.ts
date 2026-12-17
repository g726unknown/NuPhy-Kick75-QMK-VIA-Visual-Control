import type { AgentRuntimeStatus, AgentSettings, AgentState, ConnectionInfo, DeviceInfo, KeyboardApi, KeyboardSnapshot, KeyboardStatus, LightingState, MacroState, ProfileFile } from '../shared/types';
import { createDefaultKeymaps } from '../shared/default-keymap';
import { KICK75 } from '../shared/constants';
import { validateSnapshot } from '../shared/profile';

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

export class MockKeyboardApi implements KeyboardApi {
  private device: DeviceInfo = {
    path: 'mock-kick75', product: 'NuPhy Kick75（演示）', manufacturer: 'NuPhy',
    vendorId: KICK75.vendorId, productId: KICK75.productId, usagePage: KICK75.usagePage, usage: KICK75.usage,
  };
  private connection: ConnectionInfo = { connected: false };
  private keymaps = createDefaultKeymaps();
  private lighting: LightingState = { brightness: 180, effect: 1, speed: 110, hue: 145, saturation: 220 };
  private macroState: MacroState = { count: 16, bufferSize: 1024, macros: Array.from({ length: 16 }, () => '') };
  private profile: ProfileFile | null = null;
  private agentSettings: AgentSettings = { enabled: true, dwellSeconds: 10, background: false };
  private agentManual: AgentState | null = null;
  private agentPluginInstalled = false;
  private capsBrightness = 255;

  async listDevices() { await pause(); return [this.device]; }
  async connect() {
    await pause();
    this.connection = { connected: true, device: this.device, protocolVersion: 12, layerCount: 8, encodersSupported: true, firmwareExtension: true };
    return this.connection;
  }
  async disconnect() { await pause(); this.connection = { connected: false }; }
  async getConnection() { return this.connection; }
  async getKeymap(layer: number) { await pause(); return this.keymaps[layer]; }
  async setKey(layer: number, row: number, col: number, keycode: number) {
    await pause(); this.keymaps[layer][row][col] = keycode; return keycode;
  }
  async getEncoders(layer: number) {
    await pause();
    const volumeDown = 0x00aa;
    const volumeUp = 0x00a9;
    return [{ clockwise: volumeUp, counterclockwise: volumeDown }].slice(0, layer >= 0 ? 1 : 0);
  }
  async setEncoder() { await pause(); }
  async getLighting() { await pause(); return { ...this.lighting }; }
  async setLighting(patch: Partial<LightingState>) { await pause(); this.lighting = { ...this.lighting, ...patch }; return { ...this.lighting }; }
  async getMacros() { await pause(); return { ...this.macroState, macros: [...this.macroState.macros] }; }
  async setMacros(macros: string[]) { await pause(); this.macroState.macros = [...macros]; return this.getMacros(); }
  async getStatus(): Promise<KeyboardStatus> {
    await pause();
    return { battery: 87, charging: false, linkMode: 4, wirelessState: 3, systemMode: 'windows', updatedAt: Date.now() };
  }
  async getMatrixState() { await pause(); return [0, 0, 0, 0, 0, 0]; }
  async readSnapshot(layerCount: number): Promise<KeyboardSnapshot> {
    const encoders = [];
    for (let layer = 0; layer < layerCount; layer++) encoders.push(...await this.getEncoders(layer));
    return { keymaps: this.keymaps.slice(0, layerCount), encoders, lighting: await this.getLighting(), macros: await this.getMacros() };
  }
  async restoreSnapshot(snapshot: KeyboardSnapshot) {
    validateSnapshot(snapshot);
    this.keymaps = snapshot.keymaps.map((layer) => layer.map((row) => [...row]));
    this.lighting = { ...snapshot.lighting };
    this.macroState = { ...snapshot.macros, macros: [...snapshot.macros.macros] };
    await pause();
  }
  async saveProfile(profile: ProfileFile) { this.profile = profile; await pause(); return '浏览器演示：配置已保存在内存中'; }
  async loadProfile() { await pause(); return this.profile; }
  async backupProfile(profile: ProfileFile) { this.profile = profile; await pause(); return '浏览器演示：已创建内存备份'; }
  async resetEeprom() {
    this.keymaps = createDefaultKeymaps();
    this.macroState.macros = Array.from({ length: 16 }, () => '');
    await pause();
  }
  private mockAgentStatus(): AgentRuntimeStatus {
    const autoState: AgentState = 'idle';
    return {
      transport: 'usb',
      connected: true,
      firmwareSupported: true,
      capabilitiesKnown: true,
      capsIndicatorMoved: true,
      wirelessSupported: true,
      enabled: this.agentSettings.enabled,
      dwellSeconds: this.agentSettings.dwellSeconds,
      background: this.agentSettings.background,
      autoState,
      manualState: this.agentManual,
      effectiveState: this.agentManual ?? autoState,
      activeSessions: 0,
      notice: null,
      pluginInstalled: this.agentPluginInstalled,
      pluginPath: '演示模式：~/.config/opencode/plugins/kick75-control.js',
      updatedAt: Date.now(),
    };
  }
  async getAgentStatus() { await pause(); return this.mockAgentStatus(); }
  async setAgentSettings(patch: Partial<AgentSettings>) {
    await pause();
    this.agentSettings = { ...this.agentSettings, ...patch };
    return this.mockAgentStatus();
  }
  async setAgentManualState(state: AgentState | null) {
    await pause();
    this.agentManual = state;
    return this.mockAgentStatus();
  }
  async installOpencodePlugin() {
    await pause();
    this.agentPluginInstalled = true;
    return this.mockAgentStatus();
  }
  async getCapsBrightness() { await pause(); return this.capsBrightness; }
  async setCapsBrightness(value: number) {
    await pause();
    this.capsBrightness = Math.min(255, Math.max(1, Math.round(value)));
    return this.capsBrightness;
  }
  onAgentStatus() { return () => undefined; }
  onConnection() { return () => undefined; }
  onDisconnect() { return () => undefined; }
}
