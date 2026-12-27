#!/usr/bin/env bash
# Save this manifest alongside a verified build. CI compares it before packaging.
set -euo pipefail
cd "$(dirname "$0")/.."
export LC_ALL=C
version=$(node -p 'require("./package.json").version')
sha256sum "firmware/prebuilt/Kick75.QMK.VIA.ANSI-$version.bin" \
    firmware/SOURCE.md firmware/apply.py firmware/package-source.sh \
    firmware/keyboards/nuphy/kick75/ansi/*.[ch]
