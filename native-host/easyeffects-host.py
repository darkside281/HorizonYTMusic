#!/usr/bin/env python3
import json
import os
import re
import secrets
import shutil
import socket
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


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


def control_windows_ytm(action: str) -> bool:
    if sys.platform != "win32":
        return False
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
            if action == "minimizeWindow":
                user32.ShowWindow(hwnd, SW_HIDE)
            else:
                user32.ShowWindow(hwnd, SW_SHOW)
                if user32.IsIconic(hwnd):
                    user32.ShowWindow(hwnd, SW_RESTORE)
                user32.SetForegroundWindow(hwnd)
        return bool(matched)
    except Exception:
        return False


def find_easyeffects_cmd() -> list[str] | None:
    for candidate in ("/usr/bin/easyeffects", "/usr/local/bin/easyeffects"):
        if os.path.exists(candidate) and os.access(candidate, os.X_OK):
            return [candidate]
    found = shutil.which("easyeffects")
    if found:
        return [found]

    # Fallback: Flatpak EasyEffects
    flatpak = shutil.which("flatpak")
    if flatpak:
        try:
            res = subprocess.run(
                [flatpak, "info", "com.github.wwmm.easyeffects"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=1.5,
            )
            if res.returncode == 0:
                return [flatpak, "run", "com.github.wwmm.easyeffects"]
        except Exception:
            pass
    return None


def list_output_presets() -> list[str]:
    home = os.path.expanduser("~")
    dirs = [
        os.path.join(home, ".local", "share", "easyeffects", "output"),
        os.path.join(home, ".config", "easyeffects", "output"),
        os.path.join(home, ".var", "app", "com.github.wwmm.easyeffects", "data", "easyeffects", "output"),
        os.path.join(home, ".var", "app", "com.github.wwmm.easyeffects", "config", "easyeffects", "output"),
    ]
    names: set[str] = set()
    for d in dirs:
        if not os.path.isdir(d):
            continue
        try:
            for fname in os.listdir(d):
                if fname.endswith(".json"):
                    names.add(fname[:-5])
        except OSError:
            pass
    return sorted(names, key=str.lower)


def is_easyeffects_running() -> bool:
    try:
        res = subprocess.run(
            ["pgrep", "-x", "easyeffects"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=1.0,
        )
        return res.returncode == 0
    except Exception:
        return False


def run_easyeffects(base_cmd: list[str], args: list[str]) -> str:
    try:
        res = subprocess.run(
            base_cmd + args,
            capture_output=True,
            text=True,
            timeout=2.5,
        )
        return f"{res.stdout or ''}\n{res.stderr or ''}".strip()
    except Exception:
        return ""


def get_status() -> dict:
    if sys.platform == "win32":
        return {"installed": False, "running": False, "presets": [], "activePreset": "", "bypassed": False, "platform": "win32"}
    cmd = find_easyeffects_cmd()
    if not cmd:
        return {"installed": False, "running": False, "presets": [], "activePreset": "", "bypassed": False}

    presets = list_output_presets()
    running = is_easyeffects_running()
    bypassed = False
    active_preset = ""

    if running:
        bypass_out = run_easyeffects(cmd, ["--bypass", "3"])
        bypassed = bool(
            re.search(r"^1$", bypass_out, re.MULTILINE)
            or re.search(r"global_bypass:1", bypass_out, re.IGNORECASE)
            or re.search(r"\b(enabled|true)\b", bypass_out, re.IGNORECASE)
        )

        last_out = run_easyeffects(cmd, ["--last-loaded-presets"])
        for line in last_out.splitlines():
            m = re.search(r"output[^:]*:\s*(.+)$", line, re.IGNORECASE)
            if m and m.group(1).strip():
                active_preset = m.group(1).strip()
                break
        if not active_preset and last_out:
            for p in presets:
                if p in last_out:
                    active_preset = p
                    break

    return {
        "installed": True,
        "running": running,
        "presets": presets,
        "activePreset": active_preset,
        "bypassed": bypassed,
    }


def _read_profile_json(filename: str, default):
    path = os.path.join(get_profile_dir(), filename)
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def _write_profile_json(filename: str, data) -> None:
    profile_dir = get_profile_dir()
    os.makedirs(profile_dir, exist_ok=True)
    path = os.path.join(profile_dir, filename)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, path)


def _load_connect_cfg() -> dict:
    cfg = _read_profile_json("connect-config.json", {})
    if not isinstance(cfg, dict):
        cfg = {}
    changed = False
    if not cfg.get("deviceId"):
        cfg["deviceId"] = secrets.token_hex(8)
        changed = True
    if not cfg.get("deviceName"):
        cfg["deviceName"] = socket.gethostname() or "Horizon Desktop"
        changed = True
    if not cfg.get("pin") or len(str(cfg.get("pin"))) != 4:
        cfg["pin"] = f"{secrets.randbelow(9000) + 1000}"
        changed = True
    if "enabled" not in cfg:
        cfg["enabled"] = True
        changed = True
    if not isinstance(cfg.get("pairedPeers"), dict):
        cfg["pairedPeers"] = {}
        changed = True
    if changed:
        try:
            _write_profile_json("connect-config.json", cfg)
        except OSError:
            pass
    return cfg


def _lan_http_json(host: str, port: int, path: str, pin: str, body: dict | None = None, timeout: float = 3.5) -> dict:
    url = f"http://{host}:{int(port)}{path}"
    headers = {"X-Horizon-Pin": str(pin or ""), "Accept": "application/json"}
    data = None
    method = "GET"
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
        method = "POST"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def write_profile_file(filename: str, content: str) -> None:
    profile_dir = get_profile_dir()
    os.makedirs(profile_dir, exist_ok=True)
    with open(os.path.join(profile_dir, filename), "w", encoding="utf-8") as f:
        f.write(content)


def handle_message(msg: dict) -> dict:
    if not isinstance(msg, dict) or not isinstance(msg.get("action"), str):
        return {"error": "Invalid message"}

    action = msg["action"]

    if action == "status":
        return get_status()

    if action == "setTrayIcon":
        style = msg.get("style") if msg.get("style") in ("color", "white", "black") else "color"
        try:
            write_profile_file("tray-icon-style", style)
            return {"ok": True, "style": style}
        except OSError as err:
            return {"ok": False, "error": str(err)}

    if action == "setBackend":
        backend = "wayland" if msg.get("backend") == "wayland" else "x11"
        try:
            write_profile_file("display-backend", backend)
            return {"ok": True, "backend": backend}
        except OSError as err:
            return {"ok": False, "error": str(err)}

    if action == "setStartupMode":
        mode = msg.get("mode") if msg.get("mode") in ("normal", "maximized", "fullscreen") else "maximized"
        try:
            write_profile_file("startup-mode", mode)
            return {"ok": True, "mode": mode}
        except OSError as err:
            return {"ok": False, "error": str(err)}

    if action == "updateNowPlaying":
        try:
            payload = {
                "title": msg.get("title") if isinstance(msg.get("title"), str) else "",
                "artist": msg.get("artist") if isinstance(msg.get("artist"), str) else "",
                "art_url": msg.get("artworkUrl") if isinstance(msg.get("artworkUrl"), str) else "",
                "playing": bool(msg.get("playing")),
                "position": float(msg.get("position") or 0),
                "duration": float(msg.get("duration") or 0),
                "updated_at": time.time(),
            }
            write_profile_file("now-playing.json", json.dumps(payload))
            seek_to = None
            seek_file = os.path.join(get_profile_dir(), "seek-request")
            if os.path.exists(seek_file):
                try:
                    with open(seek_file, "r", encoding="utf-8") as f:
                        seek_to = float(f.read().strip())
                    os.remove(seek_file)
                except Exception:
                    seek_to = None
            media_cmd = None
            cmd_file = os.path.join(get_profile_dir(), "media-command")
            if os.path.exists(cmd_file):
                try:
                    with open(cmd_file, "r", encoding="utf-8") as f:
                        media_cmd = f.read().strip()
                    os.remove(cmd_file)
                except Exception:
                    media_cmd = None
            return {"ok": True, "seekTo": seek_to, "mediaCommand": media_cmd}
        except OSError as err:
            return {"ok": False, "error": str(err)}

    if action == "openMiniPlayer":
        try:
            write_profile_file("popout-trigger", "1")
            return {"ok": True}
        except OSError as err:
            return {"ok": False, "error": str(err)}

    if action == "openLyricsWindow":
        try:
            write_profile_file("lyrics-popout-trigger", "1")
            return {"ok": True}
        except OSError as err:
            return {"ok": False, "error": str(err)}

    if action == "saveLyricsCache":
        try:
            payload = {
                "title": str(msg.get("title") or ""),
                "artist": str(msg.get("artist") or ""),
                "lines": msg.get("lines") if isinstance(msg.get("lines"), list) else [],
                "plain": str(msg.get("plain") or ""),
                "instrumental": bool(msg.get("instrumental")),
                "updated_at": time.time(),
            }
            write_profile_file("current-lyrics.json", json.dumps(payload))
            return {"ok": True}
        except OSError as err:
            return {"ok": False, "error": str(err)}

    if action == "updateRemoteLyricsState":
        try:
            payload = {
                "active": bool(msg.get("active")),
                "title": str(msg.get("title") or ""),
                "artist": str(msg.get("artist") or ""),
                "deviceName": str(msg.get("deviceName") or ""),
                "playing": bool(msg.get("playing")),
                "position": float(msg.get("position") or 0.0),
                "duration": float(msg.get("duration") or 0.0),
                "updated_at": time.time(),
            }
            write_profile_file("remote-lyrics-state.json", json.dumps(payload))
            return {"ok": True}
        except (OSError, ValueError, TypeError) as err:
            return {"ok": False, "error": str(err)}

    if action == "fetchSponsorSegments":
        video_id = str(msg.get("videoId") or "").strip()
        if not video_id or not re.match(r"^[A-Za-z0-9_-]{6,16}$", video_id):
            return {"ok": False, "segments": [], "error": "Invalid videoId"}
        categories = msg.get("categories")
        if not isinstance(categories, list) or not categories:
            categories = ["music_offtopic", "intro", "outro", "sponsor", "selfpromo"]
        try:
            params = urllib.parse.urlencode({
                "videoID": video_id,
                "categories": json.dumps(categories),
            })
            url = f"https://sponsor.ajay.app/api/skipSegments?{params}"
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "Horizon-YT-Music/2.7.0 (https://github.com/darkside281/HorizonYTMusic)"},
            )
            with urllib.request.urlopen(req, timeout=4.5) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
            segs = []
            if isinstance(raw, list):
                for item in raw:
                    seg = item.get("segment")
                    if isinstance(seg, list) and len(seg) == 2:
                        start_s, end_s = float(seg[0]), float(seg[1])
                        if end_s > start_s + 0.5:
                            segs.append({
                                "start": start_s,
                                "end": end_s,
                                "category": str(item.get("category") or "music_offtopic"),
                                "uuid": str(item.get("UUID") or f"{start_s:.1f}-{end_s:.1f}"),
                            })
            return {"ok": True, "segments": segs}
        except urllib.error.HTTPError as http_err:
            if http_err.code == 404:
                return {"ok": True, "segments": []}
            return {"ok": False, "segments": [], "error": f"HTTP {http_err.code}"}
        except Exception as err:
            return {"ok": False, "segments": [], "error": str(err)}

    if action == "fetchArtistLogo":
        artist = str(msg.get("artist") or "").strip()
        if not artist:
            return {"ok": False, "error": "Missing artist"}
        clean_artist = re.split(r"\s*(?:•|·|&|,|\band\b|\bfeat\.?|\bft\.?)\s*", artist, flags=re.IGNORECASE)[0].strip()
        clean_artist = re.sub(r"\s*-\s*Topic$", "", clean_artist, flags=re.IGNORECASE).strip()
        try:
            url = "https://www.theaudiodb.com/api/v1/json/123/search.php?" + urllib.parse.urlencode({"s": clean_artist or artist})
            req = urllib.request.Request(url, headers={"User-Agent": "Horizon-YT-Music/2.5.1"})
            with urllib.request.urlopen(req, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            artists = data.get("artists") or []
            if artists:
                logo = artists[0].get("strArtistLogo") or ""
                if logo:
                    return {"ok": True, "logoUrl": logo}
            return {"ok": False, "error": "Not found"}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    if action == "fetchArtistAvatar":
        artist = str(msg.get("artist") or "").strip()
        if not artist:
            return {"ok": False, "error": "Missing artist"}
        clean_artist = re.split(r"\s*[•·,&]\s*", artist)[0].strip()
        clean_artist = re.sub(r"\s*-\s*Topic$", "", clean_artist, flags=re.IGNORECASE).strip()
        try:
            url = "https://api.deezer.com/search/artist?" + urllib.parse.urlencode({"q": clean_artist or artist, "limit": 1})
            req = urllib.request.Request(url, headers={"User-Agent": "Horizon-YT-Music/2.5.1"})
            with urllib.request.urlopen(req, timeout=4) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            items = data.get("data") or []
            if items:
                pic = items[0].get("picture_medium") or items[0].get("picture") or ""
                if pic:
                    return {"ok": True, "avatarUrl": pic}
            return {"ok": False, "error": "Not found"}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    if action == "fetchLyrics":
        track = str(msg.get("title") or "").strip()
        artist = str(msg.get("artist") or "").strip()
        duration = float(msg.get("duration") or 0)
        if not track:
            return {"ok": False, "error": "Missing track title"}
        # Clean common YouTube Music artist/title noise
        clean_artist = re.split(r"\s*[•·]\s*", artist)[0].strip()
        clean_artist = re.sub(r"\s*-\s*Topic$", "", clean_artist, flags=re.IGNORECASE).strip()
        clean_track = re.sub(r"\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|hd|4k|remastered.*?)[\)\]]", "", track, flags=re.IGNORECASE).strip()
        headers = {"User-Agent": "Horizon-YT-Music/2.5.0 (https://github.com/darkside281/HorizonYTMusic)"}
        try:
            params = {"track_name": clean_track or track, "artist_name": clean_artist or artist}
            if duration > 10:
                params["duration"] = str(int(round(duration)))
            url = "https://lrclib.net/api/get?" + urllib.parse.urlencode(params)
            try:
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=5) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                if data and (data.get("syncedLyrics") or data.get("plainLyrics") or data.get("instrumental")):
                    return {
                        "ok": True,
                        "syncedLyrics": data.get("syncedLyrics") or "",
                        "plainLyrics": data.get("plainLyrics") or "",
                        "instrumental": bool(data.get("instrumental")),
                    }
            except Exception:
                pass

            # Fallback to search endpoint
            q = f"{clean_track or track} {clean_artist}".strip()
            s_url = "https://lrclib.net/api/search?" + urllib.parse.urlencode({"q": q})
            req = urllib.request.Request(s_url, headers=headers)
            with urllib.request.urlopen(req, timeout=5) as resp:
                items = json.loads(resp.read().decode("utf-8"))
            if isinstance(items, list) and items:
                best = next((it for it in items if it.get("syncedLyrics")), items[0])
                return {
                    "ok": True,
                    "syncedLyrics": best.get("syncedLyrics") or "",
                    "plainLyrics": best.get("plainLyrics") or "",
                    "instrumental": bool(best.get("instrumental")),
                }
            return {"ok": False, "error": "Not found"}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    if action == "lanStatus":
        cfg = _load_connect_cfg()
        peers_doc = _read_profile_json("lan-peers.json", {"peers": []})
        port_doc = _read_profile_json("lan-port.json", {"port": 45872})
        paired = cfg.get("pairedPeers") or {}
        peers_out = []
        for p in peers_doc.get("peers") or []:
            did = p.get("deviceId", "")
            peers_out.append({
                **p,
                "paired": did in paired,
            })
        return {
            "ok": True,
            "enabled": bool(cfg.get("enabled", True)),
            "deviceId": cfg["deviceId"],
            "deviceName": cfg["deviceName"],
            "pin": cfg["pin"],
            "port": port_doc.get("port", 45872),
            "peers": peers_out,
        }

    if action == "lanSetConfig":
        cfg = _load_connect_cfg()
        if isinstance(msg.get("enabled"), bool):
            cfg["enabled"] = msg["enabled"]
        if isinstance(msg.get("deviceName"), str) and msg["deviceName"].strip():
            cfg["deviceName"] = msg["deviceName"].strip()[:40]
        if msg.get("regeneratePin"):
            cfg["pin"] = f"{secrets.randbelow(9000) + 1000}"
        _write_profile_json("connect-config.json", cfg)
        return {"ok": True, "enabled": cfg["enabled"], "deviceName": cfg["deviceName"], "pin": cfg["pin"]}

    if action == "lanPairPeer":
        did = str(msg.get("deviceId") or "").strip()
        host = str(msg.get("host") or "").strip()
        port = int(msg.get("port") or 45872)
        pin = str(msg.get("pin") or "").strip()
        name = str(msg.get("deviceName") or "Horizon Device").strip()
        if not host or len(pin) != 4:
            return {"ok": False, "error": "Enter the 4-digit PIN shown on that device"}
        try:
            res = _lan_http_json(host, port, "/api/status", pin)
            if not res.get("ok"):
                return {"ok": False, "error": res.get("error") or "Pairing rejected"}
            cfg = _load_connect_cfg()
            peer_id = str(res.get("deviceId") or did)
            cfg.setdefault("pairedPeers", {})[peer_id] = {
                "deviceId": peer_id,
                "deviceName": res.get("deviceName") or name,
                "host": host,
                "port": port,
                "pin": pin,
            }
            _write_profile_json("connect-config.json", cfg)
            return {"ok": True, "peer": cfg["pairedPeers"][peer_id], "status": res}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    if action == "lanUnpairPeer":
        did = str(msg.get("deviceId") or "").strip()
        cfg = _load_connect_cfg()
        if did and isinstance(cfg.get("pairedPeers"), dict):
            cfg["pairedPeers"].pop(did, None)
            _write_profile_json("connect-config.json", cfg)
        return {"ok": True}

    if action == "lanPeerStatus":
        cfg = _load_connect_cfg()
        did = str(msg.get("deviceId") or "").strip()
        peer = (cfg.get("pairedPeers") or {}).get(did)
        if not peer:
            return {"ok": False, "error": "Peer not paired"}
        host = str(msg.get("host") or peer.get("host") or "")
        port = int(msg.get("port") or peer.get("port") or 45872)
        try:
            return _lan_http_json(host, port, "/api/status", peer.get("pin", ""), timeout=2.5)
        except Exception as err:
            return {"ok": False, "error": str(err)}

    if action == "lanControlPeer":
        cfg = _load_connect_cfg()
        did = str(msg.get("deviceId") or "").strip()
        peer = (cfg.get("pairedPeers") or {}).get(did)
        if not peer:
            return {"ok": False, "error": "Peer not paired"}
        host = str(msg.get("host") or peer.get("host") or "")
        port = int(msg.get("port") or peer.get("port") or 45872)
        ctrl = str(msg.get("control") or "")
        payload = {"action": ctrl}
        if ctrl == "Seek":
            payload["position"] = float(msg.get("position") or 0)
        try:
            return _lan_http_json(host, port, "/api/control", peer.get("pin", ""), body=payload, timeout=2.5)
        except Exception as err:
            return {"ok": False, "error": str(err)}

    if action == "lanSaveLocalStats":
        stats = msg.get("stats")
        if isinstance(stats, dict):
            _write_profile_json("local-stats.json", stats)
        peer_stats = _read_profile_json("peer-stats.json", {})
        return {"ok": True, "peerStats": peer_stats if isinstance(peer_stats, dict) else {}}

    if action == "lanSyncStats":
        cfg = _load_connect_cfg()
        did = str(msg.get("deviceId") or "").strip()
        peer = (cfg.get("pairedPeers") or {}).get(did)
        if not peer:
            return {"ok": False, "error": "Peer not paired"}
        local_stats = msg.get("stats") if isinstance(msg.get("stats"), dict) else _read_profile_json("local-stats.json", {})
        _write_profile_json("local-stats.json", local_stats)
        host = str(msg.get("host") or peer.get("host") or "")
        port = int(msg.get("port") or peer.get("port") or 45872)
        try:
            res = _lan_http_json(
                host,
                port,
                "/api/stats/sync",
                peer.get("pin", ""),
                body={"deviceId": cfg["deviceId"], "deviceName": cfg["deviceName"], "stats": local_stats},
                timeout=4.5,
            )
            if res.get("ok") and isinstance(res.get("stats"), dict):
                peer_file_data = _read_profile_json("peer-stats.json", {})
                if not isinstance(peer_file_data, dict):
                    peer_file_data = {}
                pid = str(res.get("deviceId") or did)
                peer_file_data[pid] = {
                    "deviceId": pid,
                    "deviceName": res.get("deviceName") or peer.get("deviceName") or "Horizon Device",
                    "syncedAt": time.time(),
                    "stats": res["stats"],
                }
                _write_profile_json("peer-stats.json", peer_file_data)
                return {"ok": True, "peerStats": peer_file_data}
            return {"ok": False, "error": res.get("error") or "Sync failed"}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    if action == "checkUpdates":
        try:
            req = urllib.request.Request(
                "https://api.github.com/repos/darkside281/HorizonYTMusic/releases/latest",
                headers={
                    "Accept": "application/vnd.github+json",
                    "User-Agent": "Horizon-YT-Music",
                },
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            latest = str(data.get("tag_name") or "").lstrip("vV")
            release_url = data.get("html_url") or "https://github.com/darkside281/HorizonYTMusic/releases/latest"
            return {"ok": True, "latestVersion": latest, "releaseUrl": release_url}
        except Exception as err:
            return {"ok": False, "error": str(err)}

    if action == "setAutostart":
        enabled = bool(msg.get("enabled"))
        start_hidden = bool(msg.get("startHidden"))
        if sys.platform == "win32":
            try:
                import winreg

                run_key = r"Software\Microsoft\Windows\CurrentVersion\Run"
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, run_key, 0, winreg.KEY_SET_VALUE) as key:
                    if not enabled:
                        try:
                            winreg.DeleteValue(key, "HorizonYTMusic")
                        except FileNotFoundError:
                            pass
                        return {"ok": True, "enabled": False, "startHidden": start_hidden}

                    exe_path = ""
                    exe_file = os.path.join(get_profile_dir(), "exe-path")
                    if os.path.exists(exe_file):
                        with open(exe_file, "r", encoding="utf-8") as f:
                            exe_path = f.read().strip()
                    if not exe_path:
                        exe_path = sys.executable
                    cmd_val = f'"{exe_path}" --start-hidden' if start_hidden else f'"{exe_path}"'
                    winreg.SetValueEx(key, "HorizonYTMusic", 0, winreg.REG_SZ, cmd_val)
                return {"ok": True, "enabled": True, "startHidden": start_hidden}
            except Exception as err:
                return {"ok": False, "error": str(err)}
        autostart_dir = os.path.join(
            os.environ.get("XDG_CONFIG_HOME", os.path.expanduser("~/.config")),
            "autostart",
        )
        autostart_file = os.path.join(autostart_dir, "horizon-yt-music.desktop")
        try:
            if not enabled:
                if os.path.exists(autostart_file):
                    os.remove(autostart_file)
                return {"ok": True, "enabled": False, "startHidden": start_hidden}

            # Detect current Exec and Icon from installed desktop entry
            desktop_file = os.path.join(
                os.environ.get("XDG_DATA_HOME", os.path.expanduser("~/.local/share")),
                "applications",
                "ytmusic-linux.desktop",
            )
            exec_cmd = '"/home/david/Documents/Project Work/YT Music/Horizon-YT-Music-x86_64.AppImage"'
            icon_path = os.path.join(
                os.environ.get("XDG_DATA_HOME", os.path.expanduser("~/.local/share")),
                "icons",
                "hicolor",
                "256x256",
                "apps",
                "ytmusic-linux.png",
            )
            if os.path.exists(desktop_file):
                with open(desktop_file, "r", encoding="utf-8") as f:
                    for line in f:
                        if line.startswith("Exec="):
                            exec_cmd = line.split("Exec=", 1)[1].strip()
                        elif line.startswith("Icon="):
                            icon_path = line.split("Icon=", 1)[1].strip()

            if start_hidden and "--start-hidden" not in exec_cmd:
                exec_cmd = f"{exec_cmd} --start-hidden"

            os.makedirs(autostart_dir, exist_ok=True)
            entry = (
                "[Desktop Entry]\n"
                "Name=Horizon YT Music\n"
                "Comment=Horizon YT Music — standalone YouTube Music for Linux\n"
                f"Exec={exec_cmd}\n"
                f"Icon={icon_path}\n"
                "Terminal=false\n"
                "Type=Application\n"
                "X-GNOME-Autostart-enabled=true\n"
            )
            with open(autostart_file, "w", encoding="utf-8") as f:
                f.write(entry)
            return {"ok": True, "enabled": True, "startHidden": start_hidden}
        except OSError as err:
            return {"ok": False, "error": str(err)}

    if action in ("minimizeWindow", "showWindow"):
        if sys.platform == "win32":
            return {"ok": control_windows_ytm(action)}
        kdotool = shutil.which("kdotool")
        xdotool = shutil.which("xdotool")
        ok = False
        if kdotool:
            try:
                search = subprocess.run(
                    [kdotool, "search", "--name", "YouTube Music"],
                    capture_output=True,
                    text=True,
                    timeout=1.5,
                )
                win_ids = [line.strip() for line in (search.stdout or "").splitlines() if line.strip()]
                for wid in win_ids:
                    if action == "minimizeWindow":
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
                    ok = True
            except Exception:
                pass
        elif xdotool:
            x_action = "windowminimize" if action == "minimizeWindow" else "windowactivate"
            try:
                res = subprocess.run([xdotool, "search", "--name", "YouTube Music", x_action], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=1.5)
                ok = res.returncode == 0
            except Exception:
                pass
        return {"ok": ok}

    cmd = find_easyeffects_cmd()
    if not cmd:
        return {"error": "EasyEffects not installed", **get_status()}

    if action == "startService":
        if not is_easyeffects_running():
            subprocess.Popen(
                cmd + ["--service-mode"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
        return {"ok": True, **get_status()}

    if action == "loadPreset":
        presets = list_output_presets()
        preset = msg.get("preset")
        if not isinstance(preset, str) or preset not in presets:
            return {"error": "Unknown preset", **get_status()}
        if not is_easyeffects_running():
            subprocess.Popen(
                cmd + ["--service-mode"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
        run_easyeffects(cmd, ["--load-preset", preset])
        return {"ok": True, **get_status(), "activePreset": preset}

    if action == "toggleBypass":
        want_bypass = msg.get("targetBypass") if isinstance(msg.get("targetBypass"), bool) else (not get_status()["bypassed"])
        run_easyeffects(cmd, ["--bypass", "1" if want_bypass else "2"])
        return {"ok": True, **get_status(), "bypassed": want_bypass}

    return {"error": "Unknown action"}


def read_native_message():
    raw_len = sys.stdin.buffer.read(4)
    if not raw_len or len(raw_len) < 4:
        return None
    msg_len = struct.unpack("<I", raw_len)[0]
    data = sys.stdin.buffer.read(msg_len)
    if len(data) < msg_len:
        return None
    return json.loads(data.decode("utf-8"))


def send_native_message(obj: dict) -> None:
    encoded = json.dumps(obj).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()


def main() -> None:
    if sys.platform == "win32":
        import msvcrt

        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
        msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
    while True:
        try:
            msg = read_native_message()
            if msg is None:
                break
            send_native_message(handle_message(msg))
        except Exception as err:
            send_native_message({"error": str(err)})


if __name__ == "__main__":
    main()
