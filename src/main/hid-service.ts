import { createRequire } from 'node:module';
import { KICK75 } from '../shared/constants';
import type { AgentCapabilities, AgentState, DeviceInfo, ConnectionInfo, KeyboardSnapshot, KeyboardStatus, LightingState, MacroState } from '../shared/types';
import { ViaProtocol, type HidTransport } from '../shared/via-protocol';

type HidDevice = {
  path?: string;
  product?: string;
  manufacturer?: string;
  vendorId: number;
  productId: number;
  usagePage?: number;
  usage?: number;
};

type HidHandle = {
  write(data: number[]): Promise<number>;
  read(timeout?: number): Promise<number[]>;
  close(): void;
};

type HidModule = {
  devices(vendorId?: number, productId?: number): HidDevice[];
  HIDAsync: { open(path: string): Promise<HidHandle> };
};

class NodeHidTransport implements HidTransport {
  constructor(private readonly device: HidHandle) {}
  async write(report: Uint8Array): Promise<void> {
    await this.device.write(Array.from(report));
  }
  async read(timeoutMs: number): Promise<Uint8Array> {
    const data = await this.device.read(timeoutMs);
    if (!data.length) throw new Error('等待键盘响应超时');
    const normalized = data[0] === 0 ? data.slice(1) : data;
    return Uint8Array.from(normalized.slice(0, 32));
  }
}

function friendlyError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (/permission|access|open failed|cannot open/i.test(message)) {
    return new Error(`无法打开键盘 HID 接口。请关闭 VIA、NuPhyIO、SignalRGB 等占用程序；Linux 还需安装项目附带的 udev 规则。原始错误：${message}`);
  }
  return error instanceof Error ? error : new Error(message);
}

export class HidService {
  private hid?: HidModule;
  private handle?: HidHandle;
  private protocol?: ViaProtocol;
  private connection: ConnectionInfo = { connected: false };
  private onDisconnect?: (message: string) => void;
  private monitor?: NodeJS.Timeout;
  private monitoring = false;
  private connecting?: Promise<ConnectionInfo>;
  onConnectionChange?: (connection: ConnectionInfo) => void;

  constructor(onDisconnect?: (message: string) => void) {
    this.onDisconnect = onDisconnect;
  }

  private notifyConnectionChange(): void {
    this.onConnectionChange?.({ ...this.connection });
  }

  private async loadHid(): Promise<HidModule> {
    if (this.hid) return this.hid;
    try {
      const require = createRequire(import.meta.url);
      this.hid = require('node-hid') as HidModule;
      return this.hid;
    } catch (error) {
      throw new Error(`HID 原生模块加载失败。请运行 npm run postinstall 重新构建 node-hid。${String(error)}`);
    }
  }

  async listDevices(): Promise<DeviceInfo[]> {
    try {
      const hid = await this.loadHid();
      return hid.devices(KICK75.vendorId, KICK75.productId)
        .filter((device) => device.path && (!device.usagePage || device.usagePage === KICK75.usagePage) && (!device.usage || device.usage === KICK75.usage))
        .map((device) => ({
          path: device.path!,
          product: device.product || KICK75.name,
          manufacturer: device.manufacturer || 'NuPhy',
          vendorId: device.vendorId,
          productId: device.productId,
          usagePage: device.usagePage,
          usage: device.usage,
        }));
    } catch (error) {
      throw friendlyError(error);
    }
  }

  async connect(path?: string): Promise<ConnectionInfo> {
    if (this.connecting) return this.connecting;
    this.connecting = this.doConnect(path);
    try {
      return await this.connecting;
    } finally {
      this.connecting = undefined;
    }
  }

  private async doConnect(path?: string): Promise<ConnectionInfo> {
    await this.disconnect();
    try {
      const devices = await this.listDevices();
      const selected = path ? devices.find((device) => device.path === path) : devices[0];
      if (!selected) throw new Error('未找到 Kick75 的 VIA Raw HID 接口。请将键盘切到有线模式并使用数据线连接。');
      const hid = await this.loadHid();
      this.handle = await hid.HIDAsync.open(selected.path);
      this.protocol = new ViaProtocol(new NodeHidTransport(this.handle));
      const protocolVersion = await this.protocol.getProtocolVersion();
      if (protocolVersion < 11 || protocolVersion > 13) throw new Error(`Kick75 Control 支持 VIA 协议 11–13，当前设备协议为 ${protocolVersion}`);
      const layerCount = await this.protocol.getLayerCount();
      const encoders = await this.protocol.getEncoders(0);
      const status = await this.protocol.getStatus();
      const agent = await this.protocol.getAgentCapabilities();
      this.connection = {
        connected: true, device: selected, protocolVersion, layerCount,
        encodersSupported: encoders.length > 0, firmwareExtension: status !== null,
        agentLightSupported: agent !== null,
        agentCapsOnCapsKey: agent?.capsOnCapsKey ?? false,
        agentWirelessSupported: agent?.wirelessSupported ?? false,
      };
      this.startMonitor();
      this.notifyConnectionChange();
      return this.connection;
    } catch (error) {
      await this.disconnect();
      const friendly = friendlyError(error);
      this.connection = { connected: false, error: friendly.message };
      throw friendly;
    }
  }

  async disconnect(): Promise<void> {
    const wasConnected = this.connection.connected;
    if (this.monitor) clearInterval(this.monitor);
    this.monitor = undefined;
    this.protocol = undefined;
    this.connection = { connected: false };
    if (this.handle) {
      const handle = this.handle;
      this.handle = undefined;
      try { handle.close(); } catch { /* Device may already be unplugged. */ }
    }
    if (wasConnected) this.notifyConnectionChange();
  }

  getConnection(): ConnectionInfo { return this.connection; }
  isConnected(): boolean { return this.connection.connected; }

  private startMonitor(): void {
    if (this.monitor) clearInterval(this.monitor);
    this.monitor = setInterval(() => {
      const selected = this.connection.device;
      if (!this.connection.connected || !selected || this.monitoring) return;
      this.monitoring = true;
      void this.listDevices().then(async (devices) => {
        if (this.connection.connected && !devices.some((device) => device.path === selected.path)) {
          const message = 'Kick75 的 Raw HID 接口已断开';
          await this.disconnect();
          this.onDisconnect?.(message);
        }
      }).catch(() => {
        // A transient enumeration error must not cause writes or a forced disconnect.
      }).finally(() => { this.monitoring = false; });
    }, 5000);
    this.monitor.unref();
  }

  private via(): ViaProtocol {
    if (!this.protocol || !this.connection.connected) throw new Error('键盘尚未连接');
    return this.protocol;
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); }
    catch (error) {
      const friendly = friendlyError(error);
      if (/timeout|超时|disconnect|removed|could not read|could not write|cannot read|cannot write|HID device/i.test(friendly.message)) {
        this.connection = { ...this.connection, connected: false, error: friendly.message };
        this.notifyConnectionChange();
        this.onDisconnect?.(friendly.message);
      }
      throw friendly;
    }
  }

  getKeymap(layer: number) { return this.run(() => this.via().getKeymap(layer)); }
  async setKey(layer: number, row: number, col: number, keycode: number) { return this.run(() => this.via().setKey(layer, row, col, keycode)); }
  getEncoders(layer: number) { return this.run(() => this.via().getEncoders(layer)); }
  async setEncoder(layer: number, id: number, clockwise: boolean, keycode: number) { return this.run(() => this.via().setEncoder(layer, id, clockwise, keycode)); }
  getLighting() { return this.run(() => this.via().getLighting()); }
  setLighting(patch: Partial<LightingState>) { return this.run(() => this.via().setLighting(patch)); }
  getMacros() { return this.run(() => this.via().getMacros()); }
  setMacros(macros: string[]): Promise<MacroState> { return this.run(() => this.via().setMacros(macros)); }
  getStatus(): Promise<KeyboardStatus | null> { return this.run(() => this.via().getStatus()); }
  getMatrixState(): Promise<number[]> { return this.run(() => this.via().getMatrixState()); }
  readSnapshot(layerCount: number): Promise<KeyboardSnapshot> { return this.run(() => this.via().readSnapshot(layerCount)); }
  async restoreSnapshot(snapshot: KeyboardSnapshot) { return this.run(() => this.via().restoreSnapshot(snapshot)); }
  async resetEeprom() { return this.run(() => this.via().resetEeprom()); }
  getAgentCapabilities(): Promise<AgentCapabilities | null> {
    if (!this.connection.connected) return Promise.resolve(null);
    return this.via().getAgentCapabilities().catch(() => null);
  }
  setAgentState(state: AgentState) { return this.run(() => this.via().setAgentState(state)); }
  async getCapsBrightness(): Promise<number | null> {
    if (!this.connection.connected) return null;
    return this.run(() => this.via().getCapsBrightness());
  }
  setCapsBrightness(value: number) { return this.run(() => this.via().setCapsBrightness(value)); }
}
