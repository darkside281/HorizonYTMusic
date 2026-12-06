#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps"
PIXMAP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/pixmaps"

mkdir -p "$DESKTOP_DIR" "$ICON_DIR" "$PIXMAP_DIR"
cp "$APP_DIR/assets/icon.png" "$ICON_DIR/ytmusic-linux.png"
cp "$APP_DIR/assets/icon.png" "$PIXMAP_DIR/ytmusic-linux.png"

# Primary application launcher entry (Wayland CHROME_DESKTOP + X11 WM_CLASS + App Menu)
cat > "$DESKTOP_DIR/ytmusic-linux.desktop" <<EOF
[Desktop Entry]
Name=Horizon YT Music
Comment=Horizon YT Music — standalone YouTube Music for Linux with live themes & EasyEffects
Exec=$APP_DIR/launch.sh
Icon=$ICON_DIR/ytmusic-linux.png
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Music;Player;
StartupWMClass=ytmusic-linux
EOF

# Wayland fallback matcher for Chromium --app=https://music.youtube.com
cat > "$DESKTOP_DIR/chrome-music.youtube.com__-Default.desktop" <<EOF
[Desktop Entry]
Name=Horizon YT Music
Comment=Horizon YT Music
Exec=$APP_DIR/launch.sh
Icon=$ICON_DIR/ytmusic-linux.png
Terminal=false
Type=Application
NoDisplay=true
StartupWMClass=chrome-music.youtube.com__-Default
EOF

chmod +x "$DESKTOP_DIR/ytmusic-linux.desktop" "$DESKTOP_DIR/chrome-music.youtube.com__-Default.desktop"
update-desktop-database "$DESKTOP_DIR" 2>/dev/null || true
gtk-update-icon-cache -f -t "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor" 2>/dev/null || true
kbuildsycoca6 2>/dev/null || true

echo "Installed custom icon and desktop entries in $DESKTOP_DIR"
