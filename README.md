# Kick75 Control

**简体中文** | [English](README.en.md)

> **Kick75 Control 和普通 VIA 有什么不同？**
>
> 普通 VIA 配原厂固件只能改键位、灯光和宏，且GUI界面相当简陋、难用。Kick75 Control 是给 **NuPhy Kick75 QMK/VIA 版** 做的离线桌面应用（Linux / Windows），这些基础配置同样支持；刷入 [`firmware/`](firmware/README.md) 里的扩展固件后，还会多出 VIA 本身没有的 Kick75 专属功能：
>
> - **实时状态**：在设备页查看电量、充电、当前链路、系统开关和睡眠状态（经 USB 有线读取）。
> - **Caps Lock 指示灯**：从右下角侧灯挪到 Caps 键背光（默认青色），亮度在灯光页单独调节，范围 1–255。
> - **Agent 状态灯（OpenCode / Claude Code / Codex / dsh / WorkBuddy）**：右下角 5 颗侧灯显示工作、执行工具、输出文字、等待确认、完成、错误状态；空闲时自动恢复原厂的侧灯/电量效果。
> - **旋钮旋转方向映射**：原厂固件没有向 VIA 开放，刷入扩展固件后即可配置。
>
> 桌面端本身也提供 8 层可视化键位、43 种灯效、宏录制与编辑、完整 JSON 备份/恢复、VIA 格式导出/导入、自动备份、矩阵测试和连接诊断；不刷扩展固件，键位、灯光、宏和配置备份也照常可用。Agent 状态灯参考了社区项目 [NuphyBar](https://github.com/itsmaiGe/NuphyBar) 的思路，由本项目独立实现，没有复制其代码。

> 开发预览版：Linux 已在真实 Kick75 上验证。测试记录见 [`docs/HARDWARE_TESTING.md`](docs/HARDWARE_TESTING.md)。

## 界面预览

| 键位编辑 | 灯光与 Caps 亮度 |
| --- | --- |
| [![键位编辑](docs/screenshots/keymap.webp)](docs/screenshots/keymap.webp) | [![灯光与 Caps 指示灯亮度](docs/screenshots/lighting.webp)](docs/screenshots/lighting.webp) |
| **Agent 状态灯** | **设备、电量与矩阵测试** |
| [![Agent 状态灯](docs/screenshots/agent.webp)](docs/screenshots/agent.webp) | [![设备与测试](docs/screenshots/device.webp)](docs/screenshots/device.webp) |

## 打开软件

- **Linux**：下载 `Kick75 Control-0.6.0.AppImage`，执行 `chmod +x` 后直接运行；若提示 FUSE 错误，改运行 `./"Kick75 Control-0.6.0.AppImage" --appimage-extract-and-run`。首次使用先运行 `sudo sh install-udev-rule.sh` 并重新插拔键盘。
- **Windows**：解压 `Kick75 Control-0.6.0-win.zip`，运行其中的 `Kick75 Control.exe`。
- 配置时请用 USB 有线连接键盘，并关闭 VIA、NuPhyIO、SignalRGB 等占用程序。

## 功能与固件要求

- 基础配置（无需扩展固件）：图形化 8 层键位编辑（按 VIA 协议 11／12／13 使用对应键码）、旋钮按下、43 种 RGB 灯效与颜色/亮度/速度调节、宏表达式编辑与按键录制/容量检查/读写、完整 JSON 备份/恢复、VIA 格式导出/导入、自动备份、矩阵测试。
- 扩展固件：实时电量/充电状态、Caps 键指示灯与独立亮度、旋钮方向映射、Agent 状态灯。Agent 状态灯支持 OpenCode、Claude Code（CC）、Codex、dsh 和 WorkBuddy；**仅 OpenCode 经过真实 Agent 实测**，其余按各自 hooks 协议实现并通过模拟事件测试，尚未在真实 Agent 中验证。接入桥只写入会话生命周期元数据（会话 ID、事件类型），不记录提示词、回复正文或工具参数。完成/错误停留时间默认 10 秒（可调 0–60 秒），支持手动预览、后台托盘与自动重连。
- Agent 状态灯传输：USB 有线、2.4G 接收器和蓝牙 HID 均已实现；USB 与 2.4G 已实机验证，蓝牙尚未实机测试。配置键位、灯光、宏仍需 USB 有线连接，2.4G 接收器不提供 VIA Raw HID。

## 已知限制

- 仅支持 Kick75 QMK/VIA ANSI，不适用于 NuPhyIO 版。
- 原厂固件不提供电量、Caps 键指示灯或 Agent 状态灯：要使用这些功能或旋钮方向映射，必须自行编译并刷入本项目 `firmware/` 中的扩展固件；刷写前请备份配置与原厂固件。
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

未连接键盘时自动使用演示模式。实机测试记录见 [`docs/HARDWARE_TESTING.md`](docs/HARDWARE_TESTING.md)。

## 许可证

原创代码与文档采用 **MIT License**（见 [`LICENSE`](LICENSE)）。源自 NuPhy/QMK 的 VIA 定义、`firmware/keyboards/` 补丁及编译固件保留 **GPL-2.0-or-later**，详见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
