(() => {
  // Suppress YouTube Music's "Leave app? Changes that you made may not be saved." dialog on close
  const origAddEventListener = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (type === 'beforeunload') return;
    return origAddEventListener.call(this, type, listener, options);
  };
  try {
    Object.defineProperty(window, 'onbeforeunload', {
      configurable: true,
      get: () => null,
      set: () => {},
    });
  } catch {}
  origAddEventListener.call(
    window,
    'beforeunload',
    (e) => {
      e.stopImmediatePropagation();
    },
    true
  );

  function syncMetadata() {
    const root = document.documentElement;
    if (!root) return;

    const meta = navigator.mediaSession?.metadata;
    let title = meta?.title?.trim() || '';
    let artist = meta?.artist?.trim() || '';
    let artwork = '';

    if (meta?.artwork?.length) {
      const sorted = [...meta.artwork].sort((a, b) => {
        const aw = parseInt((a.sizes || '0').split('x')[0], 10) || 0;
        const bw = parseInt((b.sizes || '0').split('x')[0], 10) || 0;
        return bw - aw;
      });
      artwork = sorted[0]?.src || '';
    }

    // Fallback: inspect YouTube Music's <ytmusic-player-bar> element directly in MAIN world
    if (!title || !artwork) {
      const bar = document.querySelector('ytmusic-player-bar');
      if (bar) {
        if (!title) {
          const tEl = bar.querySelector('.title, yt-formatted-string.title');
          if (tEl && tEl.textContent) title = tEl.textContent.trim();
        }
        if (!artist) {
          const aEl = bar.querySelector('.byline, yt-formatted-string.byline');
          if (aEl && aEl.textContent) artist = aEl.textContent.trim();
        }
        if (!artwork) {
          const img = bar.querySelector('img[src*="googleusercontent"], img[src*="ytimg"], img.image');
          if (img && img.src && !img.src.startsWith('data:')) artwork = img.src;
        }
      }
    }

    // Fallback title from document.title ("Song Name - YouTube Music")
    if (!title && document.title && document.title.includes(' - YouTube Music')) {
      title = document.title.replace(/\s*-\s*YouTube Music$/i, '').trim();
    }

    root.dataset.ytmdTitle = title;
    root.dataset.ytmdArtist = artist;
    root.dataset.ytmdArtwork = artwork;

    // Helper: walk light DOM + shadowRoots to find YouTube Music's displayed "1:20 / 3:34" text
    function findDisplayedTime(rootEl) {
      if (!rootEl) return null;
      const stack = [rootEl];
      const re = /(\d+:\d{2}(?::\d{2})?)\s*\/\s*(\d+:\d{2}(?::\d{2})?)/;
      while (stack.length) {
        const node = stack.pop();
        if (!node) continue;
        if (node.shadowRoot) stack.push(node.shadowRoot);
        if (node.nodeType === 3) {
          const m = (node.nodeValue || '').match(re);
          if (m) return [m[1], m[2]];
        } else if (node.childNodes && node.childNodes.length) {
          for (let i = 0; i < node.childNodes.length; i++) stack.push(node.childNodes[i]);
        }
      }
      return null;
    }

    function parseClock(str) {
      const p = String(str || '').trim().split(':').map((n) => parseInt(n, 10));
      if (p.some((n) => !Number.isFinite(n))) return -1;
      if (p.length === 2) return p[0] * 60 + p[1];
      if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
      return -1;
    }

    // Read true per-song time: displayed time-info (shadow-DOM aware) + canonical videoDetails.lengthSeconds
    let pos = -1;
    let dur = -1;
    let playing = false;

    const displayed = findDisplayedTime(document.querySelector('ytmusic-player-bar'));
    if (displayed) {
      const c = parseClock(displayed[0]);
      const d = parseClock(displayed[1]);
      if (c >= 0 && d > 0) {
        pos = c;
        dur = d;
      }
    }

    const player = document.querySelector('#movie_player');
    let videoId = '';
    if (player) {
      if (typeof player.getVideoData === 'function') {
        videoId = String(player.getVideoData()?.video_id || '').trim();
      }
      if (!videoId && typeof player.getPlayerResponse === 'function') {
        videoId = String(player.getPlayerResponse()?.videoDetails?.videoId || '').trim();
      }
      if (typeof player.getPlayerState === 'function') {
        playing = player.getPlayerState() === 1;
      }
      if (pos < 0 && typeof player.getCurrentTime === 'function') {
        const p = Number(player.getCurrentTime());
        if (Number.isFinite(p) && p >= 0) pos = p;
      }
      if (dur <= 0 && typeof player.getPlayerResponse === 'function') {
        const lenSec = Number(player.getPlayerResponse()?.videoDetails?.lengthSeconds);
        if (Number.isFinite(lenSec) && lenSec > 0) dur = lenSec;
      }
      if (dur <= 0 && typeof player.getDuration === 'function') {
        const d = Number(player.getDuration());
        if (Number.isFinite(d) && d > 0) dur = d;
      }
    }
    root.dataset.ytmdVideoId = videoId;
    root.dataset.ytmdPos = pos >= 0 ? String(pos) : '';
    root.dataset.ytmdDur = dur > 0 ? String(dur) : '';
    root.dataset.ytmdPlaying = playing ? '1' : '0';
  }

  // Listen for preferred video quality changes from content.js
  const QUALITY_ORDER = ['highres', 'hd2160', 'hd1440', 'hd1080', 'hd720', 'large', 'medium', 'small', 'tiny'];
  let preferredQuality = 'auto';
  let lastAppliedVideoId = '';

  function applyPreferredQuality(force = false) {
    if (!preferredQuality || preferredQuality === 'auto') return;
    const player = document.querySelector('#movie_player');
    if (!player) return;
    const vid =
      (typeof player.getVideoData === 'function' && player.getVideoData()?.video_id) ||
      (typeof player.getPlayerResponse === 'function' && player.getPlayerResponse()?.videoDetails?.videoId) ||
      '';
    if (!force && vid && vid === lastAppliedVideoId) return;

    const avail = typeof player.getAvailableQualityLevels === 'function' ? player.getAvailableQualityLevels() : [];
    if (!Array.isArray(avail) || avail.length === 0) return;

    const wantIdx = QUALITY_ORDER.indexOf(preferredQuality);
    let chosen = avail.includes(preferredQuality) ? preferredQuality : '';
    if (!chosen && wantIdx >= 0) {
      // Pick closest available quality at or below requested resolution
      for (let i = wantIdx; i < QUALITY_ORDER.length; i++) {
        if (avail.includes(QUALITY_ORDER[i])) {
          chosen = QUALITY_ORDER[i];
          break;
        }
      }
      // If all available are higher than requested, pick lowest available
      if (!chosen) chosen = avail[avail.length - 1];
    }
    if (!chosen) return;

    try {
      if (typeof player.setPlaybackQualityRange === 'function') {
        player.setPlaybackQualityRange(chosen, chosen);
      }
      if (typeof player.setPlaybackQuality === 'function') {
        player.setPlaybackQuality(chosen);
      }
      if (vid) lastAppliedVideoId = vid;
    } catch {}
  }

  window.addEventListener('ytmd-set-quality', (e) => {
    const q = String(e?.detail || 'auto').trim();
    preferredQuality = q || 'auto';
    lastAppliedVideoId = '';
    if (preferredQuality === 'auto') {
      const player = document.querySelector('#movie_player');
      try {
        if (player && typeof player.setPlaybackQualityRange === 'function') {
          player.setPlaybackQualityRange('tiny', 'highres');
        }
        if (player && typeof player.setPlaybackQuality === 'function') {
          player.setPlaybackQuality('default');
        }
      } catch {}
    } else {
      applyPreferredQuality(true);
    }
  });

  // Listen for seek requests from content.js and route through #movie_player.seekTo
  window.addEventListener('ytmd-seek', (e) => {
    const sec = Number(e?.detail);
    if (!Number.isFinite(sec) || sec < 0) return;
    const player = document.querySelector('#movie_player');
    if (player && typeof player.seekTo === 'function') {
      player.seekTo(sec, true);
      setTimeout(syncMetadata, 100);
    } else {
      const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
      if (video && Number.isFinite(video.duration)) {
        video.currentTime = Math.max(0, Math.min(video.duration, sec));
      }
    }
  });

  setInterval(() => {
    syncMetadata();
    applyPreferredQuality(false);
  }, 500);
  syncMetadata();
})();
