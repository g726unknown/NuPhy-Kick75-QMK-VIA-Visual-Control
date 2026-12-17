import { EXTENSION_AGENT_COMMAND, EXTENSION_CAPS_LIGHT_COMMAND, EXTENSION_CHANNEL, EXTENSION_STATUS_COMMAND, EXTENSION_STATUS_V1_COMMAND, KICK75 } from './constants';
import type { AgentCapabilities, AgentState, KeyboardSnapshot, KeyboardStatus, LightingState, MacroState } from './types';
import { agentStateToCode } from './agent';
import { decodeMacroBuffer, encodeMacros } from './macro-codec';

export interface HidTransport {
  write(report: Uint8Array): Promise<void>;
  read(timeoutMs: number): Promise<Uint8Array>;
}

export const VIA_COMMAND = {
  GET_PROTOCOL_VERSION: 0x01,
  GET_KEYBOARD_VALUE: 0x02,
  SET_KEYBOARD_VALUE: 0x03,
  GET_KEYCODE: 0x04,
  SET_KEYCODE: 0x05,
  CUSTOM_SET_VALUE: 0x07,
  CUSTOM_GET_VALUE: 0x08,
  CUSTOM_SAVE: 0x09,
  EEPROM_RESET: 0x0a,
  MACRO_GET_COUNT: 0x0c,
  MACRO_GET_BUFFER_SIZE: 0x0d,
  MACRO_GET_BUFFER: 0x0e,
  MACRO_SET_BUFFER: 0x0f,
  MACRO_RESET: 0x10,
  GET_LAYER_COUNT: 0x11,
  KEYMAP_GET_BUFFER: 0x12,
  KEYMAP_SET_BUFFER: 0x13,
  GET_ENCODER: 0x14,
  SET_ENCODER: 0x15,
} as const;

const RGB_CHANNEL = 3;
const RGB_VALUE = { brightness: 1, effect: 2, speed: 3, color: 4 } as const;
const MAX_CHUNK = 28;
const to16 = (high: number, low: number) => (high << 8) | low;
const from16 = (value: number) => [(value >> 8) & 0xff, value & 0xff];
const assertByte = (value: number, label: string) => {
  if (!Number.isInteger(value) || value < 0 || value > 255) throw new Error(`${label} 必须是 0–255 的整数`);
};
const assertKeycode = (value: number) => {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw new Error('键码必须是 16 位无符号整数');
};

export class UnsupportedCommandError extends Error {
  constructor(readonly command: number) {
    super(`键盘不支持指令 0x${command.toString(16).padStart(2, '0')}`);
    this.name = 'UnsupportedCommandError';
  }
}

export class ViaProtocol {
  private queue: Promise<void> = Promise.resolve();
  private protocolVersion?: number;
  private encodersUnsupported = false;

  constructor(private readonly transport: HidTransport) {}

  command(command: number, data: number[] = [], timeoutMs = 1500): Promise<Uint8Array> {
    [...data, command].forEach((byte) => assertByte(byte, 'HID 指令'));
    const execute = () => this.executeCommand(command, data, timeoutMs);
    const result = this.queue.then(execute, execute);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async executeCommand(command: number, data: number[], timeoutMs: number): Promise<Uint8Array> {
    const report = new Uint8Array(33);
    report[1] = command;
    report.set(data, 2);
    await this.transport.write(report);
    const response = await this.transport.read(timeoutMs);
    if (response.length < 6) throw new Error('键盘返回了过短的 HID 数据');
    if (response[0] === 0xff) throw new UnsupportedCommandError(command);
    if (response[0] !== command || !data.every((byte, index) => response[index + 1] === byte)) {
      throw new Error('键盘响应与发送的指令不匹配，请重新连接后再试');
    }
    return response;
  }

  async getProtocolVersion(): Promise<number> {
    const res = await this.command(VIA_COMMAND.GET_PROTOCOL_VERSION);
    this.protocolVersion = to16(res[1], res[2]);
    return this.protocolVersion;
  }

  async getLayerCount(): Promise<number> {
    const version = await this.getProtocolVersion();
    if (version < 8) return 4;
    const res = await this.command(VIA_COMMAND.GET_LAYER_COUNT);
    return res[1];
  }

  async getKeymap(layer: number): Promise<number[][]> {
    const { rows, cols } = KICK75.matrix;
    const length = rows * cols;
    const values: number[] = [];
    for (let offset = 0; offset < length * 2; offset += MAX_CHUNK) {
      const size = Math.min(MAX_CHUNK, length * 2 - offset);
      const res = await this.command(VIA_COMMAND.KEYMAP_GET_BUFFER, [...from16(layer * length * 2 + offset), size]);
      for (let index = 0; index < size; index += 2) values.push(to16(res[4 + index], res[5 + index]));
    }
    return Array.from({ length: rows }, (_, row) => values.slice(row * cols, (row + 1) * cols));
  }

  async setKey(layer: number, row: number, col: number, keycode: number): Promise<number> {
    assertKeycode(keycode);
    const res = await this.command(VIA_COMMAND.SET_KEYCODE, [layer, row, col, ...from16(keycode)]);
    return to16(res[4], res[5]);
  }

  async setKeymap(layer: number, keymap: number[][]): Promise<void> {
    const bytes = keymap.flat(2).flatMap((keycode) => {
      assertKeycode(keycode);
      return from16(keycode);
    });
    const layerSize = KICK75.matrix.rows * KICK75.matrix.cols * 2;
    for (let offset = 0; offset < bytes.length; offset += MAX_CHUNK) {
      const chunk = bytes.slice(offset, offset + MAX_CHUNK);
      await this.command(VIA_COMMAND.KEYMAP_SET_BUFFER, [...from16(layer * layerSize + offset), chunk.length, ...chunk]);
    }
  }

  async getEncoder(layer: number, id: number, clockwise: boolean): Promise<number> {
    const res = await this.command(VIA_COMMAND.GET_ENCODER, [layer, id, Number(clockwise)]);
    return to16(res[4], res[5]);
  }

  async getEncoders(layer: number): Promise<Array<{ clockwise: number; counterclockwise: number }>> {
    if (this.encodersUnsupported) return [];
    try {
      const clockwise = await this.getEncoder(layer, 0, true);
      const counterclockwise = await this.getEncoder(layer, 0, false);
      return [{ clockwise, counterclockwise }];
    } catch (error) {
      if (error instanceof UnsupportedCommandError && error.command === VIA_COMMAND.GET_ENCODER) {
        this.encodersUnsupported = true;
        return [];
      }
      throw error;
    }
  }

  async setEncoder(layer: number, id: number, clockwise: boolean, keycode: number): Promise<void> {
    if (this.encodersUnsupported) throw new Error('当前键盘固件未开放 VIA 动态旋钮映射，无法写入旋钮旋转键码');
    assertKeycode(keycode);
    try {
      await this.command(VIA_COMMAND.SET_ENCODER, [layer, id, Number(clockwise), ...from16(keycode)]);
      const confirmed = await this.getEncoder(layer, id, clockwise);
      if (confirmed !== keycode) throw new Error('旋钮键码读回结果不一致，请重试');
    } catch (error) {
      if (error instanceof UnsupportedCommandError && error.command === VIA_COMMAND.GET_ENCODER) {
        this.encodersUnsupported = true;
        throw new Error('当前键盘固件未开放 VIA 动态旋钮映射，无法写入旋钮旋转键码');
      }
      throw error;
    }
  }

  private async getCustom(channel: number, value: number): Promise<number[]> {
    const res = await this.command(VIA_COMMAND.CUSTOM_GET_VALUE, [channel, value]);
    return Array.from(res.slice(3));
  }

  private async setCustom(channel: number, value: number, data: number[] = []): Promise<void> {
    await this.command(VIA_COMMAND.CUSTOM_SET_VALUE, [channel, value, ...data]);
  }

  async getLighting(): Promise<LightingState> {
    const [brightness, effect, speed, color] = await Promise.all([
      this.getCustom(RGB_CHANNEL, RGB_VALUE.brightness),
      this.getCustom(RGB_CHANNEL, RGB_VALUE.effect),
      this.getCustom(RGB_CHANNEL, RGB_VALUE.speed),
      this.getCustom(RGB_CHANNEL, RGB_VALUE.color),
    ]);
    return { brightness: brightness[0], effect: effect[0], speed: speed[0], hue: color[0], saturation: color[1] };
  }

  async setLighting(patch: Partial<LightingState>): Promise<LightingState> {
    const current = await this.getLighting();
    const next = { ...current, ...patch };
    Object.entries(next).forEach(([key, value]) => assertByte(value, key));
    if (patch.brightness !== undefined) await this.setCustom(RGB_CHANNEL, RGB_VALUE.brightness, [next.brightness]);
    if (patch.effect !== undefined) await this.setCustom(RGB_CHANNEL, RGB_VALUE.effect, [next.effect]);
    if (patch.speed !== undefined) await this.setCustom(RGB_CHANNEL, RGB_VALUE.speed, [next.speed]);
    if (patch.hue !== undefined || patch.saturation !== undefined) {
      await this.setCustom(RGB_CHANNEL, RGB_VALUE.color, [next.hue, next.saturation]);
    }
    await this.command(VIA_COMMAND.CUSTOM_SAVE, [RGB_CHANNEL]);
    const confirmed = await this.getLighting();
    for (const [key, value] of Object.entries(patch)) {
      // QMK's VIA brightness scale is quantized by RGB_MATRIX_MAXIMUM_BRIGHTNESS:
      // a valid write can read back one or two units away. Return the real readback.
      const tolerance = key === 'brightness' ? 2 : 0;
      if (Math.abs(confirmed[key as keyof LightingState] - value) > tolerance) {
        throw new Error(`灯光字段 ${key} 读回结果不一致，请重试`);
      }
    }
    return confirmed;
  }

  async getMacroBytes(): Promise<{ count: number; bufferSize: number; bytes: number[] }> {
    const count = (await this.command(VIA_COMMAND.MACRO_GET_COUNT))[1];
    const sizeRes = await this.command(VIA_COMMAND.MACRO_GET_BUFFER_SIZE);
    const bufferSize = to16(sizeRes[1], sizeRes[2]);
    const bytes: number[] = [];
    for (let offset = 0; offset < bufferSize; offset += MAX_CHUNK) {
      const size = Math.min(MAX_CHUNK, bufferSize - offset);
      const res = await this.command(VIA_COMMAND.MACRO_GET_BUFFER, [...from16(offset), size]);
      bytes.push(...res.slice(4, 4 + size));
    }
    return { count, bufferSize, bytes };
  }

  async getMacros(): Promise<MacroState> {
    const { count, bufferSize, bytes } = await this.getMacroBytes();
    return { count, bufferSize, macros: decodeMacroBuffer(bytes, count) };
  }

  async setMacros(macros: string[]): Promise<MacroState> {
    const { count, bufferSize } = await this.getMacroBytes();
    if (bufferSize < 1 || count < 1) throw new Error('当前固件未启用宏');
    if (macros.length !== count) throw new Error(`宏槽位数量不匹配：固件有 ${count} 个，待写入 ${macros.length} 个`);
    const data = encodeMacros(macros);
    if (data.length > bufferSize) throw new Error(`宏共占用 ${data.length} 字节，超过键盘的 ${bufferSize} 字节容量`);
    await this.command(VIA_COMMAND.MACRO_RESET);
    const finalOffset = bufferSize - 1;
    try {
      await this.command(VIA_COMMAND.MACRO_SET_BUFFER, [...from16(finalOffset), 1, 0xff]);
      for (let offset = 0; offset < data.length; offset += MAX_CHUNK) {
        const chunk = data.slice(offset, offset + MAX_CHUNK);
        await this.command(VIA_COMMAND.MACRO_SET_BUFFER, [...from16(offset), chunk.length, ...chunk]);
      }
    } finally {
      await this.command(VIA_COMMAND.MACRO_SET_BUFFER, [...from16(finalOffset), 1, 0]);
    }
    const confirmed = await this.getMacros();
    const expected = decodeMacroBuffer(data, count);
    if (JSON.stringify(confirmed.macros) !== JSON.stringify(expected)) throw new Error('宏读回结果不一致，请从备份恢复后重试');
    return confirmed;
  }

  async getMatrixState(): Promise<number[]> {
    const modernOffset = (this.protocolVersion ?? 12) >= 12;
    const res = await this.command(VIA_COMMAND.GET_KEYBOARD_VALUE, modernOffset ? [0x03, 0] : [0x03]);
    const start = modernOffset ? 3 : 2;
    return Array.from({ length: KICK75.matrix.rows }, (_, row) => {
      const offset = start + row * 3;
      return (res[offset] << 16) | (res[offset + 1] << 8) | res[offset + 2];
    });
  }

  async getAgentCapabilities(): Promise<AgentCapabilities | null> {
    try {
      const res = await this.command(VIA_COMMAND.CUSTOM_GET_VALUE, [EXTENSION_CHANNEL, EXTENSION_AGENT_COMMAND], 750);
      if (res[3] !== 1) return null;
      return {
        version: res[3],
        capsOnCapsKey: Boolean(res[5] & 0x01),
        wirelessSupported: Boolean(res[5] & 0x02),
      };
    } catch {
      return null;
    }
  }

  async setAgentState(state: AgentState): Promise<void> {
    const code = agentStateToCode(state);
    const res = await this.command(VIA_COMMAND.CUSTOM_SET_VALUE, [EXTENSION_CHANNEL, EXTENSION_AGENT_COMMAND, code], 750);
    if (res[3] !== code) throw new Error('键盘未确认 Agent 状态写入');
  }

  async getCapsBrightness(): Promise<number | null> {
    try {
      const res = await this.command(VIA_COMMAND.CUSTOM_GET_VALUE, [EXTENSION_CHANNEL, EXTENSION_CAPS_LIGHT_COMMAND], 750);
      if (res[3] !== 1) return null;
      const value = res[4];
      return value >= 1 && value <= 255 ? value : null;
    } catch {
      return null;
    }
  }

  async setCapsBrightness(value: number): Promise<number> {
    const brightness = Math.min(255, Math.max(1, Math.round(value)));
    const res = await this.command(VIA_COMMAND.CUSTOM_SET_VALUE, [EXTENSION_CHANNEL, EXTENSION_CAPS_LIGHT_COMMAND, brightness], 750);
    if (res[3] !== brightness) throw new Error('键盘未确认 Caps 指示灯亮度写入');
    const confirmed = await this.getCapsBrightness();
    if (confirmed !== brightness) throw new Error('Caps 指示灯亮度读回结果不一致');
    return confirmed;
  }

  async getStatus(): Promise<KeyboardStatus | null> {
    try {
      const res = await this.command(VIA_COMMAND.CUSTOM_GET_VALUE, [EXTENSION_CHANNEL, EXTENSION_STATUS_COMMAND], 750);
      if (res[3] !== 2) return null;
      const flags = res[4];
      const batteryKnown = Boolean(flags & 0x01) && res[5] <= 100;
      return {
        battery: batteryKnown ? res[5] : 0,
        batteryKnown,
        charging: Boolean(flags & 0x02),
        chargeRaw: res[6],
        linkMode: res[7],
        wirelessState: res[8],
        systemMode: res[9] === 0xa1 ? 'windows' : res[9] === 0xa2 ? 'mac' : 'unknown',
        sleepEnabled: Boolean(res[12]),
        statusValid: Boolean(flags & 0x01),
        sequence: res[13] | (res[14] << 8),
        uptimeMs: (res[15] | (res[16] << 8) | (res[17] << 16) | (res[18] << 24)) >>> 0,
        updatedAt: Date.now(),
      };
    } catch {
      try {
        const res = await this.command(VIA_COMMAND.CUSTOM_GET_VALUE, [EXTENSION_CHANNEL, EXTENSION_STATUS_V1_COMMAND], 500);
        if (res[3] !== 1) return null;
        return {
          battery: Math.min(100, res[4]),
          charging: Boolean(res[5] & 1),
          chargeRaw: res[5],
          linkMode: res[6],
          wirelessState: res[7],
          sleepEnabled: Boolean(res[8]),
          systemMode: res[14] === 0xa1 ? 'windows' : res[14] === 0xa2 ? 'mac' : 'unknown',
          updatedAt: Date.now(),
        };
      } catch {
        return null;
      }
    }
  }

  async readSnapshot(layerCount: number): Promise<KeyboardSnapshot> {
    const keymaps = [];
    const encoders = [];
    for (let layer = 0; layer < layerCount; layer++) {
      keymaps.push(await this.getKeymap(layer));
      encoders.push(...await this.getEncoders(layer));
    }
    const [lighting, macros] = await Promise.all([this.getLighting(), this.getMacros()]);
    return { keymaps, encoders, lighting, macros };
  }

  async restoreSnapshot(snapshot: KeyboardSnapshot): Promise<void> {
    for (let layer = 0; layer < snapshot.keymaps.length; layer++) {
      await this.setKeymap(layer, snapshot.keymaps[layer]);
      const encoder = snapshot.encoders[layer];
      if (encoder) {
        await this.setEncoder(layer, 0, false, encoder.counterclockwise);
        await this.setEncoder(layer, 0, true, encoder.clockwise);
      }
    }
    await this.setMacros(snapshot.macros.macros);
    await this.setLighting(snapshot.lighting);
  }

  async resetEeprom(): Promise<void> {
    await this.command(VIA_COMMAND.EEPROM_RESET);
  }
}
