import { randomUUID } from 'node:crypto';
import { access, chmod, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface AutostartLaunch {
  command: string;
  args: string[];
}

export interface AutostartLaunchInput {
  platform?: NodeJS.Platform;
  appImage?: string;
  execPath: string;
  isPackaged: boolean;
  appPath: string;
  hidden?: boolean;
}

/** Resolve the command line used by the OS login autostart entry. */
export function resolveAutostartLaunch(input: AutostartLaunchInput): AutostartLaunch {
  const hiddenArgs = input.hidden === false ? [] : ['--hidden'];
  if (input.appImage) {
    return {
      command: input.appImage,
      args: ['--appimage-extract-and-run', ...hiddenArgs],
    };
  }
  if (input.platform === 'win32' || input.platform === 'darwin') {
    return {
      command: input.execPath,
      args: input.isPackaged ? hiddenArgs : [input.appPath, ...hiddenArgs],
    };
  }
  if (input.isPackaged) {
    return { command: input.execPath, args: hiddenArgs };
  }
  return { command: input.execPath, args: [input.appPath, ...hiddenArgs] };
}

/** Quote one Exec argument according to the XDG Desktop Entry specification. */
export function quoteDesktopExecArg(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/`/g, '\\`')
    .replace(/\$/g, '\\$')
    .replace(/%/g, '%%');
  return `"${escaped}"`;
}

export function buildLinuxAutostartEntry(launch: AutostartLaunch): string {
  const exec = [launch.command, ...launch.args].map(quoteDesktopExecArg).join(' ');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Kick75 Control',
    'Comment=Kick75 Control Agent status light',
    `Exec=${exec}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

export function linuxAutostartFilePath(configDir: string): string {
  return join(configDir, 'autostart', 'kick75-control.desktop');
}

export async function isLinuxAutostartEnabled(configDir: string): Promise<boolean> {
  try {
    await access(linuxAutostartFilePath(configDir));
    return true;
  } catch {
    return false;
  }
}

export async function setLinuxAutostartEnabled(
  configDir: string,
  enabled: boolean,
  launch: AutostartLaunch,
): Promise<boolean> {
  const filePath = linuxAutostartFilePath(configDir);
  if (!enabled) {
    await rm(filePath, { force: true });
    return false;
  }
  await mkdir(dirname(filePath), { recursive: true, mode: 0o755 });
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, buildLinuxAutostartEntry(launch), { encoding: 'utf8', mode: 0o644 });
    try {
      await chmod(tempPath, 0o644);
    } catch {
      // chmod is not meaningful on every platform.
    }
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
  return true;
}
