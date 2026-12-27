import { describe, expect, it, vi } from 'vitest';
import { HidService } from '../src/main/hid-service';
import { makeProfile, profileToSnapshot } from '../src/shared/profile';
import { ViaProtocol, VIA_COMMAND, type HidTransport } from '../src/shared/via-protocol';

class FakeTransport implements HidTransport {
  writes: Uint8Array[] = [];
  ignoreKeys = false;
  failOffset = -1;
  skipOffset = -1;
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
    const keyIndex = (data[0] * 6 + data[1]) * 17 + data[2];
    if (command === VIA_COMMAND.GET_KEYCODE) {
      response[4] = this.keymap[keyIndex] >> 8;
      response[5] = this.keymap[keyIndex] & 255;
    }
    if (command === VIA_COMMAND.SET_KEYCODE && !this.ignoreKeys) this.keymap[keyIndex] = data[3] * 256 + data[4];
    if (command === VIA_COMMAND.KEYMAP_SET_BUFFER && !this.ignoreKeys) {
      const offset = data[0] * 256 + data[1];
      for (let i = 0; i < data[2]; i += 2) this.keymap[(offset + i) / 2] = data[3 + i] * 256 + data[4 + i];
    }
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
      if (offset === this.failOffset) throw new Error('模拟写入中断');
      if (offset !== this.skipOffset) this.macroBuffer.set(data.slice(3, 3 + data[2]), offset);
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
  it.each([0, 28, 56])('leaves incomplete macros disabled after failure at offset %i and permits retry', async (offset) => {
    const t = new FakeTransport();
    const via = new ViaProtocol(t);
    const macros = Array(16).fill('');
    macros[0] = '{+KC_LCTRL}' + 'x'.repeat(60) + '{-KC_LCTRL}';
    t.failOffset = offset;
    await expect(via.setMacros(macros)).rejects.toThrow(/中断/);
    expect(t.macroBuffer.at(-1)).toBe(255);
    await expect(via.getMacros()).rejects.toThrow(/未完成/);
    const interrupted = await via.readSnapshot(1, true);
    expect(interrupted.macros.interrupted).toBe(true);
    t.failOffset = -1;
    expect((await via.setMacros(macros)).macros).toEqual(macros);
    expect(t.macroBuffer.at(-1)).toBe(0);
  });

  it('does not commit unverified data, including when the last terminator fills the buffer', async () => {
    const t = new FakeTransport();
    const via = new ViaProtocol(t);
    const macros = Array(16).fill('');
    macros[15] = 'x'.repeat(1008);
    t.skipOffset = 1008;
    await expect(via.setMacros(macros)).rejects.toThrow(/读回/);
    expect(t.macroBuffer.at(-1)).toBe(255);
    t.skipOffset = -1;
    expect((await via.setMacros(macros)).macros).toEqual(macros);
    expect(t.macroBuffer.at(-1)).toBe(0);
    expect(t.writes.filter((r) => r[1] === VIA_COMMAND.MACRO_SET_BUFFER && r[4] > 1)
      .every((r) => r[2] * 256 + r[3] + r[4] <= 1023)).toBe(true);
  });

  it('verifies the disabled marker before writing any payload', async () => {
    const t = new FakeTransport();
    t.skipOffset = 1023;
    await expect(new ViaProtocol(t).setMacros(Array(16).fill('abc'))).rejects.toThrow(/保护/);
    expect(t.macroBuffer.every((b) => !b)).toBe(true);
  });

  it('writes just changed keymap chunks and reads back the layer without rewriting other settings', async () => {
    const t = new FakeTransport();
    const via = new ViaProtocol(t);
    const current = await via.readSnapshot(1);
    const profile = makeProfile(current, { protocolVersion: 12, connected: true, device: { path: 'fake', product: '', manufacturer: '', productId: 0x32d5, vendorId: 0x19f5 } });
    expect(profile.capsBrightness).toBe(255);
    const partial = { ...profile, macros: undefined, lighting: undefined, encoders: undefined, capsBrightness: undefined, keymaps: structuredClone(profile.keymaps) };
    partial.keymaps[0][0][0] = 0x7700;
    t.writes = [];
    await via.restoreSnapshot(profileToSnapshot(partial, current), current);
    expect(t.writes.map((r) => r[1])).toEqual([VIA_COMMAND.KEYMAP_SET_BUFFER, ...Array(8).fill(VIA_COMMAND.KEYMAP_GET_BUFFER)]);
    t.writes = [];
    await via.restoreSnapshot({ ...current, capsBrightness: 120 }, current);
    expect(t.capsBrightness).toBe(120);
    expect(t.writes).toHaveLength(2);
  });

  it('rejects an echoed single-key or bulk command if the device ignored the write', async () => {
    const t = new FakeTransport();
    const via = new ViaProtocol(t);
    t.ignoreKeys = true;
    await expect(via.setKey(0, 1, 2, 0x7700)).rejects.toThrow(/读回/);
    const current = await via.readSnapshot(1);
    const next = structuredClone(current);
    next.keymaps[0][0][0] = 0x7700;
    await expect(via.restoreSnapshot(next, current)).rejects.toThrow(/0,0/);
  });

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

describe('device transactions', () => {
  function setup() {
    const transport = new FakeTransport();
    const close = vi.fn(async () => {});
    const backup = vi.fn(async () => 'backup.json');
    const open = vi.fn(async () => ({
      write: async (data: number[]) => { await transport.write(Uint8Array.from(data)); return data.length; },
      read: async () => Array.from(await transport.read()),
      close,
    }));
    const service = new HidService(undefined, backup, {
      devicesAsync: async () => [{ path: 'test', vendorId: 0x19f5, productId: 0x32d5 }],
      HIDAsync: { open },
    });
    return { transport, close, backup, open, service };
  }

  it('checks the connected protocol, reset capability and session before any write', async () => {
    const { service, transport, backup } = setup();
    const connection = await service.connect();
    const profile = makeProfile(await service.readSnapshot(1), connection);
    transport.writes = [];
    profile.device.protocolVersion = 11;
    await expect(service.restoreProfile(profile, connection.sessionId!)).rejects.toThrow(/VIA 11/);
    await expect(service.resetEeprom(connection.sessionId!)).rejects.toThrow(/未声明/);
    expect(transport.writes).toHaveLength(0);
    await service.connect();
    profile.device.protocolVersion = 12;
    await expect(service.restoreProfile(profile, connection.sessionId!)).rejects.toThrow(/连接已变化/);
    expect(backup).not.toHaveBeenCalled();
    await service.disconnect();
  });

  it('does not start writing if backup failed, then recovers interrupted macros from a good profile', async () => {
    const { service, transport, backup } = setup();
    const connection = await service.connect();
    const profile = makeProfile(await service.readSnapshot(1), connection);
    profile.macros![0] = 'recovered';
    transport.macroBuffer[1023] = 255;
    backup.mockRejectedValueOnce(new Error('disk full'));
    await expect(service.restoreProfile(profile, connection.sessionId!)).rejects.toThrow(/disk full/);
    expect(transport.macroBuffer[1023]).toBe(255);
    expect(await service.restoreProfile(profile, connection.sessionId!)).toBe('backup.json');
    expect((await service.getMacros()).macros[0]).toBe('recovered');
    expect(backup).toHaveBeenCalledWith(expect.not.objectContaining({ macros: expect.anything() }));
    await service.disconnect();
  });

  it('waits for asynchronous close and refuses a stale queued operation', async () => {
    const { service, close, open } = setup();
    await service.connect();
    let release!: () => void;
    close.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
    const reconnect = service.connect();
    const stale = service.setKey(0, 0, 0, 5);
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(1);
    release();
    await reconnect;
    await expect(stale).rejects.toThrow(/连接已变化/);
    await service.disconnect();
  });
});
