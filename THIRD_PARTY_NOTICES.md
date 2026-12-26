# Third-party notices

Kick75 Control's original application code, build scripts and documentation are licensed under the **MIT License** (see [`LICENSE`](LICENSE)).

Some bundled or derived files come from third parties and remain under their own licenses. The MIT license does not override those licenses.

## Third-party content kept under GPL-2.0-or-later

- **NuPhy Kick75 VIA definition** — `src/shared/kick75-via.json` is based on `keyboards/nuphy/kick75/ansi/keymaps/via/NuPhy kick75 via3_250407.json` from the NuPhy QMK fork: https://github.com/nuphy-src/qmk_firmware (`nuphy-keyboards` branch). It is distributed under **GPL-2.0-or-later**, not MIT.
- **QMK / NuPhy firmware files** — files under `firmware/keyboards/` patch and build against QMK firmware (https://github.com/qmk/qmk_firmware, **GPL-2.0-or-later**) and NuPhy's `nuphy-keyboards` fork. `firmware/keyboards/nuphy/kick75/ansi/rules.mk` is a modified upstream file; `kick75_via_status.c`, `kick75_agent_light.c`, `kick75_agent_light.h`, `kick75_rf.c` and `kick75_rf.h` are provided under **GPL-2.0-or-later** so the firmware patch and resulting firmware builds remain compatible with QMK's license. When applied to QMK, the combined firmware is distributed under **GPL-2.0-or-later**. The patch helper `firmware/apply.py`, like the rest of the original application/build scripts, is MIT-licensed.
- The full GPL-2.0-or-later license text is included at [`LICENSES/GPL-2.0-or-later.txt`](LICENSES/GPL-2.0-or-later.txt).

## References and attribution

- **VIA** — https://github.com/the-via/app — the VIA Raw HID protocol behavior, macro expression format and protocol-specific keycode behavior were implemented from scratch with reference to the open VIA project and its public documentation. No VIA source files or `@the-via/*` packages are bundled; VIA is credited as the interoperability reference and its name/trademarks remain with their owners.
- **QMK Firmware** — https://github.com/qmk/qmk_firmware — keycode ranges and VIA core dispatcher behavior (weak `via_custom_value_command_kb` hook, RGB Matrix channel 3 handling) are referenced for interoperability; QMK firmware files and builds remain under GPL-2.0-or-later.
- **NuPhy Kick75 VIA layout and custom keycodes** — from the NuPhy QMK fork's `via` keymap definition. NuPhy, Kick75 and VIA are trademarks of their respective owners; this project is not an official NuPhy or VIA product.
- The public project https://github.com/Erimaru11/kick75-companion-public was reviewed as background research for the optional status extension. No code was copied wholesale; this project uses its own read-only v2 packet with validity, sequence and uptime fields.
- The public project https://github.com/itsmaiGe/NuphyBar was referenced for its idea and behavior of showing local AI Agent status on keyboard side LEDs (app code MIT, QMK/NuPhy-derived firmware GPL-2.0-or-later). No source code was copied; Kick75 Control implements its own firmware protocol, animations and OpenCode event bridge.

## Runtime and build dependencies

- React — MIT
- React DOM — MIT
- Electron — MIT
- Lucide icons (`lucide-react`) — ISC
- `node-hid` — MIT
- Vite / electron-vite / electron-builder / Vitest / TypeScript — their respective open-source licenses

Installed package license texts are retained in `node_modules` during development and in generated packages where provided by the upstream packages.
