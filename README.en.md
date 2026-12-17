# Kick75 Control

[简体中文](README.md) | **English**

An offline desktop configurator for the **NuPhy Kick75 QMK/VIA edition**, available for Linux and Windows. It offers a clean, flat UI for keymaps, lighting, macros, the rotary knob and profile backups. With the updated `firmware/` extension firmware it also reads live battery status, moves the Caps Lock indicator to the Caps key, and shows OpenCode Agent state on the bottom-right side LEDs (see [`firmware/README.md`](firmware/README.md)).

> Development preview: verified on real Kick75 hardware on Linux; Windows artifacts are not yet verified on hardware. See [`docs/HARDWARE_TESTING.md`](docs/HARDWARE_TESTING.md) for test records.

## Run It

- **Linux**: download `Kick75 Control-0.5.2.AppImage`, run `chmod +x` on it, then launch it. If FUSE reports an error, run `./"Kick75 Control-0.5.2.AppImage" --appimage-extract-and-run` instead. First-time users should run `sudo sh install-udev-rule.sh` once and reconnect the keyboard.
- **Windows**: unzip `Kick75 Control-0.5.2-win.zip` and run `Kick75 Control.exe`.
- Configure with a USB wired connection and close VIA, NuPhyIO, SignalRGB and other HID tools.

## Features

- Graphical 8-layer keymap editor with protocol-specific keycodes for VIA 11/12/13
- Knob press and rotation mapping (rotation requires the rebuilt extension firmware)
- 43 RGB effects with colour, brightness and speed controls
- VIA macro expressions, key recording, capacity checks and full buffer read/write
- Full JSON backup/restore, VIA-format export/import and automatic backups
- Matrix test, connection details, and live battery/charging status (**requires flashing the extension firmware in `firmware/`**)
- Agent status light: OpenCode task state on the bottom-right side LEDs, Caps Lock indicator moved to the Caps key (cyan; brightness is adjustable separately on the Lighting page); idle restores stock side-light/battery/RF behaviour; completion/error dwell defaults to 10s and is configurable (requires the updated extension firmware; supports USB plus 2.4G/Bluetooth HID)

## Known Limitations

- Supports the Kick75 QMK/VIA ANSI edition only; not NuPhyIO.
- Configuration requires USB wired mode; the 2.4G dongle does not expose VIA Raw HID.
- Stock firmware does not expose battery data or the Agent light: **to read battery levels, move the Caps indicator to the Caps key, or enable the Agent light you must build and flash the extension firmware provided in `firmware/`**; older stock firmware also lacks knob rotation mapping. See [`firmware/README.md`](firmware/README.md).
- The Agent light currently integrates OpenCode only. Keymap/lighting/macro configuration still requires USB wired mode; the 2.4G dongle does not expose VIA Raw HID.
- Agent status light has been verified on hardware in USB and 2.4G modes; the Bluetooth HID path is implemented but not yet tested on hardware.
- QMK quantizes brightness; the UI displays the real readback. Stock firmware may force battery to 100% while charging.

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
