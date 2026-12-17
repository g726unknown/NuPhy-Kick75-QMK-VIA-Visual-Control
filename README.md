# Kick75 Control

**简体中文** | [English](README.en.md)

面向 **NuPhy Kick75 QMK/VIA 版** 的离线桌面配置器，支持 Linux 与 Windows。界面简约扁平，可调整键位、灯光、宏、旋钮和配置备份。刷入新版 `firmware/` 扩展固件后还可读取实时电量、把 Caps Lock 指示移到 Caps 键，并在右下角侧灯显示 OpenCode Agent 状态（见 [`firmware/README.md`](firmware/README.md)）。

> 开发预览版：Linux 已在真实 Kick75 上验证，Windows 产物尚未实机验证。测试记录见 [`docs/HARDWARE_TESTING.md`](docs/HARDWARE_TESTING.md)。

## 打开软件

- **Linux**：下载 `Kick75 Control-0.5.2.AppImage`，执行 `chmod +x` 后直接运行；若提示 FUSE 错误，改运行 `./"Kick75 Control-0.5.2.AppImage" --appimage-extract-and-run`。首次使用先运行 `sudo sh install-udev-rule.sh` 并重新插拔键盘。
- **Windows**：解压 `Kick75 Control-0.5.2-win.zip`，运行其中的 `Kick75 Control.exe`。
- 配置时请用 USB 有线连接键盘，并关闭 VIA、NuPhyIO、SignalRGB 等占用程序。

## 功能

- 图形化 8 层键位编辑，按 VIA 协议 11／12／13 使用对应键码
- 旋钮按下与方向映射（方向映射需要重建版扩展固件）
- 43 种 RGB 灯效、颜色、亮度、速度调节
- 宏表达式编辑、按键录制、容量检查与完整读写
- 完整 JSON 备份／恢复、VIA 格式导出／导入、自动备份
- 矩阵测试、连接状态；实时电量/充电状态（**必须刷入 `firmware/` 的扩展固件**）
- Agent 状态灯：在右下角侧灯显示 OpenCode 任务状态，Caps Lock 指示移到 Caps 键（默认青色，亮度可在灯光页单独调整）；空闲时恢复原厂侧灯/电量/RF 效果；完成/错误停留时间默认 10 秒可调（需新版扩展固件，支持 USB 及 2.4G/蓝牙 HID）

## 已知限制

- 仅支持 Kick75 QMK/VIA ANSI，不适用于 NuPhyIO 版。
- 配置需要使用 USB 有线模式；2.4G 接收器不提供 VIA Raw HID 接口。
- 原厂固件不提供电量/Agent 状态灯：**要读取电量、把 Caps 指示移到 Caps 键或启用 Agent 状态灯，必须自行编译并刷入本项目 `firmware/` 中的扩展固件**；旧原厂固件也不支持旋钮方向映射。刷写说明见 [`firmware/README.md`](firmware/README.md)。
- Agent 状态灯首期仅接入 OpenCode；配置键位、灯光、宏仍需 USB 有线连接，2.4G 接收器不提供 VIA Raw HID。
- Agent 状态灯的 USB 与 2.4G 模式已实机验证；蓝牙 HID 通道已实现但尚未实机测试。
- QMK 会量化亮度，界面显示真实读回值；充电时原厂固件可能将电量强制显示为 100%。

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
