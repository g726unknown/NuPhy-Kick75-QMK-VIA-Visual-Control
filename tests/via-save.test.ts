import { describe, expect, it } from 'vitest';
import { fromViaSaveFile, keycodeExpression, toViaSaveFile } from '../src/shared/via-save';
import { makeProfile, profileToSnapshot } from '../src/shared/profile';
import { createDefaultKeymaps } from '../src/shared/default-keymap';
import type { ConnectionInfo, KeyboardSnapshot } from '../src/shared/types';

function makeSnapshot(): KeyboardSnapshot {
  return {
    keymaps: createDefaultKeymaps(),
    encoders: Array.from({ length: 8 }, () => ({ clockwise: 0xa9, counterclockwise: 0xaa })),
    lighting: { brightness: 100, effect: 2, speed: 80, hue: 30, saturation: 200 },
    macros: { count: 16, bufferSize: 1024, macros: Array.from({ length: 16 }, () => '') },
  };
}
const connection: ConnectionInfo = {
  connected: true, protocolVersion: 12, layerCount: 8,
  device: { path: 'test', product: 'Kick75', manufacturer: 'NuPhy', vendorId: 0x19f5, productId: 0x32d5 },
};

describe('VIA save compatibility', () => {
  it('exports the official flattened layer and encoder shapes', () => {
    const via = toViaSaveFile(makeProfile(makeSnapshot(), connection), 12);
    expect(via.vendorProductId).toBe(0x19f5 * 65536 + 0x32d5);
    expect(via.layers).toHaveLength(8);
    expect(via.layers[0]).toHaveLength(102);
    expect(via.layers[0][0]).toBe('KC_ESCAPE');
    expect(via.encoders?.[0]).toHaveLength(8);
    expect(via.encoders?.[0][0]).toEqual(['KC_AUDIO_VOL_DOWN', 'KC_AUDIO_VOL_UP']);
  });

  it('round-trips protocol-specific custom and macro keycodes', () => {
    const snapshot = makeSnapshot();
    snapshot.keymaps[0][0][0] = 0x7e00;
    snapshot.keymaps[0][0][1] = 0x7700;
    snapshot.keymaps[0][0][2] = 0x412c;
    const via = toViaSaveFile(makeProfile(snapshot, connection), 12);
    expect(via.layers[0].slice(0, 3)).toEqual(['CUSTOM(0)', 'MACRO(0)', 'LT(1,KC_SPACE)']);
    const imported = fromViaSaveFile(via, 12);
    expect(imported.keymaps[0][0].slice(0, 3)).toEqual([0x7e00, 0x7700, 0x412c]);
  });

  it('omits encoder data for stock-firmware snapshots without dynamic encoder support', () => {
    const snapshot = makeSnapshot();
    snapshot.encoders = [];
    const via = toViaSaveFile(makeProfile(snapshot, connection), 12);
    expect('encoders' in via).toBe(false);
  });

  it('preserves current lighting and macros when VIA omits them', () => {
    const snapshot = makeSnapshot();
    const via = toViaSaveFile(makeProfile(snapshot, connection), 12);
    delete via.macros;
    const imported = fromViaSaveFile(via, 12);
    const restored = profileToSnapshot(imported, snapshot);
    expect(restored.lighting).toEqual(snapshot.lighting);
    expect(restored.macros).toEqual(snapshot.macros);
  });

  it('rejects a VIA file for another keyboard', () => {
    const via = toViaSaveFile(makeProfile(makeSnapshot(), connection), 12);
    expect(() => fromViaSaveFile({ ...via, vendorProductId: 1 }, 12)).toThrow(/其他键盘/);
  });

  it('formats advanced mod-tap expressions', () => {
    expect(keycodeExpression(0x2104, 12)).toBe('MT(MOD_LCTL,KC_A)');
  });
});
