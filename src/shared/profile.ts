import { KICK75 } from './constants';
import type { ConnectionInfo, KeyboardSnapshot, LightingState, ProfileFile } from './types';

const isByte = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 255;
const isKeycode = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 0xffff;

export function validateLighting(value: unknown): asserts value is LightingState {
  if (!value || typeof value !== 'object') throw new Error('灯光配置缺失');
  const lighting = value as Record<string, unknown>;
  for (const key of ['brightness', 'effect', 'speed', 'hue', 'saturation']) {
    if (!isByte(lighting[key])) throw new Error(`灯光字段 ${key} 无效`);
  }
}

export function validateSnapshot(value: unknown): asserts value is KeyboardSnapshot {
  if (!value || typeof value !== 'object') throw new Error('配置内容无效');
  const snapshot = value as KeyboardSnapshot;
  if (!Array.isArray(snapshot.keymaps) || snapshot.keymaps.length < 1 || snapshot.keymaps.length > 8) throw new Error('键位层数量无效');
  snapshot.keymaps.forEach((layer, layerIndex) => {
    if (!Array.isArray(layer) || layer.length !== KICK75.matrix.rows) throw new Error(`层 ${layerIndex} 的行数无效`);
    layer.forEach((row) => {
      if (!Array.isArray(row) || row.length !== KICK75.matrix.cols || !row.every(isKeycode)) throw new Error(`层 ${layerIndex} 的矩阵或键码无效`);
    });
  });
  if (!Array.isArray(snapshot.encoders) || (snapshot.encoders.length !== 0 && snapshot.encoders.length !== snapshot.keymaps.length)) throw new Error('旋钮层配置无效');
  snapshot.encoders.forEach((encoder) => {
    if (!isKeycode(encoder.clockwise) || !isKeycode(encoder.counterclockwise)) throw new Error('旋钮键码无效');
  });
  validateLighting(snapshot.lighting);
  if (!snapshot.macros || !Array.isArray(snapshot.macros.macros) || !snapshot.macros.macros.every((macro) => typeof macro === 'string')) throw new Error('宏配置无效');
  if (!Number.isInteger(snapshot.macros.bufferSize) || snapshot.macros.bufferSize < 1) throw new Error('宏容量无效');
}

export function makeProfile(snapshot: KeyboardSnapshot, connection: ConnectionInfo): ProfileFile {
  validateSnapshot(snapshot);
  if (!connection.device || connection.protocolVersion === undefined) throw new Error('请先连接键盘');
  return {
    format: 'kick75-control-profile',
    version: 1,
    createdAt: new Date().toISOString(),
    source: 'kick75-control',
    device: {
      name: KICK75.name,
      vendorId: KICK75.vendorId,
      productId: KICK75.productId,
      protocolVersion: connection.protocolVersion,
      layerCount: snapshot.keymaps.length,
      matrix: KICK75.matrix,
    },
    keymaps: snapshot.keymaps,
    encoders: snapshot.encoders,
    lighting: snapshot.lighting,
    macros: snapshot.macros.macros,
  };
}

export function validateProfile(value: unknown): ProfileFile {
  if (!value || typeof value !== 'object') throw new Error('配置文件不是有效的 JSON 对象');
  const profile = value as ProfileFile;
  if (profile.format !== 'kick75-control-profile' || profile.version !== 1) throw new Error('这不是 Kick75 Control v1 配置文件');
  if (profile.device?.vendorId !== KICK75.vendorId || profile.device?.productId !== KICK75.productId) throw new Error('配置文件属于其他键盘，已阻止导入');
  if (profile.device.matrix?.rows !== KICK75.matrix.rows || profile.device.matrix?.cols !== KICK75.matrix.cols) throw new Error('配置文件的键盘矩阵不匹配');
  const layerCount = Array.isArray(profile.keymaps) ? profile.keymaps.length : 0;
  const snapshot: KeyboardSnapshot = {
    keymaps: profile.keymaps,
    encoders: profile.encoders ?? Array.from({ length: layerCount }, () => ({ clockwise: 0xa9, counterclockwise: 0xaa })),
    lighting: profile.lighting ?? { brightness: 0, effect: 0, speed: 0, hue: 0, saturation: 0 },
    macros: { count: profile.macros?.length ?? 0, bufferSize: 65535, macros: profile.macros ?? [] },
  };
  validateSnapshot(snapshot);
  if (profile.device.layerCount !== profile.keymaps.length) throw new Error('配置文件的层数与键位数据不一致');
  return profile;
}

export function profileToSnapshot(profile: ProfileFile, current: KeyboardSnapshot): KeyboardSnapshot {
  return {
    keymaps: profile.keymaps,
    encoders: current.encoders.length === 0 ? [] : (profile.encoders ?? current.encoders).slice(0, profile.keymaps.length),
    lighting: profile.lighting ?? current.lighting,
    macros: profile.macros
      ? { count: current.macros.count, bufferSize: current.macros.bufferSize, macros: profile.macros }
      : current.macros,
  };
}
