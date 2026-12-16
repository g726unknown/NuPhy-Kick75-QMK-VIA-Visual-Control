import { KEY_POSITIONS } from './layout';
import { KEYCODE_BY_NAME } from './keycodes';

// Entries follow the visual order in the official VIA KLE definition, not matrix-row order.
const rows = [
  ['KC_ESCAPE', 'KC_BRIGHTNESS_DOWN', 'KC_BRIGHTNESS_UP', 'MAC_TASK', 'MAC_SEARCH', 'MAC_VOICE', 'MAC_DND', 'KC_MEDIA_PREV_TRACK', 'KC_MEDIA_PLAY_PAUSE', 'KC_MEDIA_NEXT_TRACK', 'KC_AUDIO_MUTE', 'KC_AUDIO_VOL_DOWN', 'KC_AUDIO_VOL_UP', 'KC_DELETE', 'KC_AUDIO_MUTE'],
  ['KC_GRAVE', 'KC_1', 'KC_2', 'KC_3', 'KC_4', 'KC_5', 'KC_6', 'KC_7', 'KC_8', 'KC_9', 'KC_0', 'KC_MINUS', 'KC_EQUAL', 'KC_BSPACE', 'KC_HOME'],
  ['KC_TAB', 'KC_Q', 'KC_W', 'KC_E', 'KC_R', 'KC_T', 'KC_Y', 'KC_U', 'KC_I', 'KC_O', 'KC_P', 'KC_LBRACKET', 'KC_RBRACKET', 'KC_BSLASH', 'KC_PGUP'],
  ['KC_CAPSLOCK', 'KC_A', 'KC_S', 'KC_D', 'KC_F', 'KC_G', 'KC_H', 'KC_J', 'KC_K', 'KC_L', 'KC_SCOLON', 'KC_QUOTE', 'KC_ENTER', 'KC_PGDOWN'],
  ['KC_LSHIFT', 'KC_Z', 'KC_X', 'KC_C', 'KC_V', 'KC_B', 'KC_N', 'KC_M', 'KC_COMMA', 'KC_DOT', 'KC_SLASH', 'KC_RSHIFT', 'KC_UP'],
  ['KC_LCTRL', 'KC_LALT', 'KC_LGUI', 'KC_SPACE', 'KC_RGUI', 'MO(1)', 'KC_LEFT', 'KC_DOWN', 'KC_RIGHT'],
];

function code(name: string): number {
  const keycode = KEYCODE_BY_NAME.get(name);
  if (!keycode) throw new Error(`默认键位中存在未知键码 ${name}`);
  return keycode.code;
}

export function createDefaultKeymaps(layerCount = 8): number[][][] {
  const layers = Array.from({ length: layerCount }, () =>
    Array.from({ length: 6 }, () => Array.from({ length: 17 }, () => 0x0001)),
  );
  const visualNames = rows.flat();
  KEY_POSITIONS.forEach((key, index) => {
    const name = visualNames[index];
    if (!name) return;
    layers[0][key.row][key.col] = code(name);
    layers[2][key.row][key.col] = layers[0][key.row][key.col];
    if (index > 0 && index <= 12) layers[2][key.row][key.col] = 0x0039 + index;
  });
  layers[1][4][10] = code('MO(4)');
  layers[3][4][10] = code('MO(4)');
  layers[4][5][11] = code('MO(4)');
  return layers;
}
