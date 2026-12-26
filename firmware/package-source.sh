#!/usr/bin/env bash
# Export only committed upstream files and this project's firmware patch.
set -euo pipefail
cd "$(dirname "$0")/.."
qmk=$(realpath "${1:?provide a NuPhy QMK checkout}")
out=$(realpath -m "${2:?provide an output directory}")
version=$(node -p 'require("./package.json").version')
name="Kick75.QMK.VIA.ANSI-$version"
base=f1856912d603800eaca227ae2e1c5c8548fdf261
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
tree="$work/$name-source"
mkdir -p "$tree/qmk_firmware" "$out"

git -C "$qmk" archive "$base" | tar -x -C "$tree/qmk_firmware"
for module in chibios chibios-contrib lufa printf; do
    dir="lib/$module"
    commit=$(git -C "$qmk" rev-parse "$base:$dir")
    git -C "$qmk/$dir" archive "$commit" | tar -x -C "$tree/qmk_firmware/$dir"
done
python3 firmware/apply.py "$tree/qmk_firmware" --write > /dev/null
cp firmware/SOURCE.md "$tree/README.md"
cp LICENSES/GPL-2.0-or-later.txt "$tree/"
tar --sort=name --owner=0 --group=0 --mtime="@$(git -C "$qmk" show -s --format=%ct "$base")" \
    --exclude='*.kick75-control-backup' -C "$work" -czf "$out/$name-source.tar.gz" "$name-source"
