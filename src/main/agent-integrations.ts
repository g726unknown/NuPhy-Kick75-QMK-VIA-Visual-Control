import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, readlink, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { AgentIntegrationId, AgentIntegrationStatus } from '../shared/types';
import {
  AGENT_INTEGRATION_IDS,
  AGENT_INTEGRATION_LABELS,
  AGENT_INTEGRATION_NOTES,
} from '../shared/agent';
import {
  installOpencodePlugin,
  isOpencodePluginInstalled,
  opencodePluginPath,
  type OpencodePathContext,
} from './opencode-plugin';

export const AGENT_HOOK_JOURNAL_FILENAME = 'hooks-events.jsonl';
export const AGENT_HOOK_SCRIPT_FILENAME = 'kick75-control-agent-hook.sh';
export const HOOK_COMMAND_MARKER = 'KICK75_CONTROL_HOOK=1';
export const DSH_PATCH_MARKER = 'kick75-control-agent-hooks';

const DSH_BLOCK_START = `# >>> ${DSH_PATCH_MARKER}`;
const DSH_BLOCK_END = `# <<< ${DSH_PATCH_MARKER}`;

export interface AgentIntegrationContext {
  dataDir: string;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

interface ResolvedContext {
  dataDir: string;
  homeDir: string;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
}

type HookProvider = Exclude<AgentIntegrationId, 'opencode'>;

interface HookHandler {
  type: 'command';
  command: string;
  timeout: number;
}

interface HookGroup {
  matcher?: string;
  hooks: HookHandler[];
}

const TOOL_EVENTS = new Set([
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
]);

const PROVIDER_EVENTS: Record<HookProvider, readonly string[]> = {
  'claude-code': [
    'UserPromptSubmit',
    'PreToolUse',
    'PostToolUse',
    'PostToolUseFailure',
    'PermissionRequest',
    'Stop',
    'StopFailure',
    'SessionEnd',
    'Interrupt',
  ],
  codex: [
    'UserPromptSubmit',
    'PreToolUse',
    'PostToolUse',
    'PermissionRequest',
    'Stop',
    'Interrupt',
    'SessionEnd',
  ],
  dsh: [
    'UserPromptSubmit',
    'PreToolUse',
    'PostToolUse',
    'Stop',
  ],
  workbuddy: [
    'UserPromptSubmit',
    'PreToolUse',
    'PostToolUse',
    'PostToolUseFailure',
    'PermissionRequest',
    'Stop',
    'StopFailure',
    'SessionEnd',
  ],
};

/**
 * POSIX shell hook command installed for agents that use Claude Code-shaped
 * command hooks. It reads the agent payload from stdin but records only the
 * provider, event name and a sanitized session id. Prompts, responses and tool
 * input never leave the hook process.
 */
export const AGENT_HOOK_SCRIPT_SOURCE = `#!/bin/sh
# Kick75 Control Agent lifecycle bridge. Records metadata only.
# Usage: kick75-control-agent-hook.sh <provider> <event> <journal-path>
umask 077
provider="$1"
event="$2"
journal="$3"
[ -n "$provider" ] || exit 0
[ -n "$event" ] || exit 0
[ -n "$journal" ] || exit 0
case "$provider" in
  opencode|claude-code|codex|dsh|workbuddy) ;;
  *) exit 0 ;;
esac
case "$event" in
  UserPromptSubmit|PreToolUse|PostToolUse|PostToolUseFailure|PermissionRequest|Stop|StopFailure|SessionEnd|Interrupt) ;;
  *) exit 0 ;;
esac
session=$(
  if command -v node >/dev/null 2>&1; then
    node -e 'let d;try{d=JSON.parse(require("fs").readFileSync(0,"utf8"))}catch{process.exit(0)};if(d&&typeof d.session_id==="string")process.stdout.write(d.session_id)' 2>/dev/null
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c 'import json,sys; d=json.loads(sys.stdin.buffer.read()); s=d.get("session_id") if isinstance(d,dict) else None; sys.stdout.write(s if isinstance(s,str) else "")' 2>/dev/null
  elif command -v perl >/dev/null 2>&1; then
    perl -MJSON::PP -e 'local $/; my $d=eval { decode_json(<STDIN>) }; exit 0 unless ref($d) eq "HASH"; my $s=$d->{session_id}; print $s if defined($s) && !ref($s) && $s =~ /^[A-Za-z0-9._:-]+$/;' 2>/dev/null
  elif command -v jq >/dev/null 2>&1; then
    jq -r 'if type=="object" and (.session_id|type)=="string" then .session_id else empty end' 2>/dev/null
  fi
)
case "$session" in
  ''|*[!A-Za-z0-9._:-]*) exit 0 ;;
esac
dir=$(dirname "$journal")
mkdir -p "$dir" 2>/dev/null || exit 0
printf '{"provider":"%s","type":"%s","sessionID":"%s"}\\n' "$provider" "$event" "$session" >> "$journal" 2>/dev/null || exit 0
exit 0
`;

function resolveContext(context: AgentIntegrationContext): ResolvedContext {
  return {
    dataDir: context.dataDir,
    homeDir: context.homeDir ?? homedir(),
    env: context.env ?? process.env,
    platform: context.platform ?? process.platform,
  };
}

function opencodeContext(ctx: ResolvedContext): OpencodePathContext {
  return { homeDir: ctx.homeDir, env: ctx.env, platform: ctx.platform };
}

export function agentHookJournalPath(context: AgentIntegrationContext): string {
  return join(resolveContext(context).dataDir, AGENT_HOOK_JOURNAL_FILENAME);
}

export function agentHookScriptPath(context: AgentIntegrationContext): string {
  return join(resolveContext(context).dataDir, 'agent-hooks', AGENT_HOOK_SCRIPT_FILENAME);
}

function claudeSettingsPath(ctx: ResolvedContext): string {
  const dir = ctx.env.CLAUDE_CONFIG_DIR || join(ctx.homeDir, '.claude');
  return join(dir, 'settings.json');
}

function codexHooksPath(ctx: ResolvedContext): string {
  const dir = ctx.env.CODEX_HOME || join(ctx.homeDir, '.codex');
  return join(dir, 'hooks.json');
}

function workbuddySettingsPath(ctx: ResolvedContext): string {
  if (ctx.env.WORKBUDDY_CONFIG_DIR) {
    return join(ctx.env.WORKBUDDY_CONFIG_DIR, 'settings.json');
  }
  const candidates = [
    join(ctx.homeDir, '.workbuddy-ai'),
    join(ctx.homeDir, '.workbuddy'),
    join(ctx.homeDir, '.codebuddy'),
  ];
  const existing = candidates.find((candidate) => existsSync(candidate));
  return join(existing ?? join(ctx.homeDir, '.workbuddy'), 'settings.json');
}

function dshPatchPath(ctx: ResolvedContext): string {
  const dshHome = ctx.env.DSH_HOME || join(ctx.homeDir, '.dsh');
  return join(dshHome, 'cordis.patch.yml');
}

function dshHooksConfigPath(ctx: ResolvedContext): string {
  return join(ctx.dataDir, 'agent-hooks', 'dsh-hooks.json');
}

function shellPath(path: string, platform: NodeJS.Platform): string {
  if (platform !== 'win32') return path;
  const normalized = path.replace(/\\/g, '/');
  const match = /^([A-Za-z]):\/(.*)$/.exec(normalized);
  return match ? `/${match[1].toLowerCase()}/${match[2]}` : normalized;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function hookCommand(ctx: ResolvedContext, provider: HookProvider, event: string): string {
  const script = shellPath(agentHookScriptPath(ctx), ctx.platform);
  const journal = shellPath(agentHookJournalPath(ctx), ctx.platform);
  return [
    HOOK_COMMAND_MARKER,
    'sh',
    shellQuote(script),
    shellQuote(provider),
    shellQuote(event),
    shellQuote(journal),
  ].join(' ');
}

function isOurHookCommand(command: unknown, provider?: HookProvider): boolean {
  if (typeof command !== 'string') return false;
  if (!command.includes(HOOK_COMMAND_MARKER) || !command.includes(AGENT_HOOK_SCRIPT_FILENAME)) return false;
  if (provider && !command.includes(` ${shellQuote(provider)} `)) return false;
  return true;
}

function buildHooksForProvider(ctx: ResolvedContext, provider: HookProvider): Record<string, HookGroup[]> {
  const hooks: Record<string, HookGroup[]> = {};
  for (const event of PROVIDER_EVENTS[provider]) {
    const timeout = event === 'SessionEnd' || event === 'Interrupt' ? 3 : 5;
    const handler: HookHandler = {
      type: 'command',
      command: hookCommand(ctx, provider, event),
      timeout,
    };
    hooks[event] = [TOOL_EVENTS.has(event) ? { matcher: '.*', hooks: [handler] } : { hooks: [handler] }];
  }
  return hooks;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function removeOurHookHandlers(groups: unknown[], provider: HookProvider): unknown[] {
  const kept: unknown[] = [];
  for (const group of groups) {
    if (!isPlainObject(group) || !Array.isArray(group.hooks)) {
      kept.push(group);
      continue;
    }
    const handlers = group.hooks;
    const filtered = handlers.filter((handler) => !(
      isPlainObject(handler) && isOurHookCommand(handler.command, provider)
    ));
    if (filtered.length === handlers.length) kept.push(group);
    else if (filtered.length > 0) kept.push({ ...group, hooks: filtered });
  }
  return kept;
}

function mergeHooksRoot(
  existing: unknown,
  generated: Record<string, HookGroup[]>,
  filePath: string,
  provider: HookProvider,
): Record<string, unknown> {
  const root = existing === undefined ? {} : existing;
  if (!isPlainObject(root)) {
    throw new Error(`无法写入 ${filePath}：配置文件必须是 JSON 对象`);
  }
  const existingHooks = root.hooks;
  if (existingHooks !== undefined && !isPlainObject(existingHooks)) {
    throw new Error(`无法写入 ${filePath}：hooks 字段必须是 JSON 对象`);
  }
  const hooks: Record<string, unknown> = { ...(existingHooks ?? {}) };
  for (const event of Object.keys(hooks)) {
    const current = hooks[event];
    if (Array.isArray(current)) hooks[event] = removeOurHookHandlers(current, provider);
  }
  for (const [event, groups] of Object.entries(generated)) {
    const current = hooks[event];
    if (current !== undefined && !Array.isArray(current)) {
      throw new Error(`无法写入 ${filePath}：hooks.${event} 必须是数组`);
    }
    hooks[event] = [...(current ?? []), ...groups];
  }
  return { ...root, hooks };
}

async function readTextIfExists(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

async function readJsonIfExists(filePath: string): Promise<unknown | undefined> {
  const text = await readTextIfExists(filePath);
  if (text === undefined) return undefined;
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`无法解析 ${filePath}：不是有效的 JSON`);
  }
}

async function resolveWriteTarget(filePath: string): Promise<string> {
  try {
    const info = await lstat(filePath);
    if (!info.isSymbolicLink()) return filePath;
    try {
      return await realpath(filePath);
    } catch {
      const target = await readlink(filePath);
      return isAbsolute(target) ? target : resolve(dirname(filePath), target);
    }
  } catch {
    return filePath;
  }
}

async function writeTextFile(
  filePath: string,
  content: string,
  options: { defaultMode: number; preserveMode?: boolean },
): Promise<void> {
  const targetPath = await resolveWriteTarget(filePath);
  let mode = options.defaultMode;
  if (options.preserveMode) {
    try {
      mode = (await stat(targetPath)).mode & 0o777;
    } catch {
      // New file uses the default mode.
    }
  }
  await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
  const tempPath = `${targetPath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, content, { encoding: 'utf8', mode, flag: 'wx' });
    try {
      await chmod(tempPath, mode);
    } catch {
      // chmod is not meaningful on every platform (for example Windows).
    }
    await rename(tempPath, targetPath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function writeJsonFile(
  filePath: string,
  value: unknown,
  options: { defaultMode: number; preserveMode?: boolean },
): Promise<void> {
  await writeTextFile(filePath, `${JSON.stringify(value, null, 2)}\n`, options);
}

export async function ensureAgentHookScript(context: AgentIntegrationContext): Promise<string> {
  const ctx = resolveContext(context);
  const filePath = agentHookScriptPath(ctx);
  const existing = await readTextIfExists(filePath);
  if (existing !== AGENT_HOOK_SCRIPT_SOURCE) {
    await writeTextFile(filePath, AGENT_HOOK_SCRIPT_SOURCE, { defaultMode: 0o755 });
  }
  try {
    await chmod(filePath, 0o755);
  } catch {
    // Invoked through `sh`, so the executable bit is only a convenience.
  }
  return filePath;
}

function dshPatchBlock(ctx: ResolvedContext): string {
  const configPath = JSON.stringify(dshHooksConfigPath(ctx));
  return [
    DSH_BLOCK_START,
    '- insert:',
    `    - id: ${DSH_PATCH_MARKER}`,
    '      name: "@deepseek-ai/dsh-hooks-claude-code"',
    '      config:',
    `        configPath: ${configPath}`,
    DSH_BLOCK_END,
  ].join('\n') + '\n';
}

const DSH_START_LINE_RE = /^# >>> kick75-control-agent-hooks[ \t\r]*$/gm;
const DSH_END_LINE_RE = /^# <<< kick75-control-agent-hooks[ \t\r]*$/gm;
const DSH_ID_LINE_RE = /^\s*-\s*id:\s*["']?kick75-control-agent-hooks["']?\s*$/m;

function findDshMarkers(text: string): { starts: RegExpExecArray[]; ends: RegExpExecArray[] } {
  return {
    starts: [...text.matchAll(DSH_START_LINE_RE)],
    ends: [...text.matchAll(DSH_END_LINE_RE)],
  };
}

function mergeDshPatch(existingText: string, block: string, patchPath: string): string {
  const { starts, ends } = findDshMarkers(existingText);
  if (starts.length === 0 && ends.length === 0) {
    if (DSH_ID_LINE_RE.test(existingText)) {
      throw new Error(`无法写入 ${patchPath}：已存在 ${DSH_PATCH_MARKER} 但缺少管理标记，未做修改`);
    }
    if (!existingText.trim()) return block;

    const meaningful = existingText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    if (meaningful.length === 0) {
      return `${existingText.replace(/\s+$/, '')}\n${block}`;
    }
    if (meaningful[0] === '---') meaningful.shift();
    if (!meaningful[0]?.startsWith('-')) {
      throw new Error(`无法写入 ${patchPath}：现有 cordis.patch.yml 不是 YAML 列表，未做修改`);
    }
    return `${existingText.replace(/\s+$/, '')}\n\n${block}`;
  }
  if (starts.length !== 1 || ends.length !== 1) {
    throw new Error(`无法写入 ${patchPath}：kick75-control-agent-hooks 标记重复或不完整，未做修改`);
  }
  const start = starts[0].index ?? -1;
  const end = ends[0].index ?? -1;
  if (start < 0 || end < start) {
    throw new Error(`无法写入 ${patchPath}：kick75-control-agent-hooks 标记顺序不正确，未做修改`);
  }
  const before = existingText.slice(0, start);
  const after = existingText.slice(end + ends[0][0].length).replace(/^\r?\n/, '');
  return `${before}${block}${after}`;
}

async function installJsonHooks(
  ctx: ResolvedContext,
  provider: HookProvider,
  targets: string[],
): Promise<void> {
  const prepared: Array<{ filePath: string; next: Record<string, unknown> }> = [];
  for (const filePath of targets) {
    const existing = await readJsonIfExists(filePath);
    prepared.push({
      filePath,
      next: mergeHooksRoot(existing, buildHooksForProvider(ctx, provider), filePath, provider),
    });
  }
  for (const { filePath, next } of prepared) {
    await writeJsonFile(filePath, next, { defaultMode: 0o600, preserveMode: true });
  }
}

/** Install or update the event bridge for one supported Agent. */
export async function installAgentIntegration(
  id: AgentIntegrationId,
  context: AgentIntegrationContext,
): Promise<void> {
  if (!AGENT_INTEGRATION_IDS.includes(id)) {
    throw new Error(`不支持的 Agent：${String(id)}`);
  }
  const ctx = resolveContext(context);
  if (id === 'opencode') {
    await installOpencodePlugin(opencodeContext(ctx));
    return;
  }

  await ensureAgentHookScript(ctx);

  if (id === 'claude-code') {
    await installJsonHooks(ctx, id, [claudeSettingsPath(ctx)]);
    return;
  }
  if (id === 'codex') {
    await installJsonHooks(ctx, id, [codexHooksPath(ctx)]);
    return;
  }
  if (id === 'workbuddy') {
    await installJsonHooks(ctx, id, [workbuddySettingsPath(ctx)]);
    return;
  }

  const patchPath = dshPatchPath(ctx);
  const existingPatch = await readTextIfExists(patchPath) ?? '';
  const nextPatch = mergeDshPatch(existingPatch, dshPatchBlock(ctx), patchPath);
  await writeJsonFile(dshHooksConfigPath(ctx), { hooks: buildHooksForProvider(ctx, 'dsh') }, { defaultMode: 0o600 });
  if (nextPatch !== existingPatch) {
    await writeTextFile(patchPath, nextPatch, { defaultMode: 0o600, preserveMode: true });
  }
}

function hooksConfigHasProviderEvents(
  value: unknown,
  provider: HookProvider,
  ctx: ResolvedContext,
): boolean {
  if (!isPlainObject(value)) return false;
  const hooks = value.hooks;
  if (!isPlainObject(hooks)) return false;
  return PROVIDER_EVENTS[provider].every((event) => {
    const groups = hooks[event];
    if (!Array.isArray(groups)) return false;
    const expectedCommand = hookCommand(ctx, provider, event);
    return groups.some((group) => (
      isPlainObject(group) &&
      Array.isArray(group.hooks) &&
      group.hooks.some((handler) => (
        isPlainObject(handler) &&
        handler.type === 'command' &&
        handler.command === expectedCommand
      ))
    ));
  });
}

async function jsonHooksInstalled(
  filePath: string,
  provider: HookProvider,
  ctx: ResolvedContext,
): Promise<boolean> {
  try {
    const text = await readTextIfExists(filePath);
    if (!text?.trim()) return false;
    return hooksConfigHasProviderEvents(JSON.parse(text), provider, ctx);
  } catch {
    return false;
  }
}

function dshPatchHasBlock(text: string, ctx: ResolvedContext): boolean {
  const { starts, ends } = findDshMarkers(text);
  if (starts.length !== 1 || ends.length !== 1) return false;
  const start = starts[0].index ?? -1;
  const end = ends[0].index ?? -1;
  if (start < 0 || end < start) return false;
  const block = text.slice(start, end + ends[0][0].length);
  return DSH_ID_LINE_RE.test(block) &&
    block.includes('name: "@deepseek-ai/dsh-hooks-claude-code"') &&
    block.includes(`configPath: ${JSON.stringify(dshHooksConfigPath(ctx))}`);
}

function dshHooksConfigInstalled(text: string | undefined, ctx: ResolvedContext): boolean {
  if (!text?.trim()) return false;
  try {
    return hooksConfigHasProviderEvents(JSON.parse(text), 'dsh', ctx);
  } catch {
    return false;
  }
}

/** Current installation state for each supported Agent integration. */
export async function listAgentIntegrationStatuses(
  context: AgentIntegrationContext,
): Promise<AgentIntegrationStatus[]> {
  const ctx = resolveContext(context);
  const scriptText = await readTextIfExists(agentHookScriptPath(ctx)).catch(() => undefined);
  const scriptPresent = scriptText === AGENT_HOOK_SCRIPT_SOURCE;
  const statuses = await Promise.all(AGENT_INTEGRATION_IDS.map(async (id): Promise<AgentIntegrationStatus> => {
    let installed = false;
    let displayPath = '';
    try {
      if (id === 'opencode') {
        displayPath = opencodePluginPath(opencodeContext(ctx));
        installed = await isOpencodePluginInstalled(opencodeContext(ctx));
      } else if (id === 'dsh') {
        const patchPath = dshPatchPath(ctx);
        displayPath = patchPath;
        const [patchText, hooksText] = await Promise.all([
          readTextIfExists(patchPath).catch(() => undefined),
          readTextIfExists(dshHooksConfigPath(ctx)).catch(() => undefined),
        ]);
        installed = scriptPresent &&
          dshPatchHasBlock(patchText ?? '', ctx) &&
          dshHooksConfigInstalled(hooksText, ctx);
      } else {
        const filePath = id === 'claude-code'
          ? claudeSettingsPath(ctx)
          : id === 'codex'
            ? codexHooksPath(ctx)
            : workbuddySettingsPath(ctx);
        displayPath = filePath;
        installed = scriptPresent && await jsonHooksInstalled(filePath, id, ctx);
      }
    } catch {
      installed = false;
    }
    return {
      id,
      label: AGENT_INTEGRATION_LABELS[id],
      installed,
      path: displayPath,
      note: AGENT_INTEGRATION_NOTES[id],
    };
  }));
  return statuses;
}
