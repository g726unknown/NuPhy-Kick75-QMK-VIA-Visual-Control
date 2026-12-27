import { useCallback, useEffect, useRef, useState } from 'react';
import { Battery, Bot, Cable, Keyboard as KeyboardIcon, Lightbulb, Plug, RefreshCw, Save, ScrollText, Usb, X } from 'lucide-react';
import KeymapPage from './pages/KeymapPage';
import LightingPage from './pages/LightingPage';
import MacrosPage from './pages/MacrosPage';
import ProfilesPage from './pages/ProfilesPage';
import DevicePage from './pages/DevicePage';
import AgentPage from './pages/AgentPage';
import { getKeyboardApi, isDemoMode } from './api';
import { createDefaultKeymaps } from '../shared/default-keymap';
import type { ConnectionInfo, DeviceInfo, KeyboardStatus, LightingState, MacroState, PageId, ToastMessage } from '../shared/types';
import { LINK_MODES } from '../shared/constants';
import { version } from '../../package.json';

const api = getKeyboardApi();
const demoKeymaps = createDefaultKeymaps();
const navigation = [
  { id: 'keymap' as const, label: '键位', icon: KeyboardIcon },
  { id: 'lighting' as const, label: '灯光', icon: Lightbulb },
  { id: 'macros' as const, label: '宏', icon: ScrollText },
  { id: 'profiles' as const, label: '配置', icon: Save },
  { id: 'device' as const, label: '设备', icon: Usb },
  { id: 'agent' as const, label: 'Agent', icon: Bot },
];

export default function App() {
  const [page, setPage] = useState<PageId>('keymap');
  const [connection, setConnection] = useState<ConnectionInfo>({ connected: false });
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [deviceModal, setDeviceModal] = useState(false);
  const [working, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const busy = working || loading;
  const session = useRef<number>();
  const macroDirty = useRef(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [layer, setLayer] = useState(0);
  const [keymap, setKeymap] = useState<number[][] | null>(demoKeymaps[0]);
  const [encoders, setEncoders] = useState<Array<{ clockwise: number; counterclockwise: number }> | null>([{ clockwise: 0xa9, counterclockwise: 0xaa }]);
  const [lighting, setLighting] = useState<LightingState | null>({ brightness: 180, effect: 1, speed: 110, hue: 145, saturation: 220 });
  const [capsBrightness, setCapsBrightness] = useState<number | null>(null);
  const [macros, setMacros] = useState<MacroState | null>(null);
  const [status, setStatus] = useState<KeyboardStatus | null>(null);
  const demo = isDemoMode();

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-2), { id, type, message }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4000);
  }, []);

  const run = useCallback(async (action: () => Promise<void>, success?: string) => {
    setBusy(true);
    try { await action(); if (success) notify('success', success); }
    catch (error) { notify('error', error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }, [notify]);

  const loadLayer = useCallback(async (index: number) => {
    setLayer(index);
    if (!connection.connected) { setKeymap(demoKeymaps[index] ?? demoKeymaps[0]); return; }
    setKeymap(null);
    setEncoders(null);
    await run(async () => {
      const [nextKeymap, nextEncoders] = await Promise.all([api.getKeymap(index), api.getEncoders(index)]);
      if (session.current !== connection.sessionId) return;
      setKeymap(nextKeymap);
      setEncoders(nextEncoders);
    });
  }, [connection.connected, connection.sessionId, run]);

  const loadLighting = useCallback(async () => {
    if (!connection.connected) return;
    await run(async () => {
      const [nextLighting, nextCaps] = await Promise.all([
        api.getLighting(), api.getCapsBrightness().catch(() => null),
      ]);
      if (session.current !== connection.sessionId) return;
      setLighting(nextLighting);
      setCapsBrightness(nextCaps);
    });
  }, [connection.connected, connection.sessionId, run]);

  const loadMacros = useCallback(async () => {
    if (connection.connected) await run(async () => {
      const result = await api.getMacros();
      if (session.current === connection.sessionId) setMacros(result);
    });
  }, [connection.connected, connection.sessionId, run]);

  const readConfiguration = useCallback(async (id: number, index: number) => {
    const read = async <T,>(label: string, request: Promise<T | null>, update: (value: T | null) => void) => {
      try {
        const result = await request;
        if (session.current === id) update(result);
      } catch (error) {
        if (session.current !== id) return;
        update(null);
        notify('error', `${label}读取失败：${error instanceof Error ? error.message : String(error)}`);
      }
    };
    await Promise.all([
      read('键位', api.getKeymap(index), setKeymap),
      read('旋钮', api.getEncoders(index), setEncoders),
      read('灯光', api.getLighting(), setLighting),
      read('宏', api.getMacros(), setMacros),
      read('电量', api.getStatus(), setStatus),
      read('Caps 亮度', api.getCapsBrightness(), setCapsBrightness),
    ]);
  }, [notify]);

  const reloadAll = async () => {
    if (connection.sessionId && connection.sessionId === session.current) await readConfiguration(connection.sessionId, layer);
  };

  const syncConnection = useCallback((next: ConnectionInfo) => {
    const id = next.connected ? next.sessionId : undefined;
    if (id === session.current) return;
    session.current = id;
    setConnection(next);
    setLayer(0);
    setStatus(null);
    setCapsBrightness(null);
    setKeymap(id ? null : demoKeymaps[0]);
    setEncoders(null);
    setMacros(null);
    setLighting(null);
    setLoading(Boolean(id));
    if (!id) return;
    void readConfiguration(id, 0).finally(() => {
      if (session.current === id) setLoading(false);
    });
  }, [readConfiguration]);

  const connect = (path?: string) => run(async () => {
    const next = await api.connect(path);
    if (demo) syncConnection(next);
    setDeviceModal(false);
    setPage('keymap');
  }, 'Kick75 已连接');

  const openDevices = async () => {
    setDeviceModal(true);
    try { setDevices(await api.listDevices()); }
    catch (error) { notify('error', error instanceof Error ? error.message : String(error)); }
  };

  const disconnect = () => {
    if (page === 'macros' && macroDirty.current && !window.confirm('断开连接会丢弃未保存的宏，确定继续吗？')) return;
    return run(async () => {
      await api.disconnect();
      syncConnection({ connected: false });
    }, '键盘已断开');
  };

  useEffect(() => api.onDisconnect((message) => {
    syncConnection({ connected: false });
    notify('error', `键盘连接已中断：${message}`);
  }), [notify, syncConnection]);

  useEffect(() => {
    let initial = true;
    const unsubscribe = api.onConnection((next) => {
      initial = false;
      syncConnection(next);
    });
    void api.getConnection().then((next) => {
      if (initial) syncConnection(next);
    }).catch(() => undefined);
    return () => { initial = false; unsubscribe(); };
  }, [syncConnection]);

  useEffect(() => {
    if (!connection.connected || !connection.firmwareExtension || loading) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void api.getStatus().then((value) => {
        if (active) setStatus(value);
      }).catch(() => { if (active) setStatus(null); });
    }, status?.batteryKnown === false ? 2000 : 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [connection, loading, status?.batteryKnown]);

  const protocolVersion = connection.protocolVersion ?? 12;
  const layerCount = connection.layerCount ?? 8;
  const batteryStatusText = status
    ? status.batteryKnown === false ? '电量未知' : `${status.battery}%${status.charging ? ' ⚡' : ''}`
    : !connection.connected ? '电量 —'
    : connection.firmwareExtension ? '读取电量中' : '电量需刷扩展固件';
  const batteryStatusTitle = status
    ? '电量与充电状态来自键盘的可选状态扩展固件'
    : connection.connected && connection.firmwareExtension === false
      ? '原厂固件不提供电量数据；想读取电量/充电状态，需要编译并刷入 firmware/ 中的可选状态扩展固件'
      : '连接后显示电量；实时电量需要刷入 firmware/ 中的可选状态扩展固件';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">K</span><div><strong>Kick75 Control</strong><small>QMK / VIA</small></div></div>
        <div className="topbar-status">
          {busy && <span className="working-indicator">正在通信</span>}
          <span className={`connection-pill${connection.connected ? ' online' : ''}`}><span className="status-dot" />{connection.connected ? '已连接' : '未连接'}</span>
          {connection.connected && <span className="status-detail"><Cable size={15} />{status ? LINK_MODES[status.linkMode] ?? 'USB' : 'USB'}</span>}
          <span className="status-detail" title={batteryStatusTitle}><Battery size={16} />{batteryStatusText}</span>
          {connection.connected ? <button className="button ghost small" onClick={() => void disconnect()} disabled={busy}>断开</button> : <button className="button primary small" onClick={() => void openDevices()} disabled={busy}><Plug size={15} />连接键盘</button>}
        </div>
      </header>
      <aside className="sidebar">
        <nav>{navigation.map(({ id, label, icon: Icon }) => <button key={id} className={page === id ? 'active' : ''} disabled={busy} onClick={() => {
          if (page === id) return;
          if (page === 'macros' && macroDirty.current && !window.confirm('离开此页会丢弃未保存的宏，确定继续吗？')) return;
          setPage(id);
        }}><Icon size={18} /><span>{label}</span></button>)}</nav>
        <div className="sidebar-footer"><span>NuPhy Kick75</span><small>v{version} · 离线运行</small></div>
      </aside>
      <main className="main-content">
        {demo && <div className="demo-banner">演示模式：当前使用模拟数据，可以检查界面和操作流程，但不会写入真实键盘。</div>}
        {page === 'keymap' && <KeymapPage connected={connection.connected} protocolVersion={protocolVersion} layerCount={layerCount} layer={layer} keymap={keymap} encoders={encoders} busy={busy} onLayer={loadLayer} onSetKey={(targetLayer, row, col, code) => run(async () => {
          const saved = await api.setKey(targetLayer, row, col, code);
          if (session.current !== connection.sessionId) return;
          setKeymap((current) => current?.map((line, rowIndex) => rowIndex === row ? line.map((value, colIndex) => colIndex === col ? saved : value) : line) ?? null);
        }, '键位已保存到键盘')} onSetEncoder={(targetLayer, id, clockwise, code) => run(async () => {
          await api.setEncoder(targetLayer, id, clockwise, code);
          if (session.current !== connection.sessionId) return;
          setEncoders((current) => current?.map((encoder, index) => index === id ? { ...encoder, [clockwise ? 'clockwise' : 'counterclockwise']: code } : encoder) ?? null);
        }, '旋钮键位已保存')} onReload={() => loadLayer(layer)} onError={(message) => notify('error', message)} />}
        {page === 'lighting' && <LightingPage
          connected={connection.connected}
          value={lighting}
          capsBrightness={capsBrightness}
          busy={busy}
          onChange={(patch) => run(async () => {
            const saved = await api.setLighting(patch);
            if (session.current === connection.sessionId) setLighting(saved);
          }, '灯光设置已保存')}
          onReload={loadLighting}
          onCapsBrightnessChange={async (value) => {
            setBusy(true);
            try {
              const confirmed = await api.setCapsBrightness(value);
              if (session.current === connection.sessionId) setCapsBrightness(confirmed);
              notify('success', `Caps 指示灯亮度已设为 ${confirmed}`);
              return confirmed;
            } catch (error) {
              notify('error', error instanceof Error ? error.message : String(error));
              throw error;
            } finally { setBusy(false); }
          }}
        />}
        {page === 'macros' && <MacrosPage dirtyRef={macroDirty} connected={connection.connected} value={macros} busy={busy} onSave={(next) => run(async () => {
          if (!connection.sessionId) throw new Error('请重新连接设备');
          const saved = await api.setMacros(next, connection.sessionId);
          if (session.current === connection.sessionId) setMacros(saved);
        }, '宏已写入，原配置已自动备份')} onReload={loadMacros} />}
        {page === 'profiles' && <ProfilesPage key={connection.sessionId} busy={busy} setBusy={setBusy} api={api} connection={connection} protocolVersion={protocolVersion} onToast={notify} onChanged={reloadAll} />}
        {page === 'device' && <DevicePage key={connection.sessionId} busy={busy} setBusy={setBusy} api={api} connection={connection} status={status} onStatus={(value) => { if (session.current === connection.sessionId) setStatus(value); }} onToast={notify} protocolVersion={protocolVersion} />}
        {page === 'agent' && <AgentPage api={api} onToast={notify} />}
      </main>
      {deviceModal && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeviceModal(false); }}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="connect-title">
          <div className="modal-header"><div><h2 id="connect-title">连接 Kick75</h2><p>使用 USB 数据线，并将键盘切到有线模式。</p></div><button className="icon-button" onClick={() => setDeviceModal(false)}><X size={18} /></button></div>
          <div className="device-list">{devices.map((device) => <button key={device.path} className="device-choice" onClick={() => void connect(device.path)} disabled={busy}><Usb size={20} /><span><strong>{device.product}</strong><small>{device.manufacturer} · 0x{device.vendorId.toString(16)} / 0x{device.productId.toString(16)}</small><code>{device.path}</code></span></button>)}{!devices.length && <div className="empty-state"><Usb size={28} /><strong>未发现 VIA Raw HID 接口</strong><p>确认键盘已开机、处于有线模式，并关闭其他正在使用键盘的配置软件。</p></div>}</div>
          <div className="modal-footer"><button className="button secondary" onClick={() => void openDevices()} disabled={busy}><RefreshCw size={15} />重新扫描</button>{demo && <button className="button primary" onClick={() => void connect('mock-kick75')} disabled={busy}>连接演示键盘</button>}</div>
        </div>
      </div>}
      <div className="toast-region" aria-live="polite">{toasts.map((toast) => <div key={toast.id} className={`toast ${toast.type}`}><span>{toast.message}</span><button onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}><X size={14} /></button></div>)}</div>
    </div>
  );
}
