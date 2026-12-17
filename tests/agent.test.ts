import { describe, expect, it } from 'vitest';
import {
  AGENT_STATES,
  AgentTaskState,
  agentStateFromCode,
  agentStateToCode,
  decodeWirelessAgentTriplet,
  encodeWirelessAgentTriplet,
  wirelessTripletAvoidingFirst,
  encodeWirelessLedByte,
  WIRELESS_AGENT_CAPS_BIT,
  WIRELESS_AGENT_SYMBOL_BITS,
  wirelessSymbolFromLedByte,
} from '../src/shared/agent';

describe('Agent state helpers', () => {
  it('round-trips every state code', () => {
    for (const state of AGENT_STATES) {
      expect(agentStateFromCode(agentStateToCode(state))).toBe(state);
    }
  });

  it('encodes every state as a distinct, decodable 3-symbol cycle using only low LED bits', () => {
    const seen = new Set<string>();
    for (const state of AGENT_STATES) {
      const triplet = encodeWirelessAgentTriplet(state);
      expect(triplet[0]).not.toBe(triplet[1]);
      expect(triplet[1]).not.toBe(triplet[2]);
      expect(triplet[2]).not.toBe(triplet[0]);
      seen.add([...triplet].sort().join(',') + ':' + triplet.join(''));
      for (let phase = 0; phase < 3; phase++) {
        const rotated = [triplet[phase], triplet[(phase + 1) % 3], triplet[(phase + 2) % 3]];
        expect(decodeWirelessAgentTriplet(rotated[0], rotated[1], rotated[2])).toBe(state);
      }
      for (const symbol of triplet) {
        const led = encodeWirelessLedByte(symbol, false);
        expect(led & 0xf8).toBe(0); // only the stock low 3 LED bits are used
        expect(wirelessSymbolFromLedByte(led)).toBe(symbol);
        expect(led & WIRELESS_AGENT_CAPS_BIT).toBe(0);
      }
    }
    expect(seen.size).toBe(AGENT_STATES.length);
    expect(WIRELESS_AGENT_SYMBOL_BITS).toEqual([0x00, 0x01, 0x04, 0x05]);
  });

  it('preserves the Caps Lock bit while encoding a wireless symbol', () => {
    for (let symbol = 0; symbol < 4; symbol++) {
      const led = encodeWirelessLedByte(symbol, true);
      expect(led & WIRELESS_AGENT_CAPS_BIT).toBe(WIRELESS_AGENT_CAPS_BIT);
      expect(wirelessSymbolFromLedByte(led)).toBe(symbol);
    }
  });

  it('rejects repeated or unknown wireless symbol triples', () => {
    expect(decodeWirelessAgentTriplet(0, 0, 1)).toBeNull();
    expect(decodeWirelessAgentTriplet(1, 3, 2)).toBeNull(); // unused eighth class
    expect(decodeWirelessAgentTriplet(0, 1, 4)).toBeNull();
  });

  it('rotates a triad so the first symbol differs from the last sent symbol', () => {
    const base = encodeWirelessAgentTriplet('working');
    expect(wirelessTripletAvoidingFirst('working', null)).toEqual(base);
    expect(wirelessTripletAvoidingFirst('working', base[0])).toEqual([base[1], base[2], base[0]]);
    expect(wirelessTripletAvoidingFirst('working', base[1])).toEqual(base);
    const rotated = wirelessTripletAvoidingFirst('working', base[0]);
    expect(decodeWirelessAgentTriplet(rotated[0], rotated[1], rotated[2])).toBe('working');
  });
});

describe('Agent task state reducer', () => {
  it('maps OpenCode lifecycle events to working/tool/outputting/waiting', () => {
    const tasks = new AgentTaskState();
    expect(tasks.apply({ type: 'session.inbox.enqueued', sessionID: 's1', itemType: 'user' }, 0)).toBe(true);
    expect(tasks.snapshot(0, 10_000).autoState).toBe('working');

    tasks.apply({ type: 'session.tool.called', sessionID: 's1' }, 10);
    expect(tasks.snapshot(10, 10_000).autoState).toBe('tool');

    tasks.apply({ type: 'session.text.started', sessionID: 's1' }, 20);
    expect(tasks.snapshot(20, 10_000).autoState).toBe('outputting');

    tasks.apply({ type: 'permission.asked', sessionID: 's1', requestID: 'p1' }, 30);
    expect(tasks.snapshot(30, 10_000).autoState).toBe('waiting');

    tasks.apply({ type: 'permission.replied', sessionID: 's1', requestID: 'p1' }, 40);
    expect(tasks.snapshot(40, 10_000).autoState).toBe('working');

    tasks.apply({ type: 'session.tool.success', sessionID: 's1' }, 50);
    expect(tasks.snapshot(50, 10_000).autoState).toBe('working');
  });

  it('ignores non-user inbox entries and missing session ids', () => {
    const tasks = new AgentTaskState();
    expect(tasks.apply({ type: 'session.inbox.enqueued', sessionID: 's1', itemType: 'synthetic' }, 0)).toBe(false);
    expect(tasks.apply({ type: 'session.execution.started' }, 0)).toBe(false);
    expect(tasks.snapshot(0, 10_000)).toEqual({ autoState: 'idle', notice: null, activeSessions: 0 });
  });

  it('keeps complete/error notices for the configured dwell then falls back to idle', () => {
    const tasks = new AgentTaskState();
    tasks.apply({ type: 'session.execution.started', sessionID: 's1' }, 100);
    tasks.apply({ type: 'session.execution.succeeded', sessionID: 's1' }, 200);
    expect(tasks.snapshot(200, 10_000)).toMatchObject({ autoState: 'complete', notice: 'complete', activeSessions: 0 });
    expect(tasks.snapshot(10_199, 10_000).autoState).toBe('complete');
    expect(tasks.snapshot(10_201, 10_000).autoState).toBe('idle');

    tasks.apply({ type: 'session.execution.started', sessionID: 's2' }, 20_000);
    tasks.apply({ type: 'session.execution.failed', sessionID: 's2' }, 20_100);
    expect(tasks.snapshot(20_100, 500)).toMatchObject({ autoState: 'error', notice: 'error' });
    expect(tasks.snapshot(20_601, 500).autoState).toBe('idle');
  });

  it('prioritizes waiting over a completed notice and clears the notice on a new user prompt', () => {
    const tasks = new AgentTaskState();
    tasks.apply({ type: 'session.execution.succeeded', sessionID: 'old' }, 100);
    tasks.apply({ type: 'permission.asked', sessionID: 'active', requestID: 'p' }, 200);
    expect(tasks.snapshot(200, 10_000).autoState).toBe('waiting');
    expect(tasks.snapshot(200, 10_000).notice).toBe('complete');

    tasks.apply({ type: 'session.inbox.enqueued', sessionID: 'active', itemType: 'user' }, 300);
    expect(tasks.snapshot(300, 10_000)).toMatchObject({ autoState: 'working', notice: null, activeSessions: 1 });
  });

  it('cleans up interrupted, idle and deleted sessions', () => {
    const tasks = new AgentTaskState();
    tasks.apply({ type: 'session.execution.started', sessionID: 's1' }, 0);
    tasks.apply({ type: 'session.execution.interrupted', sessionID: 's1', reason: 'user' }, 10);
    expect(tasks.snapshot(10, 10_000).autoState).toBe('idle');

    tasks.apply({ type: 'session.execution.started', sessionID: 's2' }, 20);
    tasks.apply({ type: 'session.idle', sessionID: 's2' }, 30);
    expect(tasks.snapshot(30, 10_000).activeSessions).toBe(0);

    tasks.apply({ type: 'session.execution.started', sessionID: 's3' }, 40);
    tasks.apply({ type: 'session.deleted', sessionID: 's3' }, 50);
    expect(tasks.snapshot(50, 10_000).activeSessions).toBe(0);
  });
});
