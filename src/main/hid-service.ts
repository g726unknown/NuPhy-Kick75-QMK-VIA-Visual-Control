import { createRequire } from 'node:module';
import { makeProfile, profileToSnapshot, validateProfile } from '../shared/profile';
import { KICK75 } from '../shared/constants';
import type { AgentCapabilities, AgentState, DeviceInfo, ConnectionInfo, ProfileFile, KeyboardSnapshot, KeyboardStatus, LightingState, MacroState } from '../shared/types';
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
  read(timeout?: number): Promise<number[] | undefined>;
  close(): Promise<void>;
};

type HidModule = {
  devicesAsync(vendorId?: number, productId?: number): Promise<HidDevice[]>;
  HIDAsync: { open(path: string): Promise<HidHandle> };
};

class NodeHidTransport implements HidTransport {
  constructor(private readonly device: HidHandle) {}
  async write(report: Uint8Array): Promise<void> {
    await this.device.write(Array.from(report));
  }
  async read(timeoutMs: number): Promise<Uint8Array> {
    const data = await this.device.read(timeoutMs);
    if (!data?.length) throw new Error('等待键盘响应超时');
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
  private queue = Promise.resolve();
  private nextSession = 0;
  private connecting?: Promise<ConnectionInfo>;
  onConnectionChange?: (connection: ConnectionInfo) => void;

  constructor(
    onDisconnect?: (message: string) => void,
    private readonly backup?: (profile: ProfileFile) => Promise<string>,
    hid?: HidModule,
  ) {
    this.hid = hid;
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
      return (await hid.devicesAsync(KICK75.vendorId, KICK75.productId))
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
    this.connecting = this.enqueue(() => this.doConnect(path));
    try {
      return await this.connecting;
    } finally {
      this.connecting = undefined;
    }
  }

  private async doConnect(path?: string): Promise<ConnectionInfo> {
    await this.closeConnection();
    try {
      const devices = await this.listDevices();
      if (!path && devices.length > 1) throw new Error('检测到多个 Kick75 接口，请手动选择键盘');
      const selected = path ? devices.find((device) => device.path === path) : devices[0];
      if (!selected) throw new Error('未找到 Kick75 的 VIA Raw HID 接口。请将键盘切到有线模式并使用数据线连接。');
      const hid = await this.loadHid();
      this.handle = await hid.HIDAsync.open(selected.path);
      this.protocol = new ViaProtocol(new NodeHidTransport(this.handle));
      const protocolVersion = await this.protocol.getProtocolVersion();
      if (protocolVersion < 11 || protocolVersion > 13) throw new Error(`Kick75 Control 支持 VIA 协议 11–13，当前设备协议为 ${protocolVersion}`);
      const layerCount = await this.protocol.getLayerCount();
      if (!layerCount || layerCount > 8) throw new Error('键盘报告了无效的层数');
      const encoders = await this.protocol.getEncoders(0);
      const status = await this.protocol.getStatus();
      const agent = await this.protocol.getAgentCapabilities();
      this.connection = {
        connected: true, sessionId: ++this.nextSession, device: selected, protocolVersion, layerCount,
        resetSupported: status?.resetSupported === true,
        encodersSupported: encoders.length > 0, firmwareExtension: status !== null,
        agentLightSupported: agent !== null,
        agentCapsOnCapsKey: agent?.capsOnCapsKey ?? false,
        agentWirelessSupported: agent?.wirelessSupported ?? false,
      };
      this.startMonitor();
      this.notifyConnectionChange();
      return this.connection;
    } catch (error) {
      await this.closeConnection();
      const friendly = friendlyError(error);
      this.connection = { connected: false, error: friendly.message };
      throw friendly;
    }
  }

  disconnect(): Promise<void> {
    return this.enqueue(() => this.closeConnection());
  }

  private async closeConnection(): Promise<void> {
    const wasConnected = this.connection.connected;
    if (this.monitor) clearInterval(this.monitor);
    this.monitor = undefined;
    this.protocol = undefined;
    this.connection = { connected: false };
    if (this.handle) {
      const handle = this.handle;
      this.handle = undefined;
      try { await handle.close(); } catch { /* Device may already be unplugged. */ }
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
        if (!devices.some((device) => device.path === selected.path)) {
          await this.enqueue(async () => {
            if (this.connection.device !== selected) return;
            await this.closeConnection();
            this.onDisconnect?.('Kick75 的 Raw HID 接口已断开');
          });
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

  // Keep complete transactions (including backup and readback) on one handle.
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private run<T>(operation: () => Promise<T>, sessionId = this.connection.sessionId): Promise<T> {
    return this.enqueue(async () => {
      if (!sessionId || sessionId !== this.connection.sessionId) throw new Error('连接已变化，请重新读取键盘');
      try { return await operation(); }
      catch (error) {
        const friendly = friendlyError(error);
        if (/timeout|超时|disconnect|removed|could not read|could not write|cannot read|cannot write|HID device/i.test(friendly.message)) {
          await this.closeConnection();
          this.onDisconnect?.(friendly.message);
        }
        throw friendly;
      }
    });
  }

  private async withBackup<T>(write: (path: string) => Promise<T>, profile: ProfileFile): Promise<T> {
    if (!this.backup) throw new Error('无法保存自动备份');
    const path = await this.backup(profile);
    try { return await write(path); }
    catch (error) {
      throw new Error(`${error instanceof Error ? error.message : String(error)}。操作前备份：${path}`);
    }
  }

  getKeymap(layer: number) { return this.run(() => this.via().getKeymap(layer)); }
  async setKey(layer: number, row: number, col: number, keycode: number) { return this.run(() => this.via().setKey(layer, row, col, keycode)); }
  getEncoders(layer: number) { return this.run(() => this.via().getEncoders(layer)); }
  async setEncoder(layer: number, id: number, clockwise: boolean, keycode: number) { return this.run(() => this.via().setEncoder(layer, id, clockwise, keycode)); }
  getLighting() { return this.run(() => this.via().getLighting()); }
  setLighting(patch: Partial<LightingState>) { return this.run(() => this.via().setLighting(patch)); }
  getMacros() { return this.run(() => this.via().getMacros()); }
  setMacros(macros: string[], sessionId: number): Promise<MacroState> {
    return this.run(async () => {
      const via = this.via();
      const current = await via.readSnapshot(this.connection.layerCount!, true);
      return this.withBackup(() => via.setMacros(macros), makeProfile(current, this.connection));
    }, sessionId);
  }
  getStatus(): Promise<KeyboardStatus | null> { return this.run(() => this.via().getStatus()); }
  getMatrixState(): Promise<number[]> { return this.run(() => this.via().getMatrixState()); }
  readSnapshot(layerCount: number): Promise<KeyboardSnapshot> { return this.run(() => this.via().readSnapshot(layerCount)); }
  restoreProfile(input: ProfileFile, sessionId: number): Promise<string> {
    return this.run(async () => {
      const via = this.via();
      const profile = validateProfile(input, this.connection);
      const current = await via.readSnapshot(this.connection.layerCount!, Boolean(profile.macros));
      const next = profileToSnapshot(profile, current);
      return this.withBackup(async (path) => {
        await via.restoreSnapshot(next, current);
        return path;
      }, makeProfile(current, this.connection));
    }, sessionId);
  }

  resetEeprom(sessionId: number) {
    return this.run(async () => {
      if (!this.connection.resetSupported) throw new Error('当前固件未声明支持 VIA 重置');
      const via = this.via();
      const current = await via.readSnapshot(this.connection.layerCount!);
      await this.withBackup(() => via.resetEeprom(), makeProfile(current, this.connection));
      await this.closeConnection();
    }, sessionId);
  }
  getAgentCapabilities(): Promise<AgentCapabilities | null> {
    if (!this.connection.connected) return Promise.resolve(null);
    return this.run(() => this.via().getAgentCapabilities()).catch(() => null);
  }
  setAgentState(state: AgentState) { return this.run(() => this.via().setAgentState(state)); }
  async getCapsBrightness(): Promise<number | null> {
    if (!this.connection.connected) return null;
    return this.run(() => this.via().getCapsBrightness());
  }
  setCapsBrightness(value: number) { return this.run(() => this.via().setCapsBrightness(value)); }
}
