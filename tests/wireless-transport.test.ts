import { describe, expect, it } from 'vitest';
import { parseLedOutputReportId } from '../src/main/wireless-agent-transport';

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
