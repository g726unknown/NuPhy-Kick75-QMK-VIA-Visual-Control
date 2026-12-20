import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildLinuxAutostartEntry,
  isLinuxAutostartEnabled,
  linuxAutostartFilePath,
  quoteDesktopExecArg,
  resolveAutostartLaunch,
  setLinuxAutostartEnabled,
} from '../src/main/autostart';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe('autostart launch resolution', () => {
  it('uses the AppImage path with extract-and-run and hidden startup args', () => {
    expect(resolveAutostartLaunch({
      platform: 'linux',
      appImage: '/home/user/Apps/Kick75 Control-0.6.10.AppImage',
      execPath: '/tmp/appimage_extracted_abc/kick75-control',
      isPackaged: true,
      appPath: '/tmp/appimage_extracted_abc/resources/app.asar',
    })).toEqual({
      command: '/home/user/Apps/Kick75 Control-0.6.10.AppImage',
      args: ['--appimage-extract-and-run', '--hidden'],
    });
  });

  it('handles packaged, development and Windows commands', () => {
    expect(resolveAutostartLaunch({
      platform: 'linux',
      execPath: '/opt/kick75-control/kick75-control',
      isPackaged: true,
      appPath: '/opt/kick75-control/resources/app.asar',
    })).toEqual({
      command: '/opt/kick75-control/kick75-control',
      args: ['--hidden'],
    });

    expect(resolveAutostartLaunch({
      platform: 'linux',
      execPath: '/usr/bin/electron',
      isPackaged: false,
      appPath: '/home/user/kick75-control',
    })).toEqual({
      command: '/usr/bin/electron',
      args: ['/home/user/kick75-control', '--hidden'],
    });

    expect(resolveAutostartLaunch({
      platform: 'win32',
      execPath: 'C:\\Apps\\Kick75 Control\\Kick75 Control.exe',
      isPackaged: true,
      appPath: 'C:\\Apps\\Kick75 Control\\resources\\app.asar',
    })).toEqual({
      command: 'C:\\Apps\\Kick75 Control\\Kick75 Control.exe',
      args: ['--hidden'],
    });
  });
});

describe('Linux XDG autostart entry', () => {
  it('quotes Exec arguments safely and writes a valid desktop entry', () => {
    expect(quoteDesktopExecArg('/home/user/My Apps/100% "Kick" `x` $HOME\\a.AppImage')).toBe(
      '"/home/user/My Apps/100%% \\"Kick\\" \\`x\\` \\$HOME\\\\a.AppImage"',
    );
    const entry = buildLinuxAutostartEntry({
      command: '/home/user/Apps/Kick75 Control-0.6.10.AppImage',
      args: ['--appimage-extract-and-run', '--hidden'],
    });
    expect(entry).toContain('[Desktop Entry]');
    expect(entry).toContain('Type=Application');
    expect(entry).toContain('Name=Kick75 Control');
    expect(entry).toContain('Exec="/home/user/Apps/Kick75 Control-0.6.10.AppImage" "--appimage-extract-and-run" "--hidden"');
    expect(entry).toContain('Terminal=false');
    expect(entry).toContain('X-GNOME-Autostart-enabled=true');
  });

  it('enables, refreshes and disables the autostart file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kick75-autostart-test-'));
    tempDirs.push(root);
    const configDir = join(root, 'config');
    const filePath = linuxAutostartFilePath(configDir);
    expect(filePath).toBe(join(configDir, 'autostart', 'kick75-control.desktop'));
    expect(await isLinuxAutostartEnabled(configDir)).toBe(false);

    const launch = {
      command: '/home/user/Apps/Kick75 Control-0.6.10.AppImage',
      args: ['--appimage-extract-and-run', '--hidden'],
    };
    expect(await setLinuxAutostartEnabled(configDir, true, launch)).toBe(true);
    expect(await isLinuxAutostartEnabled(configDir)).toBe(true);
    expect(await readFile(filePath, 'utf8')).toContain('Exec="/home/user/Apps/Kick75 Control-0.6.10.AppImage"');

    const updated = {
      command: '/home/user/Apps/Kick75 Control-0.6.11.AppImage',
      args: ['--appimage-extract-and-run', '--hidden'],
    };
    await setLinuxAutostartEnabled(configDir, true, updated);
    const content = await readFile(filePath, 'utf8');
    expect(content).toContain('0.6.11.AppImage');
    expect(content).not.toContain('0.6.10.AppImage');

    expect(await setLinuxAutostartEnabled(configDir, false, updated)).toBe(false);
    expect(await isLinuxAutostartEnabled(configDir)).toBe(false);
  });
});
