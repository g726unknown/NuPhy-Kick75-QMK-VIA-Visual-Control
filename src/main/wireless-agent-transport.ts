import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename } from 'node:path';
import { KICK75, KICK75_WIRELESS } from '../shared/constants';

type NodeHidDevice = {
  path?: string;
  product?: string;
  manufacturer?: string;
  vendorId: number;
  productId: number;
  usagePage?: number;
  usage?: number;
  interface?: number;
};

type HidHandle = {
  write(data: number[]): Promise<number>;
  close(): void;
};

type HidModule = {
  devices(): NodeHidDevice[];
  HIDAsync: { open(path: string): Promise<HidHandle> };
};

export interface WirelessTarget {
  path: string;
  transport: '2.4g' | 'bluetooth';
  productId: number;
  product?: string;
  interface: number;
  reportId: number;
}

/** Parse a HID report descriptor and return the report ID of its LED output report. */
export function parseLedOutputReportId(descriptor: Buffer): number | null {
  let index = 0;
  let usagePage = 0;
  let reportId = 0;
  let reportSize = 0;
  let reportCount = 0;
  let localUsages: number[] = [];

  while (index < descriptor.length) {
    const prefix = descriptor[index++];
    const sizeBits = prefix & 0x03;
    const size = sizeBits === 3 ? 4 : sizeBits;
    if (index + size > descriptor.length) break;
    let value = 0;
    for (let i = 0; i < size; i++) value |= descriptor[index + i] << (8 * i);
    index += size;
    const type = (prefix >> 2) & 0x03;
    const tag = (prefix >> 4) & 0x0f;

    if (type === 1) {
      if (tag === 0) usagePage = value;
      else if (tag === 7) reportSize = value;
      else if (tag === 8) reportId = value;
      else if (tag === 9) reportCount = value;
    } else if (type === 2) {
      if (tag === 0) localUsages.push(value);
    } else if (type === 0) {
      if (tag === 0x09) {
        const ledOutput =
          usagePage === 0x08 ||
          localUsages.some((usage) => usage >= 0x01 && usage <= 0x05);
        if (ledOutput && reportSize === 1 && reportCount >= 5) return reportId;
      }
      localUsages = [];
    }
  }
  return null;
}

function hidBus(path: string): string | null {
  if (process.platform !== 'linux') return null;
  try {
    const name = basename(path);
    const uevent = readFileSync(`/sys/class/hidraw/${name}/device/uevent`, 'utf8');
    const match = /^HID_ID=([0-9A-Fa-f]{4}):/m.exec(uevent);
    return match ? match[1].toUpperCase() : null;
  } catch {
    return null;
  }
}

function descriptorReportId(path: string): number | null {
  if (process.platform !== 'linux') return null;
  try {
    const name = basename(path);
    const descriptor = readFileSync(`/sys/class/hidraw/${name}/device/report_descriptor`);
    return parseLedOutputReportId(descriptor);
  } catch {
    return null;
  }
}

export class WirelessAgentTransport {
  private hid?: HidModule;
  private handle?: HidHandle;
  private currentPath?: string;

  private loadHid(): HidModule {
    if (this.hid) return this.hid;
    const require = createRequire(import.meta.url);
    this.hid = require('node-hid') as HidModule;
    return this.hid;
  }

  listTargets(): WirelessTarget[] {
    const hid = this.loadHid();
    const devices = hid.devices();
    const byPath = new Map<string, NodeHidDevice>();
    for (const device of devices) {
      if (!device.path) continue;
      if (device.vendorId !== KICK75.vendorId) continue;
      if (device.usagePage !== KICK75_WIRELESS.keyboardUsagePage || device.usage !== KICK75_WIRELESS.keyboardUsage) continue;
      const path = device.path;
      const bus = hidBus(path);
      const isDongle = device.productId === KICK75_WIRELESS.dongleProductId;
      if (!isDongle) {
        // USB bus 0003 with PID 32D5 is the wired keyboard's keyboard
        // interface (handled over VIA Raw HID, never via wireless LED writes).
        if (bus === '0003') continue;
        if (bus === null && device.productId === KICK75.productId) continue;
        // Bluetooth HID devices use HID bus 0005 (or an unknown non-wired PID).
        if (bus !== null && bus !== '0005') continue;
      }
      const existing = byPath.get(path);
      if (!existing || (device.interface ?? 0) < (existing.interface ?? 0)) byPath.set(path, device);
    }

    const targets: WirelessTarget[] = [];
    for (const device of byPath.values()) {
      const path = device.path!;
      const isDongle = device.productId === KICK75_WIRELESS.dongleProductId;
      const transport: WirelessTarget['transport'] = isDongle ? '2.4g' : 'bluetooth';
      const parsedReportId = descriptorReportId(path);
      targets.push({
        path,
        transport,
        productId: device.productId,
        product: device.product,
        interface: device.interface ?? 0,
        reportId: parsedReportId ?? (isDongle ? 0 : 1),
      });
    }
    // Prefer an active Bluetooth keyboard over the always-present 2.4G dongle,
    // then prefer the primary keyboard interface (interface 0).
    targets.sort((a, b) => {
      const transportOrder = Number(a.transport === '2.4g') - Number(b.transport === '2.4g');
      if (transportOrder !== 0) return transportOrder;
      return a.interface - b.interface;
    });
    return targets;
  }

  async writeLedByte(ledByte: number, preferred?: WirelessTarget): Promise<WirelessTarget> {
    const target = preferred ?? this.listTargets()[0];
    if (!target) {
      this.close();
      throw new Error('未找到 Kick75 无线 HID 接口（2.4G 接收器或蓝牙）');
    }
    if (!this.handle || this.currentPath !== target.path) {
      this.close();
      const hid = this.loadHid();
      this.handle = await hid.HIDAsync.open(target.path);
      this.currentPath = target.path;
    }
    try {
      await this.handle.write([target.reportId, ledByte & 0xff]);
    } catch (error) {
      this.close();
      throw error;
    }
    return target;
  }

  close(): void {
    if (this.handle) {
      try { this.handle.close(); } catch { /* Device may already be gone. */ }
    }
    this.handle = undefined;
    this.currentPath = undefined;
  }
}
