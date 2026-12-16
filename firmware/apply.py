#!/usr/bin/env python3
"""Apply the minimal Kick75 Control status patch. Never builds or flashes firmware."""
from __future__ import annotations
import argparse
import difflib
import shutil
from pathlib import Path

OLD_RULES = "SRC += side.c rf.c sleep.c rf_driver.c"
NEW_RULES = "SRC += side.c rf.c sleep.c rf_driver.c kick75_via_status.c"
EXTERN_ANCHOR = "extern DEV_INFO_STRUCT dev_info;"
VALID_ANCHOR = "                    if (dev_info.rf_charge & 0x01) dev_info.rf_baterry = 100;"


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
    if not (target / "ansi.c").is_file() or not (target / "rf.c").is_file():
        raise SystemExit("Not a NuPhy Kick75 QMK checkout: expected keyboards/nuphy/kick75/ansi")
    if "kick75_via_status" in (target / "rules.mk").read_text():
        raise SystemExit("Patch appears to be installed already; no changes made")

    rules_path = target / "rules.mk"
    rf_path = target / "rf.c"
    rules = replace_once(rules_path.read_text(), OLD_RULES, NEW_RULES, "rules.mk")
    rf = rf_path.read_text()
    rf = replace_once(rf, EXTERN_ANCHOR, EXTERN_ANCHOR + "\nextern void kick75_rf_status_mark_valid(void);", "rf.c extern")
    rf = replace_once(rf, VALID_ANCHOR, VALID_ANCHOR + "\n                    kick75_rf_status_mark_valid();", "rf.c valid marker")

    changes = {
        rules_path: rules,
        rf_path: rf,
        target / "kick75_via_status.c": (source / "kick75_via_status.c").read_text(),
    }
    for path, content in changes.items():
        old = path.read_text() if path.exists() else ""
        print("".join(difflib.unified_diff(old.splitlines(True), content.splitlines(True), fromfile=str(path), tofile=str(path))))
    if not args.write:
        print("Dry run only. Re-run with --write after reviewing the diff; no firmware was built or flashed.")
        return
    for path in (rules_path, rf_path):
        backup = path.with_suffix(path.suffix + ".kick75-control-backup")
        if not backup.exists():
            shutil.copy2(path, backup)
    for path, content in changes.items():
        path.write_text(content)
    print("Patch installed. Build with: qmk compile -kb nuphy/kick75/ansi -km via")


if __name__ == "__main__":
    main()
