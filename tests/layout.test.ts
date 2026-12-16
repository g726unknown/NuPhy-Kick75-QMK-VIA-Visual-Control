import { describe, expect, it } from 'vitest';
import { KEY_POSITIONS } from '../src/shared/layout';
import { createDefaultKeymaps } from '../src/shared/default-keymap';
import { getKeycodeScheme, keycodeLabel, parseAnyKeycode } from '../src/shared/keycodes';

 describe('Kick75 layout and keycodes', () => {
  it('parses every matrix key and the combined rotary encoder', () => {
    expect(KEY_POSITIONS).toHaveLength(81);
    expect(KEY_POSITIONS.filter((key) => key.encoderId !== undefined)).toHaveLength(1);
    expect(KEY_POSITIONS.find((key) => key.encoderId === 0)).toMatchObject({ row: 0, col: 16 });
    expect(new Set(KEY_POSITIONS.map((key) => `${key.row},${key.col}`)).size).toBe(81);
  });

  it('applies the KLE y offset to following rows and never overlaps keys', () => {
    expect([...new Set(KEY_POSITIONS.map((key) => key.y))]).toEqual([0, 1.25,2.25, 3.25, 4.25, 5.25]);
    for (let i = 0; i < KEY_POSITIONS.length; i++) {
      for (let j = i + 1; j < KEY_POSITIONS.length; j++) {
        const a = KEY_POSITIONS[i];
        const b = KEY_POSITIONS[j];
        const overlap = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
        expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it('creates complete eight-layer demo keymaps', () => {
    const keymaps = createDefaultKeymaps();
    expect(keymaps).toHaveLength(8);
    expect(keymaps[0]).toHaveLength(6);
    expect(keymaps[0][0]).toHaveLength(17);
    expect(keymaps[0][0][0]).toBe(0x29);
    expect(keymaps[0][5][6]).toBe(0x2c);
    expect(keymaps[0][0][12]).toBe(0xa9);
    expect(keymaps[0][2][14]).toBe(0x4c);
    expect(keymaps[0][1][16]).toBe(0x4b);
  });

  it('uses protocol-specific macro, custom and layer ranges', () => {
    expect(getKeycodeScheme(11)).toMatchObject({ macro: 0x7702, custom: 0x7f00, momentary: 0x5220 });
    expect(getKeycodeScheme(12)).toMatchObject({ macro: 0x7700, custom: 0x7e00, momentary: 0x5220 });
    expect(getKeycodeScheme(10)).toMatchObject({ macro: 0x5f12, custom: 0x5f80, momentary: 0x5100 });
    expect(parseAnyKeycode('M0', 12)).toBe(0x7700);
    expect(parseAnyKeycode('CUSTOM(0)', 12)).toBe(0x7e00);
    expect(parseAnyKeycode('MO(1)', 12)).toBe(0x5221);
    expect(parseAnyKeycode('LT(1,KC_SPC)', 12)).toBe(0x412c);
    expect(parseAnyKeycode('C(KC_A)', 12)).toBe(0x0104);
    expect(keycodeLabel(0x7842, 13)).toBe('RGB 开关');
  });

  it('rejects invalid advanced keycodes and out-of-range numbers', () => {
    expect(() => parseAnyKeycode('NOT_A_KEY')).toThrow();
    expect(() => parseAnyKeycode('0x10000')).toThrow();
    expect(() => parseAnyKeycode('MO(99)')).toThrow();
  });
});
