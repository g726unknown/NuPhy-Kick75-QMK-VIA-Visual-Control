import { KICK75, RGB_EFFECTS } from './constants';
import { macroByteUsage } from './macro-codec';
import type { ConnectionInfo, KeyboardSnapshot, LightingState, ProfileFile } from './types';

const isByte = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 255;
const isKeycode = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 0xffff;

export function validateLighting(value: unknown): asserts value is LightingState {
  if (!value || typeof value !== 'object') throw new Error('灯光配置缺失');
  const lighting = value as Record<string, unknown>;
  for (const key of ['brightness', 'effect', 'speed', 'hue', 'saturation']) {
    if (!isByte(lighting[key]) || (key === 'effect' && lighting[key] >= RGB_EFFECTS.length)) throw new Error(`灯光字段 ${key} 无效`);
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
    if (!encoder || !isKeycode(encoder.clockwise) || !isKeycode(encoder.counterclockwise)) throw new Error('旋钮键码无效');
  });
  validateLighting(snapshot.lighting);
  if (snapshot.capsBrightness !== undefined && (!isByte(snapshot.capsBrightness) || !snapshot.capsBrightness)) throw new Error('Caps 亮度无效');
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
    ...(snapshot.capsBrightness !== undefined && { capsBrightness: snapshot.capsBrightness }),
    ...(!snapshot.macros.interrupted && { macros: snapshot.macros.macros }),
  };
}

export function validateProfile(value: unknown, target?: ConnectionInfo): ProfileFile {
  if (!value || typeof value !== 'object') throw new Error('配置文件不是有效的 JSON 对象');
  const profile = value as ProfileFile;
  if (profile.format !== 'kick75-control-profile' || profile.version !== 1) throw new Error('这不是 Kick75 Control v1 配置文件');
  if (profile.device?.vendorId !== KICK75.vendorId || profile.device?.productId !== KICK75.productId) throw new Error('配置文件属于其他键盘，已阻止导入');
  if (profile.device.matrix?.rows !== KICK75.matrix.rows || profile.device.matrix?.cols !== KICK75.matrix.cols) throw new Error('配置文件的键盘矩阵不匹配');
  if (typeof profile.device.name !== 'string' || typeof profile.createdAt !== 'string' || !Number.isFinite(Date.parse(profile.createdAt))) throw new Error('配置文件的设备名称或日期无效');
  const protocol = profile.device.protocolVersion;
  if (![11, 12, 13].includes(protocol)) throw new Error('配置文件的 VIA 协议版本无效');
  if (target && protocol !== target.protocolVersion) throw new Error(`备份使用 VIA ${protocol}，当前键盘使用 VIA ${target.protocolVersion}。为防止键码错位，请在原协议下导出 VIA 文本格式再导入。`);
  if (target && profile.device.layerCount > (target.layerCount ?? 0)) throw new Error('配置层数超过当前键盘的层数');
  const snapshot: KeyboardSnapshot = {
    keymaps: profile.keymaps,
    encoders: profile.encoders ?? [],
    capsBrightness: profile.capsBrightness,
    lighting: profile.lighting ?? { brightness: 0, effect: 0, speed: 0, hue: 0, saturation: 0 },
    macros: { count: profile.macros?.length ?? 0, bufferSize: 65535, macros: profile.macros ?? [] },
  };
  validateSnapshot(snapshot);
  if (profile.macros !== undefined) {
    if (!profile.macros || !profile.macros.length || profile.macros.length > 255) throw new Error('宏槽位数量无效');
    if (macroByteUsage(profile.macros) > 65535) throw new Error('宏配置过大');
  }
  if (profile.device.layerCount !== profile.keymaps.length) throw new Error('配置文件的层数与键位数据不一致');
  return profile;
}

export function profileToSnapshot(profile: ProfileFile, current: KeyboardSnapshot): KeyboardSnapshot {
  if (profile.keymaps.length > current.keymaps.length) throw new Error('配置层数超过当前键盘的层数');
  if (profile.macros) {
    if (profile.macros.length !== current.macros.count) throw new Error(`宏槽位数量不匹配，当前键盘有 ${current.macros.count} 个槽位`);
    if (macroByteUsage(profile.macros) > current.macros.bufferSize) throw new Error('配置中的宏超过当前键盘容量');
  }
  return {
    capsBrightness: current.capsBrightness === undefined ? undefined : profile.capsBrightness ?? current.capsBrightness,
    keymaps: profile.keymaps,
    encoders: current.encoders.length === 0 ? [] : (profile.encoders ?? current.encoders).slice(0, profile.keymaps.length),
    lighting: profile.lighting ?? current.lighting,
    macros: profile.macros
      ? { count: current.macros.count, bufferSize: current.macros.bufferSize, macros: profile.macros }
      : current.macros,
  };
}
