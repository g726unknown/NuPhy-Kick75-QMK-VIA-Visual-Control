import definition from './kick75-via.json';
import type { KeyPosition } from './types';

type LayoutEntry = string | { x?: number; y?: number; w?: number; h?: number };

export function parseLayout(): KeyPosition[] {
  const keys: KeyPosition[] = [];
  let y = 0;

  for (const sourceRow of definition.layouts.keymap as LayoutEntry[][]) {
    let x = 0;
    let width = 1;
    let height = 1;

    for (const entry of sourceRow) {
      if (typeof entry !== 'string') {
        x += entry.x ?? 0;
        // KLE y offsets persist for following rows, not just the current row.
        y += entry.y ?? 0;
        width = entry.w ?? 1;
        height = entry.h ?? 1;
        continue;
      }

      const [matrixLabel, encoderLabel] = entry.split('\n\n\n\n\n\n\n\n\ne');
      const [row, col] = matrixLabel.split(',').map(Number);
      keys.push({
        id: encoderLabel !== undefined ? `encoder-${encoderLabel}` : `${row}-${col}`,
        row,
        col,
        encoderId: encoderLabel !== undefined ? Number(encoderLabel) : undefined,
        x,
        y,
        width,
        height,
      });
      x += width;
      width = 1;
      height = 1;
    }
    y += 1;
  }
  return keys;
}

export const KEY_POSITIONS = parseLayout();
export const LAYOUT_WIDTH = Math.max(...KEY_POSITIONS.map((key) => key.x + key.width));
export const LAYOUT_HEIGHT = Math.max(...KEY_POSITIONS.map((key) => key.y + key.height));
// The knob entry also has matrix position 0,16 for its push action.
export const MATRIX_KEYS = KEY_POSITIONS;
