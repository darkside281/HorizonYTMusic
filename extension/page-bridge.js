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
  }

  setInterval(syncMetadata, 800);
  syncMetadata();
})();
