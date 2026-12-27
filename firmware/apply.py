#!/usr/bin/env python3
"""Apply the Kick75 Control debounce, status, lighting and RF recovery patch. Never builds or flashes."""
from __future__ import annotations
import argparse
import difflib
import hashlib
import shutil
from pathlib import Path

OLD_RULES = "SRC += side.c rf.c sleep.c rf_driver.c"
NEW_RULES = "SRC += side.c rf.c sleep.c rf_driver.c kick75_via_status.c kick75_agent_light.c kick75_rf.c"
# Whole functions are replaced below. Anchors alone cannot detect local
# edits inside them. Check the inputs from NuPhy f1856912 (LF).
BASE_FILES = {
    "keyboard.json": "643fa60de52cd59ef44ae562f83dd41252a5e6aa7c6c18234e786714e456e0da",
    "rules.mk": "d75665320eb3a1016243e023d85aafbd3c11147b3c03c2a424e16aa67dad02d0",
    "ansi.c": "252af3fec920691b804f2d3f80dbc7b53b923830af01ade13913c6614a5fb79b",
    "sleep.c": "c0092e63ae0004a0af1269b1980df382a2b2c5ab242669e00ed3a361afda6791",
    "rf.c": "81e2d5f25e480393dd891dc547877ea6a88b06edd3d02ac3b1026da2e337bb7e",
    "rf_driver.c": "93d01eb465cd0bf3269bae19cea0fe58f545cf72cfe5ea9eb4876f0c928def3f",
    "side.c": "f6570ea0fa9de2d8075f8d56994056de732d36bb64d67faab0bdada35a56aacc",
}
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
    "kick75_rf.c",
    "kick75_rf.h",
)


def replace_once(text: str, old: str, new: str, label: str) -> str:
    count = text.count(old)
    if count != 1:
        raise RuntimeError(f"{label}: expected exactly one match, found {count}; stop without guessing")
    return text.replace(old, new, 1)


def replace_block(text: str, start: str, end: str, replacement: str) -> str:
    """Replace a uniquely anchored section, preserving the end marker."""
    if text.count(start) != 1:
        raise RuntimeError(f"Missing or ambiguous patch anchor: {start}")
    i = text.index(start)
    j = text.index(end, i + len(start))
    return text[:i] + replacement + text[j:]


def include_rf(text: str) -> str:
    return replace_once(text, '#include "ansi.h"', '#include "ansi.h"\n#include "kick75_rf.h"', "RF include")


def rename_rf_reports(text: str) -> str:
    # The fork's host.c calls the original symbols *without* an argument.
    # Only the keyboard's rf_driver.c has a real report pointer.
    for kind in ("mouse", "consumer", "system"):
        name = f"uart_send_{kind}_report"
        text = text.replace(name, "kick75_" + name)
    return text


def patch_rf(rf: str) -> str:
    rf = include_rf(rename_rf_reports(rf))
    rf = replace_once(rf, VALID_ANCHOR, VALID_ANCHOR + "\n                    kick75_rf_status_received();", "rf.c status")
    rf = replace_once(rf, LED_MASK_OLD, LED_MASK_NEW, "rf.c LED mask for Agent bits")
    # In 2.4G only the watchdog handles wrong-channel replies. A deferred
    # SET_LINK from this counter could undo a later CONNECT in the same scan.
    rf = replace_once(rf, "if (dev_info.rf_state != RF_INVALID) {",
                      "if (dev_info.rf_state != RF_INVALID && dev_info.link_mode != LINK_RF_24) {",
                      "rf.c channel correction")
    rf = replace_block(rf, "void uart_receive_pro(void) {", "\n}", """void uart_receive_pro(void) {
    kick75_rf_receive();""")
    rf = replace_once(rf, "    f_rf_read_data_ok = 0;", "    kick75_rf_config_window(true);\n    f_rf_read_data_ok = 0;", "rf.c boot read")
    rf = replace_once(rf, "    f_rf_sts_sysc_ok = 0;", "    kick75_rf_config_window(false);\n    f_rf_sts_sysc_ok = 0;", "rf.c boot sync")
    # Keep the stock missed-packet counter and reset sequence for Bluetooth.
    rf = replace_once(rf, "    if (f_rf_reset) {", """    bool bluetooth = dev_info.link_mode >= LINK_BT_1 && dev_info.link_mode <= LINK_BT_3;
    if (!bluetooth) {
        f_rf_reset = 0;
        sync_lost = 0;
    }
    kick75_rf_action_t action = kick75_rf_poll();
    if (action == KICK75_RF_RESET) {
        writePinLow(NRF_RESET_PIN);
        wait_ms(50);
        kick75_rf_restart_uart();
        writePinHigh(NRF_RESET_PIN);
        wait_ms(50);
    }
    if (action != KICK75_RF_NONE) {
        f_send_channel = 0;
        uart_send_cmd(CMD_SET_LINK, 10, 10);
    } else if (f_rf_reset) {""", "rf.c recovery")
    rf = replace_once(rf, "    if (dev_info.link_mode != LINK_USB) {\n        if (++sync_lost >= 5)", """    if (kick75_rf_take_resync()) {
        uart_send_report(CMD_RPT_BYTE_KB, bytekb_report_buf, 8);
        wait_us(200);
        uart_send_report(CMD_RPT_BIT_KB, uart_bit_report_buf, 16);
    }
    if (bluetooth) {
        if (++sync_lost >= 5)""", "rf.c resync")
    rf = replace_once(rf, "        case CMD_NEW_ADV: {\n            dev_info.rf_state",
                      """        case CMD_NEW_ADV: {
            if (dev_info.link_mode == LINK_RF_24) f_send_channel = 0;
            kick75_rf_manual_link();
            dev_info.rf_state""", "rf.c pairing")
    rf = replace_block(rf, "void UART_Send_Bytes(uint8_t *Buffer, uint32_t Length) {", "\n}", """void UART_Send_Bytes(uint8_t *Buffer, uint32_t Length) {
    uint8_t repeats = uart_repeat_flag ? 3 : 1;
    for (uint8_t i = 0; i < repeats; i++) {
        writePinLow(NRF_WAKEUP_PIN);
        wait_us(50);
        bool sent = kick75_uart_write(Buffer, Length);
        wait_us(50 + Length * 32);
        writePinHigh(NRF_WAKEUP_PIN);
        if (!sent) break;
        if (uart_repeat_flag) wait_us(200);
    }""")
    return rf


def patch_sleep(sleep: str) -> str:
    sleep = include_rf(sleep)
    line = "    if (f_goto_sleep || f_wakeup_prepare) return;"
    sleep = replace_once(sleep, line,
                         "    kick75_rf_sleeping(f_wakeup_prepare && user_config.sleep_enable);\n" + line,
                         "sleep.c transition")
    return replace_once(sleep, "    } else if (rf_linking_time >= LINK_TIMEOUT) {",
                        """    } else if (dev_info.link_mode == LINK_RF_24 && kick75_rf_active()) {
        rf_disconnect_time = 0;
        rf_linking_time = 0;
    } else if (rf_linking_time >= LINK_TIMEOUT) {""", "sleep.c disconnect")


def patch_ansi(ansi: str) -> str:
    # Short Fn+4 also selects the current channel directly, without setting
    # f_send_channel. Cancel any old retry deadline on explicit selection.
    ansi = include_rf(ansi)
    # Share the same activity signal with periodic key reports and sleep.
    ansi = replace_once(ansi, "    if (no_act_time < 0xffff)", """    if (dev_info.link_mode == LINK_RF_24 && kick75_rf_key_held())
        no_act_time = 0;
    else if (no_act_time < 0xffff)""", "ansi.c activity timer")
    # A physical switch grants a fresh timeout.
    ansi = replace_once(ansi, "    f_send_channel = 1;",
                        "    kick75_rf_manual_link();\n    f_send_channel = 1;", "ansi.c switch")
    block = ansi[ansi.index("case LNK_RF:"):ansi.index("case LNK_BLE1:")]
    cmd = "uart_send_cmd(CMD_SET_LINK, 10, 20);"
    updated = replace_once(block, cmd, "kick75_rf_manual_link();\n                    " + cmd, "ansi.c Fn+4")
    return replace_once(ansi, block, updated, "ansi.c link selection")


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
    for name, expected in BASE_FILES.items():
        path = target / name
        if hashlib.sha256(path.read_text().encode()).hexdigest() != expected:
            raise SystemExit(f"Unexpected contents of {path}; expected clean NuPhy f1856912")
        backup = path.with_name(name + ".kick75-control-backup")
        if backup.exists() and backup.read_bytes() != path.read_bytes():
            raise SystemExit(f"Conflicting backup: {backup}")

    keyboard_path = target / "keyboard.json"
    # Report the first edge immediately, then filter chatter on that key only.
    keyboard = replace_once(keyboard_path.read_text(), '    "debounce": 0,', '''    "debounce": 5,
    "build": {
        "debounce_type": "sym_eager_pk"
    },''', "keyboard.json debounce")
    rules_path = target / "rules.mk"
    rf_path = target / "rf.c"
    side_path = target / "side.c"

    rules = replace_once(rules_path.read_text(), OLD_RULES, NEW_RULES, "rules.mk")
    rf = patch_rf(rf_path.read_text())
    ansi_path = target / "ansi.c"
    ansi = patch_ansi(ansi_path.read_text())
    sleep_path = target / "sleep.c"
    sleep = patch_sleep(sleep_path.read_text())

    side = side_path.read_text()
    side = replace_once(side, SIDE_INCLUDE_OLD, SIDE_INCLUDE_NEW, "side.c include")
    side = replace_once(side, OLD_SYS_LED, NEW_SYS_LED, "side.c sys_led_show")
    side = replace_once(side, OLD_SIDE_COMMIT, NEW_SIDE_COMMIT, "side.c side LED render hook")

    changes: dict[Path, str] = {
        keyboard_path: keyboard,
        rules_path: rules,
        rf_path: rf,
        target / "rf_driver.c": rename_rf_reports((target / "rf_driver.c").read_text()),
        sleep_path: sleep,
        ansi_path: ansi,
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
    for name in BASE_FILES:
        path = target / name
        backup = path.with_suffix(path.suffix + ".kick75-control-backup")
        if not backup.exists():
            shutil.copy2(path, backup)
    for path, content in changes.items():
        path.write_text(content)
    print("Patch installed. Build with: qmk compile -kb nuphy/kick75/ansi -km via")


if __name__ == "__main__":
    main()
