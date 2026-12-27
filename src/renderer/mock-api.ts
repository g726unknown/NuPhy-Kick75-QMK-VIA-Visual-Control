import type { AgentIntegrationId, AgentRuntimeStatus, AgentSettings, AgentState, ConnectionInfo, DeviceInfo, KeyboardApi, KeyboardSnapshot, KeyboardStatus, LightingState, MacroState, ProfileFile } from '../shared/types';
import { createDefaultKeymaps } from '../shared/default-keymap';
import { KICK75 } from '../shared/constants';
import { AGENT_INTEGRATION_IDS, AGENT_INTEGRATION_LABELS, AGENT_INTEGRATION_NOTES } from '../shared/agent';
import { profileToSnapshot, validateProfile } from '../shared/profile';

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

const DEMO_INTEGRATION_PATHS: Record<AgentIntegrationId, string> = {
  opencode: '演示模式：~/.config/opencode/plugins/kick75-control.js',
  'claude-code': '演示模式：~/.claude/settings.json',
  codex: '演示模式：~/.codex/hooks.json',
  dsh: '演示模式：~/.dsh/cordis.patch.yml',
  workbuddy: '演示模式：~/.workbuddy/settings.json',
};

export class MockKeyboardApi implements KeyboardApi {
  private device: DeviceInfo = {
    path: 'mock-kick75', product: 'NuPhy Kick75（演示）', manufacturer: 'NuPhy',
    vendorId: KICK75.vendorId, productId: KICK75.productId, usagePage: KICK75.usagePage, usage: KICK75.usage,
  };
  private connection: ConnectionInfo = { connected: false };
  private encoders = Array.from({ length: 8 }, () => ({ clockwise: 0xa9, counterclockwise: 0xaa }));
  private keymaps = createDefaultKeymaps();
  private lighting: LightingState = { brightness: 180, effect: 1, speed: 110, hue: 145, saturation: 220 };
  private macroState: MacroState = { count: 16, bufferSize: 1024, macros: Array.from({ length: 16 }, () => '') };
  private profile: ProfileFile | null = null;
  private agentSettings: AgentSettings = { enabled: true, dwellSeconds: 10, background: false };
  private agentManual: AgentState | null = null;
  private agentIntegrations = new Set<AgentIntegrationId>();
  private autostart = false;
  private capsBrightness = 255;

  async listDevices() { await pause(); return [this.device]; }
  async connect() {
    await pause();
    this.connection = { connected: true, sessionId: 1, resetSupported: true, device: this.device, protocolVersion: 12, layerCount: 8, encodersSupported: true, firmwareExtension: true };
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
    return [{ ...this.encoders[layer] }];
  }
  async setEncoder(layer: number, _id: number, clockwise: boolean, code: number) {
    await pause();
    this.encoders[layer][clockwise ? 'clockwise' : 'counterclockwise'] = code;
  }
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
    return { capsBrightness: this.capsBrightness, keymaps: structuredClone(this.keymaps.slice(0, layerCount)), encoders, lighting: await this.getLighting(), macros: await this.getMacros() };
  }
  async restoreProfile(profile: ProfileFile) {
    const snapshot = profileToSnapshot(validateProfile(profile, this.connection), await this.readSnapshot(8));
    this.keymaps.splice(0, snapshot.keymaps.length, ...structuredClone(snapshot.keymaps));
    this.encoders.splice(0, snapshot.encoders.length, ...structuredClone(snapshot.encoders));
    this.capsBrightness = snapshot.capsBrightness ?? this.capsBrightness;
    this.lighting = { ...snapshot.lighting };
    this.macroState = { ...snapshot.macros, macros: [...snapshot.macros.macros] };
    await pause();
    return '演示模式（内存）';
  }
  async saveProfile(profile: ProfileFile) { this.profile = profile; await pause(); return '浏览器演示：配置已保存在内存中'; }
  async loadProfile() { await pause(); return this.profile; }
  async resetEeprom() {
    this.keymaps = createDefaultKeymaps();
    this.encoders = Array.from({ length: 8 }, () => ({ clockwise: 0xa9, counterclockwise: 0xaa }));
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
      integrations: AGENT_INTEGRATION_IDS.map((id) => ({
        id,
        label: AGENT_INTEGRATION_LABELS[id],
        installed: this.agentIntegrations.has(id),
        path: DEMO_INTEGRATION_PATHS[id],
        note: AGENT_INTEGRATION_NOTES[id],
      })),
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
  async installAgentIntegration(id: AgentIntegrationId) {
    await pause();
    this.agentIntegrations.add(id);
    return this.mockAgentStatus();
  }
  async getAutostart() { await pause(); return this.autostart; }
  async setAutostart(enabled: boolean) { await pause(); this.autostart = Boolean(enabled); return this.autostart; }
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
