# 可选 Kick75 状态扩展固件

主软件的标准 VIA 功能**不需要**这个扩展。只有实时电量、充电、无线链路和系统开关状态需要它——**也就是说，原厂固件下软件无法读取电量；想读取电量信息，必须编译并刷入本目录的扩展固件**。测试用 Kick75 已刷入本扩展并完成验证，结果与注意事项见 `../docs/HARDWARE_TESTING.md`；刷写前请先完整备份原厂固件与个人配置，备份文件保存在仓库之外。

## 安全边界

- 仅使用 VIA keyboard-level custom channel `0`，不覆盖 `via_custom_value_command()`、`raw_hid_receive()` 或原厂 RGB Matrix channel `3`。
- 不增加 RGB 控制副本；灯光仍走原厂 channel `3`。
- 不改变 EEPROM 布局、默认睡眠参数、无线参数或键位。
- `apply.py` 默认只预览差异，明确加 `--write` 才修改 QMK 源码；它不会编译或刷写。
- 修改前为 `rules.mk`、`rf.c` 各保存一份 `.kick75-control-backup`。

## 协议

请求：`[0x08, 0x00, 0x15, 0, ...]`，响应从 `data[3]` 开始：

| 偏移 | 内容 |
| --- | --- |
| 0 | 版本 `2` |
| 1 | flags：bit0 状态有效、bit1 充电、bit2 充电动画、bit3 链路已连接、bit4 睡眠启用 |
| 2 | 电量 0–100；尚无有效 RF 状态时为 `0xFF` |
| 3 | `rf_charge` 原始值 |
| 4 | link mode |
| 5 | RF state |
| 6 | 系统开关 `0xA1/0xA2` |
| 7–8 | RF / BLE 通道 |
| 9 | 睡眠开关 |
| 10–11 | 小端序列号 |
| 12–15 | 小端 uptime ms |

只有 `rf.c` 接收到与当前 link mode 匹配的有效 RF 状态包后，电量才被标为有效，避免把启动默认值 100 当成真实读数。检测到 `link_mode` 改变时会先作废旧读数，等下一个有效状态包再恢复上报。状态有效标记用 `volatile` 修饰，以适配 RF/主循环与 VIA 回调之间的跨上下文访问。

## 实际编译验证（2026-12-16）

在 Linux x86_64 上使用 Arch 仓库的 `arm-none-eabi-gcc 16.2.0`、QMK CLI 1.2.0 和 NuPhy 官方仓库 `nuphy-src/qmk_firmware` 的 `nuphy-keyboards` 分支 `f1856912d603800eaca227ae2e1c5c8548fdf261` 完成：

1. 未修改官方源码编译 stock VIA 固件：`65304 B`。
2. 应用本目录补丁后编译：`65520 B`（小于 STM32F072 的 128 KB Flash）。
3. 符号确认：`via_custom_value_command_kb` 为强符号 `T`，覆盖 QMK `via.c` 的弱回调；`via_qmk_rgb_matrix_command` 保留；未修改 `raw_hid_receive`。
4. QMK API 桩下的主机端测试覆盖了：有效前电量返回 `0xFF`、有效后返回真实电量、充电/链路/睡眠标志、错误 channel/value 返回 `0xFF`，以及链路模式改变后旧电量失效。
5. 完整刷写与回退验证结果见 `../docs/HARDWARE_TESTING.md`。

> 注意：扩展固件的 `QMK_BUILDDATE` 与旧固件不同，刷写后首次启动可能触发 VIA EEPROM magic 校验并重置动态键位、灯光和宏。刷写前保存配置，首次启动后用 Kick75 Control 导入恢复。本次实机刷写即出现了该重置，恢复后与备份完全一致。

## 应用补丁

1. 准备 NuPhy 官方源码和 QMK 编译环境（需要 `arm-none-eabi-gcc`、`git submodule`、Python 依赖及 QMK CLI）：

   ```bash
   git clone --branch nuphy-keyboards https://github.com/nuphy-src/qmk_firmware.git nuphy-qmk
   cd nuphy-qmk
   git submodule update --init --depth 1 lib/chibios lib/chibios-contrib lib/printf
   qmk setup
   ```

   参考日志中 `make` 首次运行会同步其余子模块；如果 `lib/printf` 被错误清空，可执行 `git -C lib/printf reset --hard HEAD`。

2. 先预览补丁：

   ```bash
   python3 firmware/apply.py /path/to/nuphy-qmk
   ```

3. 确认差异后写入并编译：

   ```bash
   python3 firmware/apply.py /path/to/nuphy-qmk --write
   qmk compile -kb nuphy/kick75/ansi -km via
   ```

4. 编译成功后核对目标键盘确为 **Kick75 QMK/VIA ANSI**，不要把此固件刷到 Kick75 NuPhyIO 版。

## 刷写与回退

进入 DFU：确认键盘为有线模式，拔掉 USB 数据线，按住左上角 **Esc** 不放再插回，继续按住约 2 秒后松开。设备出现 `0483:df11` 后，先把备份和编译产物放在仓库之外的个人目录：

```bash
# 1. 读取并保存键盘当前完整原厂 Flash（128 KB，只读上传）
sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:0x20000 -U /path/to/kick75-stock-backup.bin

# 2. 刷入你编译的扩展固件（测试环境 DFU 擦除+下载约 14 分钟，期间不要拔线）
sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:leave -D /path/to/nuphy_kick75_ansi_via.bin
```

刷写前同时在 Kick75 Control 中导出完整配置并保存在仓库之外。回退时将最后一条命令的 `-D` 文件换成第 1 步保存的原厂 Flash 备份，或用官方未修改源码编译的 stock `.bin`。刷写后若键盘仍停留在 `dfuMANIFEST`，拔掉 USB 线等 1 秒后正常插回（不要按 Esc）即可启动；如果 VIA 配置被重置，在软件中导入刷写前的配置备份。可选的 udev 规则安装在 `/etc/udev/rules.d/`，与仓库和备份分开管理。

## 源码回退

将 `rules.mk.kick75-control-backup`、`rf.c.kick75-control-backup` 恢复为原文件名，删除新增的 `kick75_via_status.c`，重新编译；或直接刷入你保存的原厂固件备份。刷写前备份 VIA 配置。

## 验证状态

本目录源代码已经过子代理独立审查、修正、在完整官方 QMK 树编译，并已实机刷写到测试用键盘验证：扩展状态通道返回有效电量/充电/USB 链路信息，原有键位、灯光、宏恢复后工作正常，旋钮方向映射也随新固件变为可用。完整记录见 `../docs/HARDWARE_TESTING.md`；Windows 和无线模式下的电池读数仍未验证。

## 许可证

- 桌面应用的原创代码、构建脚本与文档采用 **MIT License**（见仓库根目录 `LICENSE`）。
- `firmware/keyboards/` 下的 QMK/NuPhy 衍生文件与扩展补丁源码（`rules.mk` 和 `kick75_via_status.c`）按 **GPL-2.0-or-later** 发布，以兼容 QMK / NuPhy 上游许可；应用本补丁后编译出的固件同样按 GPL-2.0-or-later 分发。完整条款见 `../LICENSES/GPL-2.0-or-later.txt` 与 `../THIRD_PARTY_NOTICES.md`。`firmware/apply.py` 是原创补丁脚本，采用 MIT License。
