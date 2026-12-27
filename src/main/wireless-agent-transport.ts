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
  close(): Promise<void>;
};

type HidModule = {
  devicesAsync(): Promise<NodeHidDevice[]>;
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
    } else if (type === 0 && tag === 0x09 && usagePage === 0x08 &&
               !(value & 1) && reportSize === 1 && reportCount >= 5) {
      return reportId;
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

export function wirelessKind(device: NodeHidDevice, bus: string | null): WirelessTarget['transport'] | null {
  if (device.vendorId !== KICK75.vendorId || device.usagePage !== KICK75_WIRELESS.keyboardUsagePage ||
      device.usage !== KICK75_WIRELESS.keyboardUsage) return null;
  if (device.productId === KICK75_WIRELESS.dongleProductId) {
    return (bus === null || bus === '0003') && (device.interface ?? 0) <= 0 ? '2.4g' : null;
  }
  // An unknown NuPhy PID alone is not evidence of a Kick75 or Bluetooth.
  const bluetooth = bus === '0005' || (bus === null && /BTHENUM|BTHLEDEVICE|00001124-0000|00001812-0000/i.test(device.path ?? ''));
  if (!bluetooth || !/^(?:NuPhy[ _-]*)?Kick75(?:[ _\/-]+(?:QMK|VIA|ANSI|BT[123]?))*$/i.test(device.product?.trim() ?? '')) return null;
  return 'bluetooth';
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

  async listTargets(): Promise<WirelessTarget[]> {
    const devices = await this.loadHid().devicesAsync();
    const targets: WirelessTarget[] = [];
    for (const device of devices) {
      const path = device.path;
      if (!path || device.vendorId !== KICK75.vendorId || targets.some((item) => item.path === path)) continue;
      const transport = wirelessKind(device, hidBus(path));
      if (!transport) continue;
      const parsedReportId = descriptorReportId(path);
      if (process.platform === 'linux' && transport === 'bluetooth' && parsedReportId === null) continue;
      targets.push({
        path,
        transport,
        productId: device.productId,
        product: device.product,
        interface: device.interface ?? 0,
        reportId: parsedReportId ?? (transport === '2.4g' ? 0 : 1),
      });
    }
    return targets;
  }

  async writeLedByte(ledByte: number, target: WirelessTarget): Promise<WirelessTarget> {
    if (!this.handle || this.currentPath !== target.path) {
      await this.close();
      const hid = this.loadHid();
      this.handle = await hid.HIDAsync.open(target.path);
      this.currentPath = target.path;
    }
    try {
      await this.handle.write([target.reportId, ledByte & 0xff]);
    } catch (error) {
      await this.close();
      throw error;
    }
    return target;
  }

  async close(): Promise<void> {
    const handle = this.handle;
    this.handle = undefined;
    this.currentPath = undefined;
    try { await handle?.close(); } catch { /* Device may already be gone. */ }
  }
}
