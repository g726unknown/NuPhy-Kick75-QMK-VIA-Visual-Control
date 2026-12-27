# Kick75 Control

**简体中文** | [English](README.en.md)

面向 **NuPhy Kick75 QMK/VIA 版** 的离线桌面配置器，支持 Linux 和 Windows。除了 VIA 的键位、灯光和宏配置，刷入 [`firmware/`](firmware/README.md) 扩展固件后，还能使用电量读取、Caps 键指示灯、旋钮方向映射和本地 AI Agent 状态灯。

## 开发版 · 逐键消抖与配置恢复

以下改进已合入 `main`，**v0.6.12 下载包不包含这些改动**。

- **桌面应用**在写入宏或恢复配置前自动备份，写入后读回核对。重连后会拦截上一次连接中排队的写入。详见[配置恢复](#开发版配置恢复)。
- **ANSI 扩展固件**启用 5 ms 逐键消抖。按下或松开时立即上报首次变化，同一按键的抖动不会影响其他键。电量超出范围时显示未知，连续 2 秒没有收到当前模式的状态包时，电量和充电标记失效。需[从当前源码编译](firmware/README.md#应用补丁)并[单独刷写](firmware/README.md#刷写与回退)。

**2026-12-28 有线实测**通过了 128 KB Flash 读回校验。刷写后键位、主灯和宏被重置，从备份恢复后，8 层键位与旋钮、灯光、Caps 亮度和 16 个宏槽均与原配置一致。USB 充电时连续 42 次查询均返回有效电量。快速连按、长时间 2.4G 游戏及蓝牙切换仍待实测。[查看测试记录](docs/HARDWARE_TESTING.md#2026-12-28-开发版刷写与校验)

## v0.6.12 · 2.4G 无线稳定性改进

扩展固件修复了原厂固件在无线通信和按键处理中的几处问题，重点改善游戏中长按按键和断线后的恢复。

- **长按不误休眠。** 持续按住 W 或方向键时，键盘会保持活跃并继续上报按键状态。
- **断线自动恢复。** 串口收发异常时限制等待时间，自动尝试重连，必要时复位无线模块。重连后同步当前按键状态，减少松键后仍被识别为按住的情况。
- **修正按键报告。** 修复原厂鼠标键、媒体键和系统键发送报告时的参数错误。配对或重连时，Agent 侧灯会让出原厂连接提示。

**升级桌面应用不会自动更新键盘。** 这些改进需要单独刷入扩展固件，**仅适用于 NuPhy Kick75 QMK/VIA ANSI**。请勿刷入 NuPhyIO 版、其他布局或接收器。刷写可能重置键位、灯光和宏，请先备份 VIA 配置和原厂固件。

[下载 ANSI 扩展固件（.bin）](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/download/v0.6.12/Kick75.QMK.VIA.ANSI-0.6.12.bin) · [对应源码包](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/download/v0.6.12/Kick75.QMK.VIA.ANSI-0.6.12-source.tar.gz) · [校验值](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/download/v0.6.12/SHA256SUMS.txt) · [备份、刷写与回退](firmware/README.md#刷写与回退)

v0.6.12 已通过无线故障模拟、实机刷写和 Flash 读回校验，并在 USB 模式下恢复和核对了 VIA 配置。

## 和普通 VIA 有什么不同？

| 对比 | 普通 VIA（原厂固件） | Kick75 Control |
| --- | --- | --- |
| 基础体验 | 主要改键位、灯光和宏，GUI 较简陋、难用 | 面向 Kick75 的简洁扁平界面，支持 8 层可视化键位、43 种灯效、宏录制与编辑 |
| 配置管理 | 基础导入导出 | 完整 JSON 备份/恢复、VIA 格式导出/导入、自动备份、矩阵测试和连接诊断 |
| 实时状态 | 不提供电量与充电信息 | 设备页显示电量、充电、当前链路、系统开关和睡眠状态（经 USB 有线读取，需扩展固件） |
| Caps Lock | 占用右下角侧灯 | 移到 Caps 键背光，默认青色，亮度在灯光页独立调节（1–255） |
| 旋钮旋转方向映射 | 原厂固件未向 VIA 开放 | 刷入扩展固件后可配置 |
| AI Agent 状态灯 | 不支持 | 支持 OpenCode、Claude Code（CC）、Codex、dsh、WorkBuddy；**仅 OpenCode 经过真实 Agent 实测** |

> 不刷扩展固件也能正常使用键位、灯光、宏和配置备份。Agent 状态灯参考了社区项目 [NuphyBar](https://github.com/itsmaiGe/NuphyBar) 的思路，由本项目独立实现，未复制其代码。
>
> 开发预览版：Linux 已在真实 Kick75 上验证。测试记录见 [`docs/HARDWARE_TESTING.md`](docs/HARDWARE_TESTING.md)。

## 界面预览

<table>
  <tr>
    <td align="center"><a href="docs/screenshots/keymap.webp"><img src="docs/screenshots/keymap.webp" alt="键位编辑" width="640"></a><br><sub>键位编辑</sub></td>
    <td align="center"><a href="docs/screenshots/lighting.webp"><img src="docs/screenshots/lighting.webp" alt="灯光与 Caps 指示灯亮度" width="640"></a><br><sub>灯光与 Caps 指示灯亮度</sub></td>
  </tr>
  <tr>
    <td align="center"><a href="docs/screenshots/agent.webp"><img src="docs/screenshots/agent.webp" alt="Agent 状态灯" width="640"></a><br><sub>Agent 状态灯</sub></td>
    <td align="center"><a href="docs/screenshots/device.webp"><img src="docs/screenshots/device.webp" alt="设备与测试" width="640"></a><br><sub>设备、电量与矩阵测试</sub></td>
  </tr>
</table>

## 打开软件

从 [v0.6.12 发布页](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/tag/v0.6.12) 下载对应平台的文件。

- **Linux**：下载 `Kick75.Control-0.6.12.AppImage`，执行 `chmod +x` 后直接运行；若提示 FUSE 错误，改运行 `./Kick75.Control-0.6.12.AppImage --appimage-extract-and-run`。首次使用先运行 `sudo sh install-udev-rule.sh` 并重新插拔键盘。
- **Windows**：解压 `Kick75.Control-0.6.12-win.zip`，运行其中的 `Kick75 Control.exe`。
- 配置时请用 USB 有线连接键盘，并关闭 VIA、NuPhyIO、SignalRGB 等占用程序。

## 功能与固件要求

- 基础配置（无需扩展固件）：图形化 8 层键位编辑（按 VIA 协议 11／12／13 使用对应键码）、旋钮按下、43 种 RGB 灯效与颜色/亮度/速度调节、宏表达式编辑与按键录制/容量检查/读写、完整 JSON 备份/恢复、VIA 格式导出/导入、自动备份、矩阵测试。
- 扩展固件：实时电量/充电状态、Caps 键指示灯与独立亮度、旋钮方向映射、Agent 状态灯。Agent 状态灯支持 OpenCode、Claude Code（CC）、Codex、dsh 和 WorkBuddy；**仅 OpenCode 经过真实 Agent 实测**，其余按各自 hooks 协议实现并通过模拟事件测试，尚未在真实 Agent 中验证。接入桥只写入会话生命周期元数据（会话 ID、事件类型），不记录提示词、回复正文或工具参数。完成/错误停留时间默认 10 秒（可调 0–60 秒），支持手动预览、后台托盘、开机自启与自动重连。
- Agent 状态灯传输：USB 有线、2.4G 接收器和蓝牙 HID 均已实现；USB 与 2.4G 已实机验证，蓝牙尚未实机测试。配置键位、灯光、宏仍需 USB 有线连接，2.4G 接收器不提供 VIA Raw HID。

## 开发版配置恢复

- 原生 JSON 备份在固件支持时包含 Caps 指示灯亮度。恢复仅写入存在差异且设备支持的配置。旧文件未包含的字段保持原值。
- 原生数字键码备份仅允许恢复到相同 VIA 协议。跨协议迁移时先用原设备导出 VIA 格式并检查键码。VIA 文件不包含主灯和 Caps 亮度。
- 宏写入中断后，请在配置页选择写入前的完整备份恢复。自动备份目录位于 Linux 的 `$XDG_CONFIG_HOME/kick75-control/backups`（默认 `~/.config/kick75-control/backups`）或 Windows 的 `%APPDATA%\kick75-control\backups`。未完成的宏不会作为正常数据再次备份。
- 无线灯只自动选择可识别的唯一目标。若有多个符合条件的设备，请断开其他接收器或键盘。

## 已知限制

- 仅支持 Kick75 QMK/VIA ANSI，不适用于 NuPhyIO 版。
- 原厂固件不提供电量、Caps 键指示灯或 Agent 状态灯：要使用这些功能或旋钮方向映射，请刷入发布页提供的 ANSI 扩展固件，或[自行编译](firmware/README.md#应用补丁)；刷写前请备份配置与原厂固件。
- QMK 会量化亮度，界面显示真实读回值；充电时原厂固件可能将电量强制显示为 100%。
- 电量读数仅在 USB 有线模式下验证；无线（2.4G／蓝牙）模式及非充电状态下的电量读数尚未实机确认。

## Linux HID 权限

首次使用安装 udev 规则，然后重新插拔键盘（同时配置 USB Raw HID 与 2.4G 接收器键盘接口；无线 Agent 状态灯和蓝牙模式需用最新规则与扩展固件）：

```bash
sudo sh install-udev-rule.sh
```

仍提示无法打开 `/dev/hidrawN` 时，可临时执行 `sudo chgrp uucp /dev/hidrawN && sudo chmod 0660 /dev/hidrawN`（设备号以实际为准）。

## 开发

需要 Node.js 20+；Linux 构建还需 `libudev` 和 `libusb` 开发文件、`pkg-config` 和 `python3-setuptools`。

```bash
npm install
npm run dev
npm test
npm run build
npm run dist:linux    # 输出到 release/
npm run dist:win      # 在 Windows 上执行；Linux 交叉可用 dist:win:zip
```

未连接键盘时显示示例键位。启动程序时传入 `--demo` 或使用 `KICK75_DEMO=1 npm run dev` 进入演示模式，演示模式不会自动连接或写入真实设备。实机测试记录见 [`docs/HARDWARE_TESTING.md`](docs/HARDWARE_TESTING.md)。

## 许可证

原创代码与文档采用 **MIT License**（见 [`LICENSE`](LICENSE)）。源自 NuPhy/QMK 的 VIA 定义、`firmware/keyboards/` 补丁及编译固件保留 **GPL-2.0-or-later**，详见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
