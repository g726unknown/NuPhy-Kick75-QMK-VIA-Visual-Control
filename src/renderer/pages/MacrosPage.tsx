import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eraser,
  Info,
  Keyboard,
  Pencil,
  Radio,
  RefreshCw,
  Save,
  Square,
  Timer,
  WifiOff,
} from 'lucide-react';
import type { MacroState } from '../../shared/types';
import {
  encodeMacroExpression,
  macroByteUsage,
} from '../../shared/macro-codec';
import './macros.css';

interface MacrosPageProps {
  connected: boolean;
  value: MacroState | null;
  busy: boolean;
  dirtyRef: { current: boolean };
  onSave: (macros: string[]) => Promise<void>;
  onReload: () => Promise<void>;
}

interface Notice {
  kind: 'success' | 'error';
  text: string;
}

interface SlotCheck {
  bytes: number | null;
  error: string | null;
}

type PendingAction = 'save' | 'reload' | null;

// KeyboardEvent.code -> 宏编解码器支持的基本 HID 键码名。
const KEYCODE_BY_EVENT_CODE: Record<string, string> = {
  Enter: 'KC_ENTER',
  Escape: 'KC_ESCAPE',
  Backspace: 'KC_BSPACE',
  Tab: 'KC_TAB',
  Space: 'KC_SPACE',
  Minus: 'KC_MINUS',
  Equal: 'KC_EQUAL',
  BracketLeft: 'KC_LBRACKET',
  BracketRight: 'KC_RBRACKET',
  Backslash: 'KC_BSLASH',
  Semicolon: 'KC_SCOLON',
  Quote: 'KC_QUOTE',
  Backquote: 'KC_GRAVE',
  Comma: 'KC_COMMA',
  Period: 'KC_DOT',
  Slash: 'KC_SLASH',
  CapsLock: 'KC_CAPSLOCK',
  PrintScreen: 'KC_PSCREEN',
  ScrollLock: 'KC_SCROLLLOCK',
  Pause: 'KC_PAUSE',
  Insert: 'KC_INSERT',
  Home: 'KC_HOME',
  PageUp: 'KC_PGUP',
  Delete: 'KC_DELETE',
  End: 'KC_END',
  PageDown: 'KC_PGDOWN',
  ArrowRight: 'KC_RIGHT',
  ArrowLeft: 'KC_LEFT',
  ArrowDown: 'KC_DOWN',
  ArrowUp: 'KC_UP',
  NumLock: 'KC_NUMLOCK',
  ContextMenu: 'KC_APPLICATION',
  Power: 'KC_POWER',
  ControlLeft: 'KC_LCTRL',
  ShiftLeft: 'KC_LSHIFT',
  AltLeft: 'KC_LALT',
  MetaLeft: 'KC_LGUI',
  ControlRight: 'KC_RCTRL',
  ShiftRight: 'KC_RSHIFT',
  AltRight: 'KC_RALT',
  AltGraph: 'KC_RALT',
  MetaRight: 'KC_RGUI',
  NumpadDivide: 'KC_KP_SLASH',
  NumpadMultiply: 'KC_KP_ASTERISK',
  NumpadSubtract: 'KC_KP_MINUS',
  NumpadAdd: 'KC_KP_PLUS',
  NumpadEnter: 'KC_KP_ENTER',
  NumpadDecimal: 'KC_KP_DOT',
  NumpadEqual: 'KC_KP_EQUAL',
  NumpadComma: 'KC_KP_COMMA',
  AudioVolumeMute: 'KC_AUDIO_MUTE',
  AudioVolumeUp: 'KC_AUDIO_VOL_UP',
  AudioVolumeDown: 'KC_AUDIO_VOL_DOWN',
  MediaTrackNext: 'KC_MEDIA_NEXT_TRACK',
  MediaTrackPrevious: 'KC_MEDIA_PREV_TRACK',
  MediaStop: 'KC_MEDIA_STOP',
  MediaPlayPause: 'KC_MEDIA_PLAY_PAUSE',
  BrowserHome: 'KC_WWW_HOME',
  BrowserSearch: 'KC_WWW_SEARCH',
  BrowserBack: 'KC_WWW_BACK',
  BrowserForward: 'KC_WWW_FORWARD',
  BrowserRefresh: 'KC_WWW_REFRESH',
  LaunchMail: 'KC_MAIL',
  LaunchApp2: 'KC_CALCULATOR',
};

for (let index = 0; index < 26; index += 1) {
  const letter = String.fromCharCode(65 + index);
  KEYCODE_BY_EVENT_CODE[`Key${letter}`] = `KC_${letter}`;
}
for (let index = 1; index <= 9; index += 1) {
  KEYCODE_BY_EVENT_CODE[`Digit${index}`] = `KC_${index}`;
  KEYCODE_BY_EVENT_CODE[`Numpad${index}`] = `KC_KP_${index}`;
}
KEYCODE_BY_EVENT_CODE.Digit0 = 'KC_0';
KEYCODE_BY_EVENT_CODE.Numpad0 = 'KC_KP_0';
for (let index = 1; index <= 24; index += 1) {
  KEYCODE_BY_EVENT_CODE[`F${index}`] = `KC_F${index}`;
}

const MODIFIER_EVENT_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'AltGraph',
  'MetaLeft',
  'MetaRight',
]);

// 录制启停快捷键：不在录制结果中出现。
const RECORD_STOP_CODE = 'F9';
// 短按视为 {KC_X}，按住超过该阈值视为按下 {+KC_X} / 松开 {-KC_X}。
const HOLD_THRESHOLD_MS = 400;

function normalizeMacros(state: MacroState | null): string[] {
  if (!state) return [];
  const count = Math.max(0, state.count);
  return Array.from({ length: count }, (_, index) => state.macros[index] ?? '');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

export default function MacrosPage({ connected, value, busy, onSave, onReload, dirtyRef }: MacrosPageProps) {
  const [drafts, setDrafts] = useState<string[]>(() => normalizeMacros(value));
  const [activeSlot, setActiveSlot] = useState(0);
  const [mode, setMode] = useState<'edit' | 'record'>('edit');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [delayInput, setDelayInput] = useState('50');
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const valueRef = useRef<MacroState | null>(value);
  valueRef.current = value;

  const signature = value
    ? `${value.count}\u0001${value.bufferSize}\u0001${JSON.stringify(value.macros)}`
    : 'null';

  // 设备数据（首次读取、保存回写、重新读取）变化时同步草稿；仅切换槽位或编辑不会触发。
  useEffect(() => {
    setDrafts(normalizeMacros(value));
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps

  const baseline = useMemo(() => normalizeMacros(value), [signature]); // eslint-disable-line react-hooks/exhaustive-deps

  const slotCount = drafts.length;
  const slotIndex = slotCount === 0 ? 0 : Math.min(activeSlot, slotCount - 1);

  useEffect(() => {
    if (activeSlot !== slotIndex) setActiveSlot(slotIndex);
  }, [activeSlot, slotIndex]);

  const activeSlotRef = useRef(slotIndex);
  activeSlotRef.current = slotIndex;

  const recordingRef = useRef(false);
  const pendingKeysRef = useRef<Map<string, number>>(new Map());
  const heldKeysRef = useRef<Set<string>>(new Set());

  const working = busy || pendingAction !== null;
  const canEdit = connected && !working && !!value && slotCount > 0;
  const recording = mode === 'record' && canEdit;

  const appendToActive = useCallback((token: string) => {
    if (!token) return;
    const slot = activeSlotRef.current;
    setDrafts((previous) => {
      if (slot < 0 || slot >= previous.length) return previous;
      const next = [...previous];
      next[slot] = `${next[slot] ?? ''}${token}`;
      return next;
    });
  }, []);

  const cancelPending = useCallback(() => {
    pendingKeysRef.current.forEach((timer) => window.clearTimeout(timer));
    pendingKeysRef.current.clear();
    heldKeysRef.current.clear();
  }, []);

  const stopRecording = useCallback((flush = true) => {
    recordingRef.current = false;
    const tokens: string[] = [];
    pendingKeysRef.current.forEach((timer, code) => {
      window.clearTimeout(timer);
      if (flush) {
        const keycode = KEYCODE_BY_EVENT_CODE[code];
        if (keycode) tokens.push(`{${keycode}}`);
      }
    });
    pendingKeysRef.current.clear();
    if (flush) {
      heldKeysRef.current.forEach((code) => {
        const keycode = KEYCODE_BY_EVENT_CODE[code];
        if (keycode) tokens.push(`{-${keycode}}`);
      });
    }
    heldKeysRef.current.clear();
    if (tokens.length > 0) appendToActive(tokens.join(''));
    setMode('edit');
  }, [appendToActive]);

  // 断开连接、忙碌或无数据时强制退出录制。
  useEffect(() => {
    if (mode === 'record' && !canEdit) stopRecording(false);
  }, [mode, canEdit, stopRecording]);

  useEffect(() => {
    if (!recording) return undefined;
    recordingRef.current = true;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!recordingRef.current) return;
      if (event.code === RECORD_STOP_CODE) {
        event.preventDefault();
        event.stopPropagation();
        stopRecording(true);
        return;
      }
      const keycode = KEYCODE_BY_EVENT_CODE[event.code];
      if (!keycode) return;
      // 阻止页面滚动、焦点移动、按钮被空格/回车触发以及浏览器/应用快捷键。
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;

      if (MODIFIER_EVENT_CODES.has(event.code)) {
        if (heldKeysRef.current.has(event.code)) return;
        heldKeysRef.current.add(event.code);
        appendToActive(`{+${keycode}}`);
        return;
      }

      if (pendingKeysRef.current.has(event.code) || heldKeysRef.current.has(event.code)) return;
      const timer = window.setTimeout(() => {
        pendingKeysRef.current.delete(event.code);
        if (!recordingRef.current) return;
        heldKeysRef.current.add(event.code);
        appendToActive(`{+${keycode}}`);
      }, HOLD_THRESHOLD_MS);
      pendingKeysRef.current.set(event.code, timer);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (!recordingRef.current) return;
      const keycode = KEYCODE_BY_EVENT_CODE[event.code];
      if (!keycode) return;
      event.preventDefault();
      event.stopPropagation();

      const pending = pendingKeysRef.current.get(event.code);
      if (pending !== undefined) {
        window.clearTimeout(pending);
        pendingKeysRef.current.delete(event.code);
        appendToActive(`{${keycode}}`);
        return;
      }
      if (heldKeysRef.current.has(event.code)) {
        heldKeysRef.current.delete(event.code);
        appendToActive(`{-${keycode}}`);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      recordingRef.current = false;
      cancelPending();
    };
  }, [recording, appendToActive, cancelPending, stopRecording]);

  const validation = useMemo(() => {
    const checks: SlotCheck[] = drafts.map((expression) => {
      try {
        return { bytes: macroByteUsage([expression]), error: null };
      } catch (error) {
        return { bytes: null, error: errorMessage(error) };
      }
    });
    const invalidSlots: number[] = [];
    checks.forEach((check, index) => {
      if (check.error) invalidSlots.push(index);
    });
    let totalBytes: number | null = null;
    let totalError: string | null = null;
    if (invalidSlots.length === 0) {
      try {
        totalBytes = macroByteUsage(drafts);
      } catch (error) {
        totalError = errorMessage(error);
      }
    }
    return { checks, invalidSlots, totalBytes, totalError };
  }, [drafts]);

  const dirtySlots = useMemo(
    () => drafts.map((draft, index) => draft !== (baseline[index] ?? '')),
    [drafts, baseline],
  );
  const hasDirty = dirtySlots.some(Boolean);
  useEffect(() => {
    dirtyRef.current = hasDirty;
    return () => { dirtyRef.current = false; };
  }, [dirtyRef, hasDirty]);
  const hasInvalid = validation.invalidSlots.length > 0;

  const bufferSize = value?.bufferSize ?? 0;
  const totalBytes = validation.totalBytes;
  const overCapacity = totalBytes !== null && totalBytes > bufferSize;
  const partialBytes = validation.checks.reduce((sum, check) => sum + (check.bytes ?? 0), 0);
  const meterBytes = totalBytes ?? partialBytes;
  const meterPercent = bufferSize > 0 ? Math.min(100, Math.round((meterBytes / bufferSize) * 100)) : 0;

  const activeText = drafts[slotIndex] ?? '';
  const activeCheck: SlotCheck = validation.checks[slotIndex] ?? { bytes: null, error: null };

  const handleReload = async () => {
    if (!connected || busy || pendingAction !== null) return;
    if (hasDirty && !window.confirm('重新读取会丢弃未保存的宏，确定继续吗？')) return;
    if (recordingRef.current) stopRecording(false);
    setNotice(null);
    setPendingAction('reload');
    const beforeRef = valueRef.current;
    try {
      await onReload();
      await nextTask();
      // 重新读取成功后丢弃未保存草稿。父组件可能吞掉错误并 resolve，
      // 因此等一个任务后确认 value 确实被替换，避免读取失败时误删草稿。
      if (valueRef.current !== beforeRef) {
        setDrafts(normalizeMacros(valueRef.current));
      }
    } catch (error) {
      setNotice({ kind: 'error', text: `读取失败：${errorMessage(error)}` });
    } finally {
      setPendingAction(null);
    }
  };

  const handleSave = async () => {
    if (!connected || busy || pendingAction !== null || !value || drafts.length === 0) return;
    if (recordingRef.current) return;
    const list = [...drafts];

    // 保存前逐槽位编码校验，再把第一个出错槽位切出来展示。
    for (let index = 0; index < list.length; index += 1) {
      try {
        encodeMacroExpression(list[index]);
      } catch (error) {
        setActiveSlot(index);
        setNotice({ kind: 'error', text: `M${index} 表达式有误：${errorMessage(error)}` });
        return;
      }
    }

    try {
      const bytes = macroByteUsage(list);
      if (bytes > value.bufferSize) {
        setNotice({
          kind: 'error',
          text: `宏内容共 ${bytes} 字节，超出缓冲区 ${value.bufferSize} 字节，请精简 ${bytes - value.bufferSize} 字节后再保存。`,
        });
        return;
      }
    } catch (error) {
      setNotice({ kind: 'error', text: `宏编码失败：${errorMessage(error)}` });
      return;
    }

    setNotice(null);
    setPendingAction('save');
    const beforeRef = valueRef.current;
    try {
      await onSave(list);
      await nextTask();
      // 仅在父组件回写了新的 value 时确认保存成功；父组件吞错时不会误报成功。
      if (valueRef.current !== beforeRef) {
        setNotice({ kind: 'success', text: '宏已保存到键盘。' });
      }
    } catch (error) {
      setNotice({ kind: 'error', text: `保存失败：${errorMessage(error)}` });
    } finally {
      setPendingAction(null);
    }
  };

  const handleClear = () => {
    if (!connected || working || !value) return;
    if (recordingRef.current) stopRecording(false);
    const slot = activeSlotRef.current;
    setDrafts((previous) => {
      if (slot < 0 || slot >= previous.length) return previous;
      const next = [...previous];
      next[slot] = '';
      return next;
    });
    setNotice(null);
  };

  const handleSelectSlot = (index: number) => {
    if (!canEdit || index === slotIndex) return;
    if (recordingRef.current) stopRecording(true);
    setActiveSlot(index);
    setNotice(null);
  };

  const handleTextChange = (nextText: string) => {
    if (recording || !canEdit) return;
    const slot = activeSlotRef.current;
    setDrafts((previous) => {
      if (slot < 0 || slot >= previous.length) return previous;
      const next = [...previous];
      next[slot] = nextText;
      return next;
    });
    if (notice) setNotice(null);
  };

  const handleEditMode = () => {
    if (!canEdit) return;
    if (mode === 'record' || recordingRef.current) {
      stopRecording(true);
    } else {
      setMode('edit');
    }
  };

  const handleRecordToggle = () => {
    if (!canEdit) return;
    if (mode === 'record' || recordingRef.current) {
      stopRecording(true);
      return;
    }
    setNotice(null);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    setMode('record');
  };

  const insertDelay = () => {
    if (!canEdit) return;
    const raw = delayInput.trim();
    if (!/^\d+$/.test(raw)) {
      setNotice({ kind: 'error', text: '延时需为 0–9999 之间的整数毫秒数。' });
      return;
    }
    const delay = Number(raw);
    if (!Number.isFinite(delay) || delay < 0 || delay > 9999) {
      setNotice({ kind: 'error', text: '单段延时不能超过 9999 ms。' });
      return;
    }
    appendToActive(`{${delay}}`);
    setNotice(null);
  };

  return (
    <section className="page macros-page" aria-label="宏编辑">
      <header className="macro-header">
        <div>
          <h1 className="macro-title">
            <Keyboard size={22} aria-hidden="true" />
            宏
          </h1>
          <p className="macro-subtitle">使用 VIA 宏表达式编辑，或录制按键自动生成宏。</p>
        </div>
        <button
          type="button"
          className="macro-btn macro-btn-secondary"
          onClick={() => void handleReload()}
          disabled={!connected || working || recording}
        >
          <RefreshCw size={16} className={working ? 'macro-spin' : undefined} aria-hidden="true" />
          {pendingAction === 'reload' ? '读取中…' : working ? '同步中…' : '重新读取'}
        </button>
      </header>

      {!connected && (
        <div className="macro-banner macro-banner-offline" role="status">
          <WifiOff size={16} aria-hidden="true" />
          <span>键盘未连接，宏编辑与录制已禁用。请先连接设备。</span>
        </div>
      )}

      {notice && (
        <div
          className={`macro-banner ${notice.kind === 'error' ? 'macro-banner-error' : 'macro-banner-success'}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          {notice.kind === 'error' ? (
            <AlertCircle size={16} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={16} aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {!value && (
        <div className="macro-empty">
          <Keyboard size={28} aria-hidden="true" />
          <p>
            {!connected
              ? '连接键盘后即可查看并编辑宏。'
              : pendingAction === 'reload' || busy
                ? '正在读取宏数据…'
                : '尚未读取到宏数据。'}
          </p>
          {connected && (
            <button
              type="button"
              className="macro-btn macro-btn-primary"
              onClick={() => void handleReload()}
              disabled={working}
            >
              <RefreshCw size={16} className={working ? 'macro-spin' : undefined} aria-hidden="true" />
              {working ? '读取中…' : '读取宏'}
            </button>
          )}
        </div>
      )}

      {value && value.count === 0 && (
        <div className="macro-empty">
          <Keyboard size={28} aria-hidden="true" />
          <p>当前设备没有可用的宏槽位。</p>
        </div>
      )}

      {value && value.count > 0 && (
        <div className={`macro-layout${connected ? '' : ' is-offline'}`} aria-busy={working}>
          <section className="macro-card macro-editor" aria-labelledby="macro-editor-heading">
            <div className="macro-editor-head">
              <div>
                <h2 id="macro-editor-heading">宏槽位</h2>
                <p className="macro-card-desc">
                  M0 – M{value.count - 1}，共 {value.count} 个槽位。切换槽位会保留未保存草稿。
                </p>
              </div>
              {hasDirty && <span className="macro-dirty-badge">有未保存修改</span>}
            </div>

            <div className="macro-slots" role="group" aria-label="宏槽位">
              {drafts.map((_, index) => {
                const check = validation.checks[index];
                const isDirty = dirtySlots[index] ?? false;
                const hasError = Boolean(check?.error);
                const isActive = index === slotIndex;
                return (
                  <button
                    key={index}
                    type="button"
                    className={`macro-slot${isActive ? ' is-active' : ''}${isDirty ? ' is-dirty' : ''}${hasError ? ' has-error' : ''}`}
                    aria-pressed={isActive}
                    aria-label={`M${index}${isDirty ? '，有未保存修改' : ''}${hasError ? '，表达式有误' : ''}`}
                    title={hasError && check?.error ? `M${index}：${check.error}` : `编辑 M${index}`}
                    onClick={() => handleSelectSlot(index)}
                    disabled={!canEdit}
                  >
                    <span className="macro-slot-name">M{index}</span>
                    <span className="macro-slot-meta">
                      {isDirty && <span className="macro-slot-dot" aria-hidden="true" />}
                      {hasError && <AlertCircle size={12} aria-hidden="true" />}
                      <span>{check && check.bytes !== null ? `${check.bytes}B` : '—'}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="macro-editor-bar">
              <div className="macro-active-head">
                <h3>M{slotIndex}</h3>
                {dirtySlots[slotIndex] && <span className="macro-unsaved">未保存</span>}
                <span className={`macro-active-bytes${activeCheck.error ? ' is-error' : ''}`}>
                  {activeCheck.bytes !== null ? `${activeCheck.bytes} 字节` : '表达式无效'}
                </span>
              </div>
              <div className="macro-mode-switch" role="group" aria-label="编辑方式">
                <button
                  type="button"
                  className={`macro-mode-btn${mode === 'edit' ? ' is-active' : ''}`}
                  aria-pressed={mode === 'edit'}
                  onClick={handleEditMode}
                  disabled={!canEdit}
                >
                  <Pencil size={14} aria-hidden="true" />
                  文本编辑
                </button>
                <button
                  type="button"
                  className={`macro-mode-btn${mode === 'record' ? ' is-active is-recording' : ''}`}
                  aria-pressed={mode === 'record'}
                  onClick={handleRecordToggle}
                  disabled={!canEdit}
                >
                  {mode === 'record' ? (
                    <Square size={13} aria-hidden="true" />
                  ) : (
                    <Radio size={14} aria-hidden="true" />
                  )}
                  {mode === 'record' ? '停止录制' : '按键录制'}
                </button>
              </div>
            </div>

            {recording && (
              <div className="macro-recording-bar" role="status">
                <span className="macro-rec-dot" aria-hidden="true" />
                <div>
                  <strong>正在录制到 M{slotIndex}</strong>
                  <p>
                    轻按写入 <code>{'{KC_A}'}</code>；按住超过 0.4 秒写入 <code>{'{+KC_A}'}</code>，松开写入{' '}
                    <code>{'{-KC_A}'}</code>。按 <kbd>F9</kbd> 或点击“停止录制”结束，F9 不会写入宏。
                  </p>
                </div>
              </div>
            )}

            <label className="macro-sr-only" htmlFor="macro-expression">
              M{slotIndex} 宏表达式
            </label>
            <textarea
              id="macro-expression"
              className={`macro-textarea${recording ? ' is-recording' : ''}${activeCheck.error ? ' has-error' : ''}`}
              value={activeText}
              onChange={(event) => handleTextChange(event.target.value)}
              readOnly={recording}
              disabled={!connected || working || !value}
              rows={7}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              placeholder={'输入 VIA 宏表达式，例如：hello{KC_ENTER}{100} 或 {+KC_LCTRL}{KC_C}{-KC_LCTRL}'}
              aria-invalid={activeCheck.error ? true : undefined}
              aria-describedby={activeCheck.error ? 'macro-expression-error' : undefined}
            />

            {activeCheck.error && (
              <p id="macro-expression-error" className="macro-inline-error" role="alert">
                <AlertCircle size={14} aria-hidden="true" />
                <span>{activeCheck.error}</span>
              </p>
            )}

            <div className="macro-delay-row">
              <label className="macro-delay-label" htmlFor="macro-delay">
                <Timer size={15} aria-hidden="true" />
                按键间隔
              </label>
              <div className="macro-delay-controls">
                <input
                  id="macro-delay"
                  className="macro-input macro-delay-input"
                  type="number"
                  min={0}
                  max={9999}
                  step={1}
                  value={delayInput}
                  onChange={(event) => setDelayInput(event.target.value)}
                  disabled={!canEdit || recording}
                  aria-label="延时毫秒数"
                />
                <span className="macro-delay-unit">ms</span>
                <button
                  type="button"
                  className="macro-btn macro-btn-secondary macro-btn-small"
                  onClick={insertDelay}
                  disabled={!canEdit}
                >
                  插入延时
                </button>
              </div>
            </div>
            <p className="macro-tip">
              “插入延时”会在当前宏末尾追加 <code>{`{${delayInput.trim() || '毫秒'}}`}</code>，录制过程中也可用鼠标点击插入。
            </p>

            <div className="macro-actions">
              <button
                type="button"
                className="macro-btn macro-btn-secondary"
                onClick={handleClear}
                disabled={!canEdit || activeText.length === 0}
              >
                <Eraser size={15} aria-hidden="true" />
                清空 M{slotIndex}
              </button>
              <div className="macro-actions-right">
                {hasDirty && <span className="macro-actions-hint">草稿尚未写入键盘</span>}
                <button
                  type="button"
                  className="macro-btn macro-btn-primary"
                  onClick={() => void handleSave()}
                  disabled={!canEdit || recording}
                >
                  <Save size={15} aria-hidden="true" />
                  {pendingAction === 'save' ? '保存中…' : working ? '同步中…' : '保存到键盘'}
                </button>
              </div>
            </div>
          </section>

          <aside className="macro-side">
            <section className="macro-card macro-capacity" aria-labelledby="macro-capacity-heading">
              <div className="macro-capacity-head">
                <h2 id="macro-capacity-heading">缓冲区容量</h2>
                <span className={`macro-capacity-value${overCapacity ? ' is-over' : ''}`}>
                  {totalBytes !== null ? totalBytes : '—'} <small>/ {bufferSize} 字节</small>
                </span>
              </div>
              <div
                className="macro-meter"
                role="progressbar"
                aria-label="宏缓冲区已用字节数"
                aria-valuemin={0}
                aria-valuemax={Math.max(bufferSize, 1)}
                aria-valuenow={totalBytes ?? 0}
              >
                <div
                  className={`macro-meter-fill${overCapacity ? ' is-over' : ''}${hasInvalid || validation.totalError ? ' is-partial' : ''}`}
                  style={{ width: `${meterPercent}%` }}
                />
              </div>
              <div className="macro-capacity-meta">
                {validation.totalError ? (
                  <p className="macro-capacity-note is-error">
                    <AlertCircle size={13} aria-hidden="true" />
                    {validation.totalError}
                  </p>
                ) : hasInvalid ? (
                  <p className="macro-capacity-note is-error">
                    <AlertCircle size={13} aria-hidden="true" />
                    {validation.invalidSlots.length} 个槽位表达式无效，修正后才能计算总用量。
                  </p>
                ) : totalBytes !== null && overCapacity ? (
                  <p className="macro-capacity-note is-error">
                    <AlertCircle size={13} aria-hidden="true" />
                    超出 {totalBytes - bufferSize} 字节，保存前请精简。
                  </p>
                ) : totalBytes !== null ? (
                  <p className="macro-capacity-note">
                    剩余 {Math.max(0, bufferSize - totalBytes)} 字节。每个槽位至少占 1 字节结束符。
                  </p>
                ) : null}
              </div>
              <ul className="macro-usage-list" aria-label="各槽位字节用量">
                {drafts.map((_, index) => {
                  const check = validation.checks[index];
                  const invalid = Boolean(check?.error);
                  return (
                    <li key={index}>
                      <button
                        type="button"
                        className={`macro-usage-item${index === slotIndex ? ' is-active' : ''}${invalid ? ' has-error' : ''}`}
                        aria-pressed={index === slotIndex}
                        onClick={() => handleSelectSlot(index)}
                        disabled={!canEdit}
                      >
                        <span>M{index}</span>
                        <span>{invalid ? '无效' : `${check?.bytes ?? 0} 字节`}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="macro-card macro-syntax" aria-labelledby="macro-syntax-heading">
              <h2 id="macro-syntax-heading">
                <Info size={15} aria-hidden="true" />
                VIA 宏表达式语法
              </h2>
              <ul>
                <li>
                  普通 ASCII 字符会逐字输入，例如 <code>hello</code>；字面量花括号写作 <code>{'\\{'}</code>。
                </li>
                <li>
                  <code>{'{KC_ENTER}'}</code> 轻按一次，<code>{'{+KC_LSFT}'}</code> 按下，
                  <code>{'-KC_LSFT}'}</code> 松开。
                </li>
                <li>
                  组合键可写作 <code>{'{KC_LCTRL,KC_C}'}</code>，按下顺序与松开顺序相反。
                </li>
                <li>
                  <code>{'{50}'}</code> 表示延时 50 毫秒，单段范围 0 – 9999。
                </li>
                <li>
                  仅支持基本 HID 键码（如 <code>KC_A</code>、<code>KC_ENTER</code>、<code>KC_F1</code>）与 ASCII 文本。
                </li>
              </ul>
            </section>
          </aside>
        </div>
      )}
    </section>
  );
}
