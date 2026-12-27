import { describe, expect, it } from 'vitest';
import { hexToHsv, hsvToHex } from '../src/shared/colors';
import { makeProfile, profileToSnapshot, validateProfile, validateSnapshot } from '../src/shared/profile';
import { createDefaultKeymaps } from '../src/shared/default-keymap';
import type { ConnectionInfo, KeyboardSnapshot } from '../src/shared/types';

function snapshot(): KeyboardSnapshot {
  return {
    keymaps: createDefaultKeymaps(),
    encoders: Array.from({ length: 8 }, () => ({ clockwise: 0xa9, counterclockwise: 0xaa })),
    lighting: { brightness: 200, effect: 1, speed: 100, hue: 0, saturation: 255 },
    macros: { count: 16, bufferSize: 1024, macros: Array.from({ length: 16 }, () => '') },
  };
}
const connection: ConnectionInfo = {
  connected: true, protocolVersion: 12, layerCount: 8,
  device: { path: 'test', product: 'Kick75', manufacturer: 'NuPhy', vendorId: 0x19f5, productId: 0x32d5 },
};

describe('colors and profile validation', () => {
  it('converts primary colors between hex and QMK HSV', () => {
    expect(hsvToHex(0, 255)).toBe('#ff0000');
    expect(hsvToHex(85, 255)).toBe('#00ff00');
    expect(hsvToHex(170, 255)).toBe('#0000ff');
    expect(hexToHsv('#ff0000')).toEqual({ hue: 0, saturation: 255 });
    expect(hexToHsv('#0000ff')).toEqual({ hue: 170, saturation: 255 });
  });

  it('round-trips a valid profile', () => {
    const profile = makeProfile(snapshot(), connection);
    const validated = validateProfile(JSON.parse(JSON.stringify(profile)));
    expect(validated.device.vendorId).toBe(0x19f5);
    expect(profileToSnapshot(validated, snapshot()).keymaps).toHaveLength(8);
  });

  it('allows snapshots without dynamic encoder data for stock firmware', () => {
    const stock = snapshot();
    stock.encoders = [];
    const profile = makeProfile(stock, connection);
    expect(validateProfile(profile).encoders).toEqual([]);
    expect(profileToSnapshot(validateProfile(profile), stock).encoders).toEqual([]);
  });

  it('blocks other devices, malformed matrices and invalid lighting', () => {
    const profile = makeProfile(snapshot(), connection);
    expect(() => validateProfile({ ...profile, device: { ...profile.device, productId: 1 } })).toThrow(/其他键盘/);
    const bad = snapshot();
    bad.keymaps[0][0][0] = 0x10000;
    expect(() => validateSnapshot(bad)).toThrow(/键码无效/);
    const badLighting = snapshot();
    badLighting.lighting.effect = 300;
    expect(() => validateSnapshot(badLighting)).toThrow(/灯光字段/);
  });
});

describe('restore preflight', () => {
  const sample = makeProfile({ ...snapshot(), capsBrightness: 111 }, connection);
  it('rejects incompatible numeric keycodes and excess layers', () => {
    expect(() => validateProfile(sample, { ...connection, protocolVersion: 11 })).toThrow(/VIA 11/);
    expect(() => validateProfile(sample, { ...connection, layerCount: 4 })).toThrow(/层数/);
  });
  it('catches broken macros before rendering and validates capacity before writes', () => {
    expect(() => validateProfile({ ...sample, macros: ['', '{'] })).toThrow(/M1.*未闭合/);
    expect(() => profileToSnapshot({ ...sample, macros: [''] }, snapshot())).toThrow(/槽位/);
    expect(() => profileToSnapshot({ ...sample, macros: Array(16).fill('a'.repeat(100)) }, snapshot())).toThrow(/容量/);
  });
  it('preserves Caps when absent, validates its range and skips unsupported hardware', () => {
    const target = { ...snapshot(), capsBrightness: 222 };
    expect(profileToSnapshot(sample, target).capsBrightness).toBe(111);
    expect(profileToSnapshot({ ...sample, capsBrightness: undefined }, target).capsBrightness).toBe(222);
    expect(profileToSnapshot(sample, snapshot()).capsBrightness).toBeUndefined();
    expect(() => validateProfile({ ...sample, capsBrightness: 0 })).toThrow(/Caps/);
  });
});
