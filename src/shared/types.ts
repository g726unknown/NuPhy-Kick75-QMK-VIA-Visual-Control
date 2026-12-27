export interface DeviceInfo {
  path: string;
  product: string;
  manufacturer: string;
  vendorId: number;
  productId: number;
  usagePage?: number;
  usage?: number;
}

export interface ConnectionInfo {
  connected: boolean;
  device?: DeviceInfo;
  sessionId?: number;
  resetSupported?: boolean;
  protocolVersion?: number;
  layerCount?: number;
  encodersSupported?: boolean;
  firmwareExtension?: boolean;
  agentLightSupported?: boolean;
  agentCapsOnCapsKey?: boolean;
  agentWirelessSupported?: boolean;
  error?: string;
}

export type AgentState = 'idle' | 'working' | 'tool' | 'outputting' | 'waiting' | 'complete' | 'error';

export type AgentTransport = 'usb' | '2.4g' | 'bluetooth' | 'none';

export interface AgentCapabilities {
  version: number;
  capsOnCapsKey: boolean;
  wirelessSupported: boolean;
}

export interface AgentSettings {
  enabled: boolean;
  dwellSeconds: number;
  background: boolean;
}

export type AgentIntegrationId = 'opencode' | 'claude-code' | 'codex' | 'dsh' | 'workbuddy';

export interface AgentIntegrationStatus {
  id: AgentIntegrationId;
  label: string;
  installed: boolean;
  path: string;
  note: string;
}

export interface AgentRuntimeStatus {
  transport: AgentTransport;
  connected: boolean;
  firmwareSupported: boolean;
  capabilitiesKnown: boolean;
  capsIndicatorMoved: boolean;
  wirelessSupported: boolean;
  enabled: boolean;
  dwellSeconds: number;
  background: boolean;
  autoState: AgentState;
  manualState: AgentState | null;
  effectiveState: AgentState;
  activeSessions: number;
  notice: 'complete' | 'error' | null;
  integrations: AgentIntegrationStatus[];
  device?: string;
  lastError?: string;
  updatedAt: number;
}

export interface LightingState {
  brightness: number;
  effect: number;
  speed: number;
  hue: number;
  saturation: number;
}

export interface KeyboardStatus {
  battery: number;
  batteryKnown?: boolean;
  charging: boolean;
  chargeRaw?: number;
  linkMode: number;
  wirelessState: number;
  systemMode: 'windows' | 'mac' | 'unknown';
  sleepEnabled?: boolean;
  statusValid?: boolean;
  resetSupported?: boolean;
  sequence?: number;
  uptimeMs?: number;
  updatedAt: number;
}

export interface MacroState {
  interrupted?: boolean;
  count: number;
  bufferSize: number;
  macros: string[];
}

export interface KeyboardSnapshot {
  capsBrightness?: number;
  keymaps: number[][][];
  encoders: Array<{ clockwise: number; counterclockwise: number }>;
  lighting: LightingState;
  macros: MacroState;
}

export interface ProfileFile {
  capsBrightness?: number;
  format: 'kick75-control-profile';
  version: 1;
  createdAt: string;
  device: {
    name: string;
    vendorId: number;
    productId: number;
    protocolVersion: number;
    layerCount: number;
    matrix: { rows: number; cols: number };
  };
  keymaps: number[][][];
  encoders?: Array<{ clockwise: number; counterclockwise: number }>;
  lighting?: LightingState;
  macros?: string[];
  source?: 'kick75-control' | 'via';
}

export interface ToastMessage {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

export type PageId = 'keymap' | 'lighting' | 'macros' | 'profiles' | 'device' | 'agent';

export interface KeyPosition {
  id: string;
  row: number;
  col: number;
  encoderId?: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface KeyboardApi {
  listDevices(): Promise<DeviceInfo[]>;
  connect(path?: string): Promise<ConnectionInfo>;
  disconnect(): Promise<void>;
  getConnection(): Promise<ConnectionInfo>;
  getKeymap(layer: number): Promise<number[][]>;
  setKey(layer: number, row: number, col: number, keycode: number): Promise<number>;
  getEncoders(layer: number): Promise<Array<{ clockwise: number; counterclockwise: number }>>;
  setEncoder(layer: number, id: number, clockwise: boolean, keycode: number): Promise<void>;
  getLighting(): Promise<LightingState>;
  setLighting(patch: Partial<LightingState>): Promise<LightingState>;
  getMacros(): Promise<MacroState>;
  setMacros(macros: string[], sessionId: number): Promise<MacroState>;
  getStatus(): Promise<KeyboardStatus | null>;
  getMatrixState(): Promise<number[]>;
  readSnapshot(layerCount: number): Promise<KeyboardSnapshot>;
  restoreProfile(profile: ProfileFile, sessionId: number): Promise<string>;
  saveProfile(profile: ProfileFile, format?: 'kick75-control' | 'via', protocolVersion?: number): Promise<string | null>;
  loadProfile(protocolVersion?: number): Promise<ProfileFile | null>;
  resetEeprom(sessionId: number): Promise<void>;
  getAgentStatus(): Promise<AgentRuntimeStatus>;
  setAgentSettings(patch: Partial<AgentSettings>): Promise<AgentRuntimeStatus>;
  setAgentManualState(state: AgentState | null): Promise<AgentRuntimeStatus>;
  installAgentIntegration(id: AgentIntegrationId): Promise<AgentRuntimeStatus>;
  getAutostart(): Promise<boolean>;
  setAutostart(enabled: boolean): Promise<boolean>;
  getCapsBrightness(): Promise<number | null>;
  setCapsBrightness(value: number): Promise<number>;
  onAgentStatus(callback: (status: AgentRuntimeStatus) => void): () => void;
  onConnection(callback: (connection: ConnectionInfo) => void): () => void;
  onDisconnect(callback: (message: string) => void): () => void;
}
