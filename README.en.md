# Kick75 Control

[简体中文](README.md) | **English**

> **How it differs from the standard VIA driver**: the standard VIA driver (official VIA with stock firmware) only provides generic keymap, lighting and macro configuration. Kick75 Control is a standalone offline desktop configurator for the **NuPhy Kick75 QMK/VIA edition** (Linux / Windows). **After flashing the extension firmware in [`firmware/`](firmware/README.md)**, it also adds Kick75-specific features that VIA does not offer:
>
> - **Live status**: battery, charging, wireless link, system switch and sleep state (read over USB wired connection).
> - **Caps Lock indicator**: moved from the bottom-right side LEDs to the Caps key backlight (cyan by default), with independent 1–255 brightness on the Lighting page.
> - **OpenCode Agent status light**: the five bottom-right side LEDs show working, tool running, outputting, waiting, complete and error states, restoring stock side-light/battery effects when idle.
> - **Knob rotation direction mapping**: not exposed by stock firmware through VIA; unlocked by the extension firmware.
>
> **Desktop extras**: graphical 8-layer keymaps, 43 lighting effects, macro recording and editing, full JSON backup/restore, VIA-format export/import, automatic backups, matrix testing and connection diagnostics. Keymaps, lighting, macros and profile backups work without the extension firmware. The Agent status light is inspired by the community project [NuphyBar](https://github.com/itsmaiGe/NuphyBar) and implemented independently without copying its code.

> Development preview: verified on real Kick75 hardware on Linux; Windows artifacts are not yet verified on hardware. See [`docs/HARDWARE_TESTING.md`](docs/HARDWARE_TESTING.md) for test records.

## Screenshots

Screenshots from the built-in demo mode (simulated data, no writes to a real keyboard):

| Keymap editor | Lighting and Caps brightness |
| --- | --- |
| [![Keymap editor](docs/screenshots/keymap.webp)](docs/screenshots/keymap.webp) | [![Lighting and Caps brightness](docs/screenshots/lighting.webp)](docs/screenshots/lighting.webp) |
| **Agent status light** | **Device, battery and matrix test** |
| [![Agent status light](docs/screenshots/agent.webp)](docs/screenshots/agent.webp) | [![Device and test](docs/screenshots/device.webp)](docs/screenshots/device.webp) |

## Run It

- **Linux**: download `Kick75 Control-0.6.0.AppImage`, run `chmod +x` on it, then launch it. If FUSE reports an error, run `./"Kick75 Control-0.6.0.AppImage" --appimage-extract-and-run` instead. First-time users should run `sudo sh install-udev-rule.sh` once and reconnect the keyboard.
- **Windows**: unzip `Kick75 Control-0.6.0-win.zip` and run `Kick75 Control.exe`.
- Configure with a USB wired connection and close VIA, NuPhyIO, SignalRGB and other HID tools.

## Features and Firmware Requirements

- Base configuration (no extension firmware): graphical 8-layer keymap editor with protocol-specific keycodes for VIA 11/12/13; knob press; 43 RGB effects with colour, brightness and speed controls; VIA macro expressions, key recording, capacity checks and full buffer read/write; full JSON backup/restore, VIA-format export/import and automatic backups; matrix test.
- Extension firmware: live battery/charging status, Caps key indicator with independent brightness, knob direction mapping and the Agent status light. The Agent light currently integrates OpenCode only, with a default 10s complete/error dwell (configurable 0–60s), manual preview, background tray mode and automatic reconnect.
- Agent transport: USB wired, 2.4G receiver and Bluetooth HID are all implemented; USB and 2.4G are verified on hardware, while Bluetooth is not yet tested on hardware. Keymap/lighting/macro configuration still requires USB wired mode; the 2.4G dongle does not expose VIA Raw HID.

## Known Limitations

- Supports the Kick75 QMK/VIA ANSI edition only; not NuPhyIO.
- Stock firmware does not expose battery data, a Caps key indicator or the Agent light: **to use those features or knob direction mapping you must build and flash the extension firmware provided in `firmware/`**; back up your configuration and stock firmware first.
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

Without a connected keyboard the app automatically uses demo mode. See [`docs/HARDWARE_TESTING.md`](docs/HARDWARE_TESTING.md) for hardware test records.

## License

Original code and documentation are licensed under the **MIT License** (see [`LICENSE`](LICENSE)). The NuPhy/QMK-derived VIA definition, files under `firmware/keyboards/` and compiled firmware builds remain under **GPL-2.0-or-later**; see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
