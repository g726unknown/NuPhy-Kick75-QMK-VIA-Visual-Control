#!/bin/sh
set -eu
if [ "$(id -u)" -ne 0 ]; then
  echo "Run with sudo: sudo sh packaging/linux/install-udev-rule.sh" >&2
  exit 1
fi

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
RULE_PATH=/etc/udev/rules.d/99-kick75.rules
TARGET_USER="${SUDO_USER:-}"
if [ -z "$TARGET_USER" ] || [ "$TARGET_USER" = "root" ]; then
  TARGET_USER="${KICK75_USER:-}"
fi

if [ -n "$TARGET_USER" ] && id "$TARGET_USER" >/dev/null 2>&1; then
  # TAG+="uaccess" works on most desktops. Some login sessions fail to apply
  # the ACL, so also grant a system device group that the invoking user is a
  # member of (uucp/plugdev/dialout), or the user's primary group as fallback.
  TARGET_GROUP=""
  USER_GROUPS=$(id -nG "$TARGET_USER")
  for candidate in uucp plugdev dialout; do
    if getent group "$candidate" >/dev/null 2>&1 && printf '%s\n' "$USER_GROUPS" | tr ' ' '\n' | grep -qx "$candidate"; then
      TARGET_GROUP="$candidate"
      break
    fi
  done
  if [ -z "$TARGET_GROUP" ]; then
    TARGET_GROUP=$(id -gn "$TARGET_USER")
  fi
  cat > "$RULE_PATH" <<EOF
# NuPhy Kick75 QMK/VIA Raw HID (USB interface 01) — access for local user $TARGET_USER
SUBSYSTEM=="hidraw", KERNEL=="hidraw*", ATTRS{idVendor}=="19f5", ATTRS{idProduct}=="32d5", ENV{ID_USB_INTERFACE_NUM}=="01", TAG+="uaccess", MODE="0660", GROUP="$TARGET_GROUP"
# NuPhy Kick75 2.4G dongle keyboard interface (LED output reports, USB interface 00)
SUBSYSTEM=="hidraw", KERNEL=="hidraw*", ATTRS{idVendor}=="19f5", ATTRS{idProduct}=="3247", ENV{ID_USB_INTERFACE_NUM}=="00", TAG+="uaccess", MODE="0660", GROUP="$TARGET_GROUP"
# NuPhy Kick75 Bluetooth HID keyboard interface (LED output reports; HID bus 0005)
SUBSYSTEM=="hidraw", KERNEL=="hidraw*", ENV{HID_ID}=="0005:000019F5:*", ENV{HID_NAME}=="NuPhy*Kick75*", TAG+="uaccess", MODE="0660", GROUP="$TARGET_GROUP"
EOF
  chmod 0644 "$RULE_PATH"
  echo "Installed rule granting group '$TARGET_GROUP' (user $TARGET_USER) access to Kick75 Raw HID."
else
  install -m 0644 "$SCRIPT_DIR/99-kick75.rules" "$RULE_PATH"
  echo "Installed generic uaccess rule for Kick75 Raw HID."
fi

udevadm control --reload-rules
udevadm trigger --action=change --subsystem-match=hidraw
echo "Rule installed. If access is still denied, unplug and reconnect the Kick75 or reboot."
