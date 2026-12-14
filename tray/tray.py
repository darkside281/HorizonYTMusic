#!/usr/bin/env python3
import argparse
import json
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.parse
import urllib.request

try:
    from PyQt6.QtCore import QEvent, QPointF, QSize, Qt, QTimer
    from PyQt6.QtGui import QAction, QColor, QCursor, QIcon, QPainter, QPainterPath, QPixmap, QPolygonF
    from PyQt6.QtWidgets import (
        QApplication,
        QFrame,
        QHBoxLayout,
        QLabel,
        QListWidget,
        QListWidgetItem,
        QMenu,
        QProgressBar,
        QPushButton,
        QSizeGrip,
        QSystemTrayIcon,
        QVBoxLayout,
        QWidget,
    )
except ImportError:
    from PySide6.QtCore import QEvent, QPointF, QSize, Qt, QTimer
    from PySide6.QtGui import QAction, QColor, QCursor, QIcon, QPainter, QPainterPath, QPixmap, QPolygonF
    from PySide6.QtWidgets import (
        QApplication,
        QFrame,
        QHBoxLayout,
        QLabel,
        QListWidget,
        QListWidgetItem,
        QMenu,
        QProgressBar,
        QPushButton,
        QSizeGrip,
        QSystemTrayIcon,
        QVBoxLayout,
        QWidget,
    )

ICON_MAP = {
    "color": "icon.png",
    "white": "icon-white.png",
    "black": "icon-black.png",
}


def find_mpris_bus(target_pid: int | None) -> str | None:
    try:
        out = subprocess.check_output(
            ["qdbus6"], text=True, stderr=subprocess.DEVNULL, timeout=1.5
        )
    except Exception:
        return None

    candidates = [
        line.strip()
        for line in out.splitlines()
        if "org.mpris.MediaPlayer2.chromium" in line
    ]
    if not candidates:
        return None
    if target_pid:
        exact = f"org.mpris.MediaPlayer2.chromium.instance{target_pid}"
        if exact in candidates:
            return exact
    return candidates[0]


def get_profile_dir() -> str:
    override = os.environ.get("HORIZON_PROFILE_DIR")
    if override:
        return override
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        return os.path.join(base, "HorizonYTMusic", "profile")
    return os.path.join(
        os.environ.get("XDG_CONFIG_HOME", os.path.expanduser("~/.config")),
        "ytmusic-linux-profile",
    )


def send_mpris(method: str, target_pid: int | None) -> None:
    if sys.platform == "win32":
        try:
            cmd_file = os.path.join(get_profile_dir(), "media-command")
            os.makedirs(os.path.dirname(cmd_file), exist_ok=True)
            with open(cmd_file, "w", encoding="utf-8") as f:
                f.write(method)
        except OSError:
            pass
        return

    # 1. KDE Plasma 6 (qdbus6)
    if shutil.which("qdbus6"):
        bus = find_mpris_bus(target_pid)
        if bus:
            try:
                subprocess.Popen(
                    [
                        "qdbus6",
                        bus,
                        "/org/mpris/MediaPlayer2",
                        f"org.mpris.MediaPlayer2.Player.{method}",
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                return
            except Exception:
                pass

    # 2. playerctl fallback (Arch/Fedora/Ubuntu/Hyprland/Sway)
    if shutil.which("playerctl"):
        pctl_map = {"PlayPause": "play-pause", "Next": "next", "Previous": "previous"}
        cmd = pctl_map.get(method)
        if cmd:
            try:
                subprocess.Popen(
                    ["playerctl", "-p", "chromium", cmd],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                return
            except Exception:
                pass

    # 3. Universal dbus-send fallback
    if shutil.which("dbus-send"):
        bus = (
            f"org.mpris.MediaPlayer2.chromium.instance{target_pid}"
            if target_pid
            else "org.mpris.MediaPlayer2.chromium"
        )
        try:
            subprocess.Popen(
                [
                    "dbus-send",
                    "--type=method_call",
                    f"--dest={bus}",
                    "/org/mpris/MediaPlayer2",
                    f"org.mpris.MediaPlayer2.Player.{method}",
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except Exception:
            pass


def get_now_playing_file() -> str:
    return os.path.join(get_profile_dir(), "now-playing.json")


def format_time(sec: float) -> str:
    s = max(0, int(sec))
    h, rem = divmod(s, 3600)
    m, s = divmod(rem, 60)
    if h > 0:
        return f"{h}:{m:02d}:{s:02d}"
    return f"{m}:{s:02d}"


def get_mpris_state(target_pid: int | None) -> dict:
    state = {
        "title": "Horizon YT Music",
        "artist": "Not Playing",
        "art_url": "",
        "playing": False,
        "position": 0.0,
        "duration": 0.0,
    }

    # 1. Read live state pushed directly from our YouTube Music extension
    try:
        np_path = get_now_playing_file()
        if os.path.exists(np_path):
            with open(np_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if data.get("title"):
                state["title"] = data["title"]
                state["artist"] = data.get("artist") or "Horizon YT Music"
                state["art_url"] = data.get("art_url") or ""
                state["playing"] = bool(data.get("playing"))
                dur = float(data.get("duration") or 0.0)
                pos = float(data.get("position") or 0.0)
                updated_at = float(data.get("updated_at") or 0.0)
                if state["playing"] and updated_at > 0:
                    delta = max(0.0, min(3.0, time.time() - updated_at))
                    pos = pos + delta
                if dur > 0:
                    pos = min(pos, dur)
                state["position"] = pos
                state["duration"] = dur
                return state
    except Exception:
        pass

    # 2. Fallback to MPRIS via qdbus6
    bus = find_mpris_bus(target_pid)
    if not bus:
        return state

    try:
        status = subprocess.check_output(
            ["qdbus6", bus, "/org/mpris/MediaPlayer2", "org.mpris.MediaPlayer2.Player.PlaybackStatus"],
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=1.5,
        ).strip()
        state["playing"] = status.lower() == "playing"
    except Exception:
        pass

    try:
        meta_out = subprocess.check_output(
            ["qdbus6", bus, "/org/mpris/MediaPlayer2", "org.mpris.MediaPlayer2.Player.Metadata"],
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=1.5,
        )
        for line in meta_out.splitlines():
            if line.startswith("xesam:title:"):
                val = line.split("xesam:title:", 1)[1].strip()
                if val:
                    state["title"] = val
            elif line.startswith("xesam:artist:"):
                val = line.split("xesam:artist:", 1)[1].strip()
                if val:
                    state["artist"] = val
            elif line.startswith("mpris:artUrl:"):
                val = line.split("mpris:artUrl:", 1)[1].strip()
                if val:
                    state["art_url"] = val
    except Exception:
        pass

    return state


def control_ytm_window(action: str) -> None:
    """Hide to tray (skip taskbar + minimize) or restore the YouTube Music window."""
    if sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes

            user32 = ctypes.windll.user32
            SW_HIDE = 0
            SW_SHOW = 5
            SW_RESTORE = 9

            matched: list[int] = []

            @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
            def enum_cb(hwnd, _lparam):
                length = user32.GetWindowTextLengthW(hwnd)
                if length > 0:
                    buf = ctypes.create_unicode_buffer(length + 1)
                    user32.GetWindowTextW(hwnd, buf, length + 1)
                    title = buf.value
                    if "YouTube Music" in title and "Horizon YT Music" not in title:
                        matched.append(hwnd)
                return True

            user32.EnumWindows(enum_cb, 0)
            for hwnd in matched:
                if action == "minimize":
                    user32.ShowWindow(hwnd, SW_HIDE)
                else:
                    user32.ShowWindow(hwnd, SW_SHOW)
                    if user32.IsIconic(hwnd):
                        user32.ShowWindow(hwnd, SW_RESTORE)
                    user32.SetForegroundWindow(hwnd)
        except Exception:
            pass
        return

    kdotool = shutil.which("kdotool")
    if kdotool:
        try:
            search = subprocess.run(
                [kdotool, "search", "--name", "YouTube Music"],
                capture_output=True,
                text=True,
                timeout=1.5,
            )
            win_ids = [line.strip() for line in (search.stdout or "").splitlines() if line.strip()]
            if win_ids:
                for wid in win_ids:
                    if action == "minimize":
                        subprocess.run(
                            [kdotool, "windowstate", "--add", "SKIP_TASKBAR", "--add", "SKIP_PAGER", "--add", "MINIMIZED", wid],
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,
                            timeout=1.5,
                        )
                    else:
                        subprocess.run(
                            [kdotool, "windowstate", "--remove", "SKIP_TASKBAR", "--remove", "SKIP_PAGER", "--remove", "MINIMIZED", wid],
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,
                            timeout=1.5,
                        )
                        subprocess.run(
                            [kdotool, "windowactivate", wid],
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,
                            timeout=1.5,
                        )
                return
        except Exception:
            pass
    xdotool = shutil.which("xdotool")
    if xdotool:
        x_cmd = "windowminimize" if action == "minimize" else "windowactivate"
        try:
            subprocess.Popen(
                [xdotool, "search", "--name", "YouTube Music", x_cmd],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except Exception:
            pass


def pid_alive(pid: int) -> bool:
    if sys.platform == "win32":
        try:
            import ctypes

            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            STILL_ACTIVE = 259
            kernel32 = ctypes.windll.kernel32
            handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid))
            if not handle:
                return False
            try:
                exit_code = ctypes.c_ulong()
                if kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code)):
                    return exit_code.value == STILL_ACTIVE
                return False
            finally:
                kernel32.CloseHandle(handle)
        except Exception:
            return False
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def read_style(state_file: str) -> str:
    try:
        with open(state_file, "r", encoding="utf-8") as f:
            val = f.read().strip().lower()
            if val in ICON_MAP:
                return val
    except OSError:
        pass
    return "color"


def write_style(state_file: str, style: str) -> None:
    try:
        os.makedirs(os.path.dirname(state_file), exist_ok=True)
        with open(state_file, "w", encoding="utf-8") as f:
            f.write(style)
    except OSError:
        pass


def make_control_icon(kind: str, color_hex: str = "#f8fafc", size: int = 20) -> QIcon:
    pix = QPixmap(size, size)
    pix.fill(Qt.GlobalColor.transparent)
    p = QPainter(pix)
    p.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    p.setPen(Qt.PenStyle.NoPen)
    p.setBrush(QColor(color_hex))

    c = size / 2.0
    if kind == "play":
        # Optically centered play triangle
        poly = QPolygonF([
            QPointF(c - 4.2, c - 6.0),
            QPointF(c - 4.2, c + 6.0),
            QPointF(c + 6.2, c),
        ])
        p.drawPolygon(poly)
    elif kind == "pause":
        p.drawRoundedRect(int(c - 5), int(c - 6), 3, 12, 1.2, 1.2)
        p.drawRoundedRect(int(c + 2), int(c - 6), 3, 12, 1.2, 1.2)
    elif kind == "prev":
        p.drawRoundedRect(int(c - 6), int(c - 5), 2, 10, 1.0, 1.0)
        poly = QPolygonF([
            QPointF(c + 5.5, c - 5.2),
            QPointF(c + 5.5, c + 5.2),
            QPointF(c - 3.0, c),
        ])
        p.drawPolygon(poly)
    elif kind == "next":
        p.drawRoundedRect(int(c + 4), int(c - 5), 2, 10, 1.0, 1.0)
        poly = QPolygonF([
            QPointF(c - 5.5, c - 5.2),
            QPointF(c - 5.5, c + 5.2),
            QPointF(c + 3.0, c),
        ])
        p.drawPolygon(poly)

    p.end()
    return QIcon(pix)


def make_rounded_pixmap(src: QPixmap, size: int = 76, radius: int = 10) -> QPixmap:
    scaled = src.scaled(
        size,
        size,
        Qt.AspectRatioMode.KeepAspectRatioByExpanding,
        Qt.TransformationMode.SmoothTransformation,
    )
    x_off = max(0, (scaled.width() - size) // 2)
    y_off = max(0, (scaled.height() - size) // 2)
    cropped = scaled.copy(x_off, y_off, size, size)

    out = QPixmap(size, size)
    out.fill(Qt.GlobalColor.transparent)
    painter = QPainter(out)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    path = QPainterPath()
    path.addRoundedRect(0, 0, size, size, radius, radius)
    painter.setClipPath(path)
    painter.drawPixmap(0, 0, cropped)
    painter.end()
    return out


class ClickableProgressBar(QProgressBar):
    def __init__(self, on_seek):
        super().__init__()
        self._on_seek = on_seek
        self.setCursor(Qt.CursorShape.PointingHandCursor)

    def _emit_from_event(self, event) -> None:
        w = max(1, self.width())
        x = event.position().x()
        ratio = max(0.0, min(1.0, x / w))
        self._on_seek(ratio)

    def mousePressEvent(self, event) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            self._emit_from_event(event)
            event.accept()
            return
        super().mousePressEvent(event)

    def mouseMoveEvent(self, event) -> None:
        if event.buttons() & Qt.MouseButton.LeftButton:
            self._emit_from_event(event)
            event.accept()
            return
        super().mouseMoveEvent(event)


class MiniPlayerPopup(QWidget):
    def __init__(self, target_pid: int | None, fallback_icon_path: str):
        super().__init__(
            None,
            Qt.WindowType.Tool
            | Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.WindowStaysOnTopHint,
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.target_pid = target_pid
        self.fallback_icon_path = fallback_icon_path
        self.art_cache: dict[str, QPixmap] = {}
        self.pinned = False
        self._drag_offset = None
        self._current_duration = 0.0

        outer = QVBoxLayout(self)
        outer.setContentsMargins(6, 6, 6, 6)
        self._outer_layout = outer

        card = QFrame()
        card.setObjectName("card")
        card.setStyleSheet(
            """
            QFrame#card {
                background-color: rgba(20, 20, 28, 244);
                border: 1px solid rgba(255, 255, 255, 34);
                border-radius: 14px;
            }
            QLabel#title {
                color: #f8fafc;
                font-size: 13.5px;
                font-weight: 700;
            }
            QLabel#artist {
                color: #94a3b8;
                font-size: 12px;
            }
            QPushButton {
                background-color: rgba(255, 255, 255, 18);
                color: #f8fafc;
                border: none;
                border-radius: 16px;
                min-width: 32px;
                max-width: 32px;
                min-height: 32px;
                max-height: 32px;
                font-size: 14px;
                font-weight: 600;
            }
            QPushButton:hover {
                background-color: rgba(255, 255, 255, 38);
            }
            QPushButton#playBtn {
                background-color: #ffffff;
                color: #0b0b0f;
                min-width: 36px;
                max-width: 36px;
                min-height: 36px;
                max-height: 36px;
                border-radius: 18px;
                font-size: 15px;
            }
            QPushButton#playBtn:hover {
                background-color: #e2e8f0;
            }
            QPushButton#miniUtilBtn {
                background-color: transparent;
                color: #94a3b8;
                border: none;
                border-radius: 10px;
                min-width: 22px;
                max-width: 22px;
                min-height: 22px;
                max-height: 22px;
                font-size: 11px;
                font-weight: 600;
            }
            QPushButton#miniUtilBtn:hover {
                background-color: rgba(255, 255, 255, 26);
                color: #f8fafc;
            }
            QPushButton#miniUtilBtn[pinned="true"] {
                background-color: rgba(56, 189, 248, 60);
                color: #38bdf8;
            }
            QLabel#timeLabel {
                color: #94a3b8;
                font-size: 10.5px;
                font-family: "JetBrains Mono", monospace;
            }
            QProgressBar#trackBar {
                background-color: rgba(255, 255, 255, 24);
                border: none;
                border-radius: 3px;
                min-height: 6px;
                max-height: 6px;
            }
            QProgressBar#trackBar::chunk {
                border-radius: 3px;
                background: qlineargradient(
                    x1:0, y1:0, x2:1, y2:0,
                    stop:0 #2DD4BF, stop:0.5 #38BDF8, stop:1 #A855F7
                );
            }
            """
        )
        outer.addWidget(card)

        card_vbox = QVBoxLayout(card)
        card_vbox.setContentsMargins(12, 12, 12, 10)
        card_vbox.setSpacing(8)

        row = QHBoxLayout()
        row.setContentsMargins(0, 0, 0, 0)
        row.setSpacing(12)

        self.art_label = QLabel()
        self.art_label.setFixedSize(122, 122)
        row.addWidget(self.art_label, 0, Qt.AlignmentFlag.AlignTop)

        right = QVBoxLayout()
        right.setSpacing(4)
        right.setContentsMargins(0, 0, 0, 0)

        top_row = QHBoxLayout()
        top_row.setSpacing(2)
        top_row.setContentsMargins(0, 0, 0, 0)

        self.title_label = QLabel("Horizon YT Music")
        self.title_label.setObjectName("title")
        self.title_label.setWordWrap(True)
        self.title_label.setFixedWidth(138)
        top_row.addWidget(self.title_label, 1)

        self.open_btn = QPushButton("↗")
        self.open_btn.setObjectName("miniUtilBtn")
        self.open_btn.setToolTip("Show Horizon YT Music")
        self.open_btn.clicked.connect(self._open_window)
        top_row.addWidget(self.open_btn, 0, Qt.AlignmentFlag.AlignTop)

        self.pin_btn = QPushButton("📌")
        self.pin_btn.setObjectName("miniUtilBtn")
        self.pin_btn.setToolTip("Pin floating mini-player (stay open & draggable)")
        self.pin_btn.clicked.connect(self.toggle_pin)
        top_row.addWidget(self.pin_btn, 0, Qt.AlignmentFlag.AlignTop)

        self.close_btn = QPushButton("✕")
        self.close_btn.setObjectName("miniUtilBtn")
        self.close_btn.setToolTip("Close mini-player")
        self.close_btn.clicked.connect(self.close_popup)
        top_row.addWidget(self.close_btn, 0, Qt.AlignmentFlag.AlignTop)

        right.addLayout(top_row)

        self.artist_label = QLabel("Not Playing")
        self.artist_label.setObjectName("artist")
        self.artist_label.setWordWrap(False)
        self.artist_label.setFixedWidth(204)
        right.addWidget(self.artist_label)
        right.addStretch()

        # Playback controls right next to the lower half of the artwork
        controls = QHBoxLayout()
        controls.setSpacing(12)
        controls.setContentsMargins(0, 4, 0, 2)

        self.icon_prev = make_control_icon("prev", "#f8fafc", 18)
        self.icon_next = make_control_icon("next", "#f8fafc", 18)
        self.icon_play = make_control_icon("play", "#0b0b0f", 20)
        self.icon_pause = make_control_icon("pause", "#0b0b0f", 20)

        self.prev_btn = QPushButton()
        self.prev_btn.setIcon(self.icon_prev)
        self.prev_btn.setIconSize(QSize(18, 18))
        self.prev_btn.setToolTip("Previous Track")
        self.prev_btn.clicked.connect(lambda: self._control("Previous"))

        self.play_btn = QPushButton()
        self.play_btn.setObjectName("playBtn")
        self.play_btn.setIcon(self.icon_play)
        self.play_btn.setIconSize(QSize(20, 20))
        self.play_btn.setToolTip("Play / Pause")
        self.play_btn.clicked.connect(lambda: self._control("PlayPause"))

        self.next_btn = QPushButton()
        self.next_btn.setIcon(self.icon_next)
        self.next_btn.setIconSize(QSize(18, 18))
        self.next_btn.setToolTip("Next Track")
        self.next_btn.clicked.connect(lambda: self._control("Next"))

        controls.addWidget(self.prev_btn)
        controls.addWidget(self.play_btn)
        controls.addWidget(self.next_btn)
        controls.addStretch()
        right.addLayout(controls)

        row.addLayout(right)
        card_vbox.addLayout(row)

        # Progress bar + elapsed / total track time
        prog_row = QHBoxLayout()
        prog_row.setSpacing(8)
        prog_row.setContentsMargins(0, 2, 0, 0)

        self.elapsed_label = QLabel("0:00")
        self.elapsed_label.setObjectName("timeLabel")
        self.elapsed_label.setFixedWidth(36)

        self.progress_bar = ClickableProgressBar(self._seek_to_ratio)
        self.progress_bar.setObjectName("trackBar")
        self.progress_bar.setToolTip("Click to seek")
        self.progress_bar.setTextVisible(False)
        self.progress_bar.setRange(0, 1000)
        self.progress_bar.setValue(0)

        self.duration_label = QLabel("0:00")
        self.duration_label.setObjectName("timeLabel")
        self.duration_label.setAlignment(Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)
        self.duration_label.setFixedWidth(36)

        prog_row.addWidget(self.elapsed_label)
        prog_row.addWidget(self.progress_bar, 1)
        prog_row.addWidget(self.duration_label)
        card_vbox.addLayout(prog_row)

        self.setFixedWidth(366)

    def toggle_pin(self) -> None:
        self.pinned = not self.pinned
        self.pin_btn.setProperty("pinned", "true" if self.pinned else "false")
        self.pin_btn.style().unpolish(self.pin_btn)
        self.pin_btn.style().polish(self.pin_btn)
        self.pin_btn.setToolTip(
            "Unpin (auto-hide on click away)" if self.pinned else "Pin floating mini-player (stay open & draggable)"
        )

    def close_popup(self) -> None:
        self.pinned = False
        self.pin_btn.setProperty("pinned", "false")
        self.pin_btn.style().unpolish(self.pin_btn)
        self.pin_btn.style().polish(self.pin_btn)
        self.hide()

    def open_pinned(self, tray: QSystemTrayIcon) -> None:
        if not self.pinned:
            self.toggle_pin()
        if not self.isVisible():
            self.toggle_near_tray(tray)
        else:
            self.raise_()
            self.activateWindow()

    def toggle_fullscreen(self) -> None:
        if not self._is_fullscreen:
            self._normal_geo = self.geometry()
            self._is_fullscreen = True
            self.fs_btn.setToolTip("Exit Fullscreen (Esc / F11)")
            self._outer_layout.setContentsMargins(0, 0, 0, 0)
            screen = QApplication.screenAt(self.frameGeometry().center()) or QApplication.primaryScreen()
            self.showFullScreen()
            if screen:
                geo = screen.geometry()
                self.setGeometry(geo)
                QTimer.singleShot(20, lambda g=geo: self.setGeometry(g))
        else:
            self._is_fullscreen = False
            self.fs_btn.setToolTip("Toggle Fullscreen (F11 / Esc)")
            self._outer_layout.setContentsMargins(6, 6, 6, 6)
            self.showNormal()
            if self._normal_geo is not None:
                self.setGeometry(self._normal_geo)
                QTimer.singleShot(20, lambda g=self._normal_geo: self.setGeometry(g))
        self._active_idx = -2
        self.refresh(force=False)

    def keyPressEvent(self, event) -> None:
        if event.key() == Qt.Key.Key_Escape and self._is_fullscreen:
            self.toggle_fullscreen()
            event.accept()
            return
        if event.key() == Qt.Key.Key_F11:
            self.toggle_fullscreen()
            event.accept()
            return
        super().keyPressEvent(event)

    def mousePressEvent(self, event) -> None:
        if self._is_fullscreen:
            return
        if event.button() == Qt.MouseButton.LeftButton:
            self._drag_offset = event.globalPosition().toPoint() - self.frameGeometry().topLeft()
            event.accept()

    def mouseMoveEvent(self, event) -> None:
        if self._drag_offset is not None and event.buttons() & Qt.MouseButton.LeftButton:
            if not self.pinned:
                self.toggle_pin()
            self.move(event.globalPosition().toPoint() - self._drag_offset)
            event.accept()

    def mouseReleaseEvent(self, event) -> None:
        self._drag_offset = None
        event.accept()

    def _open_window(self) -> None:
        if not self.pinned:
            self.hide()
        control_ytm_window("show")

    def changeEvent(self, event) -> None:
        if event.type() == QEvent.Type.ActivationChange and not self.isActiveWindow() and not self.pinned:
            self.hide()
        super().changeEvent(event)

    def _seek_to_ratio(self, ratio: float) -> None:
        if self._current_duration <= 0:
            return
        target_sec = max(0.0, min(self._current_duration, ratio * self._current_duration))
        self.elapsed_label.setText(format_time(target_sec))
        self.progress_bar.setValue(int(ratio * 1000))
        # Write seek request for content.js (reliable on all distros)
        try:
            seek_file = os.path.join(os.path.dirname(get_now_playing_file()), "seek-request")
            os.makedirs(os.path.dirname(seek_file), exist_ok=True)
            with open(seek_file, "w", encoding="utf-8") as f:
                f.write(f"{target_sec:.2f}")
        except OSError:
            pass
        # Also attempt immediate seek via playerctl if available
        if shutil.which("playerctl"):
            try:
                subprocess.Popen(
                    ["playerctl", "-p", "chromium", "position", f"{target_sec:.2f}"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
            except Exception:
                pass

    def _control(self, method: str) -> None:
        send_mpris(method, self.target_pid)
        QTimer.singleShot(280, self.refresh)

    def _load_artwork(self, art_url: str) -> QPixmap:
        if art_url and art_url in self.art_cache:
            return self.art_cache[art_url]

        pix = QPixmap()
        if art_url:
            try:
                if art_url.startswith("file://"):
                    local_path = urllib.parse.unquote(art_url[7:])
                    pix.load(local_path)
                elif art_url.startswith("https://") or art_url.startswith("http://"):
                    req = urllib.request.Request(art_url, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req, timeout=2.5) as resp:
                        pix.loadFromData(resp.read())
            except Exception:
                pass

        if pix.isNull() and self.fallback_icon_path and os.path.exists(self.fallback_icon_path):
            pix.load(self.fallback_icon_path)

        if not pix.isNull():
            rounded = make_rounded_pixmap(pix, 122, 12)
            if art_url:
                self.art_cache[art_url] = rounded
                if len(self.art_cache) > 12:
                    self.art_cache.pop(next(iter(self.art_cache)))
            return rounded
        return pix

    @staticmethod
    def _wrap_two_lines(text: str, metrics, max_width: int) -> str:
        words = text.split()
        if not words:
            return ""
        line1 = ""
        idx = 0
        while idx < len(words):
            candidate = f"{line1} {words[idx]}".strip()
            if metrics.horizontalAdvance(candidate) <= max_width or not line1:
                line1 = candidate
                idx += 1
            else:
                break
        if idx >= len(words):
            return line1
        rest = " ".join(words[idx:])
        if metrics.horizontalAdvance(rest) <= max_width:
            return f"{line1}\n{rest}"
        # Trim line 2 on word boundaries before adding ellipsis
        line2 = ""
        for w in words[idx:]:
            cand = f"{line2} {w}".strip()
            if metrics.horizontalAdvance(cand + "…") <= max_width:
                line2 = cand
            else:
                break
        if not line2:
            line2 = metrics.elidedText(rest, Qt.TextElideMode.ElideRight, max_width)
            return f"{line1}\n{line2}"
        return f"{line1}\n{line2}…"

    def refresh(self) -> None:
        state = get_mpris_state(self.target_pid)
        metrics_t = self.title_label.fontMetrics()
        metrics_a = self.artist_label.fontMetrics()
        self.title_label.setText(self._wrap_two_lines(state["title"], metrics_t, 136))
        self.artist_label.setText(
            metrics_a.elidedText(state["artist"], Qt.TextElideMode.ElideRight, 202)
        )
        self.play_btn.setIcon(self.icon_pause if state["playing"] else self.icon_play)
        dur = state.get("duration", 0.0)
        pos = state.get("position", 0.0)
        self._current_duration = dur
        self.elapsed_label.setText(format_time(pos))
        self.duration_label.setText(format_time(dur))
        if dur > 0:
            pct = 1000 if (dur - pos) <= 0.6 else min(1000, max(0, int(round((pos / dur) * 1000))))
            self.progress_bar.setValue(pct)
        else:
            self.progress_bar.setValue(0)
        pix = self._load_artwork(state["art_url"])
        if not pix.isNull():
            self.art_label.setPixmap(pix)
        self.adjustSize()

    def toggle_near_tray(self, tray: QSystemTrayIcon) -> None:
        if self.isVisible():
            self.hide()
            return
        self.refresh()
        self.adjustSize()

        tray_geo = tray.geometry()
        if tray_geo.isValid() and tray_geo.width() > 0 and tray_geo.height() > 0:
            screen = QApplication.screenAt(tray_geo.center()) or QApplication.primaryScreen()
            geo = screen.availableGeometry()
            x = max(geo.left() + 10, min(tray_geo.center().x() - self.width() // 2, geo.right() - self.width() - 10))
            y = geo.bottom() - self.height() - 10 if tray_geo.center().y() > geo.center().y() else geo.top() + 10
        else:
            # On Wayland SNI trays, anchor directly above the bottom-right system tray
            screen = QApplication.primaryScreen()
            geo = screen.availableGeometry()
            x = geo.right() - self.width() - 12
            y = geo.bottom() - self.height() - 10

        self.move(x, y)
        self.show()
        self.move(x, y)
        QTimer.singleShot(0, lambda: self.move(x, y))
        self.raise_()
        self.activateWindow()


class LyricsPopup(QWidget):
    def __init__(self, target_pid: int | None):
        super().__init__(
            None,
            Qt.WindowType.Tool
            | Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.WindowStaysOnTopHint,
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.target_pid = target_pid
        self._drag_offset = None
        self._lyrics_mtime = 0.0
        self._lines: list[dict] = []
        self._active_idx = -2
        self._is_fullscreen = False
        self._normal_geo = None

        outer = QVBoxLayout(self)
        outer.setContentsMargins(6, 6, 6, 6)
        self._outer_layout = outer

        card = QFrame()
        card.setObjectName("lyricsCard")
        card.setStyleSheet(
            """
            QFrame#lyricsCard {
                background-color: rgba(15, 20, 34, 242);
                border: 1px solid rgba(56, 189, 248, 60);
                border-radius: 16px;
            }
            QLabel#lyricsTitle {
                color: #f8fafc;
                font-size: 13.5px;
                font-weight: 700;
            }
            QLabel#lyricsArtist {
                color: #94a3b8;
                font-size: 11.5px;
            }
            QPushButton#lyricsUtilBtn {
                background-color: transparent;
                color: #94a3b8;
                border: none;
                border-radius: 10px;
                min-width: 24px;
                max-width: 24px;
                min-height: 24px;
                max-height: 24px;
                font-size: 12px;
                font-weight: 700;
            }
            QPushButton#lyricsUtilBtn:hover {
                background-color: rgba(255, 255, 255, 26);
                color: #f8fafc;
            }
            QListWidget#lyricsList {
                background: transparent;
                border: none;
                outline: none;
            }
            QListWidget#lyricsList::item {
                padding: 7px 10px;
                border-radius: 9px;
                font-size: 14px;
            }
            QListWidget#lyricsList::item:hover {
                background-color: rgba(255, 255, 255, 16);
            }
            QScrollBar:vertical {
                background: transparent;
                width: 6px;
            }
            QScrollBar::handle:vertical {
                background: rgba(148, 163, 184, 70);
                border-radius: 3px;
            }
            QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {
                height: 0px;
            }
            """
        )
        outer.addWidget(card)

        vbox = QVBoxLayout(card)
        vbox.setContentsMargins(14, 12, 14, 10)
        vbox.setSpacing(8)

        header = QHBoxLayout()
        header.setSpacing(6)
        meta = QVBoxLayout()
        meta.setSpacing(1)
        self.title_label = QLabel("Synced Lyrics")
        self.title_label.setObjectName("lyricsTitle")
        self.artist_label = QLabel("Horizon YT Music")
        self.artist_label.setObjectName("lyricsArtist")
        meta.addWidget(self.title_label)
        meta.addWidget(self.artist_label)
        header.addLayout(meta, 1)

        show_btn = QPushButton("↗")
        show_btn.setObjectName("lyricsUtilBtn")
        show_btn.setToolTip("Show Horizon YT Music")
        show_btn.clicked.connect(lambda: control_ytm_window("show"))
        header.addWidget(show_btn, 0, Qt.AlignmentFlag.AlignTop)

        self.fs_btn = QPushButton("⛶")
        self.fs_btn.setObjectName("lyricsUtilBtn")
        self.fs_btn.setToolTip("Toggle Fullscreen (F11 / Esc)")
        self.fs_btn.clicked.connect(self.toggle_fullscreen)
        header.addWidget(self.fs_btn, 0, Qt.AlignmentFlag.AlignTop)

        close_btn = QPushButton("✕")
        close_btn.setObjectName("lyricsUtilBtn")
        close_btn.setToolTip("Close lyrics window")
        close_btn.clicked.connect(self.hide)
        header.addWidget(close_btn, 0, Qt.AlignmentFlag.AlignTop)
        vbox.addLayout(header)

        self.list_widget = QListWidget()
        self.list_widget.setObjectName("lyricsList")
        self.list_widget.setWordWrap(True)
        self.list_widget.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.list_widget.itemClicked.connect(self._on_line_clicked)
        vbox.addWidget(self.list_widget, 1)

        footer = QHBoxLayout()
        footer.setContentsMargins(0, 0, 0, 0)
        hint = QLabel("Click a lyric line to jump · Drag header to move")
        hint.setStyleSheet("color: rgba(148, 163, 184, 150); font-size: 10.5px;")
        footer.addWidget(hint, 1)
        footer.addWidget(QSizeGrip(self), 0, Qt.AlignmentFlag.AlignBottom | Qt.AlignmentFlag.AlignRight)
        vbox.addLayout(footer)

        self.resize(390, 440)
        self.setMinimumSize(300, 260)

    def _on_line_clicked(self, item: QListWidgetItem) -> None:
        t = item.data(Qt.ItemDataRole.UserRole)
        if isinstance(t, (int, float)) and t >= 0:
            try:
                seek_file = os.path.join(get_profile_dir(), "seek-request")
                os.makedirs(os.path.dirname(seek_file), exist_ok=True)
                with open(seek_file, "w", encoding="utf-8") as f:
                    f.write(f"{float(t):.2f}")
            except OSError:
                pass

    def toggle_fullscreen(self) -> None:
        if not self._is_fullscreen:
            self._normal_geo = self.geometry()
            self._is_fullscreen = True
            self.fs_btn.setToolTip("Exit Fullscreen (Esc / F11)")
            self._outer_layout.setContentsMargins(0, 0, 0, 0)
            screen = QApplication.screenAt(self.frameGeometry().center()) or QApplication.primaryScreen()
            self.showFullScreen()
            if screen:
                geo = screen.geometry()
                self.setGeometry(geo)
                QTimer.singleShot(20, lambda g=geo: self.setGeometry(g))
        else:
            self._is_fullscreen = False
            self.fs_btn.setToolTip("Toggle Fullscreen (F11 / Esc)")
            self._outer_layout.setContentsMargins(6, 6, 6, 6)
            self.showNormal()
            if self._normal_geo is not None:
                self.setGeometry(self._normal_geo)
                QTimer.singleShot(20, lambda g=self._normal_geo: self.setGeometry(g))
        self._active_idx = -2
        self.refresh(force=False)

    def keyPressEvent(self, event) -> None:
        if event.key() == Qt.Key.Key_Escape and self._is_fullscreen:
            self.toggle_fullscreen()
            event.accept()
            return
        if event.key() == Qt.Key.Key_F11:
            self.toggle_fullscreen()
            event.accept()
            return
        super().keyPressEvent(event)

    def mousePressEvent(self, event) -> None:
        if self._is_fullscreen:
            return
        if event.button() == Qt.MouseButton.LeftButton:
            self._drag_offset = event.globalPosition().toPoint() - self.frameGeometry().topLeft()
            event.accept()

    def mouseMoveEvent(self, event) -> None:
        if self._drag_offset is not None and event.buttons() & Qt.MouseButton.LeftButton:
            self.move(event.globalPosition().toPoint() - self._drag_offset)
            event.accept()

    def mouseReleaseEvent(self, event) -> None:
        self._drag_offset = None
        event.accept()

    def open_window(self) -> None:
        self.refresh(force=True)
        if not self.isVisible():
            screen = QApplication.primaryScreen()
            if screen:
                geo = screen.availableGeometry()
                self.move(geo.right() - self.width() - 24, geo.center().y() - self.height() // 2)
            self.show()
        self.raise_()
        self.activateWindow()

    def refresh(self, force: bool = False) -> None:
        lyrics_path = os.path.join(get_profile_dir(), "current-lyrics.json")
        state = get_mpris_state(self.target_pid)
        if state.get("title"):
            self.title_label.setText(state["title"])
            self.artist_label.setText(state.get("artist") or "Horizon YT Music")

        try:
            mtime = os.path.getmtime(lyrics_path) if os.path.exists(lyrics_path) else 0.0
        except OSError:
            mtime = 0.0

        if force or mtime != self._lyrics_mtime:
            self._lyrics_mtime = mtime
            self._lines = []
            self._active_idx = -2
            self.list_widget.clear()
            data = {}
            if mtime > 0:
                try:
                    with open(lyrics_path, "r", encoding="utf-8") as f:
                        data = json.load(f)
                except Exception:
                    data = {}

            raw_lines = data.get("lines") or []
            if raw_lines:
                self._lines = raw_lines
                for ln in raw_lines:
                    item = QListWidgetItem(str(ln.get("text") or "♪"))
                    item.setData(Qt.ItemDataRole.UserRole, float(ln.get("time") or 0.0))
                    self.list_widget.addItem(item)
            elif data.get("instrumental"):
                self.list_widget.addItem(QListWidgetItem("♪ Instrumental track"))
            elif data.get("plain"):
                for pl in str(data["plain"]).splitlines():
                    self.list_widget.addItem(QListWidgetItem(pl or " "))
            else:
                self.list_widget.addItem(QListWidgetItem("No synced lyrics found for this track."))

        if not self._lines:
            return

        pos = float(state.get("position") or 0.0)
        active = -1
        for i, ln in enumerate(self._lines):
            if pos + 0.25 >= float(ln.get("time") or 0.0):
                active = i
            else:
                break

        if active != self._active_idx:
            self._active_idx = active
            active_pt = 24 if self._is_fullscreen else 13
            inactive_pt = 17 if self._is_fullscreen else 11
            align = Qt.AlignmentFlag.AlignHCenter if self._is_fullscreen else Qt.AlignmentFlag.AlignLeft
            for i in range(self.list_widget.count()):
                item = self.list_widget.item(i)
                item.setTextAlignment(align)
                font = item.font()
                if i == active:
                    font.setBold(True)
                    font.setPointSize(active_pt)
                    item.setFont(font)
                    item.setForeground(QColor("#ffffff"))
                    item.setBackground(QColor(56, 189, 248, 42))
                elif i < active:
                    font.setBold(False)
                    font.setPointSize(inactive_pt)
                    item.setFont(font)
                    item.setForeground(QColor(226, 232, 240, 145))
                    item.setBackground(QColor(0, 0, 0, 0))
                else:
                    font.setBold(False)
                    font.setPointSize(inactive_pt)
                    item.setFont(font)
                    item.setForeground(QColor(148, 163, 184, 115))
                    item.setBackground(QColor(0, 0, 0, 0))
            if active >= 0:
                target_item = self.list_widget.item(active)
                if target_item:
                    self.list_widget.scrollToItem(
                        target_item,
                        QListWidget.ScrollHint.PositionAtCenter,
                    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pid", type=int, default=0)
    parser.add_argument("--icons-dir", type=str, default="")
    parser.add_argument("--state-file", type=str, default="")
    args = parser.parse_args(argv)

    app = QApplication(sys.argv)
    app.setQuitOnLastWindowClosed(False)
    app.setApplicationName("Horizon YT Music")

    state_file = args.state_file or os.path.join(
        get_profile_dir(),
        "tray-icon-style",
    )

    current_style = {"value": read_style(state_file)}

    def load_icon(style: str) -> QIcon:
        fname = ICON_MAP.get(style, "icon.png")
        path = os.path.join(args.icons_dir, fname) if args.icons_dir else ""
        if path and os.path.exists(path):
            return QIcon(path)
        return QIcon.fromTheme("multimedia-player")

    fallback_icon = os.path.join(args.icons_dir, "icon.png") if args.icons_dir else ""
    popup = MiniPlayerPopup(args.pid or None, fallback_icon)
    lyrics_popup = LyricsPopup(args.pid or None)

    lan_server = None
    try:
        from lan_sync import HorizonLanServer

        lan_server = HorizonLanServer(
            get_profile_dir(),
            on_media_command=lambda m: send_mpris(m, args.pid or None),
        )
        lan_server.start()
    except Exception:
        lan_server = None

    tray = QSystemTrayIcon(load_icon(current_style["value"]), app)
    tray.setToolTip("Horizon YT Music")

    menu = QMenu()

    show_win_action = QAction("Show Horizon YT Music", menu)
    show_win_action.triggered.connect(lambda: control_ytm_window("show"))
    menu.addAction(show_win_action)

    min_win_action = QAction("Hide to Tray", menu)
    min_win_action.triggered.connect(lambda: control_ytm_window("minimize"))
    menu.addAction(min_win_action)

    show_mini_action = QAction("Pop-out Mini Player", menu)
    show_mini_action.triggered.connect(lambda: popup.open_pinned(tray))
    menu.addAction(show_mini_action)

    show_lyrics_action = QAction("Pop-out Synced Lyrics", menu)
    show_lyrics_action.triggered.connect(lyrics_popup.open_window)
    menu.addAction(show_lyrics_action)
    menu.addSeparator()

    play_action = QAction("Play / Pause", menu)
    play_action.triggered.connect(lambda: send_mpris("PlayPause", args.pid or None))
    menu.addAction(play_action)

    next_action = QAction("Next Track", menu)
    next_action.triggered.connect(lambda: send_mpris("Next", args.pid or None))
    menu.addAction(next_action)

    prev_action = QAction("Previous Track", menu)
    prev_action.triggered.connect(lambda: send_mpris("Previous", args.pid or None))
    menu.addAction(prev_action)

    menu.addSeparator()

    icon_menu = menu.addMenu("Tray Icon Style")

    def apply_style(style: str, persist: bool = True):
        current_style["value"] = style
        tray.setIcon(load_icon(style))
        if persist:
            write_style(state_file, style)

    for label, style_id in [("Colour", "color"), ("White", "white"), ("Black", "black")]:
        act = QAction(label, icon_menu)
        act.triggered.connect(lambda _checked=False, s=style_id: apply_style(s, True))
        icon_menu.addAction(act)

    menu.addSeparator()

    quit_action = QAction("Quit Horizon YT Music", menu)

    def quit_all():
        if args.pid and pid_alive(args.pid):
            if sys.platform == "win32":
                try:
                    subprocess.Popen(
                        ["taskkill", "/PID", str(args.pid), "/T", "/F"],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
                except Exception:
                    pass
            else:
                try:
                    os.kill(args.pid, signal.SIGTERM)
                except OSError:
                    pass
        if lan_server:
            lan_server.stop()
        popup.hide()
        lyrics_popup.hide()
        tray.hide()
        app.quit()

    quit_action.triggered.connect(quit_all)
    menu.addAction(quit_action)

    tray.setContextMenu(menu)

    def on_activated(reason):
        if reason == QSystemTrayIcon.ActivationReason.Trigger:
            popup.toggle_near_tray(tray)
        elif reason == QSystemTrayIcon.ActivationReason.MiddleClick:
            control_ytm_window("show")

    tray.activated.connect(on_activated)
    tray.show()

    popout_trigger_file = os.path.join(
        os.path.dirname(state_file),
        "popout-trigger",
    )
    lyrics_trigger_file = os.path.join(
        os.path.dirname(state_file),
        "lyrics-popout-trigger",
    )

    timer = QTimer()
    timer.setInterval(250)
    tick_count = {"n": 0}

    def tick():
        tick_count["n"] += 1
        if tick_count["n"] % 4 == 0:
            if args.pid and not pid_alive(args.pid):
                if lan_server:
                    lan_server.stop()
                popup.hide()
                lyrics_popup.hide()
                tray.hide()
                app.quit()
                return
            new_style = read_style(state_file)
            if new_style != current_style["value"]:
                apply_style(new_style, persist=False)
        if os.path.exists(popout_trigger_file):
            try:
                os.remove(popout_trigger_file)
            except OSError:
                pass
            popup.open_pinned(tray)
        if os.path.exists(lyrics_trigger_file):
            try:
                os.remove(lyrics_trigger_file)
            except OSError:
                pass
            lyrics_popup.open_window()
        if popup.isVisible():
            popup.refresh()
        if lyrics_popup.isVisible():
            lyrics_popup.refresh()

    timer.timeout.connect(tick)
    timer.start()

    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
