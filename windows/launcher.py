#!/usr/bin/env python3
"""Horizon YT Music — Windows launcher & system tray host."""

import argparse
import json
import os
import shutil
import subprocess
import sys
import threading
import time


EXTENSION_ID = "ngohlppmmjicohadoeenibfbhmeidjnk"
NATIVE_HOST_NAME = "com.ytmusic.linux.easyeffects"


def get_app_root() -> str:
    """Return directory containing bundled extension/ and assets/."""
    if getattr(sys, "frozen", False):
        meipass = getattr(sys, "_MEIPASS", None)
        if meipass and os.path.isdir(os.path.join(meipass, "extension")):
            return meipass
        exe_dir = os.path.dirname(sys.executable)
        if os.path.isdir(os.path.join(exe_dir, "extension")):
            return exe_dir
        internal = os.path.join(exe_dir, "_internal")
        if os.path.isdir(os.path.join(internal, "extension")):
            return internal
        return exe_dir
    return os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def get_exe_dir() -> str:
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def get_base_data_dir() -> str:
    local_app_data = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(local_app_data, "HorizonYTMusic")


def get_profile_dir() -> str:
    override = os.environ.get("HORIZON_PROFILE_DIR")
    if override:
        return override
    return os.path.join(get_base_data_dir(), "profile")


def register_native_host(host_exe: str) -> None:
    """Write native messaging manifest and register in HKCU for Chromium browsers."""
    manifest_dir = os.path.join(get_base_data_dir(), "native-host")
    os.makedirs(manifest_dir, exist_ok=True)
    manifest_path = os.path.join(manifest_dir, f"{NATIVE_HOST_NAME}.json")

    manifest = {
        "name": NATIVE_HOST_NAME,
        "description": "Horizon YT Music desktop bridge",
        "path": host_exe,
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{EXTENSION_ID}/"],
    }
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    if sys.platform != "win32":
        return

    import winreg

    reg_paths = [
        rf"Software\Google\Chrome\NativeMessagingHosts\{NATIVE_HOST_NAME}",
        rf"Software\Chromium\NativeMessagingHosts\{NATIVE_HOST_NAME}",
        rf"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\{NATIVE_HOST_NAME}",
        rf"Software\Microsoft\Edge\NativeMessagingHosts\{NATIVE_HOST_NAME}",
        rf"Software\Vivaldi\NativeMessagingHosts\{NATIVE_HOST_NAME}",
    ]
    for reg_path in reg_paths:
        try:
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, reg_path) as key:
                winreg.SetValueEx(key, "", 0, winreg.REG_SZ, manifest_path)
        except OSError:
            pass


def find_chromium_browser() -> str | None:
    """Locate a Chromium-based browser on Windows (preferring Brave/Chromium/Vivaldi)."""
    pf = os.environ.get("ProgramFiles", r"C:\Program Files")
    pf86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
    lad = os.environ.get("LOCALAPPDATA", "")

    candidates = [
        # 1. Brave (best --load-extension support on Windows)
        os.path.join(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
        os.path.join(pf86, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
        os.path.join(lad, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
        # 2. Chromium / Ungoogled Chromium
        os.path.join(lad, "Chromium", "Application", "chrome.exe"),
        os.path.join(pf, "Chromium", "Application", "chrome.exe"),
        # 3. Vivaldi
        os.path.join(lad, "Vivaldi", "Application", "vivaldi.exe"),
        os.path.join(pf, "Vivaldi", "Application", "vivaldi.exe"),
        # 4. Microsoft Edge (pre-installed on Windows 10/11)
        os.path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
        os.path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
        # 5. Google Chrome
        os.path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
        os.path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
        os.path.join(lad, "Google", "Chrome", "Application", "chrome.exe"),
    ]

    for path in candidates:
        if path and os.path.isfile(path):
            return path

    for binary in ("brave.exe", "chrome.exe", "msedge.exe", "vivaldi.exe"):
        found = shutil.which(binary)
        if found:
            return found

    return None


def read_startup_mode(profile_dir: str) -> str:
    mode_file = os.path.join(profile_dir, "startup-mode")
    try:
        with open(mode_file, "r", encoding="utf-8") as f:
            val = f.read().strip().lower()
            if val in ("normal", "maximized", "fullscreen"):
                return val
    except OSError:
        pass
    return "maximized"


def show_error_dialog(title: str, message: str) -> None:
    try:
        import ctypes

        ctypes.windll.user32.MessageBoxW(0, message, title, 0x10)
    except Exception:
        print(f"{title}: {message}", file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser(description="Horizon YT Music for Windows")
    parser.add_argument("--start-hidden", action="store_true", help="Start minimized to system tray")
    args, _unknown = parser.parse_known_args()

    app_root = get_app_root()
    exe_dir = get_exe_dir()
    ext_dir = os.path.join(app_root, "extension")
    assets_dir = os.path.join(app_root, "assets")
    profile_dir = get_profile_dir()
    os.makedirs(profile_dir, exist_ok=True)

    # Record current executable path for Studio -> Autostart
    if getattr(sys, "frozen", False):
        try:
            with open(os.path.join(profile_dir, "exe-path"), "w", encoding="utf-8") as f:
                f.write(sys.executable)
        except OSError:
            pass

    # Register native messaging host
    for candidate in (
        os.path.join(exe_dir, "native-host", "horizon-native-host.exe"),
        os.path.join(exe_dir, "horizon-native-host.exe"),
    ):
        if os.path.isfile(candidate):
            register_native_host(candidate)
            break

    browser = find_chromium_browser()
    if not browser:
        show_error_dialog(
            "Horizon YT Music — Browser Required",
            "No Chromium-based browser was found.\n\n"
            "Please install Brave (recommended), Chromium, Vivaldi, or Microsoft Edge, "
            "then launch Horizon YT Music again.",
        )
        return 1

    # Ensure tray module is importable both frozen and unfrozen
    tray_dir = os.path.join(app_root, "tray")
    if os.path.isdir(tray_dir) and tray_dir not in sys.path:
        sys.path.insert(0, tray_dir)

    import tray as horizon_tray

    startup_mode = read_startup_mode(profile_dir)
    cmd = [
        browser,
        f"--user-data-dir={profile_dir}",
        "--app=https://music.youtube.com",
        f"--load-extension={ext_dir}",
        f"--disable-extensions-except={ext_dir}",
        "--no-first-run",
        "--no-default-browser-check",
        "--class=HorizonYTMusic",
    ]
    if startup_mode == "fullscreen":
        cmd.append("--start-fullscreen")
    elif startup_mode == "maximized":
        cmd.append("--start-maximized")

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    if args.start_hidden:
        def _hide_when_ready():
            for _ in range(30):
                time.sleep(0.4)
                horizon_tray.control_ytm_window("minimize")
        threading.Thread(target=_hide_when_ready, daemon=True).start()

    state_file = os.path.join(profile_dir, "tray-icon-style")
    return horizon_tray.main([
        "--pid", str(proc.pid),
        "--icons-dir", assets_dir,
        "--state-file", state_file,
    ])


if __name__ == "__main__":
    sys.exit(main())
