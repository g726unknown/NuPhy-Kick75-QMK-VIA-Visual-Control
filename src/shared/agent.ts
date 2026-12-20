import type { AgentIntegrationId, AgentState } from './types';

export const AGENT_INTEGRATION_IDS: AgentIntegrationId[] = [
  'opencode',
  'claude-code',
  'codex',
  'dsh',
  'workbuddy',
];

export const AGENT_INTEGRATION_LABELS: Record<AgentIntegrationId, string> = {
  opencode: 'OpenCode',
  'claude-code': 'Claude Code（CC）',
  codex: 'Codex',
  dsh: 'dsh（DeepSeek Harness）',
  workbuddy: 'WorkBuddy',
};

export const AGENT_INTEGRATION_NOTES: Record<AgentIntegrationId, string> = {
  opencode: '写入 OpenCode 插件；插件只记录会话生命周期元数据。',
  'claude-code': '写入 settings.json 的 hooks；重启 Claude Code 后生效。',
  codex: '写入 hooks.json；需在 Codex 桌面版 Settings → Hooks（或输入框 Review hooks）中信任；CLI 可在会话内运行 /hooks。',
  dsh: '在 cordis.patch.yml 挂载官方 hooks 桥；需要较新版本 dsh。',
  workbuddy: '写入 WorkBuddy settings.json 的 hooks；重启后生效。',
};

export const AGENT_STATES: AgentState[] = [
  'idle',
  'working',
  'tool',
  'outputting',
  'waiting',
  'complete',
  'error',
];

export const AGENT_STATE_LABELS: Record<AgentState, string> = {
  idle: '空闲',
  working: '工作中',
  tool: '执行工具',
  outputting: '输出文字',
  waiting: '等待确认',
  complete: '完成',
  error: '错误',
};

export const AGENT_STATE_DESCRIPTIONS: Record<AgentState, string> = {
  idle: '恢复原厂侧灯/电量/RF 指示',
  working: '红色慢呼吸',
  tool: '红色常亮',
  outputting: '黄色慢呼吸',
  waiting: '蓝色快呼吸',
  complete: '绿色常亮',
  error: '红色快闪',
};

const STATE_CODES: Record<AgentState, number> = {
  idle: 0,
  working: 1,
  tool: 2,
  outputting: 3,
  waiting: 4,
  complete: 5,
  error: 6,
};

export function agentStateToCode(state: AgentState): number {
  return STATE_CODES[state] ?? 0;
}

export function agentStateFromCode(code: number): AgentState {
  return AGENT_STATES[code] ?? 'idle';
}

export const WIRELESS_AGENT_CAPS_BIT = 0x02;
export const WIRELESS_AGENT_SYMBOL_INTERVAL_MS = 120;
export const WIRELESS_AGENT_SYMBOL_BITS = [0x00, 0x01, 0x04, 0x05] as const;

/**
 * Wireless transport uses only the 3 low host-LED bits the NuPhy RF/BLE
 * modules forward (Num, Caps, Scroll). Caps is preserved (0x02); the other
 * two bits carry one of four symbols. Each state is represented by a repeating
 * 3-symbol cycle with distinct neighbors; all rotations of a cycle map to the
 * same state, and the firmware requires three consecutive matching windows.
 */
export const WIRELESS_AGENT_TRIADS: Record<AgentState, readonly [number, number, number]> = {
  idle: [0, 1, 2],
  working: [0, 1, 3],
  tool: [0, 2, 1],
  outputting: [0, 2, 3],
  waiting: [0, 3, 1],
  complete: [0, 3, 2],
  error: [1, 2, 3],
};

export function encodeWirelessAgentTriplet(state: AgentState): readonly [number, number, number] {
  return WIRELESS_AGENT_TRIADS[state];
}

/** Rotate a state's triad so its first symbol differs from the last wire symbol. */
export function wirelessTripletAvoidingFirst(
  state: AgentState,
  lastSymbol: number | null,
): readonly [number, number, number] {
  const base = WIRELESS_AGENT_TRIADS[state];
  if (lastSymbol !== null && base[0] === lastSymbol) return [base[1], base[2], base[0]];
  return base;
}

export function wirelessSymbolFromLedByte(ledByte: number): number {
  let symbol = 0;
  if (ledByte & 0x01) symbol |= 1;
  if (ledByte & 0x04) symbol |= 2;
  return symbol;
}

export function encodeWirelessLedByte(symbol: number, capsLock: boolean): number {
  return (capsLock ? WIRELESS_AGENT_CAPS_BIT : 0) | WIRELESS_AGENT_SYMBOL_BITS[symbol & 0x03];
}

function canonicalTriplet(a: number, b: number, c: number): [number, number, number] | null {
  if (a === b || b === c || a === c) return null;
  if (b < a && b < c) return [b, c, a];
  if (c < a && c < b) return [c, a, b];
  return [a, b, c];
}

export function decodeWirelessAgentTriplet(a: number, b: number, c: number): AgentState | null {
  const triplet = canonicalTriplet(a, b, c);
  if (!triplet) return null;
  const key = triplet.join(',');
  for (const [state, code] of Object.entries(WIRELESS_AGENT_TRIADS) as Array<[AgentState, readonly [number, number, number]]>) {
    if (code.join(',') === key) return state;
  }
  return null;
}

export interface AgentJournalEvent {
  ts?: number;
  provider?: string;
  type: string;
  sessionID?: string;
  requestID?: string;
  itemType?: string;
  reason?: string;
}

export interface AgentTaskSnapshot {
  autoState: AgentState;
  notice: 'complete' | 'error' | null;
  activeSessions: number;
}

/**
 * Pure task-state reducer fed by Agent event journals. Events carry lifecycle
 * metadata only, never prompts or message content.
 */
export class AgentTaskState {
  private readonly sessions = new Map<string, AgentState>();
  private notice: { state: 'complete' | 'error'; at: number; provider: string } | null = null;

  reset(): void {
    this.sessions.clear();
    this.notice = null;
  }

  /** Clear sessions and pending completion from specific providers (for journal rotation). */
  resetProviders(providers: readonly string[]): void {
    const selected = new Set(providers);
    for (const key of [...this.sessions.keys()]) {
      const split = key.indexOf(':');
      if (split > 0 && selected.has(key.slice(0, split))) this.sessions.delete(key);
    }
    if (this.notice && selected.has(this.notice.provider)) this.notice = null;
  }

  apply(event: AgentJournalEvent, now = Date.now()): boolean {
    const sessionID = event.sessionID;
    if (!sessionID) return false;
    const provider = event.provider ?? 'opencode';
    const sessionKey = `${provider}:${sessionID}`;

    switch (event.type) {
      case 'session.inbox.enqueued':
        if (event.itemType !== 'user') return false;
        this.notice = null;
        this.sessions.set(sessionKey, 'working');
        return true;
      case 'session.execution.started':
        this.notice = null;
        this.sessions.set(sessionKey, 'working');
        return true;
      case 'session.step.started':
        this.sessions.set(sessionKey, 'working');
        return true;
      case 'session.text.started':
        this.sessions.set(sessionKey, 'outputting');
        return true;
      case 'session.tool.called':
        this.sessions.set(sessionKey, 'tool');
        return true;
      case 'session.tool.success':
      case 'session.tool.failed':
        if (this.sessions.has(sessionKey)) this.sessions.set(sessionKey, 'working');
        return true;
      case 'permission.asked':
        this.sessions.set(sessionKey, 'waiting');
        return true;
      case 'permission.replied':
        if (this.sessions.get(sessionKey) === 'waiting') this.sessions.set(sessionKey, 'working');
        return true;
      case 'session.execution.succeeded':
        this.sessions.delete(sessionKey);
        this.notice = { state: 'complete', at: now, provider };
        return true;
      case 'session.execution.failed':
        this.sessions.delete(sessionKey);
        this.notice = { state: 'error', at: now, provider };
        return true;
      case 'session.execution.interrupted':
      case 'session.idle':
      case 'session.deleted':
        this.sessions.delete(sessionKey);
        return true;
      // Claude Code / Codex / dsh / WorkBuddy command-hook lifecycle events.
      case 'UserPromptSubmit':
        this.notice = null;
        this.sessions.set(sessionKey, 'working');
        return true;
      case 'PreToolUse':
        this.sessions.set(sessionKey, 'tool');
        return true;
      case 'PostToolUse':
      case 'PostToolUseFailure':
        if (this.sessions.has(sessionKey)) this.sessions.set(sessionKey, 'working');
        return true;
      case 'PermissionRequest':
        this.sessions.set(sessionKey, 'waiting');
        return true;
      case 'Stop':
        this.sessions.delete(sessionKey);
        this.notice = { state: 'complete', at: now, provider };
        return true;
      case 'StopFailure':
        this.sessions.delete(sessionKey);
        this.notice = { state: 'error', at: now, provider };
        return true;
      case 'SessionEnd':
      case 'Interrupt':
        this.sessions.delete(sessionKey);
        return true;
      default:
        return false;
    }
  }

  snapshot(now = Date.now(), dwellMs = 10_000): AgentTaskSnapshot {
    if (this.notice && now - this.notice.at > Math.max(0, dwellMs)) {
      this.notice = null;
    }
    const active = [...this.sessions.values()];
    let autoState: AgentState = 'idle';
    if (active.includes('waiting')) {
      autoState = 'waiting';
    } else if (this.notice) {
      autoState = this.notice.state;
    } else if (active.includes('tool')) {
      autoState = 'tool';
    } else if (active.includes('outputting')) {
      autoState = 'outputting';
    } else if (active.includes('working')) {
      autoState = 'working';
    }
    return {
      autoState,
      notice: this.notice?.state ?? null,
      activeSessions: active.length,
    };
  }
}
