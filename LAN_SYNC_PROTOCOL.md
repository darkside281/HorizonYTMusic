# Horizon Connect — LAN Discovery, Remote Control & Stats Sync Protocol (v1)

This document defines the zero-cloud, local-Wi-Fi protocol shared by **Horizon YT Music** on **Linux**, **Windows**, and **Android**.

## 1. UDP Auto-Discovery (Port `45871`)
Every enabled Horizon instance broadcasts a UTF-8 JSON UDP packet to `255.255.255.255:45871` every **3 seconds** and listens on `0.0.0.0:45871` (`SO_REUSEADDR` / `SO_BROADCAST`):

```json
{
  "app": "HorizonYTMusic",
  "proto": 1,
  "deviceId": "a1b2c3d4e5f60718",
  "deviceName": "David-CachyOS",
  "platform": "linux",
  "port": 45872
}
```

- `platform`: `"linux"`, `"windows"`, `"android"`, or `"macos"`.
- Peers ignore packets whose `deviceId` matches their own.
- Peers not seen for **14 seconds** are considered offline.

## 2. Local HTTP API (Default Port `45872`)
Each device runs a lightweight local HTTP JSON server (falling back to an ephemeral port if `45872` is busy; the actual port is advertised in the UDP beacon).

### Authentication
All endpoints except `/api/info` require the target device's 4-digit pairing PIN in the request header:
```http
X-Horizon-Pin: 4829
```
Wrong or missing PINs return `401 Unauthorized`.

### Endpoints

#### `GET /api/info` *(Unauthenticated)*
Returns basic device identity for discovery confirmation:
```json
{
  "ok": true,
  "app": "HorizonYTMusic",
  "proto": 1,
  "deviceId": "a1b2c3d4e5f60718",
  "deviceName": "David-CachyOS",
  "platform": "linux",
  "port": 45872
}
```

#### `GET /api/status` *(Requires `X-Horizon-Pin`)*
Returns live Now Playing metadata and playback position:
```json
{
  "ok": true,
  "deviceId": "a1b2c3d4e5f60718",
  "deviceName": "David-CachyOS",
  "platform": "linux",
  "nowPlaying": {
    "title": "Tripping (Radio Edit)",
    "artist": "Robbie Williams",
    "art_url": "https://...",
    "playing": true,
    "position": 129.4,
    "duration": 246.0,
    "updated_at": 1797285100.5
  }
}
```

#### `POST /api/control` *(Requires `X-Horizon-Pin`)*
Controls playback on the target device:
```json
{ "action": "PlayPause" }
{ "action": "Next" }
{ "action": "Previous" }
{ "action": "Seek", "position": 95.5 }
```

#### `POST /api/stats/sync` *(Requires `X-Horizon-Pin`)*
Exchanges **per-device stats buckets** so syncing repeatedly never double-counts plays or listening time.

**Request body (sender's own local stats bucket):**
```json
{
  "deviceId": "phone-device-id",
  "deviceName": "Pixel 9",
  "stats": {
    "totalSeconds": 1840,
    "totalPlays": 12,
    "since": "2026-12-14",
    "tracks": {
      "The Flood::Take That": {
        "title": "The Flood",
        "artist": "Take That",
        "plays": 3,
        "seconds": 540,
        "artworkUrl": "https://...",
        "lastPlayed": 1797282756000
      }
    },
    "artists": {
      "Take That": {
        "name": "Take That",
        "plays": 3,
        "seconds": 540,
        "artworkUrl": "https://...",
        "avatarUrl": "https://..."
      }
    }
  }
}
```

**Response body (receiver's own local stats bucket):**
```json
{
  "ok": true,
  "deviceId": "a1b2c3d4e5f60718",
  "deviceName": "David-CachyOS",
  "stats": { ... }
}
```

Each client stores remote buckets under `peers[peerDeviceId]` and computes combined **All Devices** totals as `local + sum(peers.values())`, guaranteeing idempotent, zero-duplicate multi-device sync.
