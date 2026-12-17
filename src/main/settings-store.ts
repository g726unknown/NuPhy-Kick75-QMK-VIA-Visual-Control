import { app } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { AgentSettings } from '../shared/types';

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  enabled: true,
  dwellSeconds: 10,
  background: true,
};

export function clampDwellSeconds(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_AGENT_SETTINGS.dwellSeconds;
  return Math.min(60, Math.max(0, Math.round(value)));
}

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json');
}

function normalize(value: unknown): AgentSettings {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_AGENT_SETTINGS.enabled,
    dwellSeconds: typeof raw.dwellSeconds === 'number' ? clampDwellSeconds(raw.dwellSeconds) : DEFAULT_AGENT_SETTINGS.dwellSeconds,
    background: typeof raw.background === 'boolean' ? raw.background : DEFAULT_AGENT_SETTINGS.background,
  };
}

export async function loadAgentSettings(): Promise<AgentSettings> {
  try {
    const content = await readFile(settingsPath(), 'utf8');
    return normalize(JSON.parse(content));
  } catch {
    return { ...DEFAULT_AGENT_SETTINGS };
  }
}

export async function saveAgentSettings(settings: AgentSettings): Promise<AgentSettings> {
  const normalized = normalize(settings);
  const path = settingsPath();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify(normalized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  return normalized;
}
