import { useState } from 'react';
import { Download, Upload, ShieldCheck, FileJson, DatabaseBackup } from 'lucide-react';
import type { ConnectionInfo, KeyboardApi, ProfileFile } from '../../shared/types';
import { makeProfile, profileToSnapshot } from '../../shared/profile';
import { macroByteUsage } from '../../shared/macro-codec';

interface Props {
  api: KeyboardApi;
  connection: ConnectionInfo;
  protocolVersion: number;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
  onChanged: () => Promise<void>;
}

export default function ProfilesPage({ api, connection, protocolVersion, onToast, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ProfileFile | null>(null);
  const [lastPath, setLastPath] = useState('');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); }
    catch (error) { onToast('error', error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };

  const exportProfile = (format: 'kick75-control' | 'via' = 'kick75-control') => run(async () => {
    if (!connection.layerCount) return;
    const snapshot = await api.readSnapshot(connection.layerCount);
    const path = await api.saveProfile(makeProfile(snapshot, connection), format, protocolVersion);
    if (path) { setLastPath(path); onToast('success', format === 'via' ? 'VIA 兼容配置已导出' : '完整配置已导出'); }
  });

  const importProfile = () => run(async () => {
    const profile = await api.loadProfile(protocolVersion);
    if (profile) setPending(profile);
  });

  const restore = () => run(async () => {
    if (!pending || !connection.layerCount) return;
    const current = await api.readSnapshot(connection.layerCount);
    if (pending.macros && pending.macros.length !== current.macros.count) throw new Error(`当前固件有 ${current.macros.count} 个宏槽位，配置文件包含 ${pending.macros.length} 个；为避免槽位错位，已停止恢复`);
    const usage = pending.macros ? macroByteUsage(pending.macros) : 0;
    if (usage > current.macros.bufferSize) throw new Error(`配置中的宏占用 ${usage} 字节，当前键盘容量为 ${current.macros.bufferSize} 字节`);
    if (!window.confirm(`将恢复 ${pending.keymaps.length} 层键位及文件中包含的其他设置；未包含的字段保留当前值。操作前会自动备份，是否继续？`)) return;
    const backupPath = await api.backupProfile(makeProfile(current, connection));
    setLastPath(backupPath);
    await api.restoreSnapshot(profileToSnapshot(pending, current));
    setPending(null);
    await onChanged();
    onToast('success', '配置已恢复，并已读取最新状态');
  });

  return (
    <section className="page">
      <header className="page-header"><div><h1>配置备份</h1><p>把键位、旋钮、宏和灯光保存为一个可校验的 JSON 文件。</p></div></header>
      {!connection.connected && <div className="notice">连接键盘后才能导出或恢复配置。</div>}
      <div className="profile-grid">
        <article className="panel profile-card">
          <div className="profile-icon"><Download size={22} /></div>
          <h2>导出当前配置</h2>
          <p>从键盘重新读取全部 {connection.layerCount ?? '…'} 层，不依赖界面中的缓存。{connection.connected && connection.encodersSupported === false ? '当前固件未开放旋钮旋转映射，配置会跳过旋钮方向。' : ''}</p>
          <div className="button-row"><button className="button primary" disabled={!connection.connected || busy} onClick={() => void exportProfile()}><Download size={16} />完整备份</button><button className="button secondary" disabled={!connection.connected || busy} onClick={() => void exportProfile('via')}>VIA 格式</button></div>
        </article>
        <article className="panel profile-card">
          <div className="profile-icon"><Upload size={22} /></div>
          <h2>导入配置文件</h2>
          <p>先检查设备型号、矩阵、层数、键码和宏容量，确认后才会写入。</p>
          <button className="button secondary" disabled={!connection.connected || busy} onClick={() => void importProfile()}><FileJson size={16} />选择 JSON 文件</button>
        </article>
      </div>
      {pending && (
        <div className="panel restore-panel">
          <div><span className="eyebrow">待恢复配置</span><h2>{new Date(pending.createdAt).toLocaleString()}</h2></div>
          <dl className="summary-list"><div><dt>设备</dt><dd>{pending.device.name}</dd></div><div><dt>键位层</dt><dd>{pending.keymaps.length}</dd></div><div><dt>宏</dt><dd>{pending.macros ? `${pending.macros.filter(Boolean).length} 个非空` : '保持当前值'}</dd></div><div><dt>灯光</dt><dd>{pending.lighting ? '包含在文件中' : '保持当前值'}</dd></div><div><dt>宏占用</dt><dd>{pending.macros ? `${macroByteUsage(pending.macros)} 字节` : '—'}</dd></div></dl>
          <div className="button-row"><button className="button primary" disabled={busy} onClick={() => void restore()}><DatabaseBackup size={16} />备份当前状态并恢复</button><button className="button ghost" disabled={busy} onClick={() => setPending(null)}>取消</button></div>
        </div>
      )}
      <div className="panel safety-panel">
        <ShieldCheck size={22} />
        <div><h2>写入保护</h2><p>恢复配置和 EEPROM 重置前，软件会先把当前状态保存到应用数据目录的 backups 文件夹。配置文件只包含键盘设置，不收集输入内容。</p>{lastPath && <code className="path-text">{lastPath}</code>}</div>
      </div>
    </section>
  );
}
