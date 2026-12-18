import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

export const OPENCODE_PLUGIN_MARKER = 'kick75-control-opencode-plugin-v1';

export interface OpencodePathContext {
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

function homeConfigRoot(context: OpencodePathContext = {}): string {
  const env = context.env ?? process.env;
  const home = context.homeDir ?? homedir();
  return env.XDG_CONFIG_HOME || join(home, '.config');
}

export function opencodeConfigDir(context: OpencodePathContext = {}): string {
  const env = context.env ?? process.env;
  const home = context.homeDir ?? homedir();
  const platform = context.platform ?? process.platform;
  const candidates = [
    join(homeConfigRoot(context), 'opencode'),
    ...(platform === 'win32'
      ? [
          join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'opencode'),
          join(home, '.config', 'opencode'),
        ]
      : []),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0];
}

export function opencodePluginPath(context: OpencodePathContext = {}): string {
  return join(opencodeConfigDir(context), 'plugins', 'kick75-control.js');
}

/** Keep in sync with the plugin directory used by the Electron main process. */
export const OPENCODE_PLUGIN_SOURCE = `/* ${OPENCODE_PLUGIN_MARKER}
 * Kick75 Control OpenCode event bridge.
 * Appends lifecycle metadata only (no prompts or message content) to the
 * Kick75 Control event journal.
 */
import { Plugin } from "@opencode/plugin";
import { appendFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const configRoot = process.platform === "win32"
  ? (process.env.APPDATA || join(homedir(), "AppData", "Roaming"))
  : (process.env.XDG_CONFIG_HOME || join(homedir(), ".config"));
const logFile = join(configRoot, "kick75-control", "opencode-events.jsonl");

const watchedTypes = [
  "session.inbox.enqueued",
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.step.started",
  "session.text.started",
  "session.tool.called",
  "session.tool.success",
  "session.tool.failed",
  "permission.asked",
  "permission.replied",
  "session.idle",
  "session.deleted",
];

export default Plugin.define({
  id: "kick75-control",
  setup(ctx) {
    const controller = new AbortController();
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ types: watchedTypes, signal: controller.signal })) {
          const data = event && event.data ? event.data : {};
          const record = {
            ts: Date.now(),
            provider: "opencode",
            type: event.type,
            sessionID: typeof data.sessionID === "string" ? data.sessionID : undefined,
          };
          if (event.type === "permission.asked" && typeof data.id === "string") record.requestID = data.id;
          if (event.type === "permission.replied" && typeof data.requestID === "string") record.requestID = data.requestID;
          if (event.type === "session.inbox.enqueued" && data.item && typeof data.item.type === "string") record.itemType = data.item.type;
          if (event.type === "session.execution.interrupted" && typeof data.reason === "string") record.reason = data.reason;
          try {
            await mkdir(dirname(logFile), { recursive: true });
            await appendFile(logFile, JSON.stringify(record) + "\\n", "utf8");
          } catch {
            // Never break OpenCode because the desktop app directory is unavailable.
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) console.error("[kick75-control] event bridge stopped", error);
      }
    })();
    return () => controller.abort();
  },
});
`;

export async function isOpencodePluginInstalled(context: OpencodePathContext = {}): Promise<boolean> {
  try {
    const content = await readFile(opencodePluginPath(context), 'utf8');
    return content.includes(OPENCODE_PLUGIN_MARKER);
  } catch {
    return false;
  }
}

export async function installOpencodePlugin(context: OpencodePathContext = {}): Promise<string> {
  const path = opencodePluginPath(context);
  try {
    const existing = await readFile(path, 'utf8');
    if (!existing.includes(OPENCODE_PLUGIN_MARKER)) {
      throw new Error(`插件文件已存在且不是 Kick75 Control 插件，未覆盖：${path}`);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, OPENCODE_PLUGIN_SOURCE, { encoding: 'utf8', mode: 0o644 });
  return path;
}
