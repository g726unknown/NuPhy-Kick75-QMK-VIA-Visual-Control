import { app } from 'electron';
import { EventEmitter } from 'node:events';
import { homedir } from 'node:os';
import type {
  AgentIntegrationId,
  AgentIntegrationStatus,
  AgentRuntimeStatus,
  AgentSettings,
  AgentState,
  AgentTransport,
} from '../shared/types';
import {
  encodeWirelessLedByte,
  WIRELESS_AGENT_SYMBOL_INTERVAL_MS,
  wirelessTripletAvoidingFirst,
} from '../shared/agent';
import type { HidService } from './hid-service';
import { AgentMonitor } from './agent-monitor';
import { readCapsLockState } from './caps-lock';
import {
  installAgentIntegration,
  listAgentIntegrationStatuses,
  type AgentIntegrationContext,
} from './agent-integrations';
import { clampDwellSeconds, loadAgentSettings, saveAgentSettings } from './settings-store';
import { WirelessAgentTransport, type WirelessTarget } from './wireless-agent-transport';

const TICK_MS = 60;
const USB_RETRY_MS = 3000;
const USB_HEARTBEAT_MS = 1000;
const WIRELESS_SCAN_MS = 1000;
const LINK_MODE_POLL_MS = 600;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function friendlyWirelessError(error: unknown): string {
  const message = errorMessage(error);
  if (/permission|access|open failed|cannot open/i.test(message)) {
    return `无法打开无线键盘 HID 接口：${message}。请重新运行 packaging/linux/install-udev-rule.sh 安装最新规则并重新连接设备。`;
  }
  return `无线键盘 HID 通信失败：${message}`;
}

export class AgentController extends EventEmitter {
  private settings: AgentSettings = { enabled: true, dwellSeconds: 10, background: true };
  private readonly monitor = new AgentMonitor();
  private readonly wireless = new WirelessAgentTransport();
  private timer?: NodeJS.Timeout;
  private ticking = false;
  private started = false;
  private manualState: AgentState | null = null;
  private integrationStatuses: AgentIntegrationStatus[] = [];
  private lastUsbAttempt = 0;
  private lastUsbSend = 0;
  private lastUsbSentState: AgentState | null = null;
  private usbLinkMode?: number;
  private lastLinkModePoll = 0;
  private nextWirelessScan = 0;
  private scanInterval = WIRELESS_SCAN_MS;
  private scanKind?: WirelessTarget['transport'];
  private wirelessTarget?: WirelessTarget;
  private wirelessAttemptPath?: string;
  private wirelessCodeState: AgentState = 'idle';
  private wirelessTriplet: readonly [number, number, number] = [0, 1, 2];
  private wirelessLastSymbol: number | null = null;
  private wirelessSymbolIndex = 0;
  private lastWirelessSymbolSend = 0;
  private wirelessRetryAfter = 0;
  private capsLockState = false;
  private capsPoll?: Promise<void>;
  private lastCapsPoll = 0;
  private lastError?: string;
  private autoConnectSuppressed = false;
  private stopping = false;
  private lastStatusKey = '';

  constructor(private readonly hid: HidService) {
    super();
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.settings = await loadAgentSettings();
    await this.refreshIntegrations();
    await this.monitor.start();
    this.monitor.on('change', () => { void this.tick(); });
    await this.tick();
    this.timer = setInterval(() => { void this.tick(); }, TICK_MS);
    this.timer.unref();
    this.emitStatus(true);
  }

  async shutdown(): Promise<void> {
    if (this.stopping) return;
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.monitor.stop();
    await this.sendIdleBestEffort();
    await this.wireless.close();
  }

  getStatus(): AgentRuntimeStatus {
    return this.buildStatus();
  }

  getBackgroundEnabled(): boolean {
    return this.settings.background;
  }

  async setSettings(patch: Partial<AgentSettings>): Promise<AgentRuntimeStatus> {
    const next: AgentSettings = {
      enabled: patch.enabled ?? this.settings.enabled,
      dwellSeconds: patch.dwellSeconds !== undefined ? clampDwellSeconds(patch.dwellSeconds) : this.settings.dwellSeconds,
      background: patch.background ?? this.settings.background,
    };
    this.settings = await saveAgentSettings(next);
    if (!this.settings.enabled) {
      this.manualState = null;
      this.resetWirelessSend();
      await this.sendIdleBestEffort();
    } else if (patch.enabled === true) {
      this.lastUsbAttempt = 0;
    }
    this.emitStatus(true);
    await this.tick();
    return this.buildStatus();
  }

  async setManualState(state: AgentState | null): Promise<AgentRuntimeStatus> {
    this.manualState = state;
    this.lastUsbSend = 0;
    this.lastWirelessSymbolSend = 0;
    await this.tick();
    this.emitStatus(true);
    return this.buildStatus();
  }

  private integrationContext(): AgentIntegrationContext {
    return {
      dataDir: app.getPath('userData'),
      homeDir: homedir(),
      env: process.env,
      platform: process.platform,
    };
  }

  private async refreshIntegrations(): Promise<void> {
    try {
      this.integrationStatuses = await listAgentIntegrationStatuses(this.integrationContext());
    } catch {
      this.integrationStatuses = [];
    }
  }

  async installIntegration(id: AgentIntegrationId): Promise<AgentRuntimeStatus> {
    await installAgentIntegration(id, this.integrationContext());
    await this.refreshIntegrations();
    this.emitStatus(true);
    return this.buildStatus();
  }

  suppressAutoConnect(): void {
    this.autoConnectSuppressed = true;
  }

  resumeAutoConnect(): void {
    this.autoConnectSuppressed = false;
    this.lastUsbAttempt = 0;
  }

  notifyConnectionChanged(): void {
    this.usbLinkMode = undefined;
    this.lastLinkModePoll = 0;
    this.lastUsbSentState = null;
    this.lastUsbSend = 0;
    void this.tick();
  }

  private resetWirelessSend(): void {
    this.wirelessCodeState = 'idle';
    this.wirelessSymbolIndex = 0;
    this.lastWirelessSymbolSend = 0;
  }

  private async stopWireless(): Promise<void> {
    this.nextWirelessScan = 0;
    this.scanInterval = WIRELESS_SCAN_MS;
    await this.wireless.close();
    this.wirelessTarget = undefined;
    this.wirelessAttemptPath = undefined;
    this.wirelessLastSymbol = null;
    this.resetWirelessSend();
  }

  private buildStatus(now = Date.now()): AgentRuntimeStatus {
    const snapshot = this.monitor.snapshot(now, this.settings.dwellSeconds * 1000);
    const manualState = this.manualState;
    const effectiveState: AgentState = manualState ?? snapshot.autoState;
    const connection = this.hid.getConnection();
    const usb = this.hid.isConnected();
    const linkMode = this.usbLinkMode;
    const modeKind: '2.4g' | 'bluetooth' | undefined =
      linkMode === 0 ? '2.4g' : (linkMode !== undefined && linkMode >= 1 && linkMode <= 3 ? 'bluetooth' : undefined);

    let transport: AgentTransport = 'none';
    let connected = false;
    let firmwareSupported = false;
    let capabilitiesKnown = false;
    let capsIndicatorMoved = false;
    let device: string | undefined;

    if (usb && modeKind === undefined) {
      transport = 'usb';
      connected = true;
      capabilitiesKnown = true;
      firmwareSupported = Boolean(connection.agentLightSupported);
      capsIndicatorMoved = Boolean(connection.agentCapsOnCapsKey);
      device = connection.device ? `${connection.device.product ?? 'NuPhy Kick75'} · ${connection.device.path ?? ''}`.trim() : undefined;
    } else if (this.wirelessTarget) {
      transport = this.wirelessTarget.transport;
      connected = true;
      capabilitiesKnown = usb;
      firmwareSupported = usb ? Boolean(connection.agentLightSupported) : true;
      capsIndicatorMoved = usb ? Boolean(connection.agentCapsOnCapsKey) : true;
      device = this.wirelessTarget.product
        ? `${this.wirelessTarget.product} · ${this.wirelessTarget.path}`
        : this.wirelessTarget.path;
    } else if (usb && modeKind) {
      transport = modeKind;
      connected = false;
      capabilitiesKnown = true;
      firmwareSupported = Boolean(connection.agentLightSupported);
      capsIndicatorMoved = Boolean(connection.agentCapsOnCapsKey);
      device = connection.device?.path;
    }

    return {
      transport,
      connected,
      firmwareSupported,
      capabilitiesKnown,
      capsIndicatorMoved,
      wirelessSupported: usb ? Boolean(connection.agentWirelessSupported) : (transport === '2.4g' || transport === 'bluetooth'),
      enabled: this.settings.enabled,
      dwellSeconds: this.settings.dwellSeconds,
      background: this.settings.background,
      autoState: snapshot.autoState,
      manualState,
      effectiveState,
      activeSessions: snapshot.activeSessions,
      notice: snapshot.notice,
      integrations: this.integrationStatuses,
      device,
      lastError: this.lastError,
      updatedAt: now,
    };
  }

  private emitStatus(force = false): void {
    const status = this.buildStatus();
    const key = JSON.stringify({ ...status, updatedAt: 0 });
    if (!force && key === this.lastStatusKey) return;
    this.lastStatusKey = key;
    this.emit('change', status);
  }

  private async sendIdleBestEffort(): Promise<void> {
    if (this.hid.isConnected() && this.hid.getConnection().agentLightSupported) {
      if (this.lastUsbSentState !== null && this.lastUsbSentState !== 'idle') {
        try {
          await this.hid.setAgentState('idle');
          this.lastUsbSentState = 'idle';
        } catch {
          // Best effort while exiting or disabling.
        }
      }
    }
  }

  private async refreshLinkMode(now: number): Promise<void> {
    if (!this.hid.isConnected()) {
      this.usbLinkMode = undefined;
      this.lastLinkModePoll = 0;
      return;
    }
    if (!this.hid.getConnection().agentLightSupported) {
      this.usbLinkMode = undefined;
      return;
    }
    if (now - this.lastLinkModePoll < LINK_MODE_POLL_MS) return;
    this.lastLinkModePoll = now;
    try {
      const status = await this.hid.getStatus();
      this.usbLinkMode = status ? status.linkMode : undefined;
    } catch {
      this.usbLinkMode = undefined;
    }
  }

  private refreshCapsState(now: number): Promise<void> | undefined {
    if (this.capsPoll || now - this.lastCapsPoll < 500) return this.capsPoll;
    this.lastCapsPoll = now;
    this.capsPoll = readCapsLockState()
      .then((value) => { this.capsLockState = value; })
      .catch(() => undefined)
      .finally(() => { this.capsPoll = undefined; });
    return this.capsPoll;
  }

  private async tick(): Promise<void> {
    if (this.ticking || this.stopping) return;
    this.ticking = true;
    try {
      const now = Date.now();

      if (!this.settings.enabled || this.autoConnectSuppressed) {
        await this.stopWireless();
        this.lastError = undefined;
        this.emitStatus();
        return;
      }

      if (!this.hid.isConnected() && now - this.lastUsbAttempt >= USB_RETRY_MS) {
        this.lastUsbAttempt = now;
        try {
          await this.hid.connect();
        } catch {
          // No wired VIA interface; wireless transport will be attempted below.
        }
      }

      await this.refreshLinkMode(now);

      if (this.stopping || !this.settings.enabled || this.autoConnectSuppressed) return;
      const connection = this.hid.getConnection();
      const usb = this.hid.isConnected();
      const linkMode = this.usbLinkMode;
      const wirelessModeKind: '2.4g' | 'bluetooth' | undefined =
        linkMode === 0 ? '2.4g' : (linkMode !== undefined && linkMode >= 1 && linkMode <= 3 ? 'bluetooth' : undefined);
      const useUsbTransport = usb && wirelessModeKind === undefined;

      if (useUsbTransport) {
        await this.stopWireless();
        this.lastError = undefined;
        if (!connection.agentLightSupported) {
          this.emitStatus();
          return;
        }
        const snapshot = this.monitor.snapshot(now, this.settings.dwellSeconds * 1000);
        const effective: AgentState = this.manualState ?? snapshot.autoState;
        const heartbeatDue = effective !== 'idle' && now - this.lastUsbSend >= USB_HEARTBEAT_MS;
        const shouldSend =
          effective !== 'idle'
            ? this.lastUsbSentState !== effective || heartbeatDue
            : (this.lastUsbSentState !== null && this.lastUsbSentState !== 'idle');
        if (shouldSend) {
          try {
            await this.hid.setAgentState(effective);
            this.lastUsbSentState = effective;
            this.lastUsbSend = now;
            this.lastError = undefined;
          } catch (error) {
            this.lastUsbSend = now;
            this.lastError = errorMessage(error);
          }
        }
        this.emitStatus();
        return;
      }

      // Wireless HID LED transport: either no USB VIA connection, or USB VIA is
      // still enumerated while the keyboard's link mode is 2.4G / Bluetooth.
      if (this.lastUsbSentState !== null) {
        this.lastUsbSentState = null;
        this.lastUsbSend = 0;
      }

      const desiredKind = wirelessModeKind;
      if (now >= this.nextWirelessScan || desiredKind !== this.scanKind) {
        this.scanKind = desiredKind;
        this.wirelessTarget = undefined;
        try {
          const targets = (await this.wireless.listTargets()).filter((t) => !desiredKind || t.transport === desiredKind);
          if (this.stopping || !this.settings.enabled || this.autoConnectSuppressed) return;
          if (targets.length === 1) {
            this.wirelessTarget = targets[0];
            this.lastError = undefined;
          } else {
            this.lastError = targets.length > 1 ? '检测到多个无线目标，已暂停发送。请断开其他接收器或键盘。'
              : desiredKind ? '未找到当前模式的 Kick75 无线接口' : undefined;
          }
        } catch (error) {
          this.lastError = errorMessage(error);
        }
        if (this.wirelessTarget) this.scanInterval = WIRELESS_SCAN_MS;
        this.nextWirelessScan = now + this.scanInterval;
        if (!this.wirelessTarget) {
          this.scanInterval = Math.min(8000, this.scanInterval * 2);
          await this.wireless.close();
          this.wirelessAttemptPath = undefined;
          this.resetWirelessSend();
        }
      }

      if (!this.wirelessTarget) {
        this.emitStatus();
        return;
      }

      if (this.wirelessAttemptPath !== this.wirelessTarget.path) {
        this.wirelessAttemptPath = this.wirelessTarget.path;
        this.wirelessLastSymbol = null;
        this.resetWirelessSend();
      }

      const snapshot = this.monitor.snapshot(now, this.settings.dwellSeconds * 1000);
      const effective: AgentState = this.manualState ?? snapshot.autoState;
      if (effective === 'idle') {
        this.resetWirelessSend();
        this.emitStatus();
        return;
      }

      if (this.wirelessCodeState !== effective) {
        this.wirelessCodeState = effective;
        this.wirelessTriplet = wirelessTripletAvoidingFirst(effective, this.wirelessLastSymbol);
        this.wirelessSymbolIndex = 0;
        this.lastWirelessSymbolSend = 0;
      }

      const mustStart = this.lastWirelessSymbolSend === 0;
      const due = mustStart || now - this.lastWirelessSymbolSend >= WIRELESS_AGENT_SYMBOL_INTERVAL_MS;
      if (due && now >= this.wirelessRetryAfter) {
        try {
          const refresh = this.refreshCapsState(now);
          // Use the real Caps bit on the first symbol. Later polls can run in
          // the background without stretching the three-symbol timing.
          if (mustStart) await refresh;
          if (this.stopping || !this.settings.enabled || this.autoConnectSuppressed) return;
          const symbol = this.wirelessTriplet[this.wirelessSymbolIndex % 3];
          await this.wireless.writeLedByte(encodeWirelessLedByte(symbol, this.capsLockState), this.wirelessTarget);
          if (this.stopping || !this.settings.enabled || this.autoConnectSuppressed) {
            await this.stopWireless();
            return;
          }
          this.wirelessLastSymbol = symbol;
          this.wirelessSymbolIndex = (this.wirelessSymbolIndex + 1) % 3;
          this.lastWirelessSymbolSend = now;
          this.wirelessRetryAfter = 0;
          this.lastError = undefined;
        } catch (error) {
          this.lastError = friendlyWirelessError(error);
          this.wirelessRetryAfter = now + 1000;
          this.lastWirelessSymbolSend = 0;
          this.wirelessCodeState = 'idle';
          this.wirelessSymbolIndex = 0;
          this.wirelessAttemptPath = undefined;
          await this.wireless.close();
        }
      }

      this.emitStatus();
    } finally {
      this.ticking = false;
    }
  }
}
