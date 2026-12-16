export type KeycodeCategory = '基本' | '控制' | '修饰键' | '层' | '媒体' | '鼠标' | '灯光' | '宏' | 'NuPhy';

export interface KeycodeInfo {
  code: number;
  name: string;
  label: string;
  category: KeycodeCategory;
  description?: string;
}

export interface KeycodeScheme {
  protocol: number;
  to: number;
  momentary: number;
  defaultLayer: number;
  toggleLayer: number;
  oneShotLayer: number;
  oneShotMod: number;
  tapToggle: number;
  layerMod: number;
  layerModMask: number;
  modTap: number;
  macro: number;
  custom: number;
}

export function getKeycodeScheme(protocol = 12): KeycodeScheme {
  if (protocol <= 10) return {
    protocol, to: 0x5000, momentary: 0x5100, defaultLayer: 0x5200, toggleLayer: 0x5300,
    oneShotLayer: 0x5400, oneShotMod: 0x5500, tapToggle: 0x5800, layerMod: 0x5900,
    layerModMask: 0x0f, modTap: 0x6000, macro: 0x5f12, custom: 0x5f80,
  };
  return {
    protocol, to: 0x5200, momentary: 0x5220, defaultLayer: 0x5240, toggleLayer: 0x5260,
    oneShotLayer: 0x5280, oneShotMod: 0x52a0, tapToggle: 0x52c0, layerMod: 0x5000,
    layerModMask: 0x1f, modTap: 0x2000, macro: protocol === 11 ? 0x7702 : 0x7700,
    custom: protocol === 11 ? 0x7f00 : 0x7e00,
  };
}

const basic: Array<[string, string, number, KeycodeCategory?, string?]> = [
  ['KC_NO', '无', 0x0000], ['KC_TRANSPARENT', '▽', 0x0001], ['KC_ENTER', 'Enter', 0x0028],
  ['KC_ESCAPE', 'Esc', 0x0029], ['KC_BSPACE', 'Backspace', 0x002a], ['KC_TAB', 'Tab', 0x002b],
  ['KC_SPACE', 'Space', 0x002c], ['KC_MINUS', '-_', 0x002d], ['KC_EQUAL', '=+', 0x002e],
  ['KC_LBRACKET', '[{', 0x002f], ['KC_RBRACKET', ']}', 0x0030], ['KC_BSLASH', '\\|', 0x0031],
  ['KC_NONUS_HASH', '#~', 0x0032], ['KC_SCOLON', ';:', 0x0033], ['KC_QUOTE', '\'"', 0x0034],
  ['KC_GRAVE', '`~', 0x0035], ['KC_COMMA', ',<', 0x0036], ['KC_DOT', '.>', 0x0037],
  ['KC_SLASH', '/?', 0x0038], ['KC_CAPSLOCK', 'Caps Lock', 0x0039],
  ['KC_PSCREEN', 'Print Screen', 0x0046, '控制'], ['KC_SCROLLLOCK', 'Scroll Lock', 0x0047, '控制'],
  ['KC_PAUSE', 'Pause', 0x0048, '控制'], ['KC_INSERT', 'Insert', 0x0049, '控制'],
  ['KC_HOME', 'Home', 0x004a, '控制'], ['KC_PGUP', 'Page Up', 0x004b, '控制'],
  ['KC_DELETE', 'Delete', 0x004c, '控制'], ['KC_END', 'End', 0x004d, '控制'],
  ['KC_PGDOWN', 'Page Down', 0x004e, '控制'], ['KC_RIGHT', '→', 0x004f, '控制'],
  ['KC_LEFT', '←', 0x0050, '控制'], ['KC_DOWN', '↓', 0x0051, '控制'], ['KC_UP', '↑', 0x0052, '控制'],
  ['KC_NUMLOCK', 'Num Lock', 0x0053, '控制'], ['KC_NONUS_BSLASH', 'Non-US \\', 0x0064, '控制'],
  ['KC_APPLICATION', 'Menu', 0x0065, '控制'], ['KC_POWER', 'Power', 0x0066, '控制'],
  ['KC_EXECUTE', 'Execute', 0x0074, '控制'], ['KC_HELP', 'Help', 0x0075, '控制'],
  ['KC_SELECT', 'Select', 0x0077, '控制'], ['KC_AGAIN', 'Again', 0x0079, '控制'],
  ['KC_UNDO', 'Undo', 0x007a, '控制'], ['KC_CUT', 'Cut', 0x007b, '控制'],
  ['KC_COPY', 'Copy', 0x007c, '控制'], ['KC_PASTE', 'Paste', 0x007d, '控制'],
  ['KC_FIND', 'Find', 0x007e, '控制'], ['KC_SYSTEM_POWER', '系统电源', 0x00a5, '控制'],
  ['KC_SYSTEM_SLEEP', '系统睡眠', 0x00a6, '控制'], ['KC_SYSTEM_WAKE', '系统唤醒', 0x00a7, '控制'],
  ['KC_LCTRL', 'LCtrl', 0x00e0, '修饰键'], ['KC_LSHIFT', 'LShift', 0x00e1, '修饰键'],
  ['KC_LALT', 'LAlt', 0x00e2, '修饰键'], ['KC_LGUI', 'LWin / Cmd', 0x00e3, '修饰键'],
  ['KC_RCTRL', 'RCtrl', 0x00e4, '修饰键'], ['KC_RSHIFT', 'RShift', 0x00e5, '修饰键'],
  ['KC_RALT', 'RAlt', 0x00e6, '修饰键'], ['KC_RGUI', 'RWin / Cmd', 0x00e7, '修饰键'],
  ['RESET', 'Bootloader', 0x7c00, '控制', '进入 Bootloader，按键前请保存其他工作'],
  ['QK_CLEAR_EEPROM', '清除 EEPROM', 0x7c03, '控制', '危险：清除键位和设置'],
  ['MAGIC_TOGGLE_NKRO', 'NKRO 开关', 0x7013, '控制'], ['KC_GESC', 'Esc / ~', 0x7c16, '控制'],
];

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((label, index) => ({
  code: 0x0004 + index, name: `KC_${label}`, label, category: '基本' as const,
}));
const digits = '1234567890'.split('').map((label, index) => ({
  code: 0x001e + index, name: `KC_${label}`, label, category: '基本' as const,
}));
const functions = Array.from({ length: 24 }, (_, index) => ({
  code: index < 12 ? 0x003a + index : 0x0068 + index - 12,
  name: `KC_F${index + 1}`, label: `F${index + 1}`, category: '控制' as const,
}));
const numpadNames = ['KP_SLASH', 'KP_ASTERISK', 'KP_MINUS', 'KP_PLUS', 'KP_ENTER', 'KP_1', 'KP_2', 'KP_3', 'KP_4', 'KP_5', 'KP_6', 'KP_7', 'KP_8', 'KP_9', 'KP_0', 'KP_DOT', 'KP_EQUAL', 'KP_COMMA'];
const numpadLabels = ['Num /', 'Num *', 'Num -', 'Num +', 'Num Enter', 'Num 1', 'Num 2', 'Num 3', 'Num 4', 'Num 5', 'Num 6', 'Num 7', 'Num 8', 'Num 9', 'Num 0', 'Num .', 'Num =', 'Num ,'];
const numpadCodes = [0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x61, 0x62, 0x63, 0x67, 0x85];
const numpad = numpadNames.map((name, index) => ({ code: numpadCodes[index], name: `KC_${name}`, label: numpadLabels[index], category: '控制' as const }));
const mediaData: Array<[string, string, number]> = [
  ['KC_AUDIO_MUTE', '静音', 0x00a8], ['KC_AUDIO_VOL_UP', '音量 +', 0x00a9],
  ['KC_AUDIO_VOL_DOWN', '音量 −', 0x00aa], ['KC_MEDIA_NEXT_TRACK', '下一曲', 0x00ab],
  ['KC_MEDIA_PREV_TRACK', '上一曲', 0x00ac], ['KC_MEDIA_STOP', '停止', 0x00ad],
  ['KC_MEDIA_PLAY_PAUSE', '播放 / 暂停', 0x00ae], ['KC_MEDIA_SELECT', '媒体选择', 0x00af],
  ['KC_MEDIA_EJECT', '弹出', 0x00b0], ['KC_MAIL', '邮件', 0x00b1], ['KC_CALCULATOR', '计算器', 0x00b2],
  ['KC_MY_COMPUTER', '此电脑', 0x00b3], ['KC_WWW_SEARCH', '搜索', 0x00b4],
  ['KC_WWW_HOME', '浏览器主页', 0x00b5], ['KC_WWW_BACK', '后退', 0x00b6],
  ['KC_WWW_FORWARD', '前进', 0x00b7], ['KC_WWW_REFRESH', '刷新', 0x00b9],
  ['KC_MEDIA_FAST_FORWARD', '快进', 0x00bb], ['KC_MEDIA_REWIND', '快退', 0x00bc],
  ['KC_BRIGHTNESS_UP', '屏幕亮度 +', 0x00bd], ['KC_BRIGHTNESS_DOWN', '屏幕亮度 −', 0x00be],
  ['KC_MISSION_CONTROL', 'Mission Control', 0x00c1], ['KC_LAUNCHPAD', 'Launchpad', 0x00c2],
];
const media = mediaData.map(([name, label, code]) => ({ name, label, code, category: '媒体' as const }));
const mouseNames = ['UP', 'DOWN', 'LEFT', 'RIGHT', 'BTN1', 'BTN2', 'BTN3', 'BTN4', 'BTN5', 'BTN6', 'BTN7', 'BTN8', 'WH_UP', 'WH_DOWN', 'WH_LEFT', 'WH_RIGHT', 'ACCEL0', 'ACCEL1', 'ACCEL2'];
const mouseLabels = ['鼠标 ↑', '鼠标 ↓', '鼠标 ←', '鼠标 →', '鼠标左键', '鼠标右键', '鼠标中键', '鼠标键 4', '鼠标键 5', '鼠标键 6', '鼠标键 7', '鼠标键 8', '滚轮 ↑', '滚轮 ↓', '滚轮 ←', '滚轮 →', '鼠标加速 0', '鼠标加速 1', '鼠标加速 2'];
const mouse = mouseNames.map((name, index) => ({ code: 0x00cd + index, name: `KC_MS_${name}`, label: mouseLabels[index], category: '鼠标' as const }));
const nuphyNames = ['RF_DFU', 'LNK_USB', 'LNK_RF', 'LNK_BLE1', 'LNK_BLE2', 'LNK_BLE3', 'MAC_TASK', 'MAC_SEARCH', 'MAC_VOICE', 'MAC_CONSOLE', 'MAC_DND', 'MAC_PRT', 'MAC_PRTA', 'WIN_LOCK', 'DEV_RESET', 'SLEEP_MODE', 'BAT_SHOW', 'RGB_TEST', 'SHIFT_GRV', 'SIDE_VAI', 'SIDE_VAD', 'SIDE_MOD', 'SIDE_HUI', 'SIDE_SPI', 'SIDE_SPD'];
const nuphyLabels = ['RF DFU', 'USB', '2.4G', '蓝牙 1', '蓝牙 2', '蓝牙 3', 'Mac 任务', 'Mac 搜索', 'Mac 语音', 'Mac 控制台', 'Mac 勿扰', '全屏截图', '区域截图', 'Win 锁', '设备复位', '自动睡眠', '显示电量', 'RGB 测试', '~', '侧灯亮度 +', '侧灯亮度 −', '侧灯模式', '侧灯颜色', '侧灯速度 +', '侧灯速度 −'];

const ALIASES: Record<string, string> = {
  KC_TRNS: 'KC_TRANSPARENT', KC_ENT: 'KC_ENTER', KC_ESC: 'KC_ESCAPE', KC_BSPC: 'KC_BSPACE', KC_SPC: 'KC_SPACE',
  KC_MINS: 'KC_MINUS', KC_EQL: 'KC_EQUAL', KC_LBRC: 'KC_LBRACKET', KC_RBRC: 'KC_RBRACKET', KC_BSLS: 'KC_BSLASH',
  KC_NUHS: 'KC_NONUS_HASH', KC_SCLN: 'KC_SCOLON', KC_QUOT: 'KC_QUOTE', KC_GRV: 'KC_GRAVE', KC_COMM: 'KC_COMMA',
  KC_SLSH: 'KC_SLASH', KC_CAPS: 'KC_CAPSLOCK', KC_PSCR: 'KC_PSCREEN', KC_SLCK: 'KC_SCROLLLOCK', KC_PAUS: 'KC_PAUSE',
  KC_INS: 'KC_INSERT', KC_DEL: 'KC_DELETE', KC_PGDN: 'KC_PGDOWN', KC_RGHT: 'KC_RIGHT', KC_NLCK: 'KC_NUMLOCK',
  KC_NUBS: 'KC_NONUS_BSLASH', KC_APP: 'KC_APPLICATION', KC_LCTL: 'KC_LCTRL', KC_LSFT: 'KC_LSHIFT',
  KC_LOPT: 'KC_LALT', KC_LWIN: 'KC_LGUI', KC_LCMD: 'KC_LGUI', KC_RCTL: 'KC_RCTRL', KC_RSFT: 'KC_RSHIFT',
  KC_ROPT: 'KC_RALT', KC_RWIN: 'KC_RGUI', KC_RCMD: 'KC_RGUI', KC_MUTE: 'KC_AUDIO_MUTE', KC_VOLU: 'KC_AUDIO_VOL_UP',
  KC_VOLD: 'KC_AUDIO_VOL_DOWN', KC_MNXT: 'KC_MEDIA_NEXT_TRACK', KC_MPRV: 'KC_MEDIA_PREV_TRACK', KC_MSTP: 'KC_MEDIA_STOP',
  KC_MPLY: 'KC_MEDIA_PLAY_PAUSE', KC_MSEL: 'KC_MEDIA_SELECT', KC_EJCT: 'KC_MEDIA_EJECT', KC_CALC: 'KC_CALCULATOR',
  KC_MYCM: 'KC_MY_COMPUTER', KC_BRIU: 'KC_BRIGHTNESS_UP', KC_BRID: 'KC_BRIGHTNESS_DOWN', KC_MCTL: 'KC_MISSION_CONTROL',
  KC_LPAD: 'KC_LAUNCHPAD', KC_PWR: 'KC_SYSTEM_POWER', KC_SLEP: 'KC_SYSTEM_SLEEP', KC_WAKE: 'KC_SYSTEM_WAKE',
  KC_PSLS: 'KC_KP_SLASH', KC_PAST: 'KC_KP_ASTERISK', KC_PMNS: 'KC_KP_MINUS', KC_PPLS: 'KC_KP_PLUS', KC_PENT: 'KC_KP_ENTER',
  KC_PDOT: 'KC_KP_DOT', KC_PEQL: 'KC_KP_EQUAL', KC_PCMM: 'KC_KP_COMMA', ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`KC_P${i}`, `KC_KP_${i}`])),
};

function resolveName(name: string): string {
  const normalized = name.toUpperCase();
  return ALIASES[normalized] ?? normalized;
}

function makeLighting(protocol: number): KeycodeInfo[] {
  const labels = ['RGB 开关', '灯效 +', '灯效 −', '色相 +', '色相 −', '饱和度 +', '饱和度 −', '亮度 +', '亮度 −', '速度 +', '速度 −'];
  const legacyNames = ['RGB_TOG', 'RGB_MOD', 'RGB_RMOD', 'RGB_HUI', 'RGB_HUD', 'RGB_SAI', 'RGB_SAD', 'RGB_VAI', 'RGB_VAD', 'RGB_SPI', 'RGB_SPD'];
  if (protocol <= 12) return legacyNames.map((name, index) => ({ code: 0x7820 + index, name, label: labels[index], category: '灯光' }));
  const modernNames = ['RM_TOGG', 'RM_NEXT', 'RM_PREV', 'RM_HUEU', 'RM_HUED', 'RM_SATU', 'RM_SATD', 'RM_VALU', 'RM_VALD', 'RM_SPDU', 'RM_SPDD'];
  const result = modernNames.map((name, index) => ({ code: 0x7842 + index, name, label: labels[index], category: '灯光' as const }));
  result.unshift({ code: 0x7840, name: 'RM_ON', label: 'RGB 开启', category: '灯光' }, { code: 0x7841, name: 'RM_OFF', label: 'RGB 关闭', category: '灯光' });
  return result;
}

export function getKeycodes(protocol = 12): KeycodeInfo[] {
  const scheme = getKeycodeScheme(protocol);
  const layers = Array.from({ length: 8 }, (_, layer) => ([
    { code: scheme.momentary | layer, name: `MO(${layer})`, label: `MO(${layer})`, category: '层' as const, description: `按住时切换到层 ${layer}` },
    { code: scheme.toggleLayer | layer, name: `TG(${layer})`, label: `TG(${layer})`, category: '层' as const, description: `切换层 ${layer} 的开关状态` },
    { code: scheme.to | layer, name: `TO(${layer})`, label: `TO(${layer})`, category: '层' as const, description: `直接转到层 ${layer}` },
    { code: scheme.defaultLayer | layer, name: `DF(${layer})`, label: `DF(${layer})`, category: '层' as const, description: `将层 ${layer} 设为默认层` },
    { code: scheme.oneShotLayer | layer, name: `OSL(${layer})`, label: `OSL(${layer})`, category: '层' as const, description: `单次切换到层 ${layer}` },
    { code: scheme.tapToggle | layer, name: `TT(${layer})`, label: `TT(${layer})`, category: '层' as const, description: `层 ${layer} 的按住/连击切换` },
  ])).flat();
  const macros = Array.from({ length: 16 }, (_, index) => ({ code: scheme.macro + index, name: `M${index}`, label: `M${index}`, category: '宏' as const, description: `运行宏 ${index}` }));
  const nuphy = nuphyNames.map((name, index) => ({ code: scheme.custom + index, name, label: nuphyLabels[index], category: 'NuPhy' as const }));
  const chords: KeycodeInfo[] = [
    { code: 0x0200 | 0x35, name: 'S(KC_GRV)', label: '~', category: '修饰键' },
    { code: 0x0100 | 0x06, name: 'C(KC_C)', label: 'Ctrl+C', category: '修饰键' },
    { code: 0x0100 | 0x19, name: 'C(KC_V)', label: 'Ctrl+V', category: '修饰键' },
    { code: 0x0100 | 0x1b, name: 'C(KC_X)', label: 'Ctrl+X', category: '修饰键' },
    { code: 0x0100 | 0x1d, name: 'C(KC_Z)', label: 'Ctrl+Z', category: '修饰键' },
    { code: 0x0100 | 0x1c, name: 'C(KC_Y)', label: 'Ctrl+Y', category: '修饰键' },
    { code: 0x0100 | 0x04, name: 'C(KC_A)', label: 'Ctrl+A', category: '修饰键' },
    { code: 0x0100 | 0x0400 | 0x4c, name: 'LCA(KC_DEL)', label: 'Ctrl+Alt+Del', category: '修饰键' },
  ];
  return [...basic.map(([name, label, code, category = '基本', description]) => ({ name, label, code, category, description })), ...letters, ...digits, ...functions, ...numpad, ...media, ...mouse, ...layers, ...macros, ...nuphy, ...makeLighting(protocol), ...chords];
}

export const KEYCODES = getKeycodes();
export const KEYCODE_BY_CODE = new Map(KEYCODES.map((keycode) => [keycode.code, keycode]));
export const KEYCODE_BY_NAME = new Map(KEYCODES.map((keycode) => [keycode.name, keycode]));
export const KEYCODE_CATEGORIES: KeycodeCategory[] = ['基本', '控制', '修饰键', '层', '媒体', '鼠标', '灯光', '宏', 'NuPhy'];

export function keycodeLabel(code: number, protocol = 12): string {
  const known = getKeycodes(protocol).find((keycode) => keycode.code === code);
  if (known) return known.label;
  return `0x${code.toString(16).toUpperCase().padStart(4, '0')}`;
}

function parseBasic(input: string): number | undefined {
  const normalized = resolveName(input);
  const code = KEYCODE_BY_NAME.get(normalized)?.code;
  return code !== undefined && code <= 0xff ? code : undefined;
}

const MOD_MASKS: Record<string, number> = {
  MOD_LCTL: 0x01, MOD_LSFT: 0x02, MOD_LALT: 0x04, MOD_LGUI: 0x08,
  MOD_RCTL: 0x11, MOD_RSFT: 0x12, MOD_RALT: 0x14, MOD_RGUI: 0x18,
  LCTL: 0x01, LSFT: 0x02, LALT: 0x04, LGUI: 0x08, RCTL: 0x11, RSFT: 0x12, RALT: 0x14, RGUI: 0x18,
};

export function parseAnyKeycode(input: string, protocol = 12): number {
  const value = input.trim().toUpperCase();
  const scheme = getKeycodeScheme(protocol);
  const known = getKeycodes(protocol).find((keycode) => keycode.name === value || keycode.name === resolveName(value));
  if (known) return known.code;
  const layerFunctions: Record<string, number> = { TO: scheme.to, MO: scheme.momentary, DF: scheme.defaultLayer, TG: scheme.toggleLayer, OSL: scheme.oneShotLayer, TT: scheme.tapToggle };
  const layerMatch = value.match(/^(TO|MO|DF|TG|OSL|TT)\((\d+)\)$/);
  if (layerMatch && Number(layerMatch[2]) < 32) return layerFunctions[layerMatch[1]] | Number(layerMatch[2]);
  const macro = value.match(/^(?:M|MACRO\()(\d+)\)?$/);
  if (macro && Number(macro[1]) < 16) return scheme.macro + Number(macro[1]);
  const custom = value.match(/^CUSTOM\((\d+)\)$/);
  if (custom && Number(custom[1]) < nuphyNames.length) return scheme.custom + Number(custom[1]);
  const modified = value.match(/^(S|C|A|G|LCA)\((KC_[A-Z0-9_]+)\)$/);
  if (modified) {
    const basicCode = parseBasic(modified[2]);
    if (basicCode !== undefined) {
      const masks: Record<string, number> = { S: 0x0200, C: 0x0100, A: 0x0400, G: 0x0800, LCA: 0x0500 };
      const mask = masks[modified[1]];
      if (mask !== undefined) return mask | basicCode;
    }
  }
  const lt = value.match(/^LT\((\d+),(KC_[A-Z0-9_]+)\)$/);
  if (lt && Number(lt[1]) < 16) {
    const basicCode = parseBasic(lt[2]);
    if (basicCode !== undefined) return 0x4000 | (Number(lt[1]) << 8) | basicCode;
  }
  const mt = value.match(/^MT\((MOD_[A-Z]+),(KC_[A-Z0-9_]+)\)$/);
  if (mt) {
    const basicCode = parseBasic(mt[2]);
    if (basicCode !== undefined && MOD_MASKS[mt[1]] !== undefined) return scheme.modTap | (MOD_MASKS[mt[1]] << 8) | basicCode;
  }
  const osm = value.match(/^OSM\((MOD_[A-Z]+)\)$/);
  if (osm && MOD_MASKS[osm[1]] !== undefined) return scheme.oneShotMod | MOD_MASKS[osm[1]];
  if (/^(?:0X[0-9A-F]{1,4}|\d{1,5})$/.test(value)) {
    const code = Number(value);
    if (code <= 0xffff) return code;
  }
  throw new Error('无法识别键码。可输入 KC_A、MO(1)、LT(1,KC_SPC)、M0 或 0x0004。');
}

export function basicKeycodeByte(name: string): number {
  const code = parseBasic(name);
  if (code === undefined) throw new Error(`宏不支持键码 ${name}，请使用基本 HID 键码`);
  return code;
}

export function basicKeycodeName(byte: number): string {
  const match = KEYCODES.find((keycode) => keycode.code === byte && keycode.name.startsWith('KC_'));
  if (!match) throw new Error(`宏中包含未知 HID 键码 0x${byte.toString(16)}`);
  return match.name;
}
