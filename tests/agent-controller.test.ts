import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentController } from '../src/main/agent-controller';
import type { HidService } from '../src/main/hid-service';
import { readCapsLockState } from '../src/main/caps-lock';
import { WirelessAgentTransport } from '../src/main/wireless-agent-transport';

vi.mock('electron', () => ({ app: { getPath: () => '/unused' } }));
vi.mock('../src/main/caps-lock', () => ({ readCapsLockState: vi.fn(async () => true) }));
vi.mock('../src/main/settings-store', () => ({ saveAgentSettings: async (settings: unknown) => settings }));

function setup() {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000);
  const scan = vi.spyOn(WirelessAgentTransport.prototype, 'listTargets').mockResolvedValue([]);
  const write = vi.spyOn(WirelessAgentTransport.prototype, 'writeLedByte').mockImplementation(async (_, t) => t);
  const hid = { isConnected: () => false, getConnection: () => ({ connected: false }), connect: vi.fn(async () => { throw new Error('no USB'); }) };
  const controller = new AgentController(hid as unknown as HidService);
  return { clock, scan, write, hid, controller };
}
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('Agent wireless polling', () => {
  it('backs off when no device exists and does no Caps work when disabled', async () => {
    const { clock, scan, hid, controller } = setup();
    for (let i = 0; i < 100; i++) {
      clock.mockReturnValue(100_000 + i * 60);
      await controller.setManualState('working');
    }
    expect(scan).toHaveBeenCalledTimes(3);
    expect(hid.connect).toHaveBeenCalledTimes(2);
    await controller.setSettings({ enabled: false });
    clock.mockReturnValue(200_000);
    await controller.setManualState('working');
    expect(scan).toHaveBeenCalledTimes(3);
    expect(readCapsLockState).not.toHaveBeenCalled();
  });

  it('stops on ambiguous devices, resumes with one target and polls Caps only when active', async () => {
    const { clock, scan, write, controller } = setup();
    const receiver = { path: 'receiver', transport: '2.4g' as const, productId: 0x3247, interface: 0, reportId: 0 };
    scan.mockResolvedValueOnce([receiver, { ...receiver, path: 'another' }]).mockResolvedValue([receiver]);
    expect((await controller.setManualState('working')).lastError).toContain('多个');
    expect(write).not.toHaveBeenCalled();
    clock.mockReturnValue(102_000);
    await controller.setManualState('idle');
    expect(readCapsLockState).not.toHaveBeenCalled();
    await controller.setManualState('working');
    expect(readCapsLockState).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0][0] & 2).toBe(2);
  });
});
