#!/bin/sh
# Installs (or with --uninstall removes) the desktop entry and icon for the current user.
# The desktop file hardcodes the path of this checkout, so it is generated at install time.
set -eu

dir=$(cd "$(dirname "$0")/.." && pwd)
apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
icons="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/scalable/apps"

if [ "${1:-}" = "--uninstall" ]; then
  rm -f "$apps/adb-wifi.desktop" "$icons/adb-wifi.svg"
  echo "Removed desktop entry and icon"
else
  if [ ! -x "$dir/node_modules/electron/dist/electron" ]; then
    echo "Electron is not installed in $dir. Run 'npm install' first." >&2
    exit 1
  fi
  mkdir -p "$apps" "$icons"
  sed "s|@DIR@|$dir|g" "$dir/distro/adb-wifi.desktop" > "$apps/adb-wifi.desktop"
  cp "$dir/distro/adb-wifi.svg" "$icons/adb-wifi.svg"
  command -v desktop-file-validate >/dev/null && desktop-file-validate "$apps/adb-wifi.desktop"
  echo "Installed $apps/adb-wifi.desktop"
fi

command -v update-desktop-database >/dev/null && update-desktop-database "$apps" || true
command -v gtk-update-icon-cache >/dev/null &&
  gtk-update-icon-cache -q -t "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor" || true
