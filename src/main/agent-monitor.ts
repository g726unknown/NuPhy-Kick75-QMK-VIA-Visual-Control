import { app } from 'electron';
import { EventEmitter } from 'node:events';
import { mkdir, open, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AgentTaskState, type AgentJournalEvent, type AgentTaskSnapshot } from '../shared/agent';
import { AGENT_HOOK_JOURNAL_FILENAME } from './agent-integrations';

const MAX_READ_BYTES = 1_000_000;

interface JournalFileState {
  path: string;
  providers: readonly string[];
  offset: number;
  partial: string;
}

export class AgentMonitor extends EventEmitter {
  readonly journalPath: string;
  readonly hookJournalPath: string;
  private readonly tasks = new AgentTaskState();
  private readonly files: JournalFileState[];
  private timer?: NodeJS.Timeout;
  private polling = false;

  constructor() {
    super();
    this.journalPath = join(app.getPath('userData'), 'opencode-events.jsonl');
    this.hookJournalPath = join(app.getPath('userData'), AGENT_HOOK_JOURNAL_FILENAME);
    this.files = [
      { path: this.journalPath, providers: ['opencode'], offset: 0, partial: '' },
      {
        path: this.hookJournalPath,
        providers: ['claude-code', 'codex', 'dsh', 'workbuddy'],
        offset: 0,
        partial: '',
      },
    ];
  }

  async start(): Promise<void> {
    await mkdir(dirname(this.journalPath), { recursive: true, mode: 0o700 }).catch(() => undefined);
    for (const file of this.files) {
      try {
        file.offset = (await stat(file.path)).size;
      } catch {
        file.offset = 0;
      }
      file.partial = '';
    }
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => { void this.poll(); }, 300);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  snapshot(now = Date.now(), dwellMs = 10_000): AgentTaskSnapshot {
    return this.tasks.snapshot(now, dwellMs);
  }

  private applyRecord(raw: Record<string, unknown>, now: number): boolean {
    if (typeof raw.type !== 'string') return false;
    const event: AgentJournalEvent = {
      ts: typeof raw.ts === 'number' ? raw.ts : undefined,
      provider: typeof raw.provider === 'string' ? raw.provider : undefined,
      type: raw.type,
      sessionID: typeof raw.sessionID === 'string' ? raw.sessionID : undefined,
      requestID: typeof raw.requestID === 'string' ? raw.requestID : undefined,
      itemType: typeof raw.itemType === 'string' ? raw.itemType : undefined,
      reason: typeof raw.reason === 'string' ? raw.reason : undefined,
    };
    return this.tasks.apply(event, now);
  }

  private async pollFile(file: JournalFileState, now: number): Promise<boolean> {
    let info;
    try {
      info = await stat(file.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        if (file.offset !== 0 || file.partial !== '') {
          file.offset = 0;
          file.partial = '';
          this.tasks.resetProviders(file.providers);
          return true;
        }
        return false;
      }
      return false;
    }
    if (info.size < file.offset) {
      file.offset = 0;
      file.partial = '';
      this.tasks.resetProviders(file.providers);
      return true;
    }
    if (info.size === file.offset) return false;

    let changed = false;
    const length = Math.min(info.size - file.offset, MAX_READ_BYTES);
    const handle = await open(file.path, 'r');
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, file.offset);
      file.offset += bytesRead;
      file.partial += buffer.subarray(0, bytesRead).toString('utf8');
    } finally {
      await handle.close();
    }
    const lines = file.partial.split('\n');
    file.partial = lines.pop() ?? '';
    if (file.partial.length > MAX_READ_BYTES) file.partial = '';
    for (const line of lines) {
      if (!line.trim()) continue;
      let record: unknown;
      try { record = JSON.parse(line); }
      catch { continue; }
      if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
      if (this.applyRecord(record as Record<string, unknown>, now)) changed = true;
    }
    return changed;
  }

  private async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    let changed = false;
    const now = Date.now();
    try {
      for (const file of this.files) {
        try {
          if (await this.pollFile(file, now)) changed = true;
        } catch {
          // Ignore transient journal read failures; the next poll retries.
        }
      }
    } finally {
      this.polling = false;
      if (changed) this.emit('change');
    }
  }
}
