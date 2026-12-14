#!/usr/bin/env python3
"""Horizon Connect — Zero-dependency LAN discovery, remote control & stats sync."""

import json
import os
import secrets
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DISCOVERY_PORT = 45871
DEFAULT_HTTP_PORT = 45872
PROTO_VERSION = 1
PEER_TTL_SECONDS = 14.0


def _platform_name() -> str:
    if sys.platform == "win32":
        return "windows"
    if sys.platform == "darwin":
        return "macos"
    return "linux"


def load_or_create_connect_config(profile_dir: str) -> dict:
    os.makedirs(profile_dir, exist_ok=True)
    cfg_path = os.path.join(profile_dir, "connect-config.json")
    cfg = {}
    if os.path.exists(cfg_path):
        try:
            with open(cfg_path, "r", encoding="utf-8") as f:
                cfg = json.load(f) or {}
        except Exception:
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
            with open(cfg_path, "w", encoding="utf-8") as f:
                json.dump(cfg, f, indent=2)
        except OSError:
            pass
    return cfg


def _read_json(path: str, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def _write_json(path: str, data) -> None:
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
        os.replace(tmp, path)
    except OSError:
        pass


class HorizonLanServer:
    def __init__(self, profile_dir: str, on_media_command=None):
        self.profile_dir = profile_dir
        self.on_media_command = on_media_command
        self._stop_event = threading.Event()
        self._peers: dict[str, dict] = {}
        self._peers_lock = threading.Lock()
        self.http_port = DEFAULT_HTTP_PORT
        self._httpd: ThreadingHTTPServer | None = None
        self._threads: list[threading.Thread] = []

    def _get_cfg(self) -> dict:
        return load_or_create_connect_config(self.profile_dir)

    def _save_peers_file(self) -> None:
        now = time.time()
        with self._peers_lock:
            alive = {
                did: info
                for did, info in self._peers.items()
                if now - info.get("lastSeen", 0) <= PEER_TTL_SECONDS
            }
            self._peers = alive
        _write_json(
            os.path.join(self.profile_dir, "lan-peers.json"),
            {"updatedAt": now, "peers": list(alive.values())},
        )

    def _start_http_server(self) -> None:
        lan_ref = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, _fmt, *_args):
                return

            def _send_json(self, code: int, payload: dict) -> None:
                body = json.dumps(payload).encode("utf-8")
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(body)

            def _check_auth(self, cfg: dict) -> bool:
                if not cfg.get("enabled", True):
                    self._send_json(403, {"ok": False, "error": "Horizon Connect disabled"})
                    return False
                pin = self.headers.get("X-Horizon-Pin", "").strip()
                if pin != str(cfg.get("pin", "")):
                    self._send_json(401, {"ok": False, "error": "Invalid PIN"})
                    return False
                return True

            def do_GET(self):
                cfg = lan_ref._get_cfg()
                if self.path == "/api/info":
                    self._send_json(
                        200,
                        {
                            "ok": True,
                            "app": "HorizonYTMusic",
                            "proto": PROTO_VERSION,
                            "deviceId": cfg["deviceId"],
                            "deviceName": cfg["deviceName"],
                            "platform": _platform_name(),
                            "port": lan_ref.http_port,
                        },
                    )
                    return

                if self.path == "/api/status":
                    if not self._check_auth(cfg):
                        return
                    np = _read_json(os.path.join(lan_ref.profile_dir, "now-playing.json"), {})
                    self._send_json(
                        200,
                        {
                            "ok": True,
                            "deviceId": cfg["deviceId"],
                            "deviceName": cfg["deviceName"],
                            "platform": _platform_name(),
                            "nowPlaying": np,
                        },
                    )
                    return

                self._send_json(404, {"ok": False, "error": "Not found"})

            def do_POST(self):
                cfg = lan_ref._get_cfg()
                if not self._check_auth(cfg):
                    return

                length = int(self.headers.get("Content-Length", "0") or 0)
                raw = self.rfile.read(min(length, 5 * 1024 * 1024)) if length > 0 else b"{}"
                try:
                    data = json.loads(raw.decode("utf-8"))
                except Exception:
                    self._send_json(400, {"ok": False, "error": "Invalid JSON"})
                    return

                if self.path == "/api/control":
                    action = str(data.get("action") or "")
                    if action in ("PlayPause", "Next", "Previous"):
                        try:
                            with open(
                                os.path.join(lan_ref.profile_dir, "media-command"),
                                "w",
                                encoding="utf-8",
                            ) as f:
                                f.write(action)
                        except OSError:
                            pass
                        if callable(lan_ref.on_media_command):
                            try:
                                lan_ref.on_media_command(action)
                            except Exception:
                                pass
                        self._send_json(200, {"ok": True, "action": action})
                        return

                    if action == "Seek":
                        pos = float(data.get("position") or 0)
                        try:
                            with open(
                                os.path.join(lan_ref.profile_dir, "seek-request"),
                                "w",
                                encoding="utf-8",
                            ) as f:
                                f.write(f"{max(0.0, pos):.2f}")
                        except OSError:
                            pass
                        self._send_json(200, {"ok": True, "action": "Seek", "position": pos})
                        return

                    self._send_json(400, {"ok": False, "error": "Unknown control action"})
                    return

                if self.path == "/api/stats/sync":
                    peer_id = str(data.get("deviceId") or "").strip()
                    peer_name = str(data.get("deviceName") or "Horizon Device").strip()
                    peer_stats = data.get("stats")
                    if peer_id and peer_id != cfg["deviceId"] and isinstance(peer_stats, dict):
                        peer_file = os.path.join(lan_ref.profile_dir, "peer-stats.json")
                        all_peers = _read_json(peer_file, {})
                        if not isinstance(all_peers, dict):
                            all_peers = {}
                        all_peers[peer_id] = {
                            "deviceId": peer_id,
                            "deviceName": peer_name,
                            "syncedAt": time.time(),
                            "stats": peer_stats,
                        }
                        _write_json(peer_file, all_peers)

                    local_stats = _read_json(os.path.join(lan_ref.profile_dir, "local-stats.json"), {})
                    self._send_json(
                        200,
                        {
                            "ok": True,
                            "deviceId": cfg["deviceId"],
                            "deviceName": cfg["deviceName"],
                            "stats": local_stats,
                        },
                    )
                    return

                self._send_json(404, {"ok": False, "error": "Not found"})

        for port in (DEFAULT_HTTP_PORT, 0):
            try:
                self._httpd = ThreadingHTTPServer(("0.0.0.0", port), Handler)
                self.http_port = self._httpd.server_address[1]
                break
            except OSError:
                continue

        if not self._httpd:
            return

        _write_json(os.path.join(self.profile_dir, "lan-port.json"), {"port": self.http_port})
        self._httpd.serve_forever(poll_interval=0.5)

    @staticmethod
    def _get_broadcast_targets() -> list[str]:
        targets = ["255.255.255.255"]
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("8.8.8.8", 80))
            local_ip = s.getsockname()[0]
            s.close()
            parts = local_ip.split(".")
            if len(parts) == 4:
                subnet_bcast = f"{parts[0]}.{parts[1]}.{parts[2]}.255"
                if subnet_bcast not in targets:
                    targets.append(subnet_bcast)
        except OSError:
            pass
        return targets

    def _beacon_loop(self) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        except OSError:
            pass

        while not self._stop_event.is_set():
            cfg = self._get_cfg()
            if cfg.get("enabled", True):
                beacon = json.dumps(
                    {
                        "app": "HorizonYTMusic",
                        "proto": PROTO_VERSION,
                        "deviceId": cfg["deviceId"],
                        "deviceName": cfg["deviceName"],
                        "platform": _platform_name(),
                        "port": self.http_port,
                    }
                ).encode("utf-8")
                targets = self._get_broadcast_targets()
                with self._peers_lock:
                    for p in self._peers.values():
                        host = p.get("host")
                        if host and host not in targets:
                            targets.append(host)
                for dest in targets:
                    try:
                        sock.sendto(beacon, (dest, DISCOVERY_PORT))
                    except OSError:
                        pass
            self._save_peers_file()
            self._stop_event.wait(3.0)
        sock.close()

    def _listen_loop(self) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            if hasattr(socket, "SO_REUSEPORT"):
                try:
                    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
                except OSError:
                    pass
            sock.bind(("", DISCOVERY_PORT))
            sock.settimeout(1.5)
        except OSError:
            sock.close()
            return

        while not self._stop_event.is_set():
            try:
                raw, addr = sock.recvfrom(4096)
            except socket.timeout:
                continue
            except OSError:
                break

            try:
                msg = json.loads(raw.decode("utf-8"))
            except Exception:
                continue

            if msg.get("app") != "HorizonYTMusic":
                continue
            cfg = self._get_cfg()
            if not cfg.get("enabled", True):
                continue
            did = str(msg.get("deviceId") or "")
            if not did or did == cfg["deviceId"]:
                continue

            with self._peers_lock:
                self._peers[did] = {
                    "deviceId": did,
                    "deviceName": str(msg.get("deviceName") or "Horizon Device"),
                    "platform": str(msg.get("platform") or "unknown"),
                    "host": addr[0],
                    "port": int(msg.get("port") or DEFAULT_HTTP_PORT),
                    "lastSeen": time.time(),
                }
            self._save_peers_file()

        sock.close()

    def start(self) -> None:
        load_or_create_connect_config(self.profile_dir)
        for target in (self._start_http_server, self._listen_loop, self._beacon_loop):
            t = threading.Thread(target=target, daemon=True)
            t.start()
            self._threads.append(t)

    def stop(self) -> None:
        self._stop_event.set()
        if self._httpd:
            try:
                self._httpd.shutdown()
                self._httpd.server_close()
            except Exception:
                pass
