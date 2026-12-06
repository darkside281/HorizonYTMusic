# Horizon YT Music

A standalone, highly customizable **YouTube Music** desktop app for Linux (`x86_64` AppImage), built on Chromium `--app` mode, a Manifest V3 Studio extension, a zero-dependency Python 3 native host, and a native Qt6 system tray mini-player.

## Highlights

- **Native Google Sign-In & MPRIS** — Isolated Chromium profile with full 2FA/passkey sign-in and native Linux media key integration.
- **6 Built-in Themes + Custom CSS** (`Alt + T` → **Themes**):
  - **Horizon Aurora** *(default)* — deep indigo-to-teal sky with teal, sky-blue, and violet aurora accents.
  - **Dynamic Album-Art Glass** — extracts live colors from the currently playing cover art.
  - **Minimalist OLED Black**, **Catppuccin Mocha**, **Emerald Dark**, and **YouTube Music Default**.
- **Switchable Window Layouts** (**Studio → Visuals**):
  - **Spotify 3-Pane** — rounded floating panels with a live right **Now Playing** sidebar (one-click toggle via **`◫`** or `Alt + P`), centered search bar, and Spotify-style bottom player bar.
  - **Ambient / Second-Monitor Mode** (`Alt + A`) — distraction-free fullscreen cover art, aurora progress bar, controls, and side-by-side lyrics.
  - **Zen / Minimal** (`Alt + Z`) & **Default**.
  - **UI & Font Scale** slider (`75%–130%`), custom accent color picker, glass blur & glow sliders, and Enhanced Lyrics view.
- **Audio Engine & EasyEffects (PipeWire)** (**Studio → Audio**):
  - Auto-detects native or Flatpak **EasyEffects**, lists output presets, switches presets live, and toggles global bypass (with optional auto-flatten of browser EQ).
  - Built-in **5-Band Web Audio Equalizer**, **Volume Booster** (up to 200%), **Playback Speed** (`0.5×–2.0×`), **Live Audio Visualizer**, **Sleep Timer**, and **Auto-dismiss "Still listening?"**.
- **KDE / Linux Desktop Integration** (**Studio → Desktop**):
  - **Floating Mini-Player & System Tray** — left-click the tray icon for a compact mini-player with full-height artwork, vector controls, aurora progress bar & track timer; click **`📌`** (or drag / `Alt + M`) to pin it always-on-top.
  - **Tray Icon Styles** — live switch between **Colour**, **White**, and **Black** monochrome icons.
  - **Hide to Tray** (`—` / `Alt + H`), **Autostart on Login** (with optional **Start Hidden in Tray**), **Startup Window Mode** (Normal / Maximized / Fullscreen), **Display Backend** toggle (XWayland / Native Wayland), and **Track-Change Notifications**.

## Quick Start

### Option 1: AppImage (Recommended)
Download `Horizon-YT-Music-x86_64.AppImage` from [Releases](https://github.com/darkside281/HorizonYTMusic/releases), make it executable, and run it:
```bash
chmod +x Horizon-YT-Music-x86_64.AppImage
./Horizon-YT-Music-x86_64.AppImage
```

### Option 2: Run or Build from Source
```bash
# Run directly
./launch.sh

# Build your own AppImage
./build-appimage.sh
```

## Requirements
- Linux `x86_64` with **Chromium** (or Brave) and **Python 3**
- Optional: `PyQt6` or `PySide6` (system tray & mini-player), `easyeffects` (PipeWire presets), `kdotool` or `xdotool` (Hide to Tray)
