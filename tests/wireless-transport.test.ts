import { describe, expect, it } from 'vitest';
import { parseLedOutputReportId, wirelessKind } from '../src/main/wireless-agent-transport';

describe('HID LED output report descriptor parsing', () => {
  it('finds an unnumbered LED output report', () => {
    const descriptor = Buffer.from([
      0x05, 0x08, 0x75, 0x01, 0x95, 0x05, 0x91, 0x02,
      0x75, 0x03, 0x95, 0x01, 0x91, 0x01,
    ]);
    expect(parseLedOutputReportId(descriptor)).toBe(0);
  });

  it('finds a numbered LED output report', () => {
    const descriptor = Buffer.from([
      0x05, 0x08, 0x85, 0x01, 0x75, 0x01, 0x95, 0x05, 0x91, 0x02,
      0x75, 0x03, 0x95, 0x01, 0x91, 0x01,
    ]);
    expect(parseLedOutputReportId(descriptor)).toBe(1);
  });

  it('ignores non-LED reports', () => {
    const descriptor = Buffer.from([
      0x06, 0x31, 0xff, 0x09, 0x74, 0x75, 0x08, 0x95, 0x40, 0x91, 0x02,
    ]);
    expect(parseLedOutputReportId(descriptor)).toBeNull();
  });
});

describe('wireless device selection', () => {
  const device = { vendorId: 0x19f5, productId: 0x1111, usagePage: 1, usage: 6, product: 'NuPhy Kick75' };
  it('requires positive Bluetooth and model identification', () => {
    expect(wirelessKind(device, null)).toBeNull();
    expect(wirelessKind(device, '0003')).toBeNull();
    expect(wirelessKind({ ...device, product: 'NuPhy Air75' }, '0005')).toBeNull();
    expect(wirelessKind({ ...device, product: 'NuPhy Kick75 NuPhyIO' }, '0005')).toBeNull();
    expect(wirelessKind(device, '0005')).toBe('bluetooth');
    expect(wirelessKind({ ...device, path: 'BTHLEDEVICE-test' }, null)).toBe('bluetooth');
  });
  it('only accepts the dongle keyboard interface', () => {
    const dongle = { ...device, productId: 0x3247, interface: 0 };
    expect(wirelessKind(dongle, '0003')).toBe('2.4g');
    expect(wirelessKind({ ...dongle, interface: 1 }, null)).toBeNull();
    expect(wirelessKind({ ...dongle, vendorId: 1 }, null)).toBeNull();
    expect(wirelessKind({ ...dongle, usage: 2 }, null)).toBeNull();
    expect(wirelessKind(dongle, '0005')).toBeNull();
  });
});
