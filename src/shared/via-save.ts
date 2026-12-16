import { KICK75 } from './constants';
import { basicKeycodeName, getKeycodeScheme, getKeycodes, parseAnyKeycode } from './keycodes';
import type { ProfileFile } from './types';
import { validateProfile } from './profile';

export interface ViaSaveFile {
  name: string;
  vendorProductId: number;
  layers: string[][];
  macros?: string[];
  encoders?: [string, string][][];
}

const MOD_NAMES: Record<number, string> = {
  0x01: 'MOD_LCTL', 0x02: 'MOD_LSFT', 0x04: 'MOD_LALT', 0x08: 'MOD_LGUI',
  0x11: 'MOD_RCTL', 0x12: 'MOD_RSFT', 0x14: 'MOD_RALT', 0x18: 'MOD_RGUI',
};

export function keycodeExpression(code: number, protocol: number): string {
  const scheme = getKeycodeScheme(protocol);
  if (code >= scheme.macro && code < scheme.macro + 16) return `MACRO(${code - scheme.macro})`;
  if (code >= scheme.custom && code < scheme.custom + 25) return `CUSTOM(${code - scheme.custom})`;
  const known = getKeycodes(protocol).find((keycode) => keycode.code === code);
  if (known) return known.name;
  if (code >= 0x4000 && code <= 0x4fff) {
    const basic = basicKeycodeName(code & 0xff);
    return `LT(${(code >> 8) & 0x0f},${basic})`;
  }
  if (code >= scheme.modTap && code <= scheme.modTap + 0x1fff) {
    const mod = MOD_NAMES[(code >> 8) & 0x1f];
    if (mod) return `MT(${mod},${basicKeycodeName(code & 0xff)})`;
  }
  return `0x${code.toString(16).toUpperCase()}`;
}

export function toViaSaveFile(profile: ProfileFile, protocol: number): ViaSaveFile {
  const encoderLayers: [string, string][] | undefined = profile.encoders && profile.encoders.length > 0
    ? profile.encoders.map((encoder) => [
        keycodeExpression(encoder.counterclockwise, protocol),
        keycodeExpression(encoder.clockwise, protocol),
      ])
    : undefined;
  return {
    name: KICK75.name,
    vendorProductId: KICK75.vendorId * 65536 + KICK75.productId,
    layers: profile.keymaps.map((layer) => layer.flat().map((code) => keycodeExpression(code, protocol))),
    ...(profile.macros ? { macros: profile.macros } : {}),
    ...(encoderLayers ? { encoders: [encoderLayers] } : {}),
  };
}

export function isViaSaveFile(value: unknown): value is ViaSaveFile {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ViaSaveFile>;
  return typeof candidate.name === 'string' && typeof candidate.vendorProductId === 'number' && Array.isArray(candidate.layers);
}

export function fromViaSaveFile(value: ViaSaveFile, protocol: number): ProfileFile {
  if (value.vendorProductId !== KICK75.vendorId * 65536 + KICK75.productId) throw new Error('VIA 配置属于其他键盘，已阻止导入');
  if (value.layers.length < 1 || value.layers.length > 8) throw new Error('VIA 配置的层数无效');
  const matrixSize = KICK75.matrix.rows * KICK75.matrix.cols;
  const keymaps = value.layers.map((layer, layerIndex) => {
    if (!Array.isArray(layer) || layer.length !== matrixSize || !layer.every((code) => typeof code === 'string')) throw new Error(`VIA 配置的层 ${layerIndex} 应包含 ${matrixSize} 个键码`);
    const values = layer.map((code) => parseAnyKeycode(code, protocol));
    return Array.from({ length: KICK75.matrix.rows }, (_, row) => values.slice(row * KICK75.matrix.cols, (row + 1) * KICK75.matrix.cols));
  });
  let encoders: ProfileFile['encoders'];
  if (value.encoders !== undefined) {
    if (!Array.isArray(value.encoders[0]) || value.encoders[0].length !== value.layers.length) throw new Error('VIA 配置的旋钮层数与键位层数不一致');
    encoders = value.encoders[0].map((pair, layer) => {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error(`VIA 配置的层 ${layer} 旋钮数据无效`);
      return { counterclockwise: parseAnyKeycode(pair[0], protocol), clockwise: parseAnyKeycode(pair[1], protocol) };
    });
  }
  if (value.macros !== undefined && (!Array.isArray(value.macros) || !value.macros.every((macro) => typeof macro === 'string'))) throw new Error('VIA 配置的宏数据无效');
  const profile: ProfileFile = {
    format: 'kick75-control-profile', version: 1, createdAt: new Date().toISOString(), source: 'via',
    device: {
      name: KICK75.name, vendorId: KICK75.vendorId, productId: KICK75.productId,
      protocolVersion: protocol, layerCount: keymaps.length, matrix: KICK75.matrix,
    },
    keymaps,
    ...(encoders ? { encoders } : {}),
    ...(value.macros ? { macros: value.macros } : {}),
  };
  return validateProfile(profile);
}
