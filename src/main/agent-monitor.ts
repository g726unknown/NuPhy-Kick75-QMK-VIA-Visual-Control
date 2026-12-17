import { app } from 'electron';
import { EventEmitter } from 'node:events';
import { mkdir, open, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AgentTaskState, type AgentJournalEvent, type AgentTaskSnapshot } from '../shared/agent';

export class AgentMonitor extends EventEmitter {
  readonly journalPath: string;
  private readonly tasks = new AgentTaskState();
  private offset = 0;
  private partial = '';
  private timer?: NodeJS.Timeout;
  private polling = false;

  constructor() {
    super();
    this.journalPath = join(app.getPath('userData'), 'opencode-events.jsonl');
  }

  async start(): Promise<void> {
    await mkdir(dirname(this.journalPath), { recursive: true, mode: 0o700 }).catch(() => undefined);
    try {
      const info = await stat(this.journalPath);
      this.offset = info.size;
    } catch {
      this.offset = 0;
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

  private async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    let changed = false;
    try {
      let info;
      try {
        info = await stat(this.journalPath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          if (this.offset !== 0) {
            this.offset = 0;
            this.partial = '';
          }
          return;
        }
        return;
      }
      if (info.size < this.offset) {
        this.offset = 0;
        this.partial = '';
        this.tasks.reset();
        changed = true;
      }
      if (info.size === this.offset) {
        if (changed) this.emit('change');
        return;
      }
      const length = Math.min(info.size - this.offset, 1_000_000);
      const handle = await open(this.journalPath, 'r');
      try {
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, this.offset);
        this.offset += bytesRead;
        this.partial += buffer.subarray(0, bytesRead).toString('utf8');
      } finally {
        await handle.close();
      }
      const lines = this.partial.split('\n');
      this.partial = lines.pop() ?? '';
      if (this.partial.length > 1_000_000) this.partial = '';
      for (const line of lines) {
        if (!line.trim()) continue;
        let record: unknown;
        try { record = JSON.parse(line); }
        catch { continue; }
        if (!record || typeof record !== 'object') continue;
        const raw = record as Record<string, unknown>;
        if (typeof raw.type !== 'string') continue;
        const event: AgentJournalEvent = {
          type: raw.type,
          sessionID: typeof raw.sessionID === 'string' ? raw.sessionID : undefined,
          requestID: typeof raw.requestID === 'string' ? raw.requestID : undefined,
          itemType: typeof raw.itemType === 'string' ? raw.itemType : undefined,
          reason: typeof raw.reason === 'string' ? raw.reason : undefined,
        };
        if (this.tasks.apply(event)) changed = true;
      }
      if (changed) this.emit('change');
    } catch {
      // Ignore transient journal read failures; the next poll retries.
    } finally {
      this.polling = false;
    }
  }
}
