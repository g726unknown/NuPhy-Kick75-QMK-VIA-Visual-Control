import { app, dialog, BrowserWindow } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ProfileFile } from '../shared/types';
import { validateProfile } from '../shared/profile';
import { fromViaSaveFile, isViaSaveFile, toViaSaveFile } from '../shared/via-save';

const filters = [{ name: '键盘配置 JSON', extensions: ['json'] }];

export async function saveProfile(window: BrowserWindow, profile: ProfileFile, format: 'kick75-control' | 'via' = 'kick75-control', protocol = 12): Promise<string | null> {
  const result = await dialog.showSaveDialog(window, {
    title: format === 'via' ? '导出 VIA 兼容配置' : '导出 Kick75 完整配置',
    defaultPath: format === 'via' ? 'nuphy_kick75.layout.json' : `kick75-${new Date().toISOString().slice(0, 10)}.json`,
    filters,
  });
  if (result.canceled || !result.filePath) return null;
  const data = format === 'via' ? toViaSaveFile(profile, protocol) : profile;
  await writeFile(result.filePath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  return result.filePath;
}

export async function loadProfile(window: BrowserWindow, protocol = 12): Promise<ProfileFile | null> {
  const result = await dialog.showOpenDialog(window, {
    title: '导入 Kick75 或 VIA 配置', filters, properties: ['openFile'],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const content = await readFile(result.filePaths[0], 'utf8');
  if (content.length > 1_000_000) throw new Error('配置文件过大');
  let data: unknown;
  try { data = JSON.parse(content); }
  catch { throw new Error('配置文件不是有效的 JSON'); }
  if (isViaSaveFile(data)) return fromViaSaveFile(data, protocol);
  return validateProfile(data);
}

export async function backupProfile(profile: ProfileFile): Promise<string> {
  const directory = join(app.getPath('userData'), 'backups');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, `kick75-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(path, `${JSON.stringify(profile, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  return path;
}
