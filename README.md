# Kick75 Control

**简体中文** | [English](README.en.md)

面向 **NuPhy Kick75 QMK/VIA 版** 的离线桌面配置器，支持 Linux 与 Windows。界面简约扁平，可调整键位、灯光、宏、旋钮和配置备份。**想读取实时电量与充电状态，必须先把 `firmware/` 中提供的可选状态扩展固件编译并刷入键盘**，原厂固件不提供该数据（见 [`firmware/README.md`](firmware/README.md)）。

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
- 矩阵测试、连接状态；实时电量/充电状态（**必须刷入 `firmware/` 的可选状态扩展固件后才能读取**）

## 已知限制

- 仅支持 Kick75 QMK/VIA ANSI，不适用于 NuPhyIO 版。
- 配置需要使用 USB 有线模式；2.4G 接收器不提供 VIA Raw HID 接口。
- 原厂固件不提供电量/充电数据：**要读取电量，必须自行编译并刷入本项目 `firmware/` 中的状态扩展固件**；旧原厂固件也不支持旋钮方向映射。刷写说明见 [`firmware/README.md`](firmware/README.md)。
- QMK 会量化亮度，界面显示真实读回值；充电时原厂固件可能将电量强制显示为 100%。

## Linux HID 权限

首次使用安装 udev 规则，然后重新插拔键盘：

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
