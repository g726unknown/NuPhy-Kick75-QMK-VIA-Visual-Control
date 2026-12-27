import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Search, MousePointer2 } from 'lucide-react';
import KeyboardView from '../components/KeyboardView';
import { getKeycodes, KEYCODE_CATEGORIES, keycodeLabel, parseAnyKeycode, type KeycodeCategory } from '../../shared/keycodes';
import { LAYER_NAMES } from '../../shared/constants';
import type { KeyPosition } from '../../shared/types';

type EncoderDirection = 'clockwise' | 'counterclockwise';
interface Selection { key: KeyPosition; direction?: EncoderDirection }
interface EncoderValue { clockwise: number; counterclockwise: number }
interface Props {
  connected: boolean;
  protocolVersion: number;
  layerCount: number;
  layer: number;
  keymap: number[][] | null;
  encoders: EncoderValue[] | null;
  busy: boolean;
  onLayer: (layer: number) => Promise<void>;
  onSetKey: (layer: number, row: number, col: number, keycode: number) => Promise<void>;
  onSetEncoder: (layer: number, id: number, clockwise: boolean, keycode: number) => Promise<void>;
  onReload: () => Promise<void>;
  onError: (message: string) => void;
}

export default function KeymapPage(props: Props) {
  const { connected, protocolVersion, layerCount, layer, keymap, encoders, busy } = props;
  const [selection, setSelection] = useState<Selection>();
  const [category, setCategory] = useState<KeycodeCategory>('基本');
  const [search, setSearch] = useState('');
  const [anyValue, setAnyValue] = useState('');

  useEffect(() => setSelection(undefined), [layer]);

  const filtered = useMemo(() => getKeycodes(protocolVersion).filter((keycode) => {
    if (keycode.category !== category) return false;
    const query = search.trim().toLowerCase();
    return !query || `${keycode.name} ${keycode.label} ${keycode.description ?? ''}`.toLowerCase().includes(query);
  }), [category, search, protocolVersion]);

  const encoderEditable = Boolean(encoders && encoders.length > 0);
  const selectedCode = selection?.direction && encoderEditable
    ? selection.direction === 'clockwise' ? encoders?.[0]?.clockwise : encoders?.[0]?.counterclockwise
    : selection ? keymap?.[selection.key.row]?.[selection.key.col] : undefined;

  const selectKey = (key: KeyPosition) => setSelection({ key, direction: undefined });

  const assign = async (code: number) => {
    if (!selection || !connected || !keymap || busy) return;
    if (selection.direction && selection.key.encoderId !== undefined) {
      if (!encoderEditable) { props.onError('当前键盘固件未开放 VIA 动态旋钮映射，只能修改旋钮按下键'); return; }
      await props.onSetEncoder(layer, selection.key.encoderId, selection.direction === 'clockwise', code);
    } else {
      await props.onSetKey(layer, selection.key.row, selection.key.col, code);
    }
  };

  const submitAny = async () => {
    try { await assign(parseAnyKeycode(anyValue, protocolVersion)); setAnyValue(''); }
    catch (error) { props.onError(error instanceof Error ? error.message : String(error)); }
  };

  return (
    <section className="page keymap-page">
      <header className="page-header">
        <div><h1>键位配置</h1><p>选择按键，再从下方键码库分配功能。修改会直接写入键盘。</p></div>
        <button className="icon-button" onClick={() => void props.onReload()} disabled={!connected || busy} title="重新读取当前层"><RotateCcw size={17} /></button>
      </header>
      {!connected && <div className="notice">当前显示的是示例键位。连接键盘后才能写入修改。</div>}
      {connected && !keymap && !busy && <div className="notice error">键位读取失败，请重新读取当前层。</div>}
      <div className="layer-bar" role="tablist" aria-label="键位层">
        {Array.from({ length: layerCount }, (_, index) => (
          <button key={index} role="tab" aria-selected={layer === index} className={layer === index ? 'active' : ''} onClick={() => void props.onLayer(index)} disabled={busy}>
            {LAYER_NAMES[index] ?? `层 ${index}`}
          </button>
        ))}
      </div>
      <div className="keyboard-panel panel">
        <KeyboardView keymap={keymap} selectedId={selection?.key.id} onSelect={selectKey} protocolVersion={protocolVersion} />
      </div>
      {selection?.key.encoderId !== undefined && (
        encoderEditable ? (
          <div className="encoder-targets panel compact-panel">
            <span>旋钮目标</span>
            {([['counterclockwise', '逆时针'], ['clockwise', '顺时针']] as const).map(([direction, label]) => (
              <button key={direction} className={selection.direction === direction ? 'chip active' : 'chip'} onClick={() => setSelection({ key: selection.key, direction })}>{label}</button>
            ))}
            <button className={!selection.direction ? 'chip active' : 'chip'} onClick={() => setSelection({ key: selection.key })}>按下</button>
          </div>
        ) : connected ? (
          <div className="notice compact">当前键盘固件未开放 VIA 动态旋钮读取指令（0x14），旋钮旋转键码保持原厂设置；仍可修改旋钮按下（矩阵 0,16）的键码。</div>
        ) : null
      )}
      <div className="keycode-panel panel">
        <div className="selection-summary">
          <MousePointer2 size={17} />
          {selection ? <><strong>{selection.key.encoderId !== undefined ? '旋钮' : `按键 ${selection.key.row},${selection.key.col}`}</strong><span>{selection.direction === 'clockwise' ? '顺时针' : selection.direction === 'counterclockwise' ? '逆时针' : selection.key.encoderId !== undefined ? '按下' : '当前键码'}</span><code>{selectedCode === undefined ? '读取中' : keycodeLabel(selectedCode, protocolVersion)}</code></> : <span>尚未选择按键</span>}
        </div>
        <div className="keycode-toolbar">
          <div className="category-tabs">
            {KEYCODE_CATEGORIES.map((item) => <button key={item} className={category === item ? 'active' : ''} onClick={() => setCategory(item)}>{item}</button>)}
          </div>
          <label className="search-box"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索键码" /></label>
        </div>
        <div className="keycode-grid">
          {filtered.map((keycode) => (
            <button key={`${keycode.name}-${keycode.code}`} disabled={!selection || !connected || !keymap || busy} onClick={() => void assign(keycode.code)} title={keycode.description ?? keycode.name}>
              <span>{keycode.label}</span><small>{keycode.name}</small>
            </button>
          ))}
          {!filtered.length && <div className="empty-state">此分类暂无可显示键码，可使用下方高级键码输入。</div>}
        </div>
        <form className="any-keycode" onSubmit={(event) => { event.preventDefault(); void submitAny(); }}>
          <label htmlFor="any-keycode">高级键码</label>
          <input id="any-keycode" value={anyValue} onChange={(event) => setAnyValue(event.target.value)} placeholder="KC_A、MO(1)、M0 或 0x5F12" />
          <button className="button secondary" disabled={!selection || !connected || !keymap || busy || !anyValue.trim()}>分配</button>
        </form>
      </div>
    </section>
  );
}
