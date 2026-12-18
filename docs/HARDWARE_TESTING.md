# 实机与平台验证记录

本文件区分自动化测试、真实读取、真实写入和固件刷写，避免把未验证的兼容性写成结论。文档不包含个人键位、宏内容、本机用户名或设备专属备份文件。

## 实机环境与结果（2026-12-15 至 2026-12-16）

测试平台：Linux x86_64，Electron 33.4.11，USB 有线连接。

被测设备：`NuPhy Kick75 QMK/VIA`，VID `0x19F5`，PID `0x32D5`，Raw HID Usage Page `0xFF60`、Usage `0x61`。主控 `STM32F072`，系统 DFU Bootloader `0483:DF11`。

### 原厂固件阶段（刷写前）

| 项目 | 状态 | 实际结果 |
| --- | --- | --- |
| TypeScript 类型检查 | 通过 | `tsc --noEmit` 无错误 |
| 界面布局重叠修复 | 通过 | KLE `y` 偏移延续到后续行后，1280×860 窗口实测 81 键两两无重叠；数字行与字母行首列间距 5px，行距 60px（旧实现重叠约 8.5px） |
| 单元测试 | 通过 | 5 个测试文件，28 项测试全部通过（含布局防重叠回归测试） |
| Electron 界面演示模式 | 通过 | 连接、改键、灯光、宏保存、导出、设备页流程正常，页面无异常 |
| 实机扫描与识别 | 通过 | 使用真实 `node-hid` 发现 `NuPhy Kick75`，VID/PID 与 Raw HID 匹配 |
| 实机协议与层数 | 通过 | VIA 协议 `12`，`8` 个动态键位层 |
| 全量只读读取 | 通过 | 读取 8 层键位、灯光、16 个宏槽位并保存完整配置备份 |
| 原厂旧固件旋钮旋转映射 | 旧固件不支持 | `GET_ENCODER (0x14)` 返回 `0xFF`；软件安全降级，不阻塞连接。旋钮按下为矩阵 `0,16`，仍可编辑。重建扩展固件后该功能已可用，见下文 |
| 8 位键码写入/读回/恢复 | 通过 | 第 0 层矩阵 `1,1`：`KC_1` → `KC_Z` → 恢复 `KC_1` |
| 16 位高级键码写入/读回/恢复 | 通过 | 同一键：`MO(5)` (`0x5225`) 写入并读回，界面识别，恢复为 `KC_1` |
| 灯光效果/亮度/速度/颜色写入 | 通过 | `effect 1`、亮度请求 `80`、速度 `120`、`#00FF00`（HSV `85,255`）写入并读回 |
| QMK 亮度量化处理 | 已修正 | 亮度请求 `80` 时硬件读回 `79`；软件接受 ±2 量化误差并显示真实读回值，恢复后仍精确回到基线 |
| 宏写入与读回 | 通过 | 16 槽位、缓冲区 `2411` 字节；M0 写入 `hi{50}{KC_A}` 后读回一致；保存前自动生成完整备份 |
| 宏与键位恢复 | 通过 | 测试后将键位、灯光、宏恢复到测试前状态，全量比对一致 |

### 扩展固件编译、审查与刷写阶段

| 项目 | 状态 | 实际结果 |
| --- | --- | --- |
| 子代理代码审查 | 通过后修正 | 审查结论“修正后可刷写”。必须修复项：非 VIA 构建中静态序列号变量未使用会触发 `-Werror`，已移入 `#ifdef VIA_ENABLE`。另将跨上下文状态标记改为 `volatile`，并在链路模式变化后作废旧电量直到收到新的有效 RF 状态包 |
| Dispatcher 与符号核对 | 通过 | 实际编译后 `via_custom_value_command_kb` 为强符号 `T`（覆盖 `quantum/via.c` 的 weak 回调）；原厂 `via_custom_value_command` 仍负责 RGB 通道 3，`via_qmk_rgb_matrix_command` 保留；未修改 `raw_hid_receive`、键位或 EEPROM 布局 |
| 回包协议验证 | 通过 | 用 QMK API 桩在主机端运行 C 处理函数：响应从 `data[3]` 起为版本 2、flags、电量、chargeRaw、link、wireless、sys、RF/BLE 通道、sleep、16-bit 小端序列号、32-bit 小端 uptime，与 `src/shared/via-protocol.ts` 的 `getStatus()` 完全对应；非目标 channel/value 返回 `0xFF` |
| 官方 stock 固件编译 | 通过 | NuPhy `nuphy-src/qmk_firmware@f1856912` 未修改源码，`arm-none-eabi-gcc 16.2.0`，产物 `65304 B`；SHA-256 `b81139c4d063bcf94b3a17b72cbac04006d69b28272ad02f5f6b9ce8f3c29034` |
| 扩展固件编译 | 通过 | 同一官方源码应用 `firmware/apply.py` 后编译，产物 `65520 B`（小于 STM32F072 的 128 KB Flash）；SHA-256 `f98e216aca0aa0468487451037b6c927490b345fbd7862843fc2ad8f7ebfdcf2` |
| 当前键盘原始 Flash 备份 | 通过（文件不公开） | 刷写前通过 DFU 从测试键盘读取完整 `131072 B`（128 KB）原始 Flash，向量表 SP 与 Reset 均有效；设备专属备份与个人配置只保存在本地，不随仓库发布 |
| 扩展固件刷写 | 通过 | `sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:leave -D <扩展固件.bin>` 报告 `File downloaded successfully`。测试环境 STM32 DFU 擦除+写入耗时约 14 分钟，期间持续有进度，不应中断 |
| 首次启动与 VIA 重置 | 已处理 | 刷写后重启键盘重新枚举为 `19f5:32d5`。新固件启动时 VIA EEPROM magic 校验导致动态键位/灯光/宏回到默认（与审查提示一致）；立即用刷写前保存的私有配置备份恢复，读回与备份完全一致 |
| 扩展状态通道 | 通过 | 连接后 `firmwareExtension: true`，`getStatus()` 返回 `statusValid: true, batteryKnown: true, battery: 100, charging: true, chargeRaw: 3, linkMode: 4 (USB), systemMode: windows, sleepEnabled: true`，序列号与 uptime 持续递增；顶部在连接完成时即显示电量 |
| 旋钮方向映射 | 新固件可用 | 官方源码重建的固件开放了 VIA Encoder Map：8 层均读出顺时针 `0x00A9 (音量 +)`、逆时针 `0x00AA (音量 -)`；第 0 层顺时针改写为 `0x0004` 后读回成功并恢复 `0x00A9`，8 层与测试前一致。界面旋钮目标选项可显示并读取当前功能 |
| 刷后设备页与 UI | 通过 | 设备页显示“电池 100% · 充电中”“键盘链路 USB 有线 / USB 有线连接”；连接后自动重试状态读取，顶部在连接完成时即显示电量；无页面错误 |
| 最终 AppImage（含刷后 UI 修复） | 通过 | 使用 `--appimage-extract-and-run` 启动（测试环境不需要 `--no-sandbox`）连接已刷写键盘：扩展启用、电量/充电显示正确、旋钮方向界面可用 |
| EEPROM 重置按钮 | 跳过 | 未执行软件内的 EEPROM 重置功能 |
| Windows 安装器/便携包 | 未在本机验证 | Linux 上完整 NSIS/便携打包需要 Wine，本机未安装；已用 `dist:win:zip` 生成免安装 zip，并移除宿主 `node-hid` 构建以回退到 `win32` N-API 预编译文件。GitHub Actions 工作流在 `windows-latest` 上构建安装器 |
| Windows Raw HID 实机 | 未验证 | 不用 Linux 结果代替 Windows 实机结论 |

## 测试中确认的协议细节

1. **原厂旧固件不开放 VIA 动态旋钮读取。** `GET_ENCODER (0x14)` 回包首字节为 `0xFF`，不是设备断开。软件只在确认该指令 unsupported 时降级；重建官方源码并刷入后，`GET_ENCODER` / `SET_ENCODER` 均正常，界面会自动启用旋钮旋转目标。
2. **亮度写入会被 QMK 量化。** VIA 亮度滑块经过 `RGB_MATRIX_MAXIMUM_BRIGHTNESS` 缩放，请求 `80` 可合法读回 `79`。软件只对亮度允许 ±2 量化误差并采用真实读回值，其它灯光字段仍要求相等。
3. **旋钮按下仍是普通矩阵键。** 矩阵 `0,16` 位于第 0 层且有真实键码，可像普通键一样改键；旋转方向映射通过 Encoder Map 指令独立管理。
4. **键盘布局的 KLE `y` 偏移延续到后续行。** 旧解析只偏移数字行导致其向下压住字母行约 0.25 键位；修复后行坐标为 `0 / 1.25 / 2.25 / 3.25 / 4.25 / 5.25`，并增加单元测试与 DOM 矩形检查。
5. **测试环境不需要 `--no-sandbox`。** 缺少 `libfuse2` 时只需 `--appimage-extract-and-run`；实测用该参数即可正常启动。
6. **STM32 DFU 写入耗时异常长。** 测试环境实测擦除和下载合计约 14 分钟（`dfu-util` 进度仍持续前进）；期间不能拔线或中断。后续恢复原厂固件预计同样较慢，建议插稳数据线并预留时间。
7. **2.4G 接收器不提供 VIA Raw HID。** 实测接收器 `19f5:3247` 只有键盘/复合 HID 与厂商接口（Usage Page `0xFF51`、Usage `0x74`），没有 `0xFF60/0x61` Raw HID 接口，因此配置功能需使用 USB 有线模式。

## Linux 权限记录（2026-12-17 更新）

- 项目最初只安装 `TAG+="uaccess"` 的 udev 规则。`udevadm info` 能看到标签，但部分登录会话不会自动把 ACL 写入 `/dev/hidraw*`；在测试环境重启后问题复现，连接报错 `Failed to open a device with path '/dev/hidrawN'`。
- 已将 `packaging/linux/install-udev-rule.sh` 改为在 `uaccess` 之外同时设置 `MODE="0660"` 和 `GROUP="uucp"`（自动选择当前用户所在的 `uucp` / `plugdev` / `dialout` 系统设备组，找不到则回退主组），并将匹配收窄到接口 01。规则使用 `60-persistent-hidraw.rules` 设置的 `ENV{ID_USB_INTERFACE_NUM}=="01"` 判断接口，而没有使用 `ATTRS{bInterfaceNumber}`：同一条规则中的多个 `ATTRS{}` 必须匹配同一个父设备，而 `idVendor`/`idProduct` 在 USB 设备父节点、`bInterfaceNumber` 在 USB 接口父节点，混用会导致规则无法匹配。该混用问题曾导致重启后有线 Raw HID 节点退回 `root:root 0600`；修复后执行 `udevadm trigger --action=change --subsystem-match=hidraw`，节点自动变为 `root:uucp 0660`。
- 设备枚举顺序变化会改变节点名（后续启动中有线 Raw HID 为 `/dev/hidraw4`，2.4G 接收器键盘接口为 `/dev/hidraw12`），因此规则始终按 VID/PID/接口号匹配，不依赖固定节点名。
- 2026-12-17 为 Agent 状态灯的无线通道新增 2.4G 接收器规则：`19f5:3247` 的键盘接口（USB interface 00）。安装更新后的脚本后，该节点自动为 `root:uucp 0660`，普通用户可通过 `os.open(..., O_RDWR)` 及 `node-hid HIDAsync.open` / `write([reportId, ledByte])` 成功写入；接收器其他接口仍保持 `root:root 0600`。
- 同时新增蓝牙 HID 键盘接口规则（HID 总线 `0005`、厂商 `19F5`、`HID_NAME` 含 `NuPhy*Kick75*`），同样授予 `root:uucp 0660`；该规则的匹配属性需在键盘切到蓝牙模式后实机确认。
- 如果机器上仍是旧规则，重新运行 `sudo sh packaging/linux/install-udev-rule.sh` 即可覆盖，无需手动 `chgrp`/`chmod`。

## Agent 状态灯与 Caps 键指示灯扩展（2026-12-17）

| 项目 | 状态 | 实际结果 |
| --- | --- | --- |
| 固件独立子代理审查 | 通过后修正 | 首次审查发现 `rf.c` 的 `0xf8` LED 掩码会丢弃 `0x08/0x10` 位、数字雨等非分块灯效会跳过 Caps 键覆盖、USB 超时后的 GET/SET 语义、状态有效标记未绑定 link mode、切换链路时旧翻转位残留、热循环重复写入、用户高级指示钩子被覆盖等问题。均已修正并由同一子代理复核；复核指出的“链路切换时旧 toggle 位”问题也已改为以当前位初始化并等待新的翻转沿 |
| 固件编译 | 通过 | 同一官方 QMK 提交 `f1856912`，`arm-none-eabi-gcc 16.2.0`、QMK CLI 1.2.0；新固件 `66132 B`（ELF text `64142` + data `1972`，bss `14408`），SHA-256 `623f3535dd5f0f60c586b1a8f16551b40e5f908efccaa2571de578cc1d038297`；强符号 `via_custom_value_command_kb`、`rgb_matrix_indicators_advanced_kb` 已确认 |
| 桌面端测试 | 通过 | TypeScript 类型检查通过；7 个测试文件、40 项测试全部通过（新增 Agent 状态机/无线位编码、HID LED 报告描述符解析、VIA `0x16` 命令测试） |
| OpenCode 插件（V2.5.1） | 通过 | 插件安装到 `~/.config/opencode/plugins/kick75-control.js`，OpenCode 热加载成功；本地事件日志只包含生命周期类型、会话/请求标识与时间戳，不含提示词、回复或工具参数。CDP 实测桌面端能读取事件并将自动状态切到“执行工具”（同时有 2 个活跃会话）；手动预览与恢复自动状态流程正常 |
| Claude Code / Codex / dsh / WorkBuddy 接入 | 已实现，未实机验证 | 按各自 hooks 协议生成桥接脚本并合并配置（保留既有配置、幂等、损坏配置拒绝覆盖）；使用合成 hook 载荷验证事件状态机、日志脱敏与安装流程。当前环境未安装这些 Agent，未做真实端到端验证，仅 OpenCode 经过真实 Agent 实测 |
| 旧固件兼容 | 通过 | 在尚未刷入新版固件的键盘上，桌面端正确显示“不支持（需刷固件）”及 `需刷新版固件`，不会误发 Agent 状态；状态/配置功能不受影响 |
| 2.4G 接收器权限与 HID 描述符 | 通过 | 新 udev 规则授权 `19f5:3247` 的 USB 接口 00 后，节点为 `root:uucp 0660`；解析报告描述符得到键盘 LED 输出报告 Report ID `0`（1 字节，5 个 LED 位 + 3 补齐位）；普通用户通过 `node-hid HIDAsync.open` + `write([0, 0])` 成功写入 2 字节。接口 01/02 仍保持 `root:root 0600` |
| 固件刷写 | 通过 | 使用 `sudo dfu-util -d 0483:df11 -a 0 -s 0x08000000:leave -D backups/kick75-control-agent-light-20261217.bin` 刷入；显式匹配 STM32 DFU，未选择同时接入的其他 DFU 设备；日志确认 `Download done`、`File downloaded successfully`、`FLASH_EXIT=0`。刷后停在 `dfuMANIFEST`，按要求拔掉键盘 USB 等 1 秒后正常插回，重新枚举为 `19f5:32d5` |
| 刷后固件协议 | 通过 | 直接通过 Raw HID 验证：`GET 0x16` 返回 `version=1, state=0, flags=0x03, reserved=0`；写入状态 `1→2→3→4→5→6→0`，每次响应与 GET 读回一致；写入 `1` 后等待 5.6 秒，GET 回落为 `state=0`（USB 心跳超时）；旧状态 `GET 0x15` 仍为版本 2，返回 `battery=100, chargeRaw=3, linkMode=4, rfState=4, sysState=0xA1, sleep=1, flags=31` |
| 刷后配置恢复 | 通过 | 刷写前已把当前配置保存到仓库之外；刷后通过新版 AppImage 恢复并逐项比对：8 层键位、8 层旋钮映射、16 槽宏、灯光 effect/speed/hue/saturation 完全一致，亮度读回在量化容差内 |
| 新版 AppImage 与协议识别 | 通过 | AppImage 使用 `--appimage-extract-and-run` 启动成功；连接后识别 `agentLightSupported: true`、`agentCapsOnCapsKey: true`；Agent 页显示“支持新协议”“已移动到 Caps 键（青色）”，无线能力标志存在；手动预览“等待确认”后界面显示与读回一致，恢复自动后回到当前 OpenCode 任务状态（当时为“执行工具”），无错误提示 |
| 第二轮固件刷写 | 通过 | 刷入 `backups/kick75-control-agent-light-20261217-v2.bin`（`66500 B`，SHA-256 `02abc448f4205a1f6a4cf946120b920eb29503e49fabf6f69c66cb1458dcc2b3`）；`dfu-util -d 0483:df11` 报告 `File downloaded successfully`；同样经过手动拔插退出 `dfuMANIFEST` 并重新枚举 |
| 第二轮固件协议（USB） | 通过 | 原始 HID 验证：首轮初始化 `state=0`；状态 0–6 写入/读回全部一致；写入 1 后等待 5.6 秒读回 0（USB 超时）；状态 `0x15` 仍为版本 2 且速率字段正常；Caps 亮度 `0x17` 初始 255，SET 200 后 GET 200，SET 255 后 GET 255；旧固件兼容返回不支持的路径已由单元测试覆盖 |
| Caps 亮度设置与 UI | 通过 | 刷后配置恢复一致；新版 AppImage 灯光页显示“Caps 指示灯”卡片，滑杆 1–255、初值 255；通过 CDP 将滑杆改为 220 再恢复 255，界面无错误提示；用户实测 Caps 键指示灯明显更亮且可调 |
| Agent 侧灯闪烁修复 | 通过（用户实测） | 第二版固件在 USB 模式下侧灯稳定显示当前状态，不再快速闪烁；Agent 页手动预览各状态正常 |
| 2.4G 模式 Agent 与 Caps | 通过（用户实测） | 第二版固件 + 新桌面端下，切换键盘到 2.4G 后 Agent 侧灯能正常工作，Caps 键指示正常；桌面端通过 `link_mode` 切换无线通道并使用低 3 位符号序列协议 |
| 蓝牙模式无线 Agent / Caps | 未测试 | 协议、主机蓝牙目标过滤和 Linux 蓝牙 udev 规则已实现，但用户未切到蓝牙模式验证；蓝牙 PID/udev 匹配属性仍需实机确认 |
| Windows / 无线电池读数 | 未验证 | 继续保留原有 Windows 未实机验证与无线模式电量未验证说明 |

### 第一轮实机反馈与修复（2026-12-17）

第一版固件（`66132 B`）的实机验证结果：Caps 键指示灯与 USB Agent 状态可工作，但发现三项问题，已修正并进入第二轮审查：

1. **Agent 侧灯快速闪烁**：Agent 渲染有 10 ms 计算节流，节流跳过的循环里 `side.c` 原厂侧灯/电量/RF 函数仍会写入侧灯，导致同一缓冲中 Agent 颜色与原厂颜色交替。修复为“颜色按 ≤10 ms 更新缓存，但每个 housekeeping 循环都写回 5 颗侧灯”，保证原厂写入后总被 Agent 颜色覆盖。
2. **Caps 键指示灯太暗**：原固定颜色 `(0,128,128)` 只有半亮度。新增 `0x17` 配置命令和灯光页“Caps 指示灯亮度”滑杆（`1–255`，默认 `255`），单独控制 Caps 键亮度且不受主灯亮度影响；持久化到既有未使用的 `user_config.retain2` 字节（EEPROM 布局不变，既有 `0` 按默认 `255` 处理）。
3. **2.4G 模式 Agent 不工作**：两个原因并修复：
   - 键盘插着 USB 进入 2.4G 时 VIA/USB 仍可枚举，桌面端误以为应走 USB 通道；现在桌面端轮询 `0x15` 状态中的 `link_mode`，为 `0/1–3` 时切换到 2.4G / 蓝牙 HID 通道，并按模式选择对应目标。
   - 无线协议改为只使用原厂低 3 个 LED 位（Num/Caps/Scroll）：Caps 位保留 `0x02`，其余两位组成 4 个符号，每个状态用 3 个互不相同符号的循环表示；固件按规范旋转查表并要求连续 3 个窗口一致才更新，1200 ms 无符号变化回空闲。桌面端约每 120 ms 发送一个符号，并缓存 Caps 状态（每 500 ms 异步刷新）避免阻塞。
   - 补充：无线传输分辨率按 HID 总线（USB/蓝牙）判定目标，Linux 上可正确区分有线键盘接口、2.4G 接收器和蓝牙 HID；蓝牙接口仍需实机确认 PID/权限。

第二轮固件编译产物：`66500 B`（SHA-256 `02abc448f4205a1f6a4cf946120b920eb29503e49fabf6f69c66cb1458dcc2b3`）。独立子代理复审确认协议、EEPROM 与编译结果一致并认为可刷写；主机侧指出的 Caps 状态阻塞、无线目标传递、蓝牙过滤和重复提交问题也已修复。第二轮已刷写成功并恢复配置；用户实测确认 USB 下侧灯不再闪烁、Caps 指示灯亮度可调且明显变亮、2.4G 模式下 Agent 状态灯与 Caps 指示正常；蓝牙模式未测试。

## 仍需在真实设备上确认的部分

- 物理按键改键后的实际打字效果、宏绑定后的实际输出、矩阵测试逐键高亮。
- 蓝牙模式无线 Agent 状态灯 / Caps 指示与 Linux 蓝牙 udev 规则匹配属性（协议已实现，尚未实机测试）。
- 无线（2.4G / 蓝牙）模式及非充电状态下的电量读数与切换行为：目前仅在 USB 有线模式下验证扩展状态；另注意 NuPhy 原厂 `rf.c` 在检测到充电位时会把电量强制为 `100`，因此插 USB 充电时显示 `100% · 充电中` 属于原厂固件逻辑，扩展只如实上报。
- Windows 打包产物在 Windows 上的启动与 Raw HID 访问。
- 软件内“EEPROM 重置”按钮。

## 推荐后续步骤

1. 在 Windows 上用 GitHub Actions 产物验证安装包和 Raw HID 连接。
2. 如需更新或回退固件，先在 Kick75 Control 中导出完整配置并进入 DFU 保存原始 Flash；固件刷写后若配置被重置，再导入之前的配置备份。
3. 保留一份验证过的原厂固件备份在仓库之外，不要提交个人配置、宏或设备专属 Flash 备份。
