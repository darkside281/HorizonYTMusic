<p align="center">
  <img src="assets/icon.svg" alt="Horizon YT Music Logo" width="128" height="128" />
</p>

<h1 align="center">Horizon YT Music</h1>

<p align="center">
  A clean, fast, customizable standalone YouTube Music desktop app for Linux — designed with live aurora themes, Spotify 3-Pane &amp; Ambient layouts, native EasyEffects PipeWire integration, a 5-band EQ &amp; visualizer, and a floating Qt6 system tray mini-player.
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
**Auto-Updates with Gear Lever / AppImageUpdate:**
The AppImage includes embedded `gh-releases-zsync` update metadata (`darkside281/HorizonYTMusic`). Drag it into **[Gear Lever](https://flathub.org/apps/it.mijorus.gearlever)** (or use `appimageupdatetool`) for automatic one-click updates from GitHub Releases.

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

## Disclaimer
**Horizon YT Music** is an independent, unofficial open-source project and is **not** affiliated with, endorsed by, sponsored by, or officially connected to **YouTube**, **YouTube Music**, **Google LLC**, or **Alphabet Inc.** All product names, logos, brands, and trademarks are the property of their respective owners. This application simply provides a customizable desktop shell and local UI/audio enhancements around the official YouTube Music web experience (`music.youtube.com`).

