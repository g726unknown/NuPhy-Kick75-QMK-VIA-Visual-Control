# 可选 Kick75 扩展固件（2.4G 恢复、电量与 Caps / Agent 状态灯）

主软件的标准 VIA 功能**不需要**这个扩展。需要刷入本扩展的情况：

- 改善 2.4G 无线稳定性，避免长按时误入休眠，并在断线后自动尝试恢复；
- 读取实时电量、充电、无线链路、系统开关和睡眠状态；
- 把原厂 Caps Lock 的侧灯指示移动到 **Caps 键背光**（默认青色），把右下角 5 颗侧灯让给 Agent 状态；
- 在右下角侧灯显示本地 AI Agent 任务状态（支持 OpenCode、Claude Code、Codex、dsh、WorkBuddy；仅 OpenCode 经真实 Agent 测试；支持 USB 有线，以及 2.4G 接收器 / 蓝牙无线 HID）。

原厂固件下软件无法读取电量，Caps Lock 仍会占用侧灯，也没有 Agent 状态灯。刷写前请先完整备份原厂固件与个人配置，备份文件保存在仓库之外。测试记录见 `../docs/HARDWARE_TESTING.md`。

## 下载 v0.6.12 扩展固件

**仅适用于 NuPhy Kick75 QMK/VIA ANSI。** 请勿刷入 NuPhyIO 版、其他布局或接收器。升级桌面应用不会自动刷写。

- [Kick75.QMK.VIA.ANSI-0.6.12.bin](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/download/v0.6.12/Kick75.QMK.VIA.ANSI-0.6.12.bin) 是实机校验过的固件。先对照 [SHA256SUMS.txt](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/download/v0.6.12/SHA256SUMS.txt) 验证文件，再按[备份、刷写与回退说明](#刷写与回退)操作。刷写可能重置 VIA 配置。
- [对应源码包](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/download/v0.6.12/Kick75.QMK.VIA.ANSI-0.6.12-source.tar.gz) 已应用补丁并包含所需的四个子模块。解压后按包内 README 编译即可。若要从干净的官方仓库开始，请参阅[应用补丁](#应用补丁)。

## 开发版与发布文件

开发版的电量查询会检查当前状态包中的原始电量。超过 100 的样本返回未知，原厂的充电显示逻辑仍用于正常样本。当前模式下连续 2 秒未收到匹配的状态包时，电量和充电标记失效。以上更改需要重新编译和刷入固件，已发布的 0.6.12 二进制文件没有改变。

发布前从源码包重建并核对二进制，更新版本号、`SOURCE.md` 中的工具链、日期及哈希和 `prebuilt/SHA256SUMS.txt`。在仓库根目录执行以下命令保存该版本对应的构建输入。CI 仅在发布包含固件的标签时比对清单，防止将旧二进制与后续补丁一起发布。该清单不能代替重建验证。

```bash
version=$(node -p 'require("./package.json").version')
bash firmware/release-inputs.sh > "firmware/prebuilt/Kick75.QMK.VIA.ANSI-$version.bin.inputs"
```

## 逐键消抖（开发版）

当前源码为 Kick75 QMK/VIA ANSI 启用 QMK 的 `sym_eager_pk`，消抖时间为 **5 ms**。已发布的 v0.6.12 固件仍沿用 NuPhy 源码的 0 ms 设置。

按下或松开时，固件立即上报首次变化，随后 5 ms 内过滤同一按键的抖动，不影响其他键。窗口结束时若该键状态已变，固件会补报当前状态。因此极短的点按可能延后上报松开。消抖在键盘矩阵扫描时生效，覆盖 USB、2.4G 和蓝牙。

主机模拟使用 NuPhy 基准提交中的消抖代码，覆盖按下和松开时的抖动、同一行多键交替、短按松开和再次按下。2026-12-28 开发版已完成 QMK/VIA 编译、[实机刷写和完整 Flash 读回校验](../docs/HARDWARE_TESTING.md#2026-12-28-开发版刷写与校验)。消抖时序由模拟测试验证，有线和 2.4G 模式下的实际重复输入与快速连按仍待测试。

## 2.4G 游戏中失去响应

**修订版已刷入一把 Kick75 QMK/VIA ANSI，Flash 读回校验通过，USB VIA 配置已恢复并核对一致。2.4G 游戏场景仍待实测。** 原厂实现按一次读取到的数据处理一帧，在校验前清除失联计数，串口写入也可能一直等待。仅有 ACK、状态包破损、发送队列堵塞或长按时未刷新活动计时，都可能影响恢复。这些是源码审查和模拟测试覆盖的故障路径，实际游戏故障的根因仍未确认。

| 场景 | 固件处理 |
| --- | --- |
| UART 拆包、粘包或噪声 | 每次最多读 64 字节，分别处理短 ACK 和带长度、校验和的数据帧。残帧停顿 12 ms 后尝试重新定位帧头。仅启动读取配置时接受 `READ_DATA`。 |
| 2.4G 状态消失或发送堵塞 | 写入改用 ChibiOS 有限等待（队列等待参数 3 ms）。约 1.6 秒未收到当前模式的有效状态，或持续无法写完，触发恢复。仅收到 ACK 或其他模式的状态不会延后超时。普通键报、NKRO 键报分别跟踪写入失败，短状态命令成功不会清除此类故障。 |
| 模块持续报告未连接 | 近期有输入或仍按住键时，断线约 2 秒后发送 `SET_LINK`，仍活跃且再过约 4 秒仍未连接时复位一次。复位后若仍在操作且模块持续回报断线，每隔 15 秒重发一次 `SET_LINK`。退出配对后重新检测失联。 |
| 复位与重连 | 拉低无线模块复位脚，在复位期间重启主控 USART1 并清空队列，恢复原厂 460800 8E1 设置后重选 2.4G。复位间隔至少 15 秒。重新连接后补发当前 8 字节普通键报和 16 字节 NKRO 键报，包括离线时松开的键。 |
| 长按与空闲 | 2.4G 下每个 10 ms 计时周期检查按键矩阵。长按维持周期补报，避免触发空闲睡眠。松开后继续使用原厂空闲计时。睡眠、拨档初始化和配对期间有保护，配对状态允许最长 120 秒无回包。 |
| 蓝牙与 USB | 共用 UART 收发和状态解析。新增的重连、串口重启和补报只在 2.4G 运行。蓝牙保留原厂丢包计数与复位流程。无线未连接时 Agent 让出侧灯并清除符号历史。 |

恢复检查沿用原厂约 200 ms 的轮询周期。复位会短暂停顿，不能补回断线期间已经按下又松开的击键。如果模块持续回报已连接且串口写入正常，固件无法单凭这些信号判断接收器或主机是否收到输入。

原厂 `host.c` 在驱动分发前无参数调用鼠标、媒体键和系统键的串口函数，原厂 Kick75 实现却需要报告指针。本补丁把这三个无参数入口改为空操作，实际报告只由 `rf_driver.c` 携带正确的参数转发。改动局限于 Kick75 ANSI，未修改公共 QMK 代码。

## 修改范围

- 仅使用 VIA keyboard-level custom channel `0` 的既有和新增值（状态 `0x15`、Agent `0x16`、Caps 亮度 `0x17`），不覆盖 `via_custom_value_command()`、`raw_hid_receive()` 或原厂 RGB Matrix channel `3`。
- 不增加 RGB 控制副本；普通灯光仍走原厂 channel `3`。Caps 键指示使用 QMK RGB Matrix 的 advanced indicator 钩子覆盖索引 `44`；Agent 动画在 `side.c` 原厂侧灯刷新之后覆盖索引 `80–84`，空闲时不接管。
- 不改变 EEPROM 布局、默认睡眠参数、无线轮询或键位；Agent 状态只保存在 RAM 中并在超时后回到空闲。
- 保留原厂无线帧格式，把 `rf.c` 对主机 LED 字节的保留位掩码从 `0xf8` 放宽到 `0xe0`（允许 `0x01/0x04/0x08/0x10`，仍拒绝 `0x20` 以上保留位），并让状态有效标记同时记录对应连接模式。
- `apply.py` 默认只预览差异，明确加 `--write` 才修改 QMK 源码；它不会编译或刷写。
- 修改前为 `keyboard.json`、`rules.mk`、`rf.c`、`rf_driver.c`、`side.c`、`ansi.c`、`sleep.c` 各保存一份 `.kick75-control-backup` 备份。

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
| 1 | flags：bit0 状态有效、bit1 充电、bit2 充电动画、bit3 链路已连接、bit4 睡眠启用、bit5 支持 VIA 配置重置（仅在编译时启用 VIA_EEPROM_ALLOW_RESET） |
| 2 | 电量 0–100；开发版在无有效 RF 状态或电量样本无效时为 `0xFF` |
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

## v0.6.12 验证记录（2026-12-27）

- 从 NuPhy 官方 `nuphy-keyboards` 分支的干净提交 `f1856912d603800eaca227ae2e1c5c8548fdf261` 开始。预览未修改文件，写入差异与预览一致，六份备份与原文件逐字节一致。测试还验证了脚本会拒绝覆盖本地修改和重复安装。
- Linux x86_64、QMK CLI 1.2.0、`arm-none-eabi-gcc 16.2.0` 完整编译 `nuphy/kick75/ansi:via` 通过。此次 `nuphy_kick75_ansi_via.bin` 为 **68056 B**，SHA-256 为 `df65303305b68de9ad67e259a921e4ac89c187b2be6df799486640392d685950`。ELF 的 text / data / bss 分别为 66066 / 1972 / 14408 B。构建日期或工具链变化可能改变校验值。
- 确认 ELF 中 `via_custom_value_command_kb`、`rgb_matrix_indicators_advanced_kb` 为强符号，保留 `raw_hid_receive`、`via_qmk_rgb_matrix_command` 和 `rf_host_driver`。未修改键位、宏、旋钮映射或 EEPROM 布局。
- 独立复审通过。旧候选 `d537ce2a` 已由 `df653033` 取代。复测覆盖持续失联、配对退出、错通道与有效状态同时到达、按键报告部分写入和媒体键、系统键、鼠标分发。
- 主机 C 模拟和集成测试通过，包括断线时松键、长按 370 秒、只收不发、睡眠唤醒、错通道、配对、计时回绕、Agent 和电量。详见[测试记录与实机检查项](../docs/HARDWARE_TESTING.md)。实际无线时序及游戏中失联恢复仍待验证。

> 注意：扩展固件的 `QMK_BUILDDATE` 与旧固件不同，刷写后首次启动可能触发 VIA EEPROM magic 校验并重置动态键位、灯光和宏。刷写前保存配置，首次启动后用 Kick75 Control 导入恢复。此前实机刷写曾出现该重置，恢复后与备份完全一致。

## 应用补丁

在本项目根目录运行以下命令。需要 Git、Make、主机 C 编译器、Python 3、ARM GCC 及 Newlib。示例使用单独的 QMK 目录和虚拟环境。

```bash
QMK_DIR="$(mktemp -d)/nuphy-qmk"
git clone --branch nuphy-keyboards https://github.com/nuphy-src/qmk_firmware.git "$QMK_DIR"
git -C "$QMK_DIR" checkout --detach f1856912d603800eaca227ae2e1c5c8548fdf261
git -C "$QMK_DIR" submodule update --init --depth 1 lib/chibios lib/chibios-contrib lib/printf lib/lufa
python3 -m venv "$QMK_DIR/../venv"
source "$QMK_DIR/../venv/bin/activate"
python3 -m pip install qmk==1.2.0 -r "$QMK_DIR/requirements.txt"
export QMK_HOME="$QMK_DIR"

# 只运行 RF 模拟可省略最后的路径参数。提供路径时在临时目录中应用补丁，运行逐键消抖和集成测试。
python3 firmware/tests/run.py "$QMK_DIR"
python3 firmware/apply.py "$QMK_DIR"
```

核对预览后写入并构建。脚本核对七个目标文件的内容，不会自动合并旧补丁。已有修改时请另备干净源码。

```bash
python3 firmware/apply.py "$QMK_DIR" --write
make -C "$QMK_DIR" -j6 nuphy/kick75/ansi:via SKIP_GIT=yes
arm-none-eabi-size "$QMK_DIR/.build/nuphy_kick75_ansi_via.elf"
sha256sum "$QMK_DIR/nuphy_kick75_ansi_via.bin"
```

`SKIP_GIT=yes` 跳过 QMK 自动同步其余子模块，版本头中的 Git 字段显示为 `NA`。上面已显式检出所需的四个子模块，包括 USB HID 头文件所在的 LUFA。产物只适用于 **Kick75 QMK/VIA ANSI**，不可用于 NuPhyIO 版。以上步骤不会刷写键盘。

## 刷写与回退

进入 DFU：确认键盘为有线模式，拔掉 USB 数据线，按住左上角 **Esc** 不放再插回，继续按住约 2 秒后松开。设备出现 `0483:df11` 后，先把备份和编译产物放在仓库之外的个人目录：

```bash
# 1. 读取并保存键盘当前完整原厂 Flash（128 KB，只读上传）
sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:0x20000 -U /path/to/kick75-stock-backup.bin

# 2. 刷入发布版（自行编译时换成实际产物路径）。测试环境曾耗时约 14 分钟，期间不要拔线
sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:leave -D /path/to/Kick75.QMK.VIA.ANSI-0.6.12.bin
```

刷写前同时在 Kick75 Control 中导出完整配置并保存在仓库之外。回退时将最后一条命令的 `-D` 文件换成第 1 步保存的原厂 Flash 备份，或用官方未修改源码编译的 stock `.bin`。刷写后若键盘仍停留在 `dfuMANIFEST`，拔掉 USB 线等 1 秒后正常插回（不要按 Esc）即可启动；如果 VIA 配置被重置，在软件中导入刷写前的配置备份。udev 规则安装在 `/etc/udev/rules.d/`，与仓库和备份分开管理；Linux 下请运行更新后的 `packaging/linux/install-udev-rule.sh`，其中同时包含 USB Raw HID 与 2.4G 接收器键盘接口的权限规则。

## 源码回退

可以直接在另一份干净的官方源码上重新编译。若需原地恢复，将 `keyboard.json`、`rules.mk`、`rf.c`、`rf_driver.c`、`side.c`、`ansi.c`、`sleep.c` 旁的 `.kick75-control-backup` 文件分别恢复为原文件名，移除补丁新增的 `kick75_via_status.c`、`kick75_agent_light.c`、`kick75_agent_light.h`、`kick75_rf.c`、`kick75_rf.h`，再重新编译。

## 历史实机记录

2026-12-17 的 66500 B 版本已由用户确认 USB 与 2.4G 下的 Caps 指示、亮度、Agent 侧灯及空闲恢复。该版本不含本次 RF 恢复代码。蓝牙尚未实机测试。历史校验值与刷写记录见[硬件测试文档](../docs/HARDWARE_TESTING.md)。

## 许可证

- 桌面应用的原创代码、构建脚本与文档采用 **MIT License**（见仓库根目录 `LICENSE`）。
- `firmware/keyboards/` 下的 QMK/NuPhy 衍生文件与扩展补丁源码（`rules.mk`、`kick75_via_status.c`、`kick75_agent_light.c`、`kick75_agent_light.h`、`kick75_rf.c`、`kick75_rf.h`）按 **GPL-2.0-or-later** 发布，以兼容 QMK / NuPhy 上游许可；应用本补丁后编译出的固件同样按 GPL-2.0-or-later 分发。完整条款见 `../LICENSES/GPL-2.0-or-later.txt` 与 `../THIRD_PARTY_NOTICES.md`。`firmware/apply.py` 是原创补丁脚本，采用 MIT License。
