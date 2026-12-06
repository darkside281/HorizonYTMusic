#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROFILE_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/ytmusic-linux-profile"
HOST_DIR="$PROFILE_DIR/NativeMessagingHosts"
EXT_ID="ngohlppmmjicohadoeenibfbhmeidjnk"

find_browser() {
  for bin in chromium chromium-browser google-chrome-stable google-chrome brave brave-browser; do
    if command -v "$bin" >/dev/null 2>&1; then
      command -v "$bin"
      return
    fi
  done
  echo ""
}

BROWSER_BIN="$(find_browser)"
if [[ -z "$BROWSER_BIN" ]]; then
  echo "Error: No Chromium-based browser found (install chromium, google-chrome, or brave)." >&2
  exit 1
fi

mkdir -p "$PROFILE_DIR" "$HOST_DIR"

# Register EasyEffects Native Messaging host inside this isolated app profile
cat > "$HOST_DIR/com.ytmusic.linux.easyeffects.json" <<EOF
{
  "name": "com.ytmusic.linux.easyeffects",
  "description": "EasyEffects preset controller for YouTube Music Linux Studio",
  "path": "$APP_DIR/native-host/easyeffects-host.py",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://$EXT_ID/"
  ]
}
EOF

# Ensure desktop icon entries are installed so Wayland/X11 shows the custom icon instead of Chromium's
if [[ ! -f "$HOME/.local/share/applications/ytmusic-linux.desktop" ]]; then
  "$APP_DIR/install-desktop.sh" >/dev/null 2>&1 || true
fi

# Tell Chromium (Ozone/Wayland) which .desktop entry owns this window so the taskbar uses our custom icon
export CHROME_DESKTOP="ytmusic-linux.desktop"

OZONE_PLATFORM="x11"
if [[ -f "$PROFILE_DIR/display-backend" ]] && [[ "$(cat "$PROFILE_DIR/display-backend" 2>/dev/null)" == "wayland" ]]; then
  OZONE_PLATFORM="wayland"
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

"$BROWSER_BIN" \
  --app="https://music.youtube.com" \
  --user-data-dir="$PROFILE_DIR" \
  --load-extension="$APP_DIR/extension" \
  --disable-features=DisableLoadExtensionCommandLineSwitch \
  --class="ytmusic-linux" \
  --ozone-platform="$OZONE_PLATFORM" \
  --no-first-run \
  --no-default-browser-check \
  "${STARTUP_FLAGS[@]}" \
  "${PASS_ARGS[@]}" &
CHROME_PID=$!

# Start native KDE/Qt6 system tray icon (auto-exits when Chromium closes)
if command -v python3 >/dev/null 2>&1 && [[ -f "$APP_DIR/tray/tray.py" ]]; then
  QT_QPA_PLATFORM=xcb python3 "$APP_DIR/tray/tray.py" --pid "$CHROME_PID" --icons-dir "$APP_DIR/assets" --state-file "$PROFILE_DIR/tray-icon-style" >/dev/null 2>&1 &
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
