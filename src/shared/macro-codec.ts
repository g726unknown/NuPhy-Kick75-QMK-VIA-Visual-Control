import { basicKeycodeByte, basicKeycodeName } from './keycodes';

const PREFIX = 1;
const TAP = 1;
const DOWN = 2;
const UP = 3;
const DELAY = 4;
const DELAY_END = 124;
const TERMINATOR = 0;

function encodeAction(action: number, name: string): number[] {
  const code = basicKeycodeByte(name);
  if (!code) throw new Error('宏动作不能使用 KC_NO（零字节是宏结束符）');
  return [PREFIX, action, code];
}

export function encodeMacroExpression(expression: string): number[] {
  const bytes: number[] = [];
  let index = 0;
  while (index < expression.length) {
    const char = expression[index];
    if (char === '\\' && expression[index + 1] === '{') {
      bytes.push('{'.charCodeAt(0));
      index += 2;
      continue;
    }
    if (char !== '{') {
      const code = char.charCodeAt(0);
      if (code === 0 || code === 1 || code > 0x7f) throw new Error('宏文本只支持 ASCII 字符；特殊按键请使用 {KC_...}');
      bytes.push(code);
      index++;
      continue;
    }
    const end = expression.indexOf('}', index + 1);
    if (end < 0) throw new Error('宏中存在未闭合的 { 代码块');
    const content = expression.slice(index + 1, end).trim();
    if (!content) throw new Error('宏中不能有空的 {} 代码块');
    if (/^\d+$/.test(content)) {
      const delay = Number(content);
      if (delay > 9999) throw new Error('单段延迟不能超过 9999 ms');
      bytes.push(PREFIX, DELAY, ...String(delay).split('').map((digit) => digit.charCodeAt(0)), DELAY_END);
    } else {
      const direction = content[0] === '+' || content[0] === '-' ? content[0] : '';
      const names = content.slice(direction ? 1 : 0).split(',').map((name) => name.trim().toUpperCase()).filter(Boolean);
      if (!names.length || (direction && names.length !== 1)) throw new Error(`无效的宏动作：{${content}}`);
      if (direction) bytes.push(...encodeAction(direction === '+' ? DOWN : UP, names[0]));
      else if (names.length === 1) bytes.push(...encodeAction(TAP, names[0]));
      else {
        names.forEach((name) => bytes.push(...encodeAction(DOWN, name)));
        names.reverse().forEach((name) => bytes.push(...encodeAction(UP, name)));
      }
    }
    index = end + 1;
  }
  return bytes;
}

export function encodeMacros(macros: string[]): number[] {
  return macros.flatMap((macro, index) => {
    try { return [...encodeMacroExpression(macro), TERMINATOR]; }
    catch (error) { throw new Error(`宏 M${index}：${error instanceof Error ? error.message : String(error)}`); }
  });
}

function appendText(actions: string[], text: string) {
  const escaped = text.replace(/{/g, '\\{');
  if (escaped) actions.push(escaped);
}

export function decodeMacroBuffer(buffer: number[], count: number): string[] {
  const macros: string[] = [];
  let index = 0;
  for (let macro = 0; macro < count; macro++) {
    const actions: string[] = [];
    let text = '';
    let terminated = false;
    while (index < buffer.length) {
      const byte = buffer[index++];
      if (byte === TERMINATOR) {
        terminated = true;
        break;
      }
      if (byte !== PREFIX) {
        text += String.fromCharCode(byte);
        continue;
      }
      appendText(actions, text);
      text = '';
      const action = buffer[index++];
      if (action === DELAY) {
        let digits = '';
        while (index < buffer.length && buffer[index] !== DELAY_END) digits += String.fromCharCode(buffer[index++]);
        if (buffer[index] !== DELAY_END || !/^\d{1,4}$/.test(digits)) throw new Error(`宏 ${macro} 的延迟数据损坏`);
        index++;
        actions.push(`{${Number(digits)}}`);
        continue;
      }
      if (![TAP, DOWN, UP].includes(action)) throw new Error(`宏 ${macro} 中包含未知动作 ${action}`);
      const keycode = buffer[index++];
      if (!keycode) throw new Error(`宏 ${macro} 的动作数据不完整`);
      const prefix = action === DOWN ? '+' : action === UP ? '-' : '';
      actions.push(`{${prefix}${basicKeycodeName(keycode)}}`);
    }
    appendText(actions, text);
    macros.push(actions.join(''));
    if (!terminated) throw new Error(`宏 M${macro} 缺少结束符`);
  }
  return macros;
}

export function macroByteUsage(macros: string[]): number {
  return encodeMacros(macros).length;
}

export function macroActionSummary(expression: string): string[] {
  const bytes = encodeMacroExpression(expression);
  const decoded = decodeMacroBuffer([...bytes, 0], 1)[0];
  return decoded.match(/\\.|\{[^}]+\}|[^\\{]+/g) ?? [];
}
