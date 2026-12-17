import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function readLinuxCapsLock(): Promise<boolean> {
  try {
    const entries = await readdir('/sys/class/leds');
    const candidates = entries.filter((name) => /capslock$/i.test(name)).sort();
    let readable = false;
    for (const name of candidates) {
      try {
        const value = (await readFile(`/sys/class/leds/${name}/brightness`, 'utf8')).trim();
        if (value === '0' || value === '1') {
          readable = true;
          if (value === '1') return true;
        }
      } catch {
        // Try the next caps lock LED.
      }
    }
    if (readable) return false;
  } catch {
    // Fall back to xset below.
  }
  try {
    const { stdout } = await execFileAsync('xset', ['q'], { timeout: 1200 });
    const match = /Caps Lock:\s*(on|off)/i.exec(stdout);
    if (match) return match[1].toLowerCase() === 'on';
  } catch {
    // Unavailable display or xset.
  }
  return false;
}

async function readWindowsCapsLock(): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', '[Console]::CapsLock'],
      { timeout: 1800, windowsHide: true },
    );
    return stdout.trim().toLowerCase() === 'true';
  } catch {
    return false;
  }
}

export async function readCapsLockState(): Promise<boolean> {
  if (process.platform === 'linux') return readLinuxCapsLock();
  if (process.platform === 'win32') return readWindowsCapsLock();
  return false;
}
