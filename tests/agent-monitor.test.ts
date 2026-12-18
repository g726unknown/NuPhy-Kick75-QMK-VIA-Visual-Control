import { afterEach, describe, expect, it, vi } from 'vitest';
import { appendFile, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const electronState = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronState.userData },
}));

import { AgentMonitor } from '../src/main/agent-monitor';

const monitors: AgentMonitor[] = [];

afterEach(async () => {
  for (const monitor of monitors.splice(0)) monitor.stop();
  if (electronState.userData) {
    await rm(electronState.userData, { recursive: true, force: true });
    electronState.userData = '';
  }
});

async function setup(): Promise<AgentMonitor> {
  const dir = await mkdtemp(join(tmpdir(), 'kick75-monitor-test-'));
  electronState.userData = dir;
  const monitor = new AgentMonitor();
  monitors.push(monitor);
  await monitor.start();
  return monitor;
}

function poll(monitor: AgentMonitor): Promise<void> {
  return (monitor as unknown as { poll(): Promise<void> }).poll();
}

describe('AgentMonitor', () => {
  it('tails both journals together and handles partial lines across polls', async () => {
    const monitor = await setup();
    await appendFile(
      monitor.journalPath,
      `${JSON.stringify({ type: 'session.execution.started', sessionID: 'o1' })}\n`,
    );
    await appendFile(
      monitor.hookJournalPath,
      `${JSON.stringify({ provider: 'claude-code', type: 'UserPromptSubmit', sessionID: 'c1' })}\n`,
    );
    await poll(monitor);
    expect(monitor.snapshot(Date.now(), 10_000)).toMatchObject({ autoState: 'working', activeSessions: 2 });

    const codexLine = `${JSON.stringify({ provider: 'codex', type: 'UserPromptSubmit', sessionID: 'x1' })}\n`;
    await appendFile(monitor.hookJournalPath, codexLine.slice(0, 12));
    await poll(monitor);
    expect(monitor.snapshot(Date.now(), 10_000).activeSessions).toBe(2);

    await appendFile(monitor.hookJournalPath, codexLine.slice(12));
    await poll(monitor);
    expect(monitor.snapshot(Date.now(), 10_000).activeSessions).toBe(3);
  });

  it('resets only the affected providers when one journal truncates or is deleted', async () => {
    const monitor = await setup();
    await appendFile(
      monitor.journalPath,
      `${JSON.stringify({ type: 'session.execution.started', sessionID: 'o1' })}\n`,
    );
    await appendFile(
      monitor.hookJournalPath,
      `${JSON.stringify({ provider: 'claude-code', type: 'UserPromptSubmit', sessionID: 'c1' })}\n`,
    );
    await poll(monitor);
    expect(monitor.snapshot(Date.now(), 10_000).activeSessions).toBe(2);

    await writeFile(monitor.journalPath, `${JSON.stringify({ type: 'session.idle', sessionID: 'o' })}\n`);
    await poll(monitor);
    expect(monitor.snapshot(Date.now(), 10_000).activeSessions).toBe(1);

    await unlink(monitor.hookJournalPath);
    await poll(monitor);
    expect(monitor.snapshot(Date.now(), 10_000).activeSessions).toBe(0);
  });
});
