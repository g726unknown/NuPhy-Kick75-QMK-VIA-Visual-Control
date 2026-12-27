# Kick75 QMK/VIA ANSI 扩展固件源码

此源码包对应 Kick75 Control 0.6.13 的独立固件 `Kick75.QMK.VIA.ANSI-0.6.13.bin`，仅适用于 **NuPhy Kick75 QMK/VIA ANSI**。请勿用于 NuPhyIO、其他布局或无线接收器。

`qmk_firmware/` 包含已应用[本项目补丁](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/tree/v0.6.13/firmware)的 [NuPhy QMK f1856912](https://github.com/nuphy-src/qmk_firmware/tree/f1856912d603800eaca227ae2e1c5c8548fdf261)，以及该提交锁定的 ChibiOS、ChibiOS-Contrib、LUFA 和 printf 源码。无需重复应用补丁或拉取子模块。固件按 GPL-2.0-or-later 分发，各依赖保留其原有许可证。

## 编译

在解压后的本目录中使用 Bash 执行以下命令。系统需安装 Python 3、Git、Make、ARM GCC、Newlib 和 dfu-util。编译不会刷写键盘。

```bash
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install qmk==1.2.0 -r qmk_firmware/requirements.txt
cd qmk_firmware
export QMK_HOME="$PWD"
make -j6 nuphy/kick75/ansi:via SKIP_GIT=yes
sha256sum nuphy_kick75_ansi_via.bin
```

发布固件使用 Arch Linux 的 `arm-none-eabi-gcc 16.2.0` 和 QMK CLI 1.2.0，`QMK_BUILDDATE` 为 `2026-12-28-02:46:53`。QMK 会在编译时写入日期，不同日期或工具链可能生成不同的校验值。发布文件的 SHA-256 为 `264e2fe55e4b817d9bb4bdfbf22e4978fc6f4ce9aba4f4188c1168ec8c12f6df`。

刷写可能重置 VIA 配置，请先备份配置和原厂固件。详见[刷写与回退说明](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/blob/v0.6.13/firmware/README.md#刷写与回退)。
