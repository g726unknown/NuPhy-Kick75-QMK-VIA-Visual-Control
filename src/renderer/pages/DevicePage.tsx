import { useEffect, useState } from 'react';
import { BatteryCharging, Cable, CircleGauge, RefreshCw, ShieldAlert, Usb, Wifi } from 'lucide-react';
import KeyboardView from '../components/KeyboardView';
import type { ConnectionInfo, KeyboardApi, KeyboardStatus } from '../../shared/types';
import { LINK_MODES, WIRELESS_STATES } from '../../shared/constants';
import { createDefaultKeymaps } from '../../shared/default-keymap';
import { makeProfile } from '../../shared/profile';

interface Props {
  api: KeyboardApi;
  connection: ConnectionInfo;
  status: KeyboardStatus | null;
  onStatus: (status: KeyboardStatus | null) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
  protocolVersion: number;
}

export default function DevicePage({ api, connection, status, onStatus, onToast, protocolVersion }: Props) {
  const [testing, setTesting] = useState(false);
  const [pressed, setPressed] = useState<Set<string>>(new Set());
  const [testError, setTestError] = useState('');
  const [resetText, setResetText] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastKey, setLastKey] = useState('尚未输入');

  useEffect(() => {
    if (!testing || !connection.connected) return;
    let active = true;
    const timer = window.setInterval(() => {
      void api.getMatrixState().then((rows) => {
        if (!active) return;
        const next = new Set<string>();
        rows.forEach((bits, row) => {
          for (let col = 0; col < 17; col++) if ((bits & (1 << col)) !== 0) next.add(`${row},${col}`);
        });
        setPressed(next);
      }).catch((error) => {
        if (!active) return;
        setTestError(error instanceof Error ? error.message : String(error));
        setTesting(false);
      });
    }, 120);
    return () => { active = false; window.clearInterval(timer); };
  }, [api, connection.connected, testing]);

  useEffect(() => {
    const listener = (event: KeyboardEvent) => setLastKey(`${event.code} · ${event.key}${event.ctrlKey ? ' · Ctrl' : ''}${event.shiftKey ? ' · Shift' : ''}${event.altKey ? ' · Alt' : ''}`);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const refreshStatus = async () => {
    try { onStatus(await api.getStatus()); }
    catch (error) { onToast('error', error instanceof Error ? error.message : String(error)); }
  };

  const reset = async () => {
    if (resetText !== 'RESET' || !connection.layerCount) return;
    setBusy(true);
    try {
      const snapshot = await api.readSnapshot(connection.layerCount);
      const backupPath = await api.backupProfile(makeProfile(snapshot, connection));
      if (!window.confirm(`当前配置已备份到：\n${backupPath}\n\nEEPROM 重置将清除键位、旋钮、宏和灯光设置。确定继续吗？`)) return;
      await api.resetEeprom();
      setResetText('');
      onToast('success', 'EEPROM 已重置，请重新连接键盘');
    } catch (error) { onToast('error', error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };

  const batteryText = status
    ? status.batteryKnown === false ? '等待状态数据' : `${status.battery}%${status.charging ? ' · 充电中' : ''}`
    : !connection.connected ? '未连接' : connection.firmwareExtension ? '等待状态数据' : '需刷扩展固件';
  const batteryHint = status
    ? new Date(status.updatedAt).toLocaleTimeString()
    : !connection.connected ? '连接后显示' : '刷入 firmware/ 中的扩展固件后读取';
  const needsFirmwareForBattery = connection.connected && connection.firmwareExtension === false;

  return (
    <section className="page">
      <header className="page-header"><div><h1>设备与测试</h1><p>查看连接信息、读取矩阵状态，或执行带备份的 EEPROM 重置。</p></div></header>
      {needsFirmwareForBattery && (
        <div className="notice">
          <strong>想读取电量/充电状态，必须刷入扩展固件：</strong>原厂固件不返回电量、充电和链路数据。请按项目 <code>firmware/README.md</code> 编译并刷入状态扩展固件后重新连接；键位、灯光和宏功能不需要刷固件。
        </div>
      )}
      <div className="device-grid">
        <article className="panel device-card"><Usb size={20} /><div><span>连接</span><strong>{connection.connected ? 'USB Raw HID 已连接' : '未连接'}</strong><small>{connection.device?.path ?? '请将键盘切到有线模式'}</small></div></article>
        <article className="panel device-card"><CircleGauge size={20} /><div><span>VIA 协议</span><strong>{connection.protocolVersion ?? '—'}</strong><small>{connection.layerCount ?? '—'} 个动态键位层</small></div></article>
        <article className="panel device-card"><BatteryCharging size={20} /><div><span>电池（需扩展固件）</span><strong>{batteryText}</strong><small title={batteryHint}>{batteryHint}</small></div><button className="icon-button" disabled={!connection.connected} onClick={() => void refreshStatus()}><RefreshCw size={15} /></button></article>
        <article className="panel device-card"><Wifi size={20} /><div><span>键盘链路</span><strong>{status ? LINK_MODES[status.linkMode] ?? '未知' : '—'}</strong><small>{status ? status.linkMode === 4 ? 'USB 有线连接' : WIRELESS_STATES[status.wirelessState] ?? '未知状态' : needsFirmwareForBattery ? '刷入扩展固件后读取' : '连接后显示'}</small></div></article>
      </div>
      <div className="panel info-panel">
        <h2>设备详情</h2>
        <dl className="device-details"><div><dt>型号</dt><dd>{connection.device?.product ?? 'NuPhy Kick75'}</dd></div><div><dt>制造商</dt><dd>{connection.device?.manufacturer ?? 'NuPhy'}</dd></div><div><dt>VID / PID</dt><dd><code>0x19F5 / 0x32D5</code></dd></div><div><dt>Raw HID</dt><dd><code>Usage Page 0xFF60 · Usage 0x61</code></dd></div><div><dt>系统模式</dt><dd>{status?.systemMode === 'windows' ? 'Windows' : status?.systemMode === 'mac' ? 'macOS' : '未知'}</dd></div><div><dt>电量扩展</dt><dd>{connection.firmwareExtension ? '已启用' : '未检测到（读电量需刷扩展固件）'}</dd></div></dl>
      </div>
      <div className="panel matrix-panel">
        <div className="section-heading"><div><h2>矩阵测试</h2><p>通过 VIA 的只读矩阵指令检查物理按键，不修改固件。</p></div><button className={testing ? 'button danger-outline' : 'button secondary'} disabled={!connection.connected} onClick={() => { setTestError(''); setTesting(!testing); }}>{testing ? '停止测试' : '开始测试'}</button></div>
        {testError && <div className="notice error">{testError}。固件可能未开放矩阵读取。</div>}
        <KeyboardView keymap={createDefaultKeymaps()[0]} pressedKeys={pressed} protocolVersion={protocolVersion} onSelect={() => undefined} />
      </div>
      <div className="panel input-test"><Cable size={18} /><div><strong>操作系统输入测试</strong><span>在软件获得焦点时按任意键：<code>{lastKey}</code></span></div></div>
      <div className="panel danger-panel">
        <ShieldAlert size={23} />
        <div className="danger-content"><h2>重置 EEPROM</h2><p>此操作会清除键盘内的配置。软件会先读取并备份当前状态，但刷写扩展固件或硬件异常仍可能需要重新配置。</p><label>输入 <strong>RESET</strong> 以解锁<input value={resetText} onChange={(event) => setResetText(event.target.value)} placeholder="RESET" disabled={!connection.connected || busy} /></label><button className="button danger" disabled={!connection.connected || busy || resetText !== 'RESET'} onClick={() => void reset()}>{busy ? '正在备份…' : '备份并重置 EEPROM'}</button></div>
      </div>
      <details className="panel troubleshooting"><summary>Linux 连接权限与故障排查</summary><p>安装 packaging/linux/99-kick75.rules 后重新插拔键盘。若 Windows 无法打开设备，请关闭 VIA、NuPhyIO、SignalRGB 等可能占用 Raw HID 的程序。</p><code>{'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="19f5", ATTRS{idProduct}=="32d5", TAG+="uaccess"'}</code></details>
    </section>
  );
}
