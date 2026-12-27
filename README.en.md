# Kick75 Control

[简体中文](README.md) | **English**

An offline desktop configurator for the **NuPhy Kick75 QMK/VIA edition** on Linux and Windows. Beyond VIA's keymaps, lighting and macros, the [`firmware/`](firmware/README.md) extension adds battery status, a Caps-key indicator, knob direction mapping and local AI Agent lighting.

## Development build · Per-key debounce and profile recovery

These changes are on `main`. **The v0.6.12 downloads do not include them.**

- **Desktop app** — The app backs up your settings before writing macros or restoring a profile, then reads back the changes. Reconnecting cancels queued writes from the previous connection. See [profile recovery](#profile-recovery-on-main).
- **ANSI extension firmware** — Each key reports its first press or release immediately and filters chatter for 5 ms independently. Out-of-range battery readings appear as unknown. Battery and charging data expire after 2 seconds without a status packet for the current mode. [Build from the current source](firmware/README.md#应用补丁) and [flash separately](firmware/README.md#刷写与回退).

**USB hardware test, 2026-12-28.** The full 128 KB flash readback passed. Flashing reset keymaps, RGB lighting and macros. After restoration, all eight layers of keymaps and knob mappings, lighting, Caps brightness and 16 macro slots matched the backup. All 42 battery queries returned valid readings while charging over USB. Rapid typing, extended 2.4 GHz gaming and Bluetooth switching still need hardware testing. [Test record](docs/HARDWARE_TESTING.md#2026-12-28-开发版刷写与校验)

## v0.6.12 · Improved 2.4 GHz wireless stability

The optional firmware fixes several issues in the stock firmware that can affect gaming and recovery from a lost connection.

- **Held keys keep the keyboard awake.** Holding W or an arrow key keeps key reports active even when no other keys change.
- **Automatic recovery.** The firmware limits how long it waits for serial writes, retries the connection and resets the radio if necessary. After reconnecting, it sends the current key state so keys released while offline are less likely to stay pressed on the host.
- **Correct report handling.** Mouse keys, media keys and system keys now send reports with the correct arguments. The stock pairing and reconnection lights take priority over Agent indicators.

**Updating the desktop app does not flash the keyboard.** These fixes require a separate firmware update for the **NuPhy Kick75 QMK/VIA ANSI only**. Never flash this file to a NuPhyIO model, another layout or the receiver. Back up your VIA profile and original firmware first. Flashing can reset keymaps, lighting and macros.

[ANSI firmware (.bin)](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/download/v0.6.12/Kick75.QMK.VIA.ANSI-0.6.12.bin) · [Matching source archive](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/download/v0.6.12/Kick75.QMK.VIA.ANSI-0.6.12-source.tar.gz) · [Checksums](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/download/v0.6.12/SHA256SUMS.txt) · [Backup, flashing and rollback (Chinese)](firmware/README.md#刷写与回退)

The v0.6.12 firmware passed simulated wireless fault tests and a byte-for-byte readback after flashing a real keyboard. We restored and verified the VIA profile over USB.

## What's different from standard VIA?

| Comparison | Standard VIA (stock firmware) | Kick75 Control |
| --- | --- | --- |
| Basics and UI | Mainly edits keymaps, lighting and macros; basic, awkward GUI | Kick75-focused flat desktop UI with visual 8-layer keymaps, 43 effects and macro recording/editing |
| Configuration management | Basic import/export | Full JSON backup/restore, VIA-format export/import, automatic backups, matrix test and connection diagnostics |
| Live status | No battery or charging readout | Device page shows battery, charging, current link, system switch and sleep state over a USB wired connection (requires extension firmware) |
| Caps Lock | Occupies the bottom-right side LEDs | Moves the indicator to the Caps key backlight, cyan by default, with independent 1–255 brightness on the Lighting page |
| Knob rotation mapping | Not exposed by stock firmware through VIA | Configurable after flashing the extension firmware |
| AI Agent lighting | Not supported | Supports OpenCode, Claude Code (CC), Codex, dsh and WorkBuddy; **only OpenCode has been tested with a real agent** |

> Keymaps, lighting, macros and profile backups work without the extension firmware. The Agent status light is inspired by the community project [NuphyBar](https://github.com/itsmaiGe/NuphyBar) and implemented independently without copying its code.
>
> Development preview: verified on real Kick75 hardware on Linux. See [`docs/HARDWARE_TESTING.md`](docs/HARDWARE_TESTING.md) for test records.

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

Download the files for your platform from the [v0.6.12 release](https://github.com/g726unknown/NuPhy-Kick75-QMK-VIA-Visual-Control/releases/tag/v0.6.12).

- **Linux**: download `Kick75.Control-0.6.12.AppImage`, run `chmod +x` on it, then launch it. If FUSE reports an error, run `./Kick75.Control-0.6.12.AppImage --appimage-extract-and-run` instead. First-time users should run `sudo sh install-udev-rule.sh` once and reconnect the keyboard.
- **Windows**: unzip `Kick75.Control-0.6.12-win.zip` and run `Kick75 Control.exe`.
- Configure with a USB wired connection and close VIA, NuPhyIO, SignalRGB and other HID tools.

## Features and Firmware Requirements

- Base configuration (no extension firmware): graphical 8-layer keymap editor with protocol-specific keycodes for VIA 11/12/13; knob press; 43 RGB effects with colour, brightness and speed controls; VIA macro expressions, key recording, capacity checks and full buffer read/write; full JSON backup/restore, VIA-format export/import and automatic backups; matrix test.
- Extension firmware: live battery/charging status, Caps key indicator with independent brightness, knob direction mapping and the Agent status light. The Agent light supports OpenCode, Claude Code (CC), Codex, dsh and WorkBuddy; **only OpenCode has been tested with a real agent**, while the others are implemented against their hooks protocols and tested with simulated events, not yet verified with real agents. The bridge records only session lifecycle metadata (session ID and event type), never prompts, responses or tool arguments. Completion/error dwell defaults to 10s (configurable 0–60s), with manual preview, background tray mode, start-on-login and automatic reconnect.
- Agent transport: USB wired, 2.4G receiver and Bluetooth HID are all implemented; USB and 2.4G are verified on hardware, while Bluetooth is not yet tested on hardware. Keymap/lighting/macro configuration still requires USB wired mode; the 2.4G dongle does not expose VIA Raw HID.

## Profile recovery on main

- Native JSON backups include Caps brightness when supported. Restore writes only supported settings that have changed. Fields missing from older backups keep their current values.
- Numeric keycodes require the same VIA protocol version. To migrate across versions, export a VIA file on the original device and review the mappings. VIA files omit RGB and Caps settings.
- If a macro write is interrupted, restore a complete backup from before the write. Look in `$XDG_CONFIG_HOME/kick75-control/backups` (default `~/.config/kick75-control/backups`) on Linux or `%APPDATA%\kick75-control\backups` on Windows. Subsequent backups omit incomplete macros.
- Wireless Agent lighting pauses if multiple devices match. Disconnect extra receivers or keyboards to select the remaining device.

## Known Limitations

- Supports the Kick75 QMK/VIA ANSI edition only; not NuPhyIO.
- Battery data, the Caps-key indicator, Agent lighting and knob rotation mapping require the extension firmware. Use the ANSI binary from the release or [build it from source](firmware/README.md#应用补丁).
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

Without a keyboard the app shows sample keys. Start with `--demo` or `KICK75_DEMO=1 npm run dev` to use a simulated device without real HID access.

## License

Original code and documentation are licensed under the **MIT License** (see [`LICENSE`](LICENSE)). The NuPhy/QMK-derived VIA definition, files under `firmware/keyboards/` and compiled firmware builds remain under **GPL-2.0-or-later**; see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
