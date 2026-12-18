# 可选 Kick75 扩展固件（电量状态 + Caps / Agent 状态灯）

主软件的标准 VIA 功能**不需要**这个扩展。需要刷入本扩展的情况：

- 读取实时电量、充电、无线链路、系统开关和睡眠状态；
- 把原厂 Caps Lock 的侧灯指示移动到 **Caps 键背光**（默认青色），把右下角 5 颗侧灯让给 Agent 状态；
- 在右下角侧灯显示本地 AI Agent 任务状态（支持 OpenCode、Claude Code、Codex、dsh、WorkBuddy；仅 OpenCode 经真实 Agent 测试；支持 USB 有线，以及 2.4G 接收器 / 蓝牙无线 HID）。

原厂固件下软件无法读取电量，Caps Lock 仍会占用侧灯，也没有 Agent 状态灯。刷写前请先完整备份原厂固件与个人配置，备份文件保存在仓库之外。测试记录见 `../docs/HARDWARE_TESTING.md`。

## 安全边界

- 仅使用 VIA keyboard-level custom channel `0` 的既有和新增值（状态 `0x15`、Agent `0x16`），不覆盖 `via_custom_value_command()`、`raw_hid_receive()` 或原厂 RGB Matrix channel `3`。
- 不增加 RGB 控制副本；普通灯光仍走原厂 channel `3`。Caps 键指示使用 QMK RGB Matrix 的 advanced indicator 钩子覆盖索引 `44`；Agent 动画在 `side.c` 原厂侧灯刷新之后覆盖索引 `80–84`，空闲时不接管。
- 不改变 EEPROM 布局、默认睡眠参数、无线轮询或键位；Agent 状态只保存在 RAM 中并在超时后回到空闲。
- 不改变 RF/BLE 轮询或无线协议；仅把 `rf.c` 对主机 LED 字节的保留位掩码从 `0xf8` 放宽到 `0xe0`（允许 `0x01/0x04/0x08/0x10`，仍拒绝 `0x20` 以上保留位），并让状态有效标记同时记录对应连接模式。
- `apply.py` 默认只预览差异，明确加 `--write` 才修改 QMK 源码；它不会编译或刷写。
- 修改前为 `rules.mk`、`rf.c`、`side.c` 各保存一份 `.kick75-control-backup` 备份。

## 灯光含义

| 状态 | 代码 | 右下角 5 颗侧灯显示 |
| --- | --- | --- |
| 空闲 | 0 | 不接管，恢复原厂侧灯 / 电量 / RF / 系统开关 / 休眠指示 |
| 工作中 | 1 | 红色慢呼吸 |
| 执行工具 | 2 | 红色常亮 |
| 输出文字 | 3 | 黄色慢呼吸 |
| 等待确认 | 4 | 蓝色快呼吸 |
| 完成 | 5 | 绿色常亮（由桌面端维持设定时间，默认 10 秒） |
| 错误 | 6 | 红色快闪（停留时间由桌面端设置） |

Caps Lock 开启时，Caps 键对应的 RGB LED（索引 `44`）显示青色；亮度使用灯光页单独设置的 `1–255`（默认 `255`，保存到 `user_config.retain2`，不改 EEPROM 布局；旧 EEPROM 中该字节为 `0` 时按 `255` 处理）。该亮度不受主灯亮度影响；关闭 Caps Lock 后恢复原有灯效。USB 使用 QMK 的 `host_keyboard_led_state().caps_lock`，无线模式使用主机 LED 字节的 Caps 位 `0x02`。

## VIA 协议

### 状态查询 `0x15`（保持兼容）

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

只有 `rf.c` 接收到与当前 link mode 匹配的有效 RF 状态包后，电量才被标为有效，避免把启动默认值 100 当成真实读数；状态有效标记同时记录对应的 link mode，只有与当前 `dev_info.link_mode` 一致时才上报电量，不一致时作废并返回 `0xFF`，等下一个匹配状态包再恢复。状态有效标记用 `volatile` 修饰，以适配 RF/主循环与 VIA 回调之间的跨上下文访问。

### Agent 状态 `0x16`（USB 模式）

GET 请求 `[0x08, 0x00, 0x16, ...]`，响应从 `data[3]` 开始：

| 偏移 | 内容 |
| --- | --- |
| 0 | Agent 协议版本 `1` |
| 1 | 当前状态代码 `0–6` |
| 2 | flags：bit0 Caps 指示已移动到 Caps 键，bit1 支持无线 LED 位协议 |
| 3–4 | 保留为 `0` |

SET 请求 `[0x07, 0x00, 0x16, state]`，`state` 为 `0–6`，固件写回实际保存的有效状态；非 USB 模式下的 SET 会被忽略。状态仅保存在 RAM；USB 模式下桌面端约每 1 秒心跳一次，超过 **5 秒** 未收到更新（或切换连接模式、键盘重启）自动回到空闲，GET 也返回超时后的空闲状态。

### Caps 指示灯亮度 `0x17`

GET 请求 `[0x08, 0x00, 0x17, ...]`，响应从 `data[3]` 开始：

| 偏移 | 内容 |
| --- | --- |
| 0 | 协议版本 `1` |
| 1 | 当前亮度 `1–255` |
| 2 | 保留 `0` |

SET 请求 `[0x07, 0x00, 0x17, brightness]`，写入 `user_config.retain2` 并调用 `eeconfig_update_user_datablock()` 保存；`brightness` 允许 `1–255`（`0` 会被规范为 `1`），响应回显实际保存值。该设置在 USB 或无线连接模式下的 VIA 通道都可用，且与主灯亮度独立。

### 无线模式：主机 LED 字节（低 3 位符号序列）

无线模式不新增 RF/BLE 协议，只使用原厂标准键盘 LED 字节的低 3 位（`0x01`、`0x02`、`0x04`），不依赖 `0x08`/`0x10` 等高位：

| 位 | 含义 |
| --- | --- |
| `0x02` | 原厂 Caps Lock 位，保持不变 |
| `0x01`、`0x04` | 组合为 4 个符号 `0..3`（`0x00/0x01/0x04/0x05`） |

每个 Agent 状态用一个 3 符号循环表示，三个符号互不相同、循环相邻也不相同，因此每次报告都会产生符号变化并同时作为心跳：

| 状态 | 代码 | 符号循环（可任意循环移位） |
| --- | --- | --- |
| 空闲 | 0 | `0,1,2` |
| 工作中 | 1 | `0,1,3` |
| 执行工具 | 2 | `0,2,1` |
| 输出文字 | 3 | `0,2,3` |
| 等待确认 | 4 | `0,3,1` |
| 完成 | 5 | `0,3,2` |
| 错误 | 6 | `1,2,3` |

桌面端在状态非空闲时约每 **120 ms** 发送一个符号（循环发送该状态的三符号序列），并附带当前 Caps Lock 位；空闲时停止发送。每次切换状态时桌面端会选择一种循环移位，使新状态的首个符号不同于上一次发送的符号，因此固件总能在第一次新符号到达时就开始更新。固件每次检测到符号变化时写入 3 符号历史并刷新接触计时，将三个不同符号旋转到最小符号开头的规范形式后查表；只有**连续三个窗口**解出同一状态时才更新当前状态，因此单次系统 LED 报告（Num/Scroll 等）或状态切换时的过渡窗口不会误触发状态。超过 **1200 ms** 没有新的符号变化则回到空闲并清空历史；切换连接模式时也会清空历史、以当前 `rf_led` 符号作为起点，忽略旧通道残留。三符号协议可靠工作的前提是原厂 RF/BLE 模块至少转发低 3 位——这正是原厂固件 `rf.c` 原本检查的位范围。

`rf.c` 的掩码补丁额外放宽到 `0xe0`（允许但不使用 `0x08/0x10`），避免系统中 Compose/Kana LED 位使整个报告被丢弃；Agent 符号解码只使用 `0x01/0x04` 和 Caps `0x02`。无线模式无法查询固件能力，界面会提示确认已刷入本扩展固件。

## 实际编译验证（2026-12-17）

在 Linux x86_64 上使用 Arch 仓库的 `arm-none-eabi-gcc 16.2.0`、QMK CLI 1.2.0 和 NuPhy 官方仓库 `nuphy-src/qmk_firmware` 提交 `f1856912d603800eaca227ae2e1c5c8548fdf261` 完成：

1. 此前旧扩展固件 `65520 B`；首版含 Agent 状态灯固件 `66132 B`；修正闪烁、无线三位符号协议、Caps 亮度设置后的当前固件为 `66500 B`（ELF text `64510` + data `1972`，bss `14408`；仍远小于 STM32F072 的 128 KB Flash）。
2. 当前固件 SHA-256：`02abc448f4205a1f6a4cf946120b920eb29503e49fabf6f69c66cb1458dcc2b3`。
3. 符号确认：`via_custom_value_command_kb`、`rgb_matrix_indicators_advanced_kb` 均为强符号 `T`，分别覆盖 QMK 的弱回调；`via_qmk_rgb_matrix_command` 保留；未修改 `raw_hid_receive`、键位或 EEPROM 布局。
4. `apply.py` 的打补丁锚点在干净官方源码上均唯一匹配；补丁会同时放宽 `rf.c` 对 `rf_led` 的掩码（`0xf8` → `0xe0`），并在 `rules.mk`、`rf.c`、`side.c` 旁保存 `.kick75-control-backup`。
5. 独立子代理已审查第一版固件并指出无线掩码、数字雨场景 Caps 指示、状态超时/链路有效性等问题；已按结论修正并重新编译。最终实机结果见 `../docs/HARDWARE_TESTING.md`。

> 注意：扩展固件的 `QMK_BUILDDATE` 与旧固件不同，刷写后首次启动可能触发 VIA EEPROM magic 校验并重置动态键位、灯光和宏。刷写前保存配置，首次启动后用 Kick75 Control 导入恢复。此前实机刷写曾出现该重置，恢复后与备份完全一致。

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

`apply.py` 只接受未打补丁的干净 NuPhy QMK 源码（基准提交 `f1856912`）；如已应用旧版状态补丁，请重新检出干净源码后再应用本补丁。

## 刷写与回退

进入 DFU：确认键盘为有线模式，拔掉 USB 数据线，按住左上角 **Esc** 不放再插回，继续按住约 2 秒后松开。设备出现 `0483:df11` 后，先把备份和编译产物放在仓库之外的个人目录：

```bash
# 1. 读取并保存键盘当前完整原厂 Flash（128 KB，只读上传）
sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:0x20000 -U /path/to/kick75-stock-backup.bin

# 2. 刷入你编译的扩展固件（测试环境 DFU 擦除+下载约 14 分钟，期间不要拔线）
sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:leave -D /path/to/nuphy_kick75_ansi_via.bin
```

刷写前同时在 Kick75 Control 中导出完整配置并保存在仓库之外。回退时将最后一条命令的 `-D` 文件换成第 1 步保存的原厂 Flash 备份，或用官方未修改源码编译的 stock `.bin`。刷写后若键盘仍停留在 `dfuMANIFEST`，拔掉 USB 线等 1 秒后正常插回（不要按 Esc）即可启动；如果 VIA 配置被重置，在软件中导入刷写前的配置备份。udev 规则安装在 `/etc/udev/rules.d/`，与仓库和备份分开管理；Linux 下请运行更新后的 `packaging/linux/install-udev-rule.sh`，其中同时包含 USB Raw HID 与 2.4G 接收器键盘接口的权限规则。

## 源码回退

将 `rules.mk.kick75-control-backup`、`rf.c.kick75-control-backup`、`side.c.kick75-control-backup` 恢复为原文件名，删除新增的 `kick75_via_status.c`、`kick75_agent_light.c`、`kick75_agent_light.h`，重新编译；或直接刷入你保存的原厂固件备份。刷写前备份 VIA 配置。

## 验证状态

- 首版经独立子代理审查并修正，第一轮实机验证后继续修复了侧灯闪烁、Caps 亮度单独设置与 2.4G 无线传输；第二轮复审通过并刷写成功。
- 实机验证结论：USB 与 2.4G 模式下的 Caps 键指示、Caps 亮度设置、Agent 状态灯（无闪烁）及空闲恢复已由用户实测确认；蓝牙模式已实现但尚未实机测试；键位/宏/灯光/电量回归见 `../docs/HARDWARE_TESTING.md`。

## 许可证

- 桌面应用的原创代码、构建脚本与文档采用 **MIT License**（见仓库根目录 `LICENSE`）。
- `firmware/keyboards/` 下的 QMK/NuPhy 衍生文件与扩展补丁源码（`rules.mk`、`kick75_via_status.c`、`kick75_agent_light.c`、`kick75_agent_light.h`）按 **GPL-2.0-or-later** 发布，以兼容 QMK / NuPhy 上游许可；应用本补丁后编译出的固件同样按 GPL-2.0-or-later 分发。完整条款见 `../LICENSES/GPL-2.0-or-later.txt` 与 `../THIRD_PARTY_NOTICES.md`。`firmware/apply.py` 是原创补丁脚本，采用 MIT License。
