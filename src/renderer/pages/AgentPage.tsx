import { useCallback, useEffect, useState } from 'react';
import { Bot, Download, RefreshCw, Save } from 'lucide-react';
import type { AgentIntegrationId, AgentRuntimeStatus, AgentSettings, AgentState, KeyboardApi, ToastMessage } from '../../shared/types';
import {
  AGENT_INTEGRATION_LABELS,
  AGENT_STATES,
  AGENT_STATE_DESCRIPTIONS,
  AGENT_STATE_LABELS,
} from '../../shared/agent';
import './agent.css';

interface AgentPageProps {
  api: KeyboardApi;
  onToast: (type: ToastMessage['type'], message: string) => void;
}

const TRANSPORT_LABELS: Record<AgentRuntimeStatus['transport'], string> = {
  usb: 'USB 有线（VIA Raw HID）',
  '2.4g': '2.4 GHz 接收器',
  bluetooth: '蓝牙 HID',
  none: '未检测到',
};

export default function AgentPage({ api, onToast }: AgentPageProps) {
  const [status, setStatus] = useState<AgentRuntimeStatus | null>(null);
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [dwellDraft, setDwellDraft] = useState('10');

  const refresh = useCallback(async () => {
    try {
      const next = await api.getAgentStatus();
      if (next) setStatus(next);
    } catch (error) {
      onToast('error', error instanceof Error ? error.message : String(error));
    }
  }, [api, onToast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => api.onAgentStatus((next) => setStatus(next)), [api]);

  useEffect(() => {
    let active = true;
    api.getAutostart()
      .then((value) => { if (active) setAutostart(value); })
      .catch(() => { if (active) setAutostart(false); });
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    if (status) setDwellDraft(String(status.dwellSeconds));
  }, [status?.dwellSeconds]);

  const toggleAutostart = (enabled: boolean) => {
    setBusy(true);
    api.setAutostart(enabled)
      .then((next) => {
        setAutostart(next);
        onToast('success', next ? '已开启开机自启' : '已关闭开机自启');
      })
      .catch((error) => onToast('error', error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false));
  };

  const run = async (action: () => Promise<AgentRuntimeStatus | null>, success?: string) => {
    setBusy(true);
    try {
      const next = await action();
      if (next) setStatus(next);
      if (success) onToast('success', success);
    } catch (error) {
      onToast('error', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const updateSettings = (patch: Partial<AgentSettings>, success?: string) =>
    run(() => api.setAgentSettings(patch), success);

  const commitDwell = () => {
    if (!status) return;
    const parsed = Number(dwellDraft);
    if (!Number.isFinite(parsed)) {
      setDwellDraft(String(status.dwellSeconds));
      return;
    }
    const next = Math.min(60, Math.max(0, Math.round(parsed)));
    if (next === status.dwellSeconds) {
      setDwellDraft(String(next));
      return;
    }
    setDwellDraft(String(next));
    void updateSettings({ dwellSeconds: next }, `完成/错误停留时间已设为 ${next} 秒`);
  };

  const setManual = (state: AgentState | null) =>
    run(() => api.setAgentManualState(state), state === null ? '已恢复自动状态' : `已预览：${AGENT_STATE_LABELS[state]}`);

  const installIntegration = (id: AgentIntegrationId) =>
    run(() => api.installAgentIntegration(id), `${AGENT_INTEGRATION_LABELS[id]} 接入已安装/更新`);

  const usbFirmwareMissing = Boolean(status && status.transport === 'usb' && status.capabilitiesKnown && !status.firmwareSupported);
  const wirelessUnverified = Boolean(status && status.capabilitiesKnown === false && status.connected);
  const noDevice = Boolean(status && !status.connected);

  return (
    <section className="page agent-page">
      <header className="page-header">
        <div>
          <h1>Agent 状态灯</h1>
          <p>在右下角侧灯显示本地 AI Agent 任务状态；原厂 Caps Lock 指示已移动到 Caps 键（默认青色）。</p>
        </div>
        <button className="button secondary" onClick={() => void refresh()} disabled={busy}><RefreshCw size={15} />刷新</button>
      </header>

      {usbFirmwareMissing && (
        <div className="notice error">
          <strong>当前 USB 固件不支持 Agent 状态灯：</strong>请按项目 <code>firmware/README.md</code> 编译并刷入新版扩展固件。刷写前备份键盘配置；刷入后 Caps 键指示灯和右下角 Agent 状态灯才会生效。
        </div>
      )}
      {wirelessUnverified && (
        <div className="notice">
          无线模式下无法查询固件版本，请确认键盘已刷入支持 Agent 状态灯的扩展固件；若侧灯只显示原厂效果，说明需要更新固件。
        </div>
      )}
      {noDevice && (
        <div className="notice">
          未检测到 Kick75 的 USB、2.4G 接收器或蓝牙 HID 接口。请连接键盘并确认已切到有线模式，或将 2.4G 接收器插入电脑；Linux 下需安装最新 udev 规则。
        </div>
      )}
      {status?.lastError && <div className="notice error">{status.lastError}</div>}

      <div className="agent-grid">
        <article className="panel agent-card">
          <h2>运行状态</h2>
          <dl className="agent-details">
            <div><dt>传输方式</dt><dd>{status ? TRANSPORT_LABELS[status.transport] : '读取中…'}</dd></div>
            <div><dt>连接</dt><dd>{status?.connected ? '已连接' : '未连接'}</dd></div>
            <div><dt>当前显示</dt><dd>{status ? <span className={`agent-state-badge state-${status.effectiveState}`}>{AGENT_STATE_LABELS[status.effectiveState]}</span> : '—'}</dd></div>
            <div><dt>自动任务状态</dt><dd>{status ? AGENT_STATE_LABELS[status.autoState] : '—'}</dd></div>
            <div><dt>活跃会话</dt><dd>{status?.activeSessions ?? 0}</dd></div>
            <div><dt>固件支持</dt><dd>{!status ? '—' : status.capabilitiesKnown ? (status.firmwareSupported ? '支持新协议' : '不支持（需刷固件）') : '无线模式下未查询'}</dd></div>
            <div><dt>Caps 指示灯</dt><dd>{!status?.capabilitiesKnown ? '—' : status.firmwareSupported ? (status.capsIndicatorMoved ? '已移动到 Caps 键（青色）' : '仍在原厂位置') : '需刷新版固件'}</dd></div>
            <div><dt>设备</dt><dd>{status?.device ?? '—'}</dd></div>
          </dl>
        </article>

        <article className="panel agent-card">
          <h2>设置</h2>
          <label className="agent-toggle">
            <input
              type="checkbox"
              checked={status?.enabled ?? false}
              disabled={!status || busy}
              onChange={(event) => void updateSettings({ enabled: event.target.checked })}
            />
            <span><strong>启用 Agent 状态灯</strong><small>自动连接键盘并把状态发送到右下角侧灯</small></span>
          </label>
          <label className="agent-toggle">
            <input
              type="checkbox"
              checked={status?.background ?? false}
              disabled={!status || busy}
              onChange={(event) => void updateSettings({ background: event.target.checked })}
            />
            <span><strong>关闭窗口时后台常驻</strong><small>应用驻留系统托盘，继续监控 Agent 并驱动键盘</small></span>
          </label>
          <label className="agent-toggle">
            <input
              type="checkbox"
              checked={autostart ?? false}
              disabled={autostart === null || busy}
              onChange={(event) => toggleAutostart(event.target.checked)}
            />
            <span><strong>开机自动启动</strong><small>登录系统后在后台托盘启动，保持 Agent 状态灯工作</small></span>
          </label>
          <label className="agent-number">
            <span><strong>完成/错误停留时间（秒）</strong><small>默认 10 秒；0 表示完成后立即恢复空闲</small></span>
            <input
              type="number"
              min={0}
              max={60}
              value={dwellDraft}
              disabled={!status || busy}
              onChange={(event) => setDwellDraft(event.target.value)}
              onBlur={commitDwell}
              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
            />
          </label>
        </article>
      </div>

      <div className="panel agent-preview">
        <div className="section-heading">
          <div>
            <h2>手动预览</h2>
            <p>直接向键盘发送状态以验证灯效；不影响 OpenCode 任务状态。</p>
          </div>
          <button className="button secondary small" onClick={() => void setManual(null)} disabled={busy || status?.manualState === null}>
            <Save size={14} />恢复自动状态
          </button>
        </div>
        <div className="agent-state-grid">
          {AGENT_STATES.map((state) => (
            <button
              key={state}
              className={`agent-state-button state-${state}${status?.manualState === state ? ' active' : ''}${status?.autoState === state ? ' is-auto' : ''}`}
              disabled={busy || !status?.enabled}
              onClick={() => void setManual(state)}
            >
              <strong>{AGENT_STATE_LABELS[state]}</strong>
              <small>{AGENT_STATE_DESCRIPTIONS[state]}</small>
            </button>
          ))}
        </div>
        <p className="agent-hint">预览状态会一直保持，直到点击“恢复自动状态”；恢复后由已接入 Agent 的事件和上方停留时间设置决定显示。</p>
      </div>

      <div className="panel agent-opencode">
        <div className="section-heading">
          <div>
            <h2>Agent 接入</h2>
            <p>支持 OpenCode、Claude Code（CC）、Codex、dsh 和 WorkBuddy。桥接只写入会话生命周期元数据，不记录提示词、回复正文或工具参数；目前仅 OpenCode 经过真实 Agent 实测，其余按各自 hooks 协议实现并通过模拟事件测试，尚未在真实 Agent 中验证。</p>
          </div>
        </div>
        <div className="agent-integration-list">
          {(status?.integrations ?? []).map((integration) => (
            <div key={integration.id} className="agent-plugin-row">
              <Bot size={18} />
              <div>
                <strong>{integration.label} · {integration.installed ? '已接入' : '未接入'}</strong>
                <small>配置：<code>{integration.path}</code></small>
                <small>{integration.note}</small>
              </div>
              <button
                className="button secondary small"
                onClick={() => void installIntegration(integration.id)}
                disabled={busy}
              >
                <Download size={15} />{integration.installed ? '更新' : '安装'}
              </button>
            </div>
          ))}
        </div>
        <p>OpenCode 安装后会自动加载插件；Codex 首次需在桌面版 Settings → Hooks 或输入框 Review hooks 中信任钩子（CLI 可在会话内输入 <code>/hooks</code>）；Claude Code、dsh 和 WorkBuddy 安装后重启对应 CLI 生效。完成/错误状态保持设定秒数后恢复原厂侧灯、电量与 RF 指示。</p>
      </div>
    </section>
  );
}
