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
- 已将 `packaging/linux/install-udev-rule.sh` 改为在 `uaccess` 之外同时设置 `MODE="0660"` 和 `GROUP="uucp"`（自动选择当前用户所在的 `uucp` / `plugdev` / `dialout` 系统设备组，找不到则回退主组），并将匹配收窄到接口 01。规则使用 `60-persistent-hidraw.rules` 设置的 `ENV{ID_USB_INTERFACE_NUM}=="01"` 判断接口，而没有使用 `ATTRS{bInterfaceNumber}`：同一条规则中的多个 `ATTRS{}` 必须匹配同一个父设备，而 `idVendor`/`idProduct` 在 USB 设备父节点、`bInterfaceNumber` 在 USB 接口父节点，混用会导致规则无法匹配。该混用问题曾导致重启后 `/dev/hidraw12` 退回 `root:root 0600`；修复后执行 `udevadm trigger --action=change --subsystem-match=hidraw`，`/dev/hidraw12` 自动变为 `root:uucp 0660`。
- 修复后的节点已由属于 `uucp` 的普通用户通过 `os.open(..., O_RDWR)` 打开成功；其他 Kick75 接口仍保持 `root:root 0600`。如果机器上仍是旧规则，重新运行 `sudo sh packaging/linux/install-udev-rule.sh` 即可覆盖，无需手动 `chgrp`/`chmod`。

## 仍需在真实设备上确认的部分

- 物理按键改键后的实际打字效果、宏绑定后的实际输出、矩阵测试逐键高亮。
- 无线（2.4G / 蓝牙）模式及非充电状态下的电量读数与切换行为：本次仅在 USB 有线模式下验证扩展状态；另注意 NuPhy 原厂 `rf.c` 在检测到充电位时会把电量强制为 `100`，因此插 USB 充电时显示 `100% · 充电中` 属于原厂固件逻辑，扩展只如实上报。
- Windows 打包产物在 Windows 上的启动与 Raw HID 访问。
- 软件内“EEPROM 重置”按钮。

## 推荐后续步骤

1. 在 Windows 上用 GitHub Actions 产物验证安装包和 Raw HID 连接。
2. 如需更新或回退固件，先在 Kick75 Control 中导出完整配置并进入 DFU 保存原始 Flash；固件刷写后若配置被重置，再导入之前的配置备份。
3. 保留一份验证过的原厂固件备份在仓库之外，不要提交个人配置、宏或设备专属 Flash 备份。
