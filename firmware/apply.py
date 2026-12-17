#!/usr/bin/env python3
"""Apply the Kick75 Control status + Agent/Caps light patch. Never builds or flashes."""
from __future__ import annotations
import argparse
import difflib
import shutil
from pathlib import Path

OLD_RULES = "SRC += side.c rf.c sleep.c rf_driver.c"
NEW_RULES = "SRC += side.c rf.c sleep.c rf_driver.c kick75_via_status.c kick75_agent_light.c"
EXTERN_ANCHOR = "extern DEV_INFO_STRUCT dev_info;"
VALID_ANCHOR = "                    if (dev_info.rf_charge & 0x01) dev_info.rf_baterry = 100;"
LED_MASK_OLD = "                    if ((dev_info.rf_state == RF_CONNECT) && ((Usart_Mgr.RXDBuf[6] & 0xf8) == 0)) {"
LED_MASK_NEW = "                    if ((dev_info.rf_state == RF_CONNECT) && ((Usart_Mgr.RXDBuf[6] & 0xe0) == 0)) {"

SIDE_INCLUDE_OLD = '#include "ansi.h"\n#include "side.h"'
SIDE_INCLUDE_NEW = '#include "ansi.h"\n#include "side.h"\n#include "kick75_agent_light.h"'

OLD_SYS_LED = """void sys_led_show(void)
{
    if (dev_info.link_mode == LINK_USB) {
        if (host_keyboard_led_state().caps_lock) {
            set_left_rgb(0X00, SIDE_BLINK_LIGHT, SIDE_BLINK_LIGHT);
        }
    }
    else {
        if (dev_info.rf_led & 0x02) {
            set_left_rgb(0X00, SIDE_BLINK_LIGHT, SIDE_BLINK_LIGHT);
        }
    }
}"""

NEW_SYS_LED = """void sys_led_show(void)
{
    /* Caps Lock indication is handled on the Caps key LED by kick75_agent_light.c. */
}"""

OLD_SIDE_COMMIT = """    bat_led_show();
    sys_led_show();
    sys_sw_led_show();
    sleep_sw_led_show();
    rf_led_show();
}"""

NEW_SIDE_COMMIT = """    bat_led_show();
    sys_led_show();
    sys_sw_led_show();
    sleep_sw_led_show();
    rf_led_show();
    kick75_agent_light_render();
}"""

NEW_FILES = (
    "kick75_via_status.c",
    "kick75_agent_light.c",
    "kick75_agent_light.h",
)


def replace_once(text: str, old: str, new: str, label: str) -> str:
    count = text.count(old)
    if count != 1:
        raise RuntimeError(f"{label}: expected exactly one match, found {count}; stop without guessing")
    return text.replace(old, new, 1)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("qmk_root", type=Path, help="NuPhy QMK checkout root")
    parser.add_argument("--write", action="store_true", help="write files; without this flag only preview")
    args = parser.parse_args()
    qmk = args.qmk_root.resolve()
    target = qmk / "keyboards/nuphy/kick75/ansi"
    source = Path(__file__).resolve().parent / "keyboards/nuphy/kick75/ansi"
    if not (target / "ansi.c").is_file() or not (target / "rf.c").is_file() or not (target / "side.c").is_file():
        raise SystemExit("Not a NuPhy Kick75 QMK checkout: expected keyboards/nuphy/kick75/ansi")
    if "kick75_via_status" in (target / "rules.mk").read_text() or "kick75_agent_light" in (target / "rules.mk").read_text():
        raise SystemExit("Patch appears to be installed already; start from a clean NuPhy QMK checkout")
    for name in NEW_FILES:
        if (target / name).exists():
            raise SystemExit(f"Unexpected existing file {target / name}; start from a clean NuPhy QMK checkout")

    rules_path = target / "rules.mk"
    rf_path = target / "rf.c"
    side_path = target / "side.c"

    rules = replace_once(rules_path.read_text(), OLD_RULES, NEW_RULES, "rules.mk")
    rf = rf_path.read_text()
    rf = replace_once(rf, EXTERN_ANCHOR, EXTERN_ANCHOR + "\nextern void kick75_rf_status_mark_valid(void);", "rf.c extern")
    rf = replace_once(rf, VALID_ANCHOR, VALID_ANCHOR + "\n                    kick75_rf_status_mark_valid();", "rf.c valid marker")
    rf = replace_once(rf, LED_MASK_OLD, LED_MASK_NEW, "rf.c LED mask for Agent bits")

    side = side_path.read_text()
    side = replace_once(side, SIDE_INCLUDE_OLD, SIDE_INCLUDE_NEW, "side.c include")
    side = replace_once(side, OLD_SYS_LED, NEW_SYS_LED, "side.c sys_led_show")
    side = replace_once(side, OLD_SIDE_COMMIT, NEW_SIDE_COMMIT, "side.c side LED render hook")

    changes: dict[Path, str] = {
        rules_path: rules,
        rf_path: rf,
        side_path: side,
    }
    for name in NEW_FILES:
        changes[target / name] = (source / name).read_text()

    for path, content in changes.items():
        old = path.read_text() if path.exists() else ""
        print("".join(difflib.unified_diff(
            old.splitlines(True), content.splitlines(True),
            fromfile=str(path), tofile=str(path),
        )))
    if not args.write:
        print("Dry run only. Re-run with --write after reviewing the diff; no firmware was built or flashed.")
        return
    for path in (rules_path, rf_path, side_path):
        backup = path.with_suffix(path.suffix + ".kick75-control-backup")
        if not backup.exists():
            shutil.copy2(path, backup)
    for path, content in changes.items():
        path.write_text(content)
    print("Patch installed. Build with: qmk compile -kb nuphy/kick75/ansi -km via")


if __name__ == "__main__":
    main()
