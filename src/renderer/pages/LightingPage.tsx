import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Gauge,
  Lightbulb,
  Lock,
  RefreshCw,
  Search,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import type { LightingState } from '../../shared/types';
import { RGB_EFFECTS } from '../../shared/constants';
import { hexToHsv, hsvToHex } from '../../shared/colors';
import './lighting.css';

interface LightingPageProps {
  connected: boolean;
  value: LightingState | null;
  capsBrightness: number | null;
  busy: boolean;
  onChange: (patch: Partial<LightingState>) => Promise<void>;
  onReload: () => Promise<void>;
  onCapsBrightnessChange: (value: number) => Promise<number>;
}

type SliderField = 'brightness' | 'speed';

const HEX_PATTERN = /^#?[0-9a-fA-F]{6}$/;

function clampByte(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.min(255, Math.max(0, Math.round(raw)));
}

function formatHex(hue: number, saturation: number): string {
  return hsvToHex(hue, saturation).toLowerCase();
}

export default function LightingPage({ connected, value, capsBrightness, busy, onChange, onReload, onCapsBrightnessChange }: LightingPageProps) {
  const [draft, setDraft] = useState<LightingState | null>(value ? { ...value } : null);
  const [hexInput, setHexInput] = useState(value ? formatHex(value.hue, value.saturation) : '');
  const [hexError, setHexError] = useState<string | null>(null);
  const [effectQuery, setEffectQuery] = useState('');
  const [capsDraft, setCapsDraft] = useState<number | null>(capsBrightness);
  const capsCommittingRef = useRef(false);

  useEffect(() => {
    setCapsDraft(capsBrightness);
  }, [capsBrightness]);

  const commitCapsBrightness = (value: number) => {
    if (!connected || busy || capsBrightness === null || capsCommittingRef.current) return;
    const requested = Math.min(255, Math.max(1, Math.round(value)));
    if (requested === capsBrightness) {
      setCapsDraft(requested);
      return;
    }
    capsCommittingRef.current = true;
    setCapsDraft(requested);
    onCapsBrightnessChange(requested)
      .then((confirmed) => {
        setCapsDraft(confirmed);
      })
      .catch(() => {
        setCapsDraft(capsBrightness);
      })
      .finally(() => {
        capsCommittingRef.current = false;
      });
  };

  const draftRef = useRef<LightingState | null>(draftRefValue(draft));
  const valueRef = useRef<LightingState | null>(value);
  valueRef.current = value;

  const dirtySlidersRef = useRef<Set<SliderField>>(new Set());
  const brightnessRef = useRef<HTMLInputElement>(null);
  const speedRef = useRef<HTMLInputElement>(null);
  const commitSliderRef = useRef<(field: SliderField) => void>(() => undefined);

  const storeDraft = useCallback((next: LightingState | null) => {
    draftRef.current = next;
    setDraft(next);
  }, []);

  const syncFromState = useCallback((next: LightingState | null) => {
    dirtySlidersRef.current.clear();
    if (!next) {
      storeDraft(null);
      setHexInput('');
      setHexError(null);
      return;
    }
    storeDraft({ ...next });
    setHexInput(formatHex(next.hue, next.saturation));
    setHexError(null);
  }, [storeDraft]);

  // 外部状态（读取、重载、父组件回写）变化时，才覆盖本地草稿。
  useEffect(() => {
    const latest = valueRef.current;
    syncFromState(latest);
  }, [
    value?.brightness,
    value?.effect,
    value?.speed,
    value?.hue,
    value?.saturation,
    syncFromState,
  ]);

  const controlsDisabled = !connected || busy || !value || !draft;
  const pickerHex = draft ? formatHex(draft.hue, draft.saturation) : '#000000';
  const isEmpty = !value || !draft;

  // 父组件可能吞掉写入错误并 resolve；若稍后 value 仍是同一个旧对象，说明修改未生效，回退本地草稿。
  // 失败提示仍由父组件通过 Toast 等方式负责。
  const submitPatch = (patch: Partial<LightingState>, beforeRef: LightingState | null) => {
    void onChange(patch)
      .then(() => {
        window.setTimeout(() => {
          if (valueRef.current === beforeRef) syncFromState(valueRef.current);
        }, 0);
      })
      .catch(() => {
        syncFromState(valueRef.current);
      });
  };

  const filteredEffects = useMemo(() => {
    const query = effectQuery.trim().toLowerCase();
    return RGB_EFFECTS.map((name, index) => ({ name, index })).filter(({ name, index }) => {
      if (!query) return true;
      return (
        name.toLowerCase().includes(query) ||
        String(index) === query ||
        String(index).padStart(2, '0') === query
      );
    });
  }, [effectQuery]);

  const handleReload = () => {
    if (!connected || busy) return;
    void onReload().catch(() => undefined);
  };

  const updateSlider = (field: SliderField, raw: string) => {
    if (!draftRef.current || !connected || busy) return;
    const next = { ...draftRef.current, [field]: clampByte(Number(raw)) };
    storeDraft(next);
    dirtySlidersRef.current.add(field);
  };

  const commitSlider = (field: SliderField) => {
    if (!dirtySlidersRef.current.has(field)) return;
    dirtySlidersRef.current.delete(field);
    const current = draftRef.current;
    if (!current || !connected || busy) return;
    const patch: Partial<LightingState> = { [field]: current[field] };
    submitPatch(patch, valueRef.current);
  };
  commitSliderRef.current = commitSlider;

  // 原生 change 事件（松开滑杆或键盘调整结束）同样触发写入；与 pointerup 通过 dirty 集合去重。
  useEffect(() => {
    if (isEmpty) return undefined;
    const handleNativeChange = (event: Event) => {
      const target = event.currentTarget as HTMLInputElement;
      const field = target.dataset.field;
      if (field === 'brightness' || field === 'speed') commitSliderRef.current(field);
    };
    const inputs = [brightnessRef.current, speedRef.current].filter(
      (input): input is HTMLInputElement => input !== null,
    );
    inputs.forEach((input) => input.addEventListener('change', handleNativeChange));
    return () => {
      inputs.forEach((input) => input.removeEventListener('change', handleNativeChange));
    };
  }, [isEmpty]);

  const commitImmediate = (patch: Partial<LightingState>, optimistic: Partial<LightingState>) => {
    const current = draftRef.current;
    if (!current || !connected || busy) return false;
    const beforeRef = valueRef.current;
    storeDraft({ ...current, ...optimistic });
    submitPatch(patch, beforeRef);
    return true;
  };

  const selectEffect = (index: number) => {
    if (controlsDisabled || !draftRef.current) return;
    if (draftRef.current.effect === index) return;
    commitImmediate({ effect: index }, { effect: index });
  };

  const handleColorPicker = (rawHex: string) => {
    if (controlsDisabled) return;
    let hsv: { hue: number; saturation: number };
    try {
      hsv = hexToHsv(rawHex);
    } catch (error) {
      setHexError(error instanceof Error ? error.message : '颜色格式应为 #RRGGBB');
      return;
    }
    const hue = clampByte(hsv.hue);
    const saturation = clampByte(hsv.saturation);
    setHexError(null);
    setHexInput(formatHex(hue, saturation));
    commitImmediate({ hue, saturation }, { hue, saturation });
  };

  const applyHex = (raw: string): boolean => {
    if (!draftRef.current || !connected || busy) return false;
    const trimmed = raw.trim();
    if (!HEX_PATTERN.test(trimmed)) {
      setHexError('颜色格式应为 #RRGGBB');
      return false;
    }
    try {
      const hsv = hexToHsv(trimmed.startsWith('#') ? trimmed : `#${trimmed}`);
      const hue = clampByte(hsv.hue);
      const saturation = clampByte(hsv.saturation);
      setHexError(null);
      const current = draftRef.current;
      if (current.hue === hue && current.saturation === saturation) {
        setHexInput(formatHex(hue, saturation));
        return true;
      }
      setHexInput(formatHex(hue, saturation));
      return commitImmediate({ hue, saturation }, { hue, saturation });
    } catch (error) {
      setHexError(error instanceof Error ? error.message : '颜色格式应为 #RRGGBB');
      return false;
    }
  };

  const resetHexInput = () => {
    setHexInput(pickerHex);
    setHexError(null);
  };

  const selectedEffectName = draft ? RGB_EFFECTS[draft.effect] ?? `未知模式 #${draft.effect}` : '';

  return (
    <section className="page lighting-page" aria-label="灯光设置">
      <header className="lighting-header">
        <div>
          <h1 className="lighting-title">
            <Lightbulb size={22} aria-hidden="true" />
            灯光
          </h1>
          <p className="lighting-subtitle">调整键盘 RGB 模式、亮度、速度与颜色。</p>
        </div>
        <button
          type="button"
          className="lighting-btn lighting-btn-secondary"
          onClick={handleReload}
          disabled={!connected || busy}
        >
          <RefreshCw size={16} className={busy ? 'lighting-spin' : undefined} aria-hidden="true" />
          {busy ? '同步中…' : '重新读取'}
        </button>
      </header>

      {!connected && (
        <div className="lighting-banner" role="status">
          <WifiOff size={16} aria-hidden="true" />
          <span>键盘未连接，灯光设置已禁用。请先连接设备再调整。</span>
        </div>
      )}

      {isEmpty && (
        <div className="lighting-empty">
          {!connected ? (
            <>
              <WifiOff size={26} aria-hidden="true" />
              <p>连接键盘后即可查看并调整灯光。</p>
            </>
          ) : (
            <>
              <Lightbulb size={26} aria-hidden="true" />
              <p>{busy ? '正在读取灯光设置…' : '尚未读取到灯光数据。'}</p>
              <button
                type="button"
                className="lighting-btn lighting-btn-primary"
                onClick={handleReload}
                disabled={!connected || busy}
              >
                <RefreshCw size={16} className={busy ? 'lighting-spin' : undefined} aria-hidden="true" />
                {busy ? '读取中…' : '读取灯光设置'}
              </button>
            </>
          )}
        </div>
      )}

      {!isEmpty && draft && (
        <div className={`lighting-grid${connected ? '' : ' is-offline'}`} aria-busy={busy}>
          <section className="lighting-card lighting-card-effects" aria-labelledby="lighting-effects-heading">
            <div className="lighting-card-head">
              <div>
                <h2 id="lighting-effects-heading">灯光模式</h2>
                <p className="lighting-card-desc">共 {RGB_EFFECTS.length} 种模式，可按名称或序号搜索。</p>
              </div>
              <span className="lighting-current-effect" title={selectedEffectName}>
                <span className="lighting-current-index">#{String(draft.effect).padStart(2, '0')}</span>
                <span className="lighting-current-name">{selectedEffectName}</span>
              </span>
            </div>

            <div className="lighting-search">
              <Search size={16} className="lighting-search-icon" aria-hidden="true" />
              <input
                type="search"
                className="lighting-search-input"
                value={effectQuery}
                onChange={(event) => setEffectQuery(event.target.value)}
                placeholder="搜索模式名称或序号，例如：呼吸、彩虹、04"
                aria-label="搜索灯光模式"
                disabled={!connected || !value}
              />
              {effectQuery && (
                <button
                  type="button"
                  className="lighting-search-clear"
                  onClick={() => setEffectQuery('')}
                  aria-label="清除搜索"
                  disabled={!connected}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>

            {filteredEffects.length > 0 ? (
              <div className="lighting-effect-list" role="listbox" aria-label="RGB 灯光模式">
                {filteredEffects.map(({ name, index }) => {
                  const selected = draft.effect === index;
                  return (
                    <button
                      key={`${index}-${name}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`lighting-effect${selected ? ' is-selected' : ''}`}
                      onClick={() => selectEffect(index)}
                      disabled={controlsDisabled}
                    >
                      <span className="lighting-effect-index">{String(index).padStart(2, '0')}</span>
                      <span className="lighting-effect-name">{name}</span>
                      {selected && <Check size={15} className="lighting-effect-check" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="lighting-effect-empty">
                <p>没有匹配“{effectQuery.trim()}”的灯光模式。</p>
                <button
                  type="button"
                  className="lighting-btn lighting-btn-secondary lighting-btn-small"
                  onClick={() => setEffectQuery('')}
                  disabled={!connected}
                >
                  清除搜索
                </button>
              </div>
            )}
          </section>

          <div className="lighting-side">
            <section className="lighting-card" aria-labelledby="lighting-levels-heading">
              <div className="lighting-card-head">
                <h2 id="lighting-levels-heading">亮度与速度</h2>
                <span className="lighting-range-hint">0 – 255</span>
              </div>

              <div className="lighting-slider-field">
                <label className="lighting-slider-label" htmlFor="lighting-brightness">
                  <span className="lighting-slider-name">
                    <Sun size={16} aria-hidden="true" />
                    亮度
                  </span>
                  <span className="lighting-slider-value">
                    {draft.brightness} <small>/ 255</small>
                  </span>
                </label>
                <input
                  ref={brightnessRef}
                  id="lighting-brightness"
                  data-field="brightness"
                  className="lighting-range"
                  type="range"
                  min={0}
                  max={255}
                  step={1}
                  value={draft.brightness}
                  onChange={(event) => updateSlider('brightness', event.target.value)}
                  onPointerUp={() => commitSlider('brightness')}
                  onPointerCancel={() => commitSlider('brightness')}
                  onKeyUp={() => commitSlider('brightness')}
                  onBlur={() => commitSlider('brightness')}
                  disabled={controlsDisabled}
                />
              </div>

              <div className="lighting-slider-field">
                <label className="lighting-slider-label" htmlFor="lighting-speed">
                  <span className="lighting-slider-name">
                    <Gauge size={16} aria-hidden="true" />
                    速度
                  </span>
                  <span className="lighting-slider-value">
                    {draft.speed} <small>/ 255</small>
                  </span>
                </label>
                <input
                  ref={speedRef}
                  id="lighting-speed"
                  data-field="speed"
                  className="lighting-range"
                  type="range"
                  min={0}
                  max={255}
                  step={1}
                  value={draft.speed}
                  onChange={(event) => updateSlider('speed', event.target.value)}
                  onPointerUp={() => commitSlider('speed')}
                  onPointerCancel={() => commitSlider('speed')}
                  onKeyUp={() => commitSlider('speed')}
                  onBlur={() => commitSlider('speed')}
                  disabled={controlsDisabled}
                />
              </div>
              <p className="lighting-tip">拖动滑杆时界面即时预览，松开后写入键盘。</p>
            </section>

            <section className="lighting-card" aria-labelledby="lighting-color-heading">
              <div className="lighting-card-head">
                <h2 id="lighting-color-heading">颜色</h2>
                <span className="lighting-range-hint">HSV → RGB</span>
              </div>

              <div className="lighting-color-row">
                <input
                  type="color"
                  className="lighting-color-input"
                  value={pickerHex}
                  onChange={(event) => handleColorPicker(event.target.value)}
                  disabled={controlsDisabled}
                  aria-label="选择颜色"
                />
                <div className="lighting-color-meta">
                  <span className="lighting-color-caption">当前颜色</span>
                  <strong className="lighting-color-code">{pickerHex.toUpperCase()}</strong>
                  <span className="lighting-color-hsv">
                    色相 {draft.hue} · 饱和度 {draft.saturation}
                  </span>
                </div>
              </div>

              <form
                className="lighting-hex-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  applyHex(hexInput);
                }}
                noValidate
              >
                <label className="lighting-field-label" htmlFor="lighting-hex">
                  HEX 颜色
                </label>
                <div className="lighting-hex-row">
                  <input
                    id="lighting-hex"
                    className={`lighting-input${hexError ? ' has-error' : ''}`}
                    type="text"
                    value={hexInput}
                    onChange={(event) => {
                      setHexInput(event.target.value);
                      if (hexError) setHexError(null);
                    }}
                    onBlur={() => {
                      if (hexInput.trim()) applyHex(hexInput);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        resetHexInput();
                      }
                    }}
                    placeholder="#RRGGBB"
                    maxLength={9}
                    spellCheck={false}
                    autoComplete="off"
                    disabled={controlsDisabled}
                    aria-invalid={hexError ? true : undefined}
                    aria-describedby={hexError ? 'lighting-hex-error' : undefined}
                  />
                  <button
                    type="submit"
                    className="lighting-btn lighting-btn-primary lighting-btn-small"
                    disabled={controlsDisabled}
                  >
                    应用
                  </button>
                </div>
                {hexError && (
                  <p id="lighting-hex-error" className="lighting-error" role="alert">
                    <AlertCircle size={14} aria-hidden="true" />
                    {hexError}
                  </p>
                )}
                <p className="lighting-tip">HEX 与取色器用于设置色相和饱和度，最大亮度由固件换算。</p>
              </form>
            </section>

            <section className="lighting-card" aria-labelledby="lighting-caps-heading">
              <div className="lighting-card-head">
                <div>
                  <h2 id="lighting-caps-heading">Caps 指示灯</h2>
                  <p className="lighting-card-desc">单独控制 Caps 键下方指示灯的亮度，不受主灯亮度影响。</p>
                </div>
                <span className="lighting-range-hint">青色 · 1–255</span>
              </div>

              <div className="lighting-slider-field">
                <label className="lighting-slider-label" htmlFor="lighting-caps-brightness">
                  <span className="lighting-slider-name">
                    <Lock size={16} aria-hidden="true" />
                    Caps 指示灯亮度
                  </span>
                  <span className="lighting-slider-value">
                    {capsDraft ?? capsBrightness ?? 255} <small>/ 255</small>
                  </span>
                </label>
                <input
                  id="lighting-caps-brightness"
                  className="lighting-range"
                  type="range"
                  min={1}
                  max={255}
                  step={1}
                  value={capsDraft ?? capsBrightness ?? 255}
                  onChange={(event) => {
                    const raw = Number(event.target.value);
                    setCapsDraft(Number.isFinite(raw) ? Math.min(255, Math.max(1, Math.round(raw))) : 255);
                  }}
                  onPointerUp={(event) => commitCapsBrightness(Number(event.currentTarget.value))}
                  onPointerCancel={(event) => commitCapsBrightness(Number(event.currentTarget.value))}
                  onKeyUp={(event) => commitCapsBrightness(Number(event.currentTarget.value))}
                  onBlur={(event) => commitCapsBrightness(Number(event.currentTarget.value))}
                  disabled={!connected || busy || capsBrightness === null}
                />
              </div>
              <p className="lighting-tip">
                {capsBrightness === null
                  ? (connected ? '当前固件不支持单独调节 Caps 指示灯亮度，请刷入新版扩展固件。' : '连接键盘后可调节 Caps 指示灯亮度。')
                  : '松开滑杆后写入键盘并保存到 EEPROM；默认 255（最亮）。'}
              </p>
            </section>
          </div>
        </div>
      )}
    </section>
  );
}

function draftRefValue(draft: LightingState | null): LightingState | null {
  return draft ? { ...draft } : null;
}
