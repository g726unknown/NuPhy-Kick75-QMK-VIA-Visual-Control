import { afterEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { AgentTaskState } from '../src/shared/agent';
import {
  AGENT_HOOK_JOURNAL_FILENAME,
  AGENT_HOOK_SCRIPT_FILENAME,
  agentHookJournalPath,
  agentHookScriptPath,
  ensureAgentHookScript,
  installAgentIntegration,
  listAgentIntegrationStatuses,
  type AgentIntegrationContext,
} from '../src/main/agent-integrations';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function makeContext(env: NodeJS.ProcessEnv = {}): Promise<{
  ctx: AgentIntegrationContext;
  root: string;
  homeDir: string;
  dataDir: string;
}> {
  const root = await mkdtemp(join(tmpdir(), 'kick75-agent-test-'));
  tempDirs.push(root);
  const homeDir = join(root, 'home');
  const dataDir = join(root, 'data');
  await mkdir(homeDir, { recursive: true });
  await mkdir(dataDir, { recursive: true });
  const ctx: AgentIntegrationContext = {
    dataDir,
    homeDir,
    env: { HOME: homeDir, XDG_CONFIG_HOME: join(homeDir, '.config'), ...env },
    platform: 'linux',
  };
  return { ctx, root, homeDir, dataDir };
}

async function readJson(filePath: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(filePath, 'utf8')) as Record<string, unknown>;
}

describe('Agent hook event reducer', () => {
  it('maps Claude Code / Codex / dsh / WorkBuddy hook events to display states', () => {
    const tasks = new AgentTaskState();
    const event = (type: string, now: number, provider = 'claude-code') =>
      tasks.apply({ provider, type, sessionID: 's1' }, now);

    event('UserPromptSubmit', 0);
    expect(tasks.snapshot(0, 10_000).autoState).toBe('working');

    event('PreToolUse', 10);
    expect(tasks.snapshot(10, 10_000).autoState).toBe('tool');

    event('PermissionRequest', 20);
    expect(tasks.snapshot(20, 10_000).autoState).toBe('waiting');

    event('PostToolUse', 30);
    expect(tasks.snapshot(30, 10_000).autoState).toBe('working');

    event('PreToolUse', 35);
    event('PostToolUseFailure', 40);
    expect(tasks.snapshot(40, 10_000).autoState).toBe('working');

    event('Stop', 50);
    expect(tasks.snapshot(50, 10_000)).toMatchObject({ autoState: 'complete', notice: 'complete' });
    expect(tasks.snapshot(10_050, 10_000).autoState).toBe('complete');
    expect(tasks.snapshot(10_051, 10_000).autoState).toBe('idle');

    event('UserPromptSubmit', 20_000);
    event('StopFailure', 20_010);
    expect(tasks.snapshot(20_010, 10_000)).toMatchObject({ autoState: 'error', notice: 'error' });
  });

  it('clears a session on Interrupt / SessionEnd and namespaces sessions by provider', () => {
    const tasks = new AgentTaskState();
    tasks.apply({ provider: 'claude-code', type: 'UserPromptSubmit', sessionID: 'same' }, 0);
    tasks.apply({ provider: 'codex', type: 'UserPromptSubmit', sessionID: 'same' }, 1);
    expect(tasks.snapshot(1, 10_000).activeSessions).toBe(2);

    tasks.apply({ provider: 'claude-code', type: 'Interrupt', sessionID: 'same' }, 2);
    expect(tasks.snapshot(2, 10_000).activeSessions).toBe(1);
    expect(tasks.snapshot(2, 10_000).autoState).toBe('working');

    tasks.apply({ provider: 'codex', type: 'SessionEnd', sessionID: 'same' }, 3);
    expect(tasks.snapshot(3, 10_000).activeSessions).toBe(0);
    expect(tasks.snapshot(3, 10_000).autoState).toBe('idle');
  });

  it('resets only the selected providers when a journal rotates', () => {
    const tasks = new AgentTaskState();
    tasks.apply({ provider: 'opencode', type: 'session.execution.started', sessionID: 'o1' }, 0);
    tasks.apply({ provider: 'claude-code', type: 'UserPromptSubmit', sessionID: 'c1' }, 1);
    tasks.apply({ provider: 'codex', type: 'UserPromptSubmit', sessionID: 'x1' }, 2);
    tasks.apply({ provider: 'codex', type: 'Stop', sessionID: 'x1' }, 3);
    expect(tasks.snapshot(3, 10_000)).toMatchObject({ autoState: 'complete', notice: 'complete', activeSessions: 2 });

    tasks.resetProviders(['codex']);
    expect(tasks.snapshot(3, 10_000)).toMatchObject({ notice: null, activeSessions: 2, autoState: 'working' });

    tasks.resetProviders(['claude-code']);
    expect(tasks.snapshot(3, 10_000).activeSessions).toBe(1);
    expect(tasks.snapshot(3, 10_000).autoState).toBe('working');
  });
});

describe.skipIf(process.platform === 'win32' || !existsSync('/bin/sh'))('Agent hook script', () => {
  it('records only provider/event/session metadata and ignores prompt content', async () => {
    const { ctx } = await makeContext();
    const scriptPath = await ensureAgentHookScript(ctx);
    expect(scriptPath).toBe(agentHookScriptPath(ctx));
    if (process.platform !== 'win32') {
      expect((await stat(scriptPath)).mode & 0o111).not.toBe(0);
    }
    const journal = agentHookJournalPath(ctx);
    const payload = JSON.stringify({
      session_id: 'sess-abc_123',
      hook_event_name: 'UserPromptSubmit',
      prompt: 'private prompt with "session_id":"evil" and secret text',
      tool_input: { command: 'echo secret', nested: { session_id: 'nested-evil' } },
    });
    const run = (provider: string, event: string, input: string) => spawnSync(
      '/bin/sh',
      [scriptPath, provider, event, journal],
      { input, encoding: 'utf8' },
    );

    const result = run('claude-code', 'UserPromptSubmit', payload);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
    const lines = (await readFile(journal, 'utf8')).trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({
      provider: 'claude-code',
      type: 'UserPromptSubmit',
      sessionID: 'sess-abc_123',
    });
    const rawJournal = await readFile(journal, 'utf8');
    expect(rawJournal).not.toContain('private prompt');
    expect(rawJournal).not.toContain('echo secret');
    expect(rawJournal).not.toContain('nested-evil');
  });

  it('handles pretty-printed JSON, sanitizes ids, and rejects unsafe arguments', async () => {
    const { ctx } = await makeContext();
    const scriptPath = await ensureAgentHookScript(ctx);
    const journal = agentHookJournalPath(ctx);
    const run = (provider: string, event: string, input: string) => spawnSync(
      '/bin/sh',
      [scriptPath, provider, event, journal],
      { input, encoding: 'utf8' },
    );

    const pretty = `{\n  "session_id": "pretty-session",\n  "hook_event_name": "Stop"\n}\n`;
    const reordered = JSON.stringify({
      prompt: 'hello',
      tool_input: { session_id: 'nested-should-not-win' },
      session_id: 'late-session',
      hook_event_name: 'Stop',
    });
    const nestedOnly = JSON.stringify({
      prompt: 'contains "session_id":"spoof" and notes',
      tool_input: { session_id: 'nested-spoof' },
      hook_event_name: 'Stop',
    });
    expect(run('codex', 'Stop', pretty).status).toBe(0);
    expect(run('codex', 'Stop', reordered).status).toBe(0);
    expect(run('codex', 'Stop', nestedOnly).status).toBe(0);
    expect(run('not-an-agent', 'Stop', pretty).status).toBe(0);
    expect(run('codex', 'Stop";echo-x', pretty).status).toBe(0);
    expect(run('codex', 'Stop', '{"hook_event_name":"Stop"}').status).toBe(0);
    expect(run('codex', 'Stop', '{"session_id":"abc\\"evil","hook_event_name":"Stop"}').status).toBe(0);
    const lines = (await readFile(journal, 'utf8')).trim().split('\n');
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { provider: 'codex', type: 'Stop', sessionID: 'pretty-session' },
      { provider: 'codex', type: 'Stop', sessionID: 'late-session' },
    ]);
    if (process.platform !== 'win32') {
      expect((await stat(journal)).mode & 0o777).toBe(0o600);
    }
  });
});

describe('Agent integration installers', () => {
  it('installs the OpenCode plugin without overwriting an unrelated file', async () => {
    const { ctx, homeDir, dataDir } = await makeContext();
    const opencodeDir = join(homeDir, '.config', 'opencode');
    await mkdir(join(opencodeDir, 'plugins'), { recursive: true });
    await installAgentIntegration('opencode', ctx);
    const pluginPath = join(opencodeDir, 'plugins', 'kick75-control.js');
    const plugin = await readFile(pluginPath, 'utf8');
    expect(plugin).toContain('kick75-control-opencode-plugin-v1');
    expect(plugin).toContain('provider: "opencode"');
    expect(agentHookJournalPath(ctx)).toBe(join(dataDir, AGENT_HOOK_JOURNAL_FILENAME));

    const statuses = await listAgentIntegrationStatuses(ctx);
    expect(statuses.find((item) => item.id === 'opencode')).toMatchObject({ installed: true, path: pluginPath });

    const other = await makeContext();
    const foreignPlugin = join(other.homeDir, '.config', 'opencode', 'plugins', 'kick75-control.js');
    await mkdir(join(other.homeDir, '.config', 'opencode', 'plugins'), { recursive: true });
    await writeFile(foreignPlugin, '// user file\n');
    await expect(installAgentIntegration('opencode', other.ctx)).rejects.toThrow('插件文件已存在');
    expect(await readFile(foreignPlugin, 'utf8')).toBe('// user file\n');
  });

  it('merges Claude Code hooks into settings.json, preserves existing hooks, and is idempotent', async () => {
    const { ctx, homeDir } = await makeContext();
    const settingsPath = join(homeDir, '.claude', 'settings.json');
    await mkdir(join(homeDir, '.claude'), { recursive: true });
    const original = {
      permissions: { allow: ['Bash(git:*)'] },
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo keep-me' }] }],
        Stop: [{ hooks: [{ type: 'command', command: 'echo stop-keep' }] }],
      },
    };
    await writeFile(settingsPath, `${JSON.stringify(original, null, 2)}\n`, { mode: 0o640 });

    await installAgentIntegration('claude-code', ctx);
    const afterFirst = await readFile(settingsPath, 'utf8');
    if (process.platform !== 'win32') {
      expect((await stat(settingsPath)).mode & 0o777).toBe(0o640);
    }
    const parsed = JSON.parse(afterFirst) as { permissions: unknown; hooks: Record<string, unknown[]> };
    expect(parsed.permissions).toEqual(original.permissions);
    const preTool = parsed.hooks.PreToolUse as Array<{ matcher?: string; hooks: Array<{ command: string }> }>;
    expect(preTool[0]).toEqual(original.hooks.PreToolUse[0]);
    expect(preTool.some((group) => group.hooks.some((handler) => handler.command.includes(AGENT_HOOK_SCRIPT_FILENAME)))).toBe(true);
    expect(parsed.hooks.UserPromptSubmit).toHaveLength(1);
    expect(parsed.hooks.PermissionRequest).toHaveLength(1);
    expect(parsed.hooks.Stop).toHaveLength(2);

    const ourCommand = preTool[1].hooks[0].command;
    expect(ourCommand.startsWith('KICK75_CONTROL_HOOK=1 ')).toBe(true);
    expect(ourCommand).toContain("'claude-code'");
    expect(ourCommand).toContain("'PreToolUse'");
    expect(ourCommand).toContain(AGENT_HOOK_JOURNAL_FILENAME);
    expect(existsSync(agentHookScriptPath(ctx))).toBe(true);
    expect(existsSync(agentHookJournalPath(ctx))).toBe(false);

    await installAgentIntegration('claude-code', ctx);
    expect(await readFile(settingsPath, 'utf8')).toBe(afterFirst);

    const statuses = await listAgentIntegrationStatuses(ctx);
    expect(statuses.find((item) => item.id === 'claude-code')).toMatchObject({ installed: true, path: settingsPath });
  });

  it('does not delete a user hook that only mentions our script filename', async () => {
    const { ctx, homeDir } = await makeContext();
    const settingsPath = join(homeDir, '.claude', 'settings.json');
    await mkdir(join(homeDir, '.claude'), { recursive: true });
    const userCommand = 'echo kick75-control-agent-hook.sh';
    await writeFile(settingsPath, `${JSON.stringify({
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: userCommand }] }] },
    }, null, 2)}\n`);
    await installAgentIntegration('claude-code', ctx);
    const parsed = JSON.parse(await readFile(settingsPath, 'utf8')) as {
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
    };
    expect(parsed.hooks.PreToolUse.some((group) => group.hooks.some((handler) => handler.command === userCommand))).toBe(true);
    await installAgentIntegration('claude-code', ctx);
    const again = JSON.parse(await readFile(settingsPath, 'utf8')) as {
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
    };
    expect(again).toEqual(parsed);
  });

  it('quotes hook commands correctly when the data directory contains spaces', async () => {
    if (process.platform === 'win32') return;
    const base = await makeContext();
    const dataDir = join(base.root, 'data dir with spaces');
    await mkdir(dataDir, { recursive: true });
    const ctx: AgentIntegrationContext = { ...base.ctx, dataDir };
    await installAgentIntegration('claude-code', ctx);
    const settings = JSON.parse(await readFile(join(base.homeDir, '.claude', 'settings.json'), 'utf8')) as {
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
    };
    const command = settings.hooks.UserPromptSubmit[0].hooks[0].command;
    const result = spawnSync('/bin/sh', ['-c', command], {
      input: JSON.stringify({ session_id: 'space-session' }),
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
    const lines = (await readFile(join(dataDir, AGENT_HOOK_JOURNAL_FILENAME), 'utf8')).trim().split('\n');
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { provider: 'claude-code', type: 'UserPromptSubmit', sessionID: 'space-session' },
    ]);
  });

  it('reports not installed for marker text without a complete hooks setup or missing script', async () => {
    const { ctx, homeDir } = await makeContext();
    const settingsPath = join(homeDir, '.claude', 'settings.json');
    await mkdir(join(homeDir, '.claude'), { recursive: true });
    await writeFile(settingsPath, `${JSON.stringify({
      hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'echo KICK75_CONTROL_HOOK=1 kick75-control-agent-hook.sh' }] }] },
    }, null, 2)}\n`);
    let status = (await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'claude-code');
    expect(status?.installed).toBe(false);

    await installAgentIntegration('claude-code', ctx);
    expect((await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'claude-code')?.installed).toBe(true);
    await rm(agentHookScriptPath(ctx));
    status = (await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'claude-code');
    expect(status?.installed).toBe(false);
  });

  it('writes through symlinked settings without replacing the symlink', async () => {
    if (process.platform === 'win32') return;
    const { ctx, root, homeDir } = await makeContext();
    const targetDir = join(root, 'dotfiles');
    const target = join(targetDir, 'claude-settings.json');
    await mkdir(targetDir, { recursive: true });
    await writeFile(target, '{}\n');
    await mkdir(join(homeDir, '.claude'), { recursive: true });
    const link = join(homeDir, '.claude', 'settings.json');
    await symlink(target, link);
    await installAgentIntegration('claude-code', ctx);
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
    expect(await readlink(link)).toBe(target);
    const parsed = JSON.parse(await readFile(target, 'utf8')) as { hooks: Record<string, unknown> };
    expect(parsed.hooks.UserPromptSubmit).toBeDefined();
    const status = (await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'claude-code');
    expect(status?.installed).toBe(true);
  });

  it('refuses malformed JSON hook config shapes without changing the file', async () => {
    const { ctx, homeDir } = await makeContext();
    const settingsPath = join(homeDir, '.claude', 'settings.json');
    await mkdir(join(homeDir, '.claude'), { recursive: true });
    for (const content of [
      '{ not json',
      '[]\n',
      '{"hooks":[]}\n',
      '{"hooks":{"Stop":{"bad":true}}}\n',
    ]) {
      await writeFile(settingsPath, content, 'utf8');
      await expect(installAgentIntegration('claude-code', ctx)).rejects.toThrow();
      expect(await readFile(settingsPath, 'utf8')).toBe(content);
    }
    const statuses = await listAgentIntegrationStatuses(ctx);
    expect(statuses.find((item) => item.id === 'claude-code')?.installed).toBe(false);
  });

  it('requires exact per-event commands, current paths, and the current hook script for status', async () => {
    const { ctx, homeDir } = await makeContext();
    const settingsPath = join(homeDir, '.claude', 'settings.json');
    await installAgentIntegration('claude-code', ctx);
    const original = JSON.parse(await readFile(settingsPath, 'utf8')) as {
      hooks: Record<string, unknown>;
    };
    const swapped = {
      ...original,
      hooks: {
        ...original.hooks,
        PreToolUse: original.hooks.Stop,
        Stop: original.hooks.PreToolUse,
      },
    };
    await writeFile(settingsPath, `${JSON.stringify(swapped, null, 2)}\n`);
    expect((await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'claude-code')?.installed).toBe(false);

    await installAgentIntegration('claude-code', ctx);
    expect((await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'claude-code')?.installed).toBe(true);
    const staleContext: AgentIntegrationContext = { ...ctx, dataDir: join(homeDir, 'moved-data') };
    expect((await listAgentIntegrationStatuses(staleContext)).find((item) => item.id === 'claude-code')?.installed).toBe(false);

    await writeFile(agentHookScriptPath(ctx), 'echo corrupted\n');
    expect((await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'claude-code')?.installed).toBe(false);
  });

  it('installs Codex hooks.json with Codex-supported events and preserves existing groups', async () => {
    const { ctx, homeDir } = await makeContext();
    const hooksPath = join(homeDir, '.codex', 'hooks.json');
    await mkdir(join(homeDir, '.codex'), { recursive: true });
    await writeFile(hooksPath, `${JSON.stringify({
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: 'echo existing-stop' }] }],
      },
    }, null, 2)}\n`);
    await installAgentIntegration('codex', ctx);
    const first = await readFile(hooksPath, 'utf8');
    const parsed = JSON.parse(first) as { hooks: Record<string, Array<{ matcher?: string; hooks: Array<{ command: string }> }>> };
    expect(parsed.hooks.Stop).toHaveLength(2);
    expect(parsed.hooks.Stop[0].hooks[0].command).toBe('echo existing-stop');
    expect(Object.keys(parsed.hooks).sort()).toEqual([
      'Interrupt',
      'PermissionRequest',
      'PostToolUse',
      'PreToolUse',
      'SessionEnd',
      'Stop',
      'UserPromptSubmit',
    ]);
    expect(parsed.hooks.PermissionRequest[0].matcher).toBe('.*');
    const command = parsed.hooks.PermissionRequest[0].hooks[0].command;
    expect(command).toContain("'codex'");
    expect(command).toContain("'PermissionRequest'");
    expect(first).not.toContain('StopFailure');
    expect(first).not.toContain('PostToolUseFailure');

    await installAgentIntegration('codex', ctx);
    expect(await readFile(hooksPath, 'utf8')).toBe(first);
    const status = (await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'codex');
    expect(status).toMatchObject({ installed: true, path: hooksPath });
  });

  it('selects a single WorkBuddy config directory and merges hooks there', async () => {
    const { ctx, homeDir } = await makeContext();
    const workbuddyPath = join(homeDir, '.workbuddy-ai', 'settings.json');
    await mkdir(join(homeDir, '.workbuddy-ai'), { recursive: true });
    await mkdir(join(homeDir, '.workbuddy'), { recursive: true });
    await writeFile(workbuddyPath, `${JSON.stringify({
      language: 'zh',
      hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'echo keep-workbuddy' }] }] },
    }, null, 2)}\n`);
    await installAgentIntegration('workbuddy', ctx);
    const parsed = JSON.parse(await readFile(workbuddyPath, 'utf8')) as {
      language: string;
      hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
    };
    expect(parsed.language).toBe('zh');
    expect(parsed.hooks.UserPromptSubmit).toHaveLength(2);
    expect(parsed.hooks.UserPromptSubmit[0].hooks[0].command).toBe('echo keep-workbuddy');
    expect(parsed.hooks.StopFailure).toHaveLength(1);
    expect(parsed.hooks.UserPromptSubmit[1].hooks[0].command).toContain("'workbuddy'");
    expect(existsSync(join(homeDir, '.workbuddy', 'settings.json'))).toBe(false);
    const status = (await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'workbuddy');
    expect(status).toMatchObject({ installed: true, path: workbuddyPath });
  });

  it('creates a default WorkBuddy settings file when no config directory exists', async () => {
    const { ctx, homeDir } = await makeContext();
    await installAgentIntegration('workbuddy', ctx);
    const settingsPath = join(homeDir, '.workbuddy', 'settings.json');
    const parsed = await readJson(settingsPath);
    expect(Object.keys(parsed.hooks as Record<string, unknown>)).toContain('PermissionRequest');
    const status = (await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'workbuddy');
    expect(status).toMatchObject({ installed: true, path: settingsPath });
  });

  it('mounts the dsh Claude Code bridge in cordis.patch.yml and writes its hooks config', async () => {
    const { ctx, homeDir, dataDir } = await makeContext();
    const patchPath = join(homeDir, '.dsh', 'cordis.patch.yml');
    const existing = '# user patch\n- insert:\n    - id: user-plugin\n      name: "@example/plugin"\n';
    await mkdir(join(homeDir, '.dsh'), { recursive: true });
    await writeFile(patchPath, existing);
    await installAgentIntegration('dsh', ctx);
    const patch = await readFile(patchPath, 'utf8');
    expect(patch.startsWith(existing)).toBe(true);
    expect(patch.match(new RegExp('kick75-control-agent-hooks', 'g'))?.length).toBeGreaterThanOrEqual(2);
    expect(patch).toContain('name: "@deepseek-ai/dsh-hooks-claude-code"');
    const dshHooksPath = join(dataDir, 'agent-hooks', 'dsh-hooks.json');
    expect(patch).toContain(`configPath: ${JSON.stringify(dshHooksPath)}`);

    const dshHooks = await readJson(dshHooksPath);
    const hooks = dshHooks.hooks as Record<string, Array<{ hooks: Array<{ command: string }> }>>;
    expect(Object.keys(hooks).sort()).toEqual(['PostToolUse', 'PreToolUse', 'Stop', 'UserPromptSubmit']);
    expect(hooks.PreToolUse[0].hooks[0].command).toContain("'dsh'");
    expect(hooks.Stop[0].hooks[0].command).toContain("'Stop'");

    const trailing = `${patch}\n- id: after-plugin\n  name: "@example/after"\n`;
    await writeFile(patchPath, trailing);
    await installAgentIntegration('dsh', ctx);
    const updated = await readFile(patchPath, 'utf8');
    expect(updated.endsWith('- id: after-plugin\n  name: "@example/after"\n')).toBe(true);
    expect(updated.match(/- id: kick75-control-agent-hooks/g)?.length).toBe(1);
    await installAgentIntegration('dsh', ctx);
    expect(await readFile(patchPath, 'utf8')).toBe(updated);
    const status = (await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'dsh');
    expect(status).toMatchObject({ installed: true, path: patchPath });
  });

  it('rejects orphan or incomplete dsh marker blocks without changing the patch', async () => {
    const { ctx, homeDir, dataDir } = await makeContext();
    const patchPath = join(homeDir, '.dsh', 'cordis.patch.yml');
    await mkdir(join(homeDir, '.dsh'), { recursive: true });
    const orphanStart = '# >>> kick75-control-agent-hooks\n- insert:\n    - id: kick75-control-agent-hooks\n';
    await writeFile(patchPath, orphanStart);
    await expect(installAgentIntegration('dsh', ctx)).rejects.toThrow('标记重复或不完整');
    expect(await readFile(patchPath, 'utf8')).toBe(orphanStart);
    expect(existsSync(join(dataDir, 'agent-hooks', 'dsh-hooks.json'))).toBe(false);

    const manualId = '- insert:\n    - id: kick75-control-agent-hooks\n      name: "@deepseek-ai/dsh-hooks-claude-code"\n';
    await writeFile(patchPath, manualId);
    await expect(installAgentIntegration('dsh', ctx)).rejects.toThrow('缺少管理标记');
    expect(await readFile(patchPath, 'utf8')).toBe(manualId);
    expect((await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'dsh')?.installed).toBe(false);
  });

  it('ignores embedded dsh marker text and rejects duplicate managed blocks', async () => {
    const { ctx, homeDir } = await makeContext();
    const patchPath = join(homeDir, '.dsh', 'cordis.patch.yml');
    await mkdir(join(homeDir, '.dsh'), { recursive: true });
    const embedded = '# note: # >>> kick75-control-agent-hooks and # <<< kick75-control-agent-hooks\n- id: user\n  name: "@example/user"\n';
    await writeFile(patchPath, embedded);
    await installAgentIntegration('dsh', ctx);
    const installed = await readFile(patchPath, 'utf8');
    expect(installed.startsWith(embedded)).toBe(true);
    expect((await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'dsh')?.installed).toBe(true);

    const lines = installed.split('\n');
    const start = lines.findIndex((line) => line.trim() === '# >>> kick75-control-agent-hooks');
    const end = lines.findIndex((line, index) => index > start && line.trim() === '# <<< kick75-control-agent-hooks');
    const block = `${lines.slice(start, end + 1).join('\n')}\n`;
    await writeFile(patchPath, `${installed}\n${block}`);
    await expect(installAgentIntegration('dsh', ctx)).rejects.toThrow('重复');
    expect((await listAgentIntegrationStatuses(ctx)).find((item) => item.id === 'dsh')?.installed).toBe(false);
  });

  it('rejects a non-list dsh cordis.patch.yml without writing the hooks config', async () => {
    const { ctx, homeDir, dataDir } = await makeContext();
    const patchPath = join(homeDir, '.dsh', 'cordis.patch.yml');
    const existing = 'model: deepseek\n';
    await mkdir(join(homeDir, '.dsh'), { recursive: true });
    await writeFile(patchPath, existing);
    await expect(installAgentIntegration('dsh', ctx)).rejects.toThrow('不是 YAML 列表');
    expect(await readFile(patchPath, 'utf8')).toBe(existing);
    expect(existsSync(join(dataDir, 'agent-hooks', 'dsh-hooks.json'))).toBe(false);
  });

  it('honors CLAUDE_CONFIG_DIR, CODEX_HOME and DSH_HOME overrides', async () => {
    const { ctx, root } = await makeContext();
    ctx.env = {
      ...ctx.env,
      CLAUDE_CONFIG_DIR: join(root, 'claude-custom'),
      CODEX_HOME: join(root, 'codex-custom'),
      DSH_HOME: join(root, 'dsh-custom'),
      WORKBUDDY_CONFIG_DIR: join(root, 'workbuddy-custom'),
    };
    await installAgentIntegration('claude-code', ctx);
    await installAgentIntegration('codex', ctx);
    await installAgentIntegration('dsh', ctx);
    await installAgentIntegration('workbuddy', ctx);
    expect(existsSync(join(root, 'claude-custom', 'settings.json'))).toBe(true);
    expect(existsSync(join(root, 'codex-custom', 'hooks.json'))).toBe(true);
    expect(existsSync(join(root, 'dsh-custom', 'cordis.patch.yml'))).toBe(true);
    expect(existsSync(join(root, 'workbuddy-custom', 'settings.json'))).toBe(true);
    const statuses = await listAgentIntegrationStatuses(ctx);
    expect(statuses.filter((item) => ['claude-code', 'codex', 'dsh', 'workbuddy'].includes(item.id)).every((item) => item.installed)).toBe(true);
  });
});
