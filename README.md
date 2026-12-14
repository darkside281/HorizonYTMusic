<p align="center">
  <img src="assets/icon.svg" alt="Horizon YT Music Logo" width="128" height="128" />
</p>

<h1 align="center">Horizon YT Music</h1>

<p align="center">
  A clean, fast, customizable standalone YouTube Music desktop app for Linux &amp; Windows — designed with live aurora themes, Spotify 3-Pane &amp; Ambient layouts, native EasyEffects PipeWire integration, a 5-band EQ &amp; visualizer, and a floating Qt6 system tray mini-player.
</p>

<p align="center">
  <strong>100% Free &amp; Open Source</strong> &nbsp;·&nbsp; <strong>No Paywalls or Pro Tiers</strong> &nbsp;·&nbsp; <strong>No Telemetry</strong> &nbsp;·&nbsp; <strong>Gear Lever / AppImageUpdate Ready</strong> &nbsp;·&nbsp; <strong>~1 MB AppImage</strong>
</p>

---

## Highlights

- **Native Google Sign-In & MPRIS** — Isolated Chromium profile with full 2FA/passkey sign-in and native Linux media key integration.
- **6 Built-in Themes + Custom CSS** (`Alt + T` → **Themes**):
  - **Horizon Aurora** *(default)* — deep indigo-to-teal sky with teal, sky-blue, and violet aurora accents.
  - **Dynamic Album-Art Glass** — extracts live colors from the currently playing cover art.
  - **Minimalist OLED Black**, **Catppuccin Mocha**, **Emerald Dark**, and **YouTube Music Default**.
- **Switchable Window Layouts** (**Studio → Visuals**):
  - **Spotify 3-Pane** — rounded floating panels with a live right **Now Playing** sidebar (one-click toggle via **`◫`** or `Alt + P`), centered search bar, and Spotify-style bottom player bar.
  - **Ambient / Second-Monitor Mode** (`Alt + A`) — distraction-free fullscreen cover art with **Beat-Reactive Glow & Mirrored Aurora Spectrum**, progress bar, controls, and side-by-side synced lyrics.
  - **Zen / Minimal** (`Alt + Z`) & **Default**, plus dockable Studio controls (**Top Header Bar**, **Bottom Player Bar**, or **Floating**).
  - **UI & Font Scale** slider (`75%–130%`), custom accent color picker, glass blur & glow sliders, **Live Synced Lyrics (LRCLIB)** with click-to-seek in Ambient Mode & Spotify 3-Pane sidebar, and Enhanced Lyrics view.
- **Command Palette (`Ctrl + K`), Private Wrapped Stats & Horizon Connect (Wi-Fi Sync)** — instant Spotlight-style overlay; 100% local **Stats** tab with Export/Merge/Replace `.json`; and **Horizon Connect** (UDP auto-discovery + PIN-paired local HTTP API, see [LAN_SYNC_PROTOCOL.md](LAN_SYNC_PROTOCOL.md)) to remote-control playback and auto-sync deduplicated stats across Linux, Windows, and Android devices on the same Wi-Fi.
- **Audio Engine & EasyEffects (PipeWire)** (**Studio → Audio**):
  - Auto-detects native or Flatpak **EasyEffects**, lists output presets, switches presets live, and toggles global bypass (with optional auto-flatten of browser EQ).
  - Built-in **5-Band Web Audio Equalizer**, **Volume Booster** (up to 200%), **Playback Speed** (`0.5×–2.0×`), **Live Audio Visualizer**, **Sleep Timer**, and **Auto-dismiss "Still listening?"**.
- **KDE / Linux Desktop Integration** (**Studio → Desktop**):
  - **Floating Mini-Player & System Tray** — left-click the tray icon for a compact mini-player with full-height artwork, vector controls, aurora progress bar & track timer; click **`📌`** (or drag / `Alt + M`) to pin it always-on-top.
  - **Tray Icon Styles** — live switch between **Colour**, **White**, and **Black** monochrome icons.
  - **Hide to Tray** (`—` / `Alt + H`), **Autostart on Login** (with optional **Start Hidden in Tray**), **Startup Window Mode** (Normal / Maximized / Fullscreen), **Display Backend** toggle (XWayland / Native Wayland), and **Track-Change Notifications**.

## Quick Start

### Option 1: Linux AppImage (Recommended)
Download `Horizon-YT-Music-x86_64.AppImage` from [Releases](https://github.com/darkside281/HorizonYTMusic/releases), make it executable, and run it:
```bash
chmod +x Horizon-YT-Music-x86_64.AppImage
./Horizon-YT-Music-x86_64.AppImage
```
**Auto-Updates with Gear Lever / AppImageUpdate:**
The AppImage includes embedded `gh-releases-zsync` update metadata (`darkside281/HorizonYTMusic`). Drag it into **[Gear Lever](https://flathub.org/apps/it.mijorus.gearlever)** (or use `appimageupdatetool`) for automatic one-click updates from GitHub Releases.

### Option 2: Windows (Installer or Portable ZIP)
Download either `Horizon-YT-Music-Setup-x64.exe` (standard installer with Start Menu & Desktop shortcuts) or `Horizon-YT-Music-Windows-Portable.zip` from [Releases](https://github.com/darkside281/HorizonYTMusic/releases):
- Requires a Chromium-based browser installed — **Brave** or **Chromium** is recommended (Vivaldi, Edge, and Chrome are also detected automatically).
- Because the Windows binary is unsigned, Windows SmartScreen may show *"Windows protected your PC"* on first launch — click **More info → Run anyway**.
- Includes the full Studio drawer, themes, Spotify 3-Pane & Ambient layouts, 5-band EQ, visualizer, Hide to Tray, Autostart on Login, and the floating Qt6 system tray mini-player (with clickable aurora seek bar).

### Option 3: Run or Build from Source (Linux)
```bash
# Run directly
./launch.sh

# Build your own AppImage
./build-appimage.sh
```

## Requirements
- Linux `x86_64` with **Chromium** (or Brave / Vivaldi / Edge — native or Flatpak) and **Python 3**
- Optional: `PyQt6` or `PySide6` (system tray & floating mini-player), `easyeffects` (PipeWire presets), `kdotool` or `xdotool` (Hide to Tray)

## Distro Setup & Troubleshooting

### Arch / CachyOS (KDE Plasma & Hyprland)
```bash
sudo pacman -S chromium python-pyqt6 fuse2
# Optional: EasyEffects, MPRIS media controls (Hyprland), and Hide to Tray (KDE)
sudo pacman -S easyeffects playerctl kdotool
```
- **KDE Plasma:** XWayland is selected by default so the bottom taskbar shows the custom Horizon aurora icon (you can switch between XWayland and Native Wayland anytime in **Studio → Desktop**).
- **Hyprland / Sway:** Native Wayland is selected automatically on non-KDE Wayland sessions.
  - **System Tray in Waybar:** Make sure `python-pyqt6` and `playerctl` are installed, and enable `"tray"` in `~/.config/waybar/config.jsonc`:
    ```jsonc
    "modules-right": ["tray", "pulseaudio", "clock"],
    "tray": {
      "icon-size": 18,
      "spacing": 8
    }
    ```
    Then reload Waybar (`pkill -SIGUSR2 waybar`).
  - **Floating Mini-Player Window Rule (`~/.config/hypr/hyprland.conf`):** To prevent Hyprland from tiling the pop-out mini-player:
    ```conf
    windowrulev2 = float, class:^(python3)$
    windowrulev2 = pin, class:^(python3)$
    ```

### Fedora (Workstation GNOME & KDE Spin)
```bash
sudo dnf install chromium python3-pyqt6
# Optional: EasyEffects + media/window helpers
sudo dnf install easyeffects playerctl xdotool
```
- **Fedora GNOME:** Install the *AppIndicator and KStatusNotifierItem Support* GNOME extension if you want the system tray icon visible in the top bar (Fedora KDE Spin shows it natively).

### Ubuntu (22.04 / 24.04+)
```bash
# Required to run AppImages on Ubuntu
sudo apt install libfuse2t64   # (use libfuse2 on Ubuntu 22.04)
# Optional: System tray mini-player + media/window helpers
sudo apt install python3-pyqt6 playerctl xdotool
```
- **Avoid Ubuntu's Snap Chromium:** Ubuntu's default `chromium` Snap is strictly sandboxed and can block `--load-extension` and Native Messaging from `~/.config/`. Use **Brave**, **Vivaldi**, or **Flatpak Chromium** (`flatpak install flathub org.chromium.Chromium`) instead.

### Common Troubleshooting
- **AppImage doesn't open / exits silently:**
  - Run it from a terminal (`./Horizon-YT-Music-x86_64.AppImage`) or check the launch log:
    ```bash
    cat ~/.config/ytmusic-linux-profile/last-launch.log
    ```
  - Make sure FUSE2 is installed (or launch via **Gear Lever** / `APPIMAGE_EXTRACT_AND_RUN=1 ./Horizon-YT-Music-x86_64.AppImage`).
  - Make sure a supported Chromium-based browser is installed.
- **EasyEffects presets show up, but audio doesn't change:**
  - Open EasyEffects → **Output → Players** and verify Chromium is enabled (not excluded/muted).
- **Tray icon doesn't appear:**
  - Verify `python3-pyqt6` (or `PySide6`) is installed, and on GNOME ensure the *AppIndicator* extension is enabled.

## Disclaimer
**Horizon YT Music** is an independent, unofficial open-source project and is **not** affiliated with, endorsed by, sponsored by, or officially connected to **YouTube**, **YouTube Music**, **Google LLC**, or **Alphabet Inc.** All product names, logos, brands, and trademarks are the property of their respective owners. This application simply provides a customizable desktop shell and local UI/audio enhancements around the official YouTube Music web experience (`music.youtube.com`).

