# Kick75 Control

[简体中文](README.md) | **English**

An offline desktop configurator for the **NuPhy Kick75 QMK/VIA edition** on Linux and Windows. The stock firmware supports key remapping, lighting controls, macro editing and profile backups.

## What's different from standard VIA?

| Comparison | Standard VIA (stock firmware) | Kick75 Control |
| --- | --- | --- |
| Basics and UI | Mainly edits keymaps, lighting and macros; basic, awkward GUI | Kick75-focused flat desktop UI with visual 8-layer keymaps, 43 effects and macro recording/editing |
| Configuration management | Basic import/export | Full JSON backup/restore, VIA-format export/import, automatic backups, matrix test and connection diagnostics |
| Live status | No battery or charging readout | Device page shows battery, charging, current link, system switch and sleep state over a USB wired connection (requires extension firmware) |
| Caps Lock | Occupies the bottom-right side LEDs | Moves the indicator to the Caps key backlight, cyan by default, with independent 1–255 brightness on the Lighting page |
| Knob rotation mapping | Not exposed by stock firmware through VIA | Configurable after flashing the extension firmware |
| AI Agent lighting | Not supported | Supports OpenCode, Claude Code (CC), Codex, dsh and WorkBuddy; **only OpenCode has been tested with a real agent** |

The [latest release](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/latest) includes optional firmware for battery readings, a Caps key indicator, knob rotation mapping and AI Agent lighting. In 2.4 GHz mode, it keeps the keyboard awake while you hold a key and automatically tries to reconnect after a dropout.

The firmware is for the **NuPhy Kick75 QMK/VIA ANSI only** and requires [separate flashing](firmware/README.md#刷写与回退). Back up your VIA profile and original firmware first. Never flash it to a NuPhyIO model, another layout or a wireless receiver.

## Screenshots

<table>
  <tr>
    <td align="center"><a href="docs/screenshots/keymap.webp"><img src="docs/screenshots/keymap.webp" alt="Keymap editor" width="640"></a><br><sub>Keymap editor</sub></td>
    <td align="center"><a href="docs/screenshots/lighting.webp"><img src="docs/screenshots/lighting.webp" alt="Lighting and Caps brightness" width="640"></a><br><sub>Lighting and Caps brightness</sub></td>
  </tr>
  <tr>
    <td align="center"><a href="docs/screenshots/agent.webp"><img src="docs/screenshots/agent.webp" alt="Agent status light" width="640"></a><br><sub>Agent status light</sub></td>
    <td align="center"><a href="docs/screenshots/device.webp"><img src="docs/screenshots/device.webp" alt="Device and test" width="640"></a><br><sub>Device, battery and matrix test</sub></td>
  </tr>
</table>

## Run It

See the [latest GitHub release](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/latest) for release notes and downloads.

- **Linux** — Before first use, run `sudo sh install-udev-rule.sh` and reconnect the keyboard. Make the downloaded `.AppImage` executable and run it. If FUSE reports an error, launch it with `--appimage-extract-and-run`.
- **Windows** — Extract the archive ending in `-win.zip` and run `Kick75 Control.exe`.
- Configure with a USB wired connection and close VIA, NuPhyIO, SignalRGB and other HID tools.

## Features and Firmware Requirements

- Base configuration (no extension firmware): graphical 8-layer keymap editor with protocol-specific keycodes for VIA 11/12/13; knob press; 43 RGB effects with colour, brightness and speed controls; VIA macro expressions, key recording, capacity checks and full buffer read/write; full JSON backup/restore, VIA-format export/import and automatic backups; matrix test.
- Extension firmware: live battery/charging status, Caps key indicator with independent brightness, knob direction mapping and the Agent status light. The Agent light supports OpenCode, Claude Code (CC), Codex, dsh and WorkBuddy; **only OpenCode has been tested with a real agent**, while the others are implemented against their hooks protocols and tested with simulated events, not yet verified with real agents. The bridge records only session lifecycle metadata (session ID and event type), never prompts, responses or tool arguments. Completion/error dwell defaults to 10s (configurable 0–60s), with manual preview, background tray mode, start-on-login and automatic reconnect.
- Agent transport: USB wired, 2.4G receiver and Bluetooth HID are all implemented; USB and 2.4G are verified on hardware, while Bluetooth is not yet tested on hardware. Keymap/lighting/macro configuration still requires USB wired mode; the 2.4G dongle does not expose VIA Raw HID.

The Agent status light is inspired by the community project [NuphyBar](https://github.com/itsmaiGe/NuphyBar) and implemented independently without copying its code.

## Known Limitations

- Only the Kick75 QMK/VIA ANSI edition is supported.
- QMK quantizes brightness; the UI displays the real readback. Stock firmware may force battery to 100% while charging.
- Battery readings have been verified only over USB wired mode; wireless (2.4G/Bluetooth) and non-charging battery readings are not yet confirmed on hardware.

## Linux HID Permissions

Install the udev rule once, then reconnect the keyboard (it covers both USB Raw HID and the 2.4G dongle keyboard interface; wireless Agent light and Bluetooth mode require the latest rule and extension firmware):

```bash
sudo sh install-udev-rule.sh
```

If opening `/dev/hidrawN` is still denied, run `sudo chgrp uucp /dev/hidrawN && sudo chmod 0660 /dev/hidrawN` as a temporary fallback (the device number may vary).

## Development

Requires Node.js 20+; on Linux also install `libudev` and `libusb` development headers, `pkg-config` and `python3-setuptools`.

```bash
npm install
npm run dev
npm test
npm run build
npm run dist:linux    # output to release/
npm run dist:win      # run on Windows; use dist:win:zip to cross-build on Linux
```

Without a keyboard the app shows sample keys. Start with `--demo` or `KICK75_DEMO=1 npm run dev` to use a simulated device without real HID access. See the [hardware test records](docs/HARDWARE_TESTING.md).

## License

Original code and documentation are licensed under the **MIT License** (see [`LICENSE`](LICENSE)). The NuPhy/QMK-derived VIA definition, files under `firmware/keyboards/` and compiled firmware builds remain under **GPL-2.0-or-later**; see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
