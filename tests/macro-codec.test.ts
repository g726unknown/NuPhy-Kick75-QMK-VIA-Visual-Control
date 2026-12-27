import { describe, expect, it } from 'vitest';
import { decodeMacroBuffer, encodeMacroExpression, encodeMacros, macroByteUsage } from '../src/shared/macro-codec';

 describe('VIA macro codec', () => {
  it('encodes and decodes text, taps, chords and delays', () => {
    const source = 'hello{KC_ENTER}{KC_LCTL,KC_A}{250}{+KC_LSFT}A{-KC_LSFT}';
    const encoded = encodeMacroExpression(source);
    const decoded = decodeMacroBuffer([...encoded, 0], 1)[0];
    expect(decoded).toContain('hello');
    expect(decoded).toContain('{KC_ENTER}');
    expect(decoded).toContain('{250}');
    expect(decoded).toContain('{+KC_LSHIFT}');
    expect(encodeMacroExpression(decoded)).toEqual(encoded);
  });

  it('keeps empty macro slots and escaped braces', () => {
    const macros = ['', '\\{literal}', '', '{KC_F1}'];
    const bytes = encodeMacros(macros);
    expect(bytes[0]).toBe(0);
    expect(decodeMacroBuffer(bytes, 4)).toEqual(macros);
    expect(macroByteUsage(macros)).toBe(bytes.length);
  });

  it('rejects malformed or unsupported expressions', () => {
    expect(() => encodeMacroExpression('{KC_A')).toThrow(/未闭合/);
    expect(() => encodeMacroExpression('{10000}')).toThrow(/9999/);
    expect(() => encodeMacroExpression('中文')).toThrow(/ASCII/);
    expect(() => encodeMacroExpression('{MO(1)}')).toThrow(/宏不支持/);
    expect(() => encodeMacroExpression('{}')).toThrow(/空/);
  });
});

it('never puts a null action or a five-digit delay into the QMK stream', () => {
  expect(() => encodeMacroExpression('{KC_NO}')).toThrow(/KC_NO/);
  expect(() => encodeMacroExpression('{KC_A,KC_NO}')).toThrow(/KC_NO/);
  expect(encodeMacroExpression('{00001}A')).toEqual(encodeMacroExpression('{1}A'));
  expect(() => decodeMacroBuffer([1, 1, 0, 0], 1)).toThrow();
});
