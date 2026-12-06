#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD_DIR="$PROJECT_DIR/build"
APPDIR="$BUILD_DIR/Horizon-YT-Music.AppDir"
OUT_APPIMAGE="$PROJECT_DIR/Horizon-YT-Music-x86_64.AppImage"
TOOL_CACHE="$BUILD_DIR/appimagetool-x86_64.AppImage"
RUNTIME_CACHE="$BUILD_DIR/runtime-x86_64"

rm -rf "$APPDIR"
mkdir -p "$APPDIR/usr/share/ytmusic-linux"

# Copy app assets, extension, EasyEffects native host, and system tray helper
cp -r "$PROJECT_DIR/extension" "$APPDIR/usr/share/ytmusic-linux/"
cp -r "$PROJECT_DIR/native-host" "$APPDIR/usr/share/ytmusic-linux/"
cp -r "$PROJECT_DIR/tray" "$APPDIR/usr/share/ytmusic-linux/"
cp -r "$PROJECT_DIR/assets" "$APPDIR/usr/share/ytmusic-linux/"
cp "$PROJECT_DIR/assets/icon.png" "$APPDIR/ytmusic-linux.png"
cp "$PROJECT_DIR/assets/icon.png" "$APPDIR/.DirIcon"
chmod +x "$APPDIR/usr/share/ytmusic-linux/native-host/easyeffects-host.py" "$APPDIR/usr/share/ytmusic-linux/tray/tray.py"

# Top-level .desktop required by AppImage spec
cat > "$APPDIR/ytmusic-linux.desktop" <<'EOF'
[Desktop Entry]
Name=Horizon YT Music
Comment=Horizon YT Music — standalone YouTube Music for Linux with live themes & EasyEffects
Exec=AppRun
Icon=ytmusic-linux
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Music;Player;
StartupWMClass=ytmusic-linux
EOF

# Self-contained AppRun launcher
cat > "$APPDIR/AppRun" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROFILE_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/ytmusic-linux-profile"
RUNTIME_DIR="$PROFILE_DIR/runtime"
HOST_DIR="$PROFILE_DIR/NativeMessagingHosts"
EXT_ID="ngohlppmmjicohadoeenibfbhmeidjnk"

find_browser() {
  for bin in chromium chromium-browser ungoogled-chromium brave brave-browser google-chrome-stable google-chrome vivaldi vivaldi-stable microsoft-edge-stable; do
    if command -v "$bin" >/dev/null 2>&1; then
      command -v "$bin"
      return
    fi
  done
  if command -v flatpak >/dev/null 2>&1; then
    for appid in org.chromium.Chromium com.brave.Browser com.google.Chrome; do
      if flatpak info "$appid" >/dev/null 2>&1; then
        echo "flatpak:$appid"
        return
      fi
    done
  fi
  echo ""
}

notify_err() {
  echo "Error: $1" >&2
  command -v notify-send >/dev/null 2>&1 && notify-send -u critical "Horizon YT Music" "$1" || true
}

BROWSER_BIN="$(find_browser)"
if [[ -z "$BROWSER_BIN" ]]; then
  notify_err "No Chromium-based browser found. Install Chromium (e.g. sudo pacman -S chromium) or Brave."
  exit 1
fi

mkdir -p "$PROFILE_DIR" "$RUNTIME_DIR" "$HOST_DIR"

# Sync extension, native host, assets, and tray script out of the temporary FUSE mount into a stable path
rm -rf "$RUNTIME_DIR/extension" "$RUNTIME_DIR/native-host" "$RUNTIME_DIR/tray" "$RUNTIME_DIR/assets"
cp -r "$HERE/usr/share/ytmusic-linux/extension" "$RUNTIME_DIR/extension"
cp -r "$HERE/usr/share/ytmusic-linux/native-host" "$RUNTIME_DIR/native-host"
cp -r "$HERE/usr/share/ytmusic-linux/tray" "$RUNTIME_DIR/tray"
cp -r "$HERE/usr/share/ytmusic-linux/assets" "$RUNTIME_DIR/assets"
chmod +x "$RUNTIME_DIR/native-host/easyeffects-host.py" "$RUNTIME_DIR/tray/tray.py"

# Register EasyEffects Native Messaging host
cat > "$HOST_DIR/com.ytmusic.linux.easyeffects.json" <<HOSTEOF
{
  "name": "com.ytmusic.linux.easyeffects",
  "description": "EasyEffects preset controller for YouTube Music Linux Studio",
  "path": "$RUNTIME_DIR/native-host/easyeffects-host.py",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://$EXT_ID/"
  ]
}
HOSTEOF

# Install custom icon & desktop matcher so Wayland/X11 taskbar shows our icon
DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps"
PIXMAP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/pixmaps"
mkdir -p "$DESKTOP_DIR" "$ICON_DIR" "$PIXMAP_DIR"
cp "$HERE/ytmusic-linux.png" "$ICON_DIR/ytmusic-linux.png"
cp "$HERE/ytmusic-linux.png" "$PIXMAP_DIR/ytmusic-linux.png"
gtk-update-icon-cache -f -t "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor" 2>/dev/null || true
kbuildsycoca6 2>/dev/null || true

APP_EXEC="${APPIMAGE:-$HERE/AppRun}"
cat > "$DESKTOP_DIR/ytmusic-linux.desktop" <<DESKEOF
[Desktop Entry]
Name=Horizon YT Music
Comment=Horizon YT Music — standalone YouTube Music for Linux with live themes & EasyEffects
Exec="$APP_EXEC"
Icon=$ICON_DIR/ytmusic-linux.png
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Music;Player;
StartupWMClass=ytmusic-linux
DESKEOF

cat > "$DESKTOP_DIR/chrome-music.youtube.com__-Default.desktop" <<DESKEOF
[Desktop Entry]
Name=Horizon YT Music
Comment=Horizon YT Music
Exec="$APP_EXEC"
Icon=$ICON_DIR/ytmusic-linux.png
Terminal=false
Type=Application
NoDisplay=true
StartupWMClass=chrome-music.youtube.com__-Default
DESKEOF

export CHROME_DESKTOP="ytmusic-linux.desktop"

# Default to XWayland on KDE (for custom taskbar icon), Native Wayland on Hyprland/Sway/pure Wayland
if [[ -z "${DISPLAY:-}" ]] || [[ "${XDG_CURRENT_DESKTOP:-}" != *KDE* && -n "${WAYLAND_DISPLAY:-}" ]]; then
  OZONE_PLATFORM="wayland"
else
  OZONE_PLATFORM="x11"
fi
if [[ -f "$PROFILE_DIR/display-backend" ]]; then
  SAVED_BACKEND="$(cat "$PROFILE_DIR/display-backend" 2>/dev/null || true)"
  if [[ "$SAVED_BACKEND" == "wayland" ]]; then
    OZONE_PLATFORM="wayland"
  elif [[ "$SAVED_BACKEND" == "x11" && -n "${DISPLAY:-}" ]]; then
    OZONE_PLATFORM="x11"
  fi
fi

STARTUP_MODE="maximized"
if [[ -f "$PROFILE_DIR/startup-mode" ]]; then
  STARTUP_MODE="$(cat "$PROFILE_DIR/startup-mode" 2>/dev/null || echo maximized)"
fi
STARTUP_FLAGS=()
case "$STARTUP_MODE" in
  maximized) STARTUP_FLAGS+=(--start-maximized) ;;
  fullscreen) STARTUP_FLAGS+=(--start-fullscreen) ;;
esac

START_HIDDEN=0
PASS_ARGS=()
for arg in "$@"; do
  if [[ "$arg" == "--start-hidden" ]]; then
    START_HIDDEN=1
  else
    PASS_ARGS+=("$arg")
  fi
done

BROWSER_CMD=("$BROWSER_BIN")
if [[ "$BROWSER_BIN" == flatpak:* ]]; then
  BROWSER_CMD=(flatpak run --filesystem="$PROFILE_DIR" --filesystem="$RUNTIME_DIR" "${BROWSER_BIN#flatpak:}")
fi

"${BROWSER_CMD[@]}" \
  --app="https://music.youtube.com" \
  --user-data-dir="$PROFILE_DIR" \
  --load-extension="$RUNTIME_DIR/extension" \
  --disable-features=DisableLoadExtensionCommandLineSwitch \
  --class="ytmusic-linux" \
  --ozone-platform="$OZONE_PLATFORM" \
  --no-first-run \
  --no-default-browser-check \
  "${STARTUP_FLAGS[@]}" \
  "${PASS_ARGS[@]}" 2>"$PROFILE_DIR/last-launch.log" &
CHROME_PID=$!

# Start native KDE/Qt6 system tray icon (auto-exits when Chromium closes)
if command -v python3 >/dev/null 2>&1 && [[ -f "$RUNTIME_DIR/tray/tray.py" ]]; then
  TRAY_QT_PLATFORM="wayland"
  if [[ -n "${DISPLAY:-}" ]]; then
    TRAY_QT_PLATFORM="xcb"
  fi
  QT_QPA_PLATFORM="$TRAY_QT_PLATFORM" python3 "$RUNTIME_DIR/tray/tray.py" --pid "$CHROME_PID" --icons-dir "$RUNTIME_DIR/assets" --state-file "$PROFILE_DIR/tray-icon-style" >/dev/null 2>&1 &
fi

# If launched with --start-hidden (e.g. Autostart), hide window to tray once it maps
if [[ "$START_HIDDEN" == "1" ]] && command -v kdotool >/dev/null 2>&1; then
  (
    for _ in 1 2 3 4 5 6 7 8; do
      sleep 0.6
      WIDS=$(kdotool search --name "YouTube Music" 2>/dev/null || true)
      if [[ -n "$WIDS" ]]; then
        while IFS= read -r wid; do
          [[ -n "$wid" ]] && kdotool windowstate --add SKIP_TASKBAR --add SKIP_PAGER --add MINIMIZED "$wid" 2>/dev/null || true
        done <<< "$WIDS"
        break
      fi
    done
  ) &
fi

wait "$CHROME_PID"
EOF

chmod +x "$APPDIR/AppRun"

# Find or download appimagetool
APPIMAGETOOL=""
if command -v appimagetool >/dev/null 2>&1; then
  APPIMAGETOOL="$(command -v appimagetool)"
elif [[ -x "$TOOL_CACHE" ]]; then
  APPIMAGETOOL="$TOOL_CACHE"
else
  echo "Downloading official appimagetool-x86_64.AppImage..."
  mkdir -p "$BUILD_DIR"
  curl -fL "https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage" -o "$TOOL_CACHE"
  chmod +x "$TOOL_CACHE"
  APPIMAGETOOL="$TOOL_CACHE"
fi

if [[ ! -f "$RUNTIME_CACHE" ]]; then
  echo "Downloading official AppImage type2 runtime..."
  curl -fL "https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64" -o "$RUNTIME_CACHE"
fi

UPDATE_INFO="gh-releases-zsync|darkside281|HorizonYTMusic|latest|Horizon-YT-Music-*x86_64.AppImage.zsync"

echo "Building $OUT_APPIMAGE..."
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 "$APPIMAGETOOL" \
  --runtime-file "$RUNTIME_CACHE" \
  -u "$UPDATE_INFO" \
  "$APPDIR" "$OUT_APPIMAGE"
chmod +x "$OUT_APPIMAGE"

TARGET_DIR="/home/david/Documents/Project Work/YT Music"
if mkdir -p "$TARGET_DIR" 2>/dev/null && cp "$OUT_APPIMAGE" "$TARGET_DIR/.tmp-appimage" 2>/dev/null; then
  chmod +x "$TARGET_DIR/.tmp-appimage"
  mv -f "$TARGET_DIR/.tmp-appimage" "$TARGET_DIR/$(basename "$OUT_APPIMAGE")"
  echo "Copied to: $TARGET_DIR/$(basename "$OUT_APPIMAGE")"
fi

echo "Done! Created: $OUT_APPIMAGE"
