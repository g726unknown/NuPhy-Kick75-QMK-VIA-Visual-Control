import { KEY_POSITIONS, LAYOUT_HEIGHT, LAYOUT_WIDTH } from '../../shared/layout';
import { keycodeLabel } from '../../shared/keycodes';
import type { KeyPosition } from '../../shared/types';

interface Props {
  keymap: number[][] | null;
  selectedId?: string;
  onSelect: (key: KeyPosition) => void;
  pressedKeys?: Set<string>;
  protocolVersion?: number;
}

const UNIT = 60;
const GAP = 5;

export default function KeyboardView({ keymap, selectedId, onSelect, pressedKeys, protocolVersion = 12 }: Props) {
  return (
    <div className="keyboard-scroll">
      <div className="keyboard-view" style={{ width: LAYOUT_WIDTH * UNIT, height: LAYOUT_HEIGHT * UNIT }} aria-label="Kick75 键盘布局">
        {KEY_POSITIONS.map((key) => {
          const code = keymap?.[key.row]?.[key.col];
          const selected = selectedId === key.id;
          const pressed = pressedKeys?.has(`${key.row},${key.col}`);
          return (
            <button
              type="button"
              key={key.id}
              className={`physical-key${selected ? ' selected' : ''}${pressed ? ' pressed' : ''}${key.encoderId !== undefined ? ' encoder-key' : ''}`}
              style={{
                left: key.x * UNIT + GAP / 2,
                top: key.y * UNIT + GAP / 2,
                width: key.width * UNIT - GAP,
                height: key.height * UNIT - GAP,
              }}
              onClick={() => onSelect(key)}
              title={`矩阵 ${key.row},${key.col}${key.encoderId !== undefined ? ' · 旋钮' : ''}`}
            >
              {key.encoderId !== undefined && <span className="encoder-badge">旋钮</span>}
              <span className={code === 0x0001 ? 'key-label transparent' : 'key-label'}>
                {code === undefined ? '…' : keycodeLabel(code, protocolVersion)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
