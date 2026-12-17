import { describe, expect, it } from 'vitest';
import { ViaProtocol, VIA_COMMAND, type HidTransport } from '../src/shared/via-protocol';

class FakeTransport implements HidTransport {
  writes: Uint8Array[] = [];
  responses: Uint8Array[] = [];
  keymap = Array.from({ length: 6 * 17 }, (_, index) => index + 4);
  lighting = { brightness: 180, effect: 1, speed: 100, hue: 20, saturation: 220 };
  macroBuffer = new Uint8Array(1024);
  encoder = 0xa9;
  unsupportedEncoder = false;
  unsupportedAgent = false;
  agentStateCode = 0;
  unsupportedCaps = false;
  capsBrightness = 255;
  brightnessReadbackDelta = 0;

  async write(report: Uint8Array): Promise<void> {
    this.writes.push(report);
    const command = report[1];
    const data = Array.from(report.slice(2));
    const response = new Uint8Array(32);
    response[0] = command;
    response.set(data, 1);
    if (command === VIA_COMMAND.GET_PROTOCOL_VERSION) { response[1] = 0; response[2] = 12; }
    if (command === VIA_COMMAND.GET_LAYER_COUNT) response[1] = 8;
    if (command === VIA_COMMAND.KEYMAP_GET_BUFFER) {
      const offset = (data[0] << 8) | data[1];
      const size = data[2];
      for (let i = 0; i < size; i += 2) {
        const value = this.keymap[(offset + i) / 2];
        response[4 + i] = value >> 8;
        response[5 + i] = value & 0xff;
      }
    }
    if (command === VIA_COMMAND.SET_KEYCODE) { response[4] = data[3]; response[5] = data[4]; }
    if (command === VIA_COMMAND.SET_ENCODER) {
      this.encoder = (data[3] << 8) | data[4];
      response[4] = data[3]; response[5] = data[4];
    }
    if (command === VIA_COMMAND.GET_ENCODER) { response[4] = this.encoder >> 8; response[5] = this.encoder & 0xff; }
    if (command === VIA_COMMAND.CUSTOM_GET_VALUE && data[0] === 3) {
      const values: Record<number, number[]> = {
        1: [Math.max(0, this.lighting.brightness + this.brightnessReadbackDelta)], 2: [this.lighting.effect], 3: [this.lighting.speed], 4: [this.lighting.hue, this.lighting.saturation],
      };
      response.set(values[data[1]] ?? [0], 3);
    }
    if (command === VIA_COMMAND.CUSTOM_SET_VALUE && data[0] === 3) {
      if (data[1] === 1) this.lighting.brightness = data[2];
      if (data[1] === 2) this.lighting.effect = data[2];
      if (data[1] === 3) this.lighting.speed = data[2];
      if (data[1] === 4) { this.lighting.hue = data[2]; this.lighting.saturation = data[3]; }
    }
    if (command === VIA_COMMAND.CUSTOM_GET_VALUE && data[0] === 0 && data[1] === 0x15) {
      response.set([2, 0x03, 88, 3, 4, 3, 0xa1, 0, 0, 1, 0x34, 0x12, 0x78, 0x56, 0x34, 0x12], 3);
    }
    if (command === VIA_COMMAND.CUSTOM_GET_VALUE && data[0] === 0 && data[1] === 0x16) {
      if (this.unsupportedAgent) response[0] = 0xff;
      else response.set([1, this.agentStateCode, 0x03], 3);
    }
    if (command === VIA_COMMAND.CUSTOM_SET_VALUE && data[0] === 0 && data[1] === 0x16) {
      if (this.unsupportedAgent) response[0] = 0xff;
      else {
        this.agentStateCode = data[2];
        response[3] = this.agentStateCode;
      }
    }
    if (command === VIA_COMMAND.CUSTOM_GET_VALUE && data[0] === 0 && data[1] === 0x17) {
      if (this.unsupportedCaps) response[0] = 0xff;
      else response.set([1, this.capsBrightness, 0], 3);
    }
    if (command === VIA_COMMAND.CUSTOM_SET_VALUE && data[0] === 0 && data[1] === 0x17) {
      if (this.unsupportedCaps) response[0] = 0xff;
      else {
        this.capsBrightness = data[2];
        response[3] = this.capsBrightness;
      }
    }
    if (command === VIA_COMMAND.MACRO_GET_COUNT) response[1] = 16;
    if (command === VIA_COMMAND.MACRO_GET_BUFFER_SIZE) { response[1] = 4; response[2] = 0; }
    if (command === VIA_COMMAND.MACRO_GET_BUFFER) {
      const offset = (data[0] << 8) | data[1];
      response.set(this.macroBuffer.slice(offset, offset + data[2]), 4);
    }
    if (command === VIA_COMMAND.MACRO_RESET) this.macroBuffer.fill(0);
    if (command === VIA_COMMAND.MACRO_SET_BUFFER) {
      const offset = (data[0] << 8) | data[1];
      this.macroBuffer.set(data.slice(3, 3 + data[2]), offset);
    }
    if (command === VIA_COMMAND.GET_ENCODER && this.unsupportedEncoder) response[0] = 0xff;
    this.responses.push(response);
  }
  async read(): Promise<Uint8Array> {
    const response = this.responses.shift();
    if (!response) throw new Error('No fake response');
    return response;
  }
}

describe('VIA Raw HID protocol', () => {
  it('writes 33-byte reports and reads protocol/layer information', async () => {
    const transport = new FakeTransport();
    const via = new ViaProtocol(transport);
    expect(await via.getProtocolVersion()).toBe(12);
    expect(await via.getLayerCount()).toBe(8);
    expect(transport.writes[0]).toHaveLength(33);
    expect(transport.writes[0][0]).toBe(0);
  });

  it('reads the complete 6x17 matrix in 28-byte chunks', async () => {
    const via = new ViaProtocol(new FakeTransport());
    const keymap = await via.getKeymap(0);
    expect(keymap).toHaveLength(6);
    expect(keymap[0]).toHaveLength(17);
    expect(keymap.flat()).toHaveLength(102);
    expect(keymap[0][0]).toBe(4);
  });

  it('validates the returned keycode after writing', async () => {
    const via = new ViaProtocol(new FakeTransport());
    expect(await via.setKey(0, 1, 2, 0x7700)).toBe(0x7700);
  });

  it('reads back RGB values and saves channel 3', async () => {
    const transport = new FakeTransport();
    const via = new ViaProtocol(transport);
    expect(await via.getLighting()).toEqual({ brightness: 180, effect: 1, speed: 100, hue: 20, saturation: 220 });
    expect(await via.setLighting({ brightness: 200 })).toMatchObject({ brightness: 200 });
    expect(transport.writes.some((report) => report[1] === VIA_COMMAND.CUSTOM_SAVE && report[2] === 3)).toBe(true);
  });

  it('accepts QMK brightness quantization and returns the real readback', async () => {
    const transport = new FakeTransport();
    transport.brightnessReadbackDelta = -1;
    const via = new ViaProtocol(transport);
    expect((await via.setLighting({ brightness: 80 })).brightness).toBe(79);
  });

  it('still rejects a lighting readback that differs beyond brightness quantization', async () => {
    const transport = new FakeTransport();
    transport.brightnessReadbackDelta = -3;
    const via = new ViaProtocol(transport);
    await expect(via.setLighting({ brightness: 80 })).rejects.toThrow(/读回结果不一致/);
  });

  it('verifies encoder writes with a subsequent read', async () => {
    const transport = new FakeTransport();
    const via = new ViaProtocol(transport);
    await via.setEncoder(0, 0, true, 0x7700);
    expect(transport.encoder).toBe(0x7700);
    expect(transport.writes.at(-1)?.[1]).toBe(VIA_COMMAND.GET_ENCODER);
  });

  it('writes the complete macro buffer and verifies decoded content', async () => {
    const via = new ViaProtocol(new FakeTransport());
    const macros = Array.from({ length: 16 }, () => '');
    macros[0] = '{KC_A}{50}{KC_ENTER}';
    const confirmed = await via.setMacros(macros);
    expect(confirmed.macros[0]).toBe('{KC_A}{50}{KC_ENTER}');
    expect(confirmed.count).toBe(16);
  });

  it('degrades gracefully when stock firmware does not support the VIA encoder commands', async () => {
    const transport = new FakeTransport();
    transport.unsupportedEncoder = true;
    const via = new ViaProtocol(transport);
    expect(await via.getEncoders(0)).toEqual([]);
    await expect(via.setEncoder(0, 0, true, 0x7700)).rejects.toThrow(/未开放 VIA 动态旋钮映射/);
    // The unsupported response must not be treated as a disconnected device.
    expect(await via.getLighting()).toMatchObject({ brightness: 180 });
  });

  it('parses status v2 with explicit little-endian sequence fields', async () => {
    const via = new ViaProtocol(new FakeTransport());
    expect(await via.getStatus()).toMatchObject({ battery: 88, batteryKnown: true, charging: true, linkMode: 4, systemMode: 'windows', sleepEnabled: true, sequence: 0x1234 });
  });

  it('reads Agent capabilities and writes Agent state on custom channel 0', async () => {
    const transport = new FakeTransport();
    const via = new ViaProtocol(transport);
    expect(await via.getAgentCapabilities()).toEqual({ version: 1, capsOnCapsKey: true, wirelessSupported: true });
    await via.setAgentState('waiting');
    expect(transport.agentStateCode).toBe(4);
    const write = transport.writes.at(-1);
    expect(write?.[1]).toBe(VIA_COMMAND.CUSTOM_SET_VALUE);
    expect(write?.[2]).toBe(0);
    expect(write?.[3]).toBe(0x16);
    expect(write?.[4]).toBe(4);
  });

  it('treats an unhandled Agent command as unsupported without breaking status reads', async () => {
    const transport = new FakeTransport();
    transport.unsupportedAgent = true;
    const via = new ViaProtocol(transport);
    expect(await via.getAgentCapabilities()).toBeNull();
    expect(await via.getStatus()).toMatchObject({ battery: 88 });
  });

  it('reads and writes the Caps Lock indicator brightness on custom channel 0', async () => {
    const transport = new FakeTransport();
    const via = new ViaProtocol(transport);
    expect(await via.getCapsBrightness()).toBe(255);
    expect(await via.setCapsBrightness(180)).toBe(180);
    expect(transport.capsBrightness).toBe(180);
    const write = transport.writes.at(-2);
    expect(write?.[1]).toBe(VIA_COMMAND.CUSTOM_SET_VALUE);
    expect(write?.[2]).toBe(0);
    expect(write?.[3]).toBe(0x17);
    expect(write?.[4]).toBe(180);
    expect(await via.setCapsBrightness(999)).toBe(255);
  });

  it('reports Caps brightness as unsupported on older firmware', async () => {
    const transport = new FakeTransport();
    transport.unsupportedCaps = true;
    const via = new ViaProtocol(transport);
    expect(await via.getCapsBrightness()).toBeNull();
    await expect(via.setCapsBrightness(180)).rejects.toThrow();
    expect(await via.getStatus()).toMatchObject({ battery: 88 });
  });
});
