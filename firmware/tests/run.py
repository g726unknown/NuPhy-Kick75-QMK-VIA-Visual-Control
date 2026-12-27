#!/usr/bin/env python3
"""Host RF tests. Pass a NuPhy checkout containing f1856912 for integration and debounce tests."""
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
FIRMWARE = HERE.parent
KEYBOARD = Path("keyboards/nuphy/kick75/ansi")
BASE = "f1856912d603800eaca227ae2e1c5c8548fdf261"


def build_test(work, name, source, *files):
    binary = work / name
    # NuPhy uart_send_report_nkro uses the global nkro_report instead of its argument.
    flags = ["-Wno-unused-parameter"] if "rf.c" in files else []
    subprocess.run([
        "cc", "-std=c11", "-Wall", "-Wextra", "-Werror", "-g", *flags,
        *shlex.split(os.environ.get("CFLAGS", "")),
        "-I", source, "-I", HERE / "stubs", HERE / (name + ".c"),
        *(source / filename for filename in files), "-o", binary,
    ], check=True)
    subprocess.run([binary], check=True)


def integration(work, checkout):
    # Read committed files only. Neither the checkout nor any device is touched.
    target = work / KEYBOARD
    target.mkdir(parents=True)
    originals = {}
    patched = ("keyboard.json", "rules.mk", "ansi.c", "rf.c", "rf_driver.c", "sleep.c", "side.c")
    for name in (*patched, "ansi.h", "rf_driver.h"):
        data = subprocess.check_output(["git", "-C", checkout, "show", f"{BASE}:{KEYBOARD}/{name}"])
        originals[name] = data
        (target / name).write_bytes(data)

    def snapshot():
        return {p.name: p.read_bytes() for p in target.iterdir()}

    def patch(*options, success=True):
        result = subprocess.run([sys.executable, FIRMWARE / "apply.py", work, *options],
                                capture_output=True, text=True)
        assert (result.returncode == 0) == success, result.stderr
        return result.stdout.splitlines()[:-1]

    preview = patch()
    assert snapshot() == originals
    for name in ("rf.c", "keyboard.json"):
        (target / name).write_bytes(originals[name] + b"\n")
        edited = snapshot()
        patch("--write", success=False)
        assert snapshot() == edited
        (target / name).write_bytes(originals[name])
    written = patch("--write")
    assert written == preview
    installed = snapshot()
    for name in patched:
        assert installed[name + ".kick75-control-backup"] == originals[name]
    patch("--write", success=False)
    assert snapshot() == installed

    # Run the selected QMK implementation with a simulated clock and key matrix.
    config = json.loads(installed["keyboard.json"])
    expected = json.loads(originals["keyboard.json"])
    expected.update(debounce=5, build={"debounce_type": "sym_eager_pk"})
    assert config == expected
    algorithm = config["build"]["debounce_type"] + ".c"
    for path in ("quantum/debounce.h", "quantum/debounce/" + algorithm):
        (work / Path(path).name).write_bytes(
            subprocess.check_output(["git", "-C", checkout, "show", f"{BASE}:{path}"]))
    (work / "matrix.h").write_text(
        "typedef uint32_t matrix_row_t;\n"
        f"#define MATRIX_COLS {len(config['matrix_pins']['cols'])}\n"
        f"#define MATRIX_ROWS {len(config['matrix_pins']['rows'])}\n"
        f"#define DEBOUNCE {config['debounce']}\n")
    build_test(work, "debounce_test", work, algorithm)

    # Compile the stock activity timer without the rest of the keyboard UI.
    ansi = (target / "ansi.c").read_text()
    start = ansi.index("void timer_pro(void)\n{")
    (target / "timer_pro.inc").write_text(ansi[start:ansi.index("\n}", start) + 2])
    for name in ("uart.h", "hal_usb.h", "usb_main.h", "via.h", "host.h"):
        (target / name).touch()  # hardware declarations are in stubs/quantum.h
    (target / "host_driver.h").write_text('#include "quantum.h"\n')
    build_test(work, "integration_test", target, "rf.c", "rf_driver.c", "sleep.c", "kick75_rf.c",
               "kick75_agent_light.c", "kick75_via_status.c")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        build_test(Path(tmp), "rf_test", FIRMWARE / KEYBOARD, "kick75_rf.c")
        if len(sys.argv) > 1:
            integration(Path(tmp), sys.argv[1])
