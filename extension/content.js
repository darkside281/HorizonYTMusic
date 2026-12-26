(() => {
  const DEFAULT_CONFIG = {
    theme: 'horizon-aurora',
    layoutMode: 'default',
    controlsPosition: 'header',
    customCss: '',
    hideUpgrade: true,
    zenMode: false,
    enhancedLyrics: true,
    syncedLyrics: true,
    ambientReactive: true,
    artistLogoMode: 'logo',
    customAccentEnabled: false,
    customAccentColor: '#ff4e6a',
    progressBarStyle: 'aurora',
    progressBarCustomColor: '#38bdf8',
    glassBlur: 22,
    tintAlpha: 28,
    uiScale: 100,
    audioEngine: 'builtin',
    eqPreset: 'flat',
    eqGains: [0, 0, 0, 0, 0],
    volumeBoost: 100,
    normalizeAudio: false,
    playbackSpeed: 1.0,
    visualizer: false,
    autoDismissStillListening: true,
    sponsorBlock: true,
    sponsorBlockCategories: ['music_offtopic', 'intro', 'outro', 'sponsor', 'selfpromo'],
    videoQuality: 'auto',
    videoSize: 'default',
    autoFlattenBrowserEq: true,
    customTheme: {
      bg: '#0F172A',
      panel: '#090D1C',
      text: '#F1F5F9',
      progStart: '#2DD4BF',
      progEnd: '#A855F7',
    },
    trayIconStyle: 'color',
    displayBackend: 'x11',
    startupMode: 'maximized',
    autostart: false,
    startHidden: false,
    showHideToTrayBtn: true,
    notifications: false,
    shortcutsEnabled: true,
    blockBrowserShortcuts: true,
  };

  let config = { ...DEFAULT_CONFIG };
  let activeTab = 'themes';
  let lastArtworkUrl = '';
  let lastNotifiedTrackKey = '';
  let lastTraySyncKey = '';
  let lastSyncedTrackId = '';
  let hookedTrayVideo = null;
  let toastTimer = null;
  let easyEffectsState = null;
  let easyEffectsLoading = false;
  let updateCheckState = null;
  let updateCheckLoading = false;
  const lyricsCache = new Map();
  const sponsorCache = new Map();
  let currentSponsorVideoId = '';
  let currentSponsorSegments = [];
  const skippedSponsorUuids = new Map();
  const artistLogoCache = new Map();
  const artistLogoInFlight = new Set();
  let currentLyricsTrackKey = '';
  let currentLyricsData = null;
  let lastActiveLyricIdx = -2;
  let ambientRafId = null;
  let smoothBass = 0;

  // Local "Private Wrapped" Listening Stats (100% local in chrome.storage.local)
  const DEFAULT_STATS = () => ({
    totalSeconds: 0,
    totalPlays: 0,
    since: new Date().toISOString().slice(0, 10),
    tracks: {},
    artists: {},
  });
  let listeningStats = DEFAULT_STATS();
  let syncedPeerStats = {};
  let lanConnectState = null;
  let lanConnectLoading = false;
  let lanPeerNowPlaying = {};
  let remoteBarMinimized = false;
  let remoteBarDismissedPeer = '';
  let lyricsUseRemotePref = null; // null = Auto, true = Remote peer, false = This PC
  let lastRemoteLyricsStatePush = 0;
  let lastRemoteLyricsWasActive = false;
  let statsLoaded = false;
  let statsCurrentKey = '';
  let statsCurrentTrackSecs = 0;
  let statsCurrentCounted = false;
  let statsDirtyTicks = 0;

  async function loadStats() {
    try {
      const res = await chrome.storage.local.get('ytmdStats');
      if (res?.ytmdStats && typeof res.ytmdStats === 'object') {
        listeningStats = { ...DEFAULT_STATS(), ...res.ytmdStats };
      }
    } catch {}
    statsLoaded = true;
  }

  function saveStats() {
    try {
      chrome.storage.local.set({ ytmdStats: listeningStats });
      chrome.runtime
        .sendMessage({
          type: 'easyEffects',
          payload: { action: 'lanSaveLocalStats', stats: listeningStats },
        })
        .then((res) => {
          if (res?.ok && res.peerStats && typeof res.peerStats === 'object') {
            syncedPeerStats = res.peerStats;
          }
        })
        .catch(() => {});
    } catch {}
  }

  function getCombinedStats() {
    const out = {
      totalSeconds: listeningStats.totalSeconds || 0,
      totalPlays: listeningStats.totalPlays || 0,
      since: listeningStats.since || new Date().toISOString().slice(0, 10),
      tracks: {},
      artists: {},
      deviceCount: 1,
    };

    const addBucket = (bucket) => {
      if (!bucket || typeof bucket !== 'object') return;
      for (const [k, tr] of Object.entries(bucket.tracks || {})) {
        if (!tr || typeof tr !== 'object') continue;
        if (!out.tracks[k]) {
          out.tracks[k] = { ...tr };
        } else {
          out.tracks[k].plays = (out.tracks[k].plays || 0) + (tr.plays || 0);
          out.tracks[k].seconds = (out.tracks[k].seconds || 0) + (tr.seconds || 0);
          if (!out.tracks[k].artworkUrl && tr.artworkUrl) out.tracks[k].artworkUrl = tr.artworkUrl;
          out.tracks[k].lastPlayed = Math.max(out.tracks[k].lastPlayed || 0, tr.lastPlayed || 0);
        }
      }
      for (const [k, ar] of Object.entries(bucket.artists || {})) {
        if (!ar || typeof ar !== 'object') continue;
        if (!out.artists[k]) {
          out.artists[k] = { ...ar };
        } else {
          out.artists[k].plays = (out.artists[k].plays || 0) + (ar.plays || 0);
          out.artists[k].seconds = (out.artists[k].seconds || 0) + (ar.seconds || 0);
          if (!out.artists[k].artworkUrl && ar.artworkUrl) out.artists[k].artworkUrl = ar.artworkUrl;
          if (!out.artists[k].avatarUrl && ar.avatarUrl) out.artists[k].avatarUrl = ar.avatarUrl;
        }
      }
    };

    addBucket(listeningStats);
    for (const peer of Object.values(syncedPeerStats || {})) {
      const ps = peer?.stats;
      if (!ps || typeof ps !== 'object') continue;
      out.deviceCount += 1;
      out.totalSeconds += Number(ps.totalSeconds) || 0;
      out.totalPlays += Number(ps.totalPlays) || 0;
      if (ps.since && ps.since < out.since) out.since = ps.since;
      addBucket(ps);
    }
    return out;
  }

  function recordListeningTick(info, isPlaying) {
    if (!statsLoaded || !isPlaying || !info?.title) return;
    const cleanArtist = (info.artist || 'Unknown Artist').split(/\s*[•·]\s*/)[0].trim() || 'Unknown Artist';
    const key = `${info.title}::${cleanArtist}`;

    if (key !== statsCurrentKey) {
      if (statsDirtyTicks > 0) {
        saveStats();
        statsDirtyTicks = 0;
      }
      statsCurrentKey = key;
      statsCurrentTrackSecs = 0;
      statsCurrentCounted = false;
    }

    statsCurrentTrackSecs += 1;
    listeningStats.totalSeconds = (listeningStats.totalSeconds || 0) + 1;

    if (!listeningStats.tracks[key]) {
      listeningStats.tracks[key] = {
        title: info.title,
        artist: cleanArtist,
        plays: 0,
        seconds: 0,
        artworkUrl: info.artworkUrl || '',
        lastPlayed: Date.now(),
      };
    }
    const tr = listeningStats.tracks[key];
    tr.seconds = (tr.seconds || 0) + 1;
    tr.lastPlayed = Date.now();
    if (info.artworkUrl) tr.artworkUrl = info.artworkUrl;

    if (!listeningStats.artists[cleanArtist]) {
      listeningStats.artists[cleanArtist] = { name: cleanArtist, plays: 0, seconds: 0, artworkUrl: info.artworkUrl || '', avatarUrl: '' };
    }
    const ar = listeningStats.artists[cleanArtist];
    ar.seconds = (ar.seconds || 0) + 1;
    if (info.artworkUrl && !ar.artworkUrl) ar.artworkUrl = info.artworkUrl;

    if (!statsCurrentCounted && statsCurrentTrackSecs >= 10) {
      statsCurrentCounted = true;
      listeningStats.totalPlays = (listeningStats.totalPlays || 0) + 1;
      tr.plays = (tr.plays || 0) + 1;
      ar.plays = (ar.plays || 0) + 1;
      saveStats();
      statsDirtyTicks = 0;
      return;
    }

    statsDirtyTicks += 1;
    if (statsDirtyTicks >= 15) {
      saveStats();
      statsDirtyTicks = 0;
    }
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') node.className = v;
      else if (k === 'textContent') node.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
      else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, v);
      }
    }
    for (const child of children) {
      if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else if (child) node.appendChild(child);
    }
    return node;
  }

  function hexToRgb(hex) {
    const clean = (hex || '#ff4e6a').replace('#', '');
    if (clean.length !== 6) return [255, 78, 106];
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }

  function showToast(text) {
    let toast = document.getElementById('ytmd-toast');
    if (!toast) {
      toast = el('div', { id: 'ytmd-toast' });
      document.documentElement.appendChild(toast);
    }
    toast.textContent = text;
    toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 1800);
  }

  function ensureStyleTag(id) {
    let tag = document.getElementById(id);
    if (!tag) {
      tag = document.createElement('style');
      tag.id = id;
      (document.head || document.documentElement).appendChild(tag);
    }
    return tag;
  }

  function buildCustomThemeCss(ct) {
    const bg = ct?.bg || '#0F172A';
    const panel = ct?.panel || '#090D1C';
    const text = ct?.text || '#F1F5F9';
    const p1 = ct?.progStart || '#2DD4BF';
    const p2 = ct?.progEnd || '#A855F7';
    const [r, g, b] = hexToRgb(p1);
    return `
      :root {
        --ytmd-panel-bg: ${panel};
        --ytmd-bar-fg: ${text};
        --ytmd-accent: ${p1};
        --ytmd-accent-soft: rgba(${r}, ${g}, ${b}, 0.22);
        --ytmd-bar-border: rgba(${r}, ${g}, ${b}, 0.2);
      }
      body,
      ytmusic-app,
      ytmusic-browse-response,
      ytmusic-player-page {
        background: ${bg} !important;
        color: ${text} !important;
      }
      #nav-bar-background,
      ytmusic-nav-bar,
      #guide-wrapper,
      ytmusic-guide-renderer,
      #mini-guide-background,
      ytmusic-player-bar {
        background: ${panel} !important;
        border-color: rgba(${r}, ${g}, ${b}, 0.18) !important;
      }
      #progress-bar #primaryProgress.tp-yt-paper-progress {
        background: linear-gradient(90deg, ${p1}, ${p2}) !important;
      }
      #progress-bar #sliderKnobInner.tp-yt-paper-slider {
        background: ${p1} !important;
        border-color: ${p2} !important;
      }
      ytmusic-responsive-list-item-renderer:hover {
        background: rgba(${r}, ${g}, ${b}, 0.14) !important;
        border-radius: 10px !important;
      }
    `;
  }

  function applyAllSettings() {
    const themes = window.YTM_THEMES || {};
    const features = window.YTM_FEATURE_CSS || {};
    const isBuilder = config.theme === 'custom-builder';
    const themeObj = themes[config.theme] || themes['horizon-aurora'];
    const themeCss = isBuilder ? buildCustomThemeCss(config.customTheme) : themeObj ? themeObj.css : '';
    const baseCss = window.YTM_BASE_CSS || '';

    // Apply visual variables
    document.documentElement.style.setProperty('--ytmd-blur', `${config.glassBlur}px`);
    document.documentElement.style.setProperty('--ytmd-tint-alpha', String((config.tintAlpha || 28) / 100));

    let accentOverrideCss = '';
    if (config.customAccentEnabled && config.customAccentColor) {
      const [r, g, b] = hexToRgb(config.customAccentColor);
      accentOverrideCss = `
        :root {
          --ytmd-accent: ${config.customAccentColor} !important;
          --ytmd-accent-soft: rgba(${r}, ${g}, ${b}, 0.22) !important;
          --ytmd-album-r: ${r} !important;
          --ytmd-album-g: ${g} !important;
          --ytmd-album-b: ${b} !important;
        }
      `;
    }

    ensureStyleTag('ytmd-theme-style').textContent = `${baseCss}\n${themeCss}\n${accentOverrideCss}`;

    const featureChunks = [];
    if (config.hideUpgrade && features.hideUpgrade) featureChunks.push(features.hideUpgrade);
    if ((config.layoutMode === 'zen' || config.zenMode) && features.zenMode) featureChunks.push(features.zenMode);
    if (config.layoutMode === 'spotify' && features.spotifyLayout) featureChunks.push(features.spotifyLayout);
    if (config.enhancedLyrics && features.enhancedLyrics) featureChunks.push(features.enhancedLyrics);
    const scalePct = Number(config.uiScale) || 100;
    if (scalePct !== 100) {
      featureChunks.push(`ytmusic-app { zoom: ${(scalePct / 100).toFixed(2)} !important; }`);
    }
    const vSize = config.videoSize || 'default';
    if (vSize === 'compact') {
      featureChunks.push(`
        ytmusic-player-page #player.ytmusic-player-page,
        ytmusic-player-page #song-video.ytmusic-player-page {
          max-width: 440px !important;
          max-height: 260px !important;
          margin: 0 auto !important;
        }
      `);
    } else if (vSize === 'large') {
      featureChunks.push(`
        ytmusic-player-page .main-panel.ytmusic-player-page {
          flex: 1.45 !important;
          max-width: 68vw !important;
        }
        ytmusic-player-page #player.ytmusic-player-page,
        ytmusic-player-page #song-video.ytmusic-player-page {
          max-width: 100% !important;
          width: 100% !important;
        }
      `);
    } else if (vSize === 'theater') {
      featureChunks.push(`
        ytmusic-player-page .content.ytmusic-player-page {
          flex-direction: column !important;
          align-items: center !important;
        }
        ytmusic-player-page .main-panel.ytmusic-player-page {
          width: min(1280px, 90vw) !important;
          max-width: 90vw !important;
          flex: none !important;
        }
        ytmusic-player-page #player.ytmusic-player-page,
        ytmusic-player-page #song-video.ytmusic-player-page {
          width: 100% !important;
          max-width: 100% !important;
          aspect-ratio: 16 / 9 !important;
        }
        ytmusic-player-page .side-panel.ytmusic-player-page {
          width: min(1280px, 90vw) !important;
          max-width: 90vw !important;
          margin-left: 0 !important;
          margin-top: 16px !important;
        }
      `);
    }
    ensureStyleTag('ytmd-options-style').textContent = featureChunks.join('\n');
    window.dispatchEvent(new CustomEvent('ytmd-set-quality', { detail: config.videoQuality || 'auto' }));

    updateNowPlayingPanel();

    ensureStyleTag('ytmd-custom-style').textContent = config.customCss || '';

    if (window.YTM_AUDIO) {
      const useEasyEffects = config.audioEngine === 'easyeffects';
      window.YTM_AUDIO.applyAudioConfig({
        eqPreset: useEasyEffects ? 'flat' : config.eqPreset,
        eqGains: useEasyEffects ? [0, 0, 0, 0, 0] : config.eqGains,
        volumeBoost: useEasyEffects ? 100 : config.volumeBoost,
        normalizeAudio: useEasyEffects ? false : config.normalizeAudio,
        playbackSpeed: config.playbackSpeed,
        visualizer: config.visualizer,
        autoDismissStillListening: config.autoDismissStillListening,
      });
    }
  }

  async function saveConfig(patch) {
    config = { ...config, ...patch };
    applyAllSettings();
    await chrome.storage.local.set(config);
  }

  async function loadConfig() {
    const stored = await chrome.storage.local.get(DEFAULT_CONFIG);
    config = { ...DEFAULT_CONFIG, ...stored };
    applyAllSettings();
  }

  async function extractDominantColor(imageUrl) {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'fetchImageDataUrl', url: imageUrl });
      if (!res?.dataUrl) return null;

      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = 16;
          canvas.height = 16;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, 16, 16);
          const { data } = ctx.getImageData(0, 0, 16, 16);

          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let weightSum = 0;

          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            const sat = max === 0 ? 0 : (max - min) / max;
            const lum = (r + g + b) / 3;
            if (lum < 25 || lum > 235) continue;
            const weight = 0.2 + sat * 2.5;
            rSum += r * weight;
            gSum += g * weight;
            bSum += b * weight;
            weightSum += weight;
          }

          if (weightSum === 0) return resolve([138, 79, 255]);
          const r = Math.round(rSum / weightSum);
          const g = Math.round(gSum / weightSum);
          const b = Math.round(bSum / weightSum);
          const boost = Math.max(r, g, b) < 130 ? 1.45 : 1.05;
          resolve([
            Math.min(240, Math.round(r * boost)),
            Math.min(240, Math.round(g * boost)),
            Math.min(240, Math.round(b * boost)),
          ]);
        };
        img.onerror = () => resolve(null);
        img.src = res.dataUrl;
      });
    } catch {
      return null;
    }
  }

  function getNowPlayingInfo() {
    // 1. Read live MediaSession metadata mirrored from MAIN world by page-bridge.js
    const ds = document.documentElement.dataset || {};
    let title = (ds.ytmdTitle || '').trim();
    let artist = (ds.ytmdArtist || '').trim();
    let artworkUrl = (ds.ytmdArtwork || '').trim();

    // 2. Fallback to player bar DOM selectors
    if (!title) {
      const titleEl = document.querySelector(
        'ytmusic-player-bar .title.ytmusic-player-bar, ytmusic-player-bar yt-formatted-string.title, ytmusic-player-bar .content-info-wrapper .title'
      );
      title = titleEl ? titleEl.textContent.trim() : '';
    }
    if (!artist) {
      const bylineEl = document.querySelector(
        'ytmusic-player-bar .byline.ytmusic-player-bar, ytmusic-player-bar yt-formatted-string.byline, ytmusic-player-bar .subtitle'
      );
      artist = bylineEl ? bylineEl.textContent.trim() : '';
    }
    if (!artworkUrl) {
      const imgEl = document.querySelector(
        'ytmusic-player-bar img.image, ytmusic-player-bar .thumbnail-image-wrapper img, ytmusic-player-bar img[src*="googleusercontent"], ytmusic-player-bar img[src*="ytimg"]'
      );
      if (imgEl && imgEl.src && !imgEl.src.startsWith('data:')) {
        artworkUrl = imgEl.src;
      }
    }

    return { title, artist, artworkUrl };
  }

  function getHiResArtwork(url) {
    if (!url) return '';
    return url.replace(/=w\d+-h\d+/i, '=w544-h544');
  }

  const SPONSOR_CATEGORY_LABELS = {
    music_offtopic: 'Non-Music Section',
    intro: 'Intro / Silence',
    outro: 'Outro / Credits',
    sponsor: 'Sponsor',
    selfpromo: 'Self-Promo',
  };

  async function ensureSponsorSegmentsForCurrentTrack() {
    if (config.sponsorBlock === false) return;
    const videoId = (document.documentElement.dataset?.ytmdVideoId || '').trim();
    if (!videoId || videoId === currentSponsorVideoId) return;
    currentSponsorVideoId = videoId;
    currentSponsorSegments = [];
    skippedSponsorUuids.clear();

    if (sponsorCache.has(videoId)) {
      currentSponsorSegments = sponsorCache.get(videoId) || [];
      return;
    }

    try {
      const allCats = ['music_offtopic', 'intro', 'outro', 'sponsor', 'selfpromo'];
      let res = await chrome.runtime.sendMessage({
        type: 'easyEffects',
        payload: { action: 'fetchSponsorSegments', videoId, categories: allCats },
      });
      if (!res?.ok) {
        res = await chrome.runtime.sendMessage({
          type: 'fetchSponsorSegments',
          videoId,
          categories: allCats,
        });
      }
      if (currentSponsorVideoId !== videoId) return;
      const segs = res?.ok && Array.isArray(res.segments) ? res.segments : [];
      sponsorCache.set(videoId, segs);
      if (sponsorCache.size > 60) {
        sponsorCache.delete(sponsorCache.keys().next().value);
      }
      currentSponsorSegments = segs;
    } catch {
      if (currentSponsorVideoId === videoId) currentSponsorSegments = [];
    }
  }

  function checkAndSkipSponsorSegment() {
    if (config.sponsorBlock === false || !currentSponsorSegments.length) return;
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (!video || video.paused || video.ended) return;

    const { posSec, durSec } = getLivePlaybackTime(video);
    if (!Number.isFinite(posSec) || posSec < 0) return;

    const enabledCats = new Set(
      Array.isArray(config.sponsorBlockCategories) && config.sponsorBlockCategories.length
        ? config.sponsorBlockCategories
        : ['music_offtopic', 'intro', 'outro', 'sponsor', 'selfpromo']
    );

    const now = Date.now();
    for (const seg of currentSponsorSegments) {
      if (!enabledCats.has(seg.category)) continue;
      if (posSec >= seg.start && posSec < seg.end - 0.6) {
        const lastSkip = skippedSponsorUuids.get(seg.uuid) || 0;
        if (now - lastSkip < 4000) continue;
        skippedSponsorUuids.set(seg.uuid, now);

        const skipLen = Math.max(1, Math.round(seg.end - posSec));
        const label = SPONSOR_CATEGORY_LABELS[seg.category] || 'Non-Music';
        if (durSec > 0 && seg.end >= durSec - 1.5) {
          const nextBtn = document.querySelector('ytmusic-player-bar .next-button, .next-button');
          if (nextBtn) {
            nextBtn.click();
            showToast(`⏭ Skipped ${label} (${skipLen}s)`);
            return;
          }
        }
        window.dispatchEvent(new CustomEvent('ytmd-seek', { detail: seg.end }));
        showToast(`⏭ Skipped ${label} (${skipLen}s)`);
        return;
      }
    }
  }

  function parseLRC(lrcText) {
    if (!lrcText || typeof lrcText !== 'string') return [];
    const lines = [];
    const re = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    for (const rawLine of lrcText.split(/\r?\n/)) {
      const timestamps = [];
      let match;
      while ((match = re.exec(rawLine)) !== null) {
        const mins = parseInt(match[1], 10) || 0;
        const secs = parseInt(match[2], 10) || 0;
        const fracRaw = match[3] || '0';
        const frac = parseInt(fracRaw.padEnd(3, '0').slice(0, 3), 10) / 1000;
        timestamps.push(mins * 60 + secs + frac);
      }
      const text = rawLine.replace(re, '').trim();
      if (timestamps.length > 0) {
        for (const t of timestamps) {
          lines.push({ time: t, text: text || '♪' });
        }
      }
    }
    return lines.sort((a, b) => a.time - b.time);
  }

  function pushLyricsToPopout(title, artist, entry) {
    if (!entry) return;
    chrome.runtime
      .sendMessage({
        type: 'easyEffects',
        payload: {
          action: 'saveLyricsCache',
          title: title || '',
          artist: artist || '',
          lines: entry.lines || [],
          plain: entry.plain || '',
          instrumental: !!entry.instrumental,
        },
      })
      .catch(() => {});
  }

  function getActiveRemotePeer() {
    const peers = (lanConnectState?.peers || []).filter((p) => p.paired);
    let activePeer = peers.find((p) => lanPeerNowPlaying[p.deviceId]?.playing && lanPeerNowPlaying[p.deviceId]?.title);
    if (!activePeer) {
      activePeer = peers.find((p) => lanPeerNowPlaying[p.deviceId]?.title);
    }
    if (!activePeer) return null;
    const np = lanPeerNowPlaying[activePeer.deviceId];
    return np?.title ? { peer: activePeer, np } : null;
  }

  function getEffectiveLyricsSource() {
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    const localInfo = getNowPlayingInfo();
    const { posSec: localPos, durSec: localDur } = getLivePlaybackTime(video);
    const localPlaying = !!(video && !video.paused && !video.ended);
    const remote = getActiveRemotePeer();

    const useRemote =
      remote !== null &&
      (lyricsUseRemotePref === true ||
        (lyricsUseRemotePref === null && !localPlaying && (!!remote.np.playing || !localInfo.title)));

    if (useRemote) {
      const { pos, dur } = getPeerLivePos(remote.np);
      return {
        isRemote: true,
        peer: remote.peer,
        np: remote.np,
        title: remote.np.title || '',
        artist: remote.np.artist || '',
        artworkUrl: remote.np.art_url || '',
        playing: !!remote.np.playing,
        posSec: pos,
        durSec: dur,
      };
    }

    return {
      isRemote: false,
      peer: null,
      np: null,
      title: localInfo.title || '',
      artist: localInfo.artist || '',
      artworkUrl: localInfo.artworkUrl || '',
      playing: localPlaying,
      posSec: localPos,
      durSec: localDur,
    };
  }

  function pushRemoteLyricsStateToPopout(force = false) {
    const src = getEffectiveLyricsSource();
    const now = Date.now();
    if (!src.isRemote) {
      if (lastRemoteLyricsWasActive || force) {
        lastRemoteLyricsWasActive = false;
        lastRemoteLyricsStatePush = now;
        chrome.runtime
          .sendMessage({
            type: 'easyEffects',
            payload: { action: 'updateRemoteLyricsState', active: false },
          })
          .catch(() => {});
      }
      return;
    }
    if (!force && now - lastRemoteLyricsStatePush < 900) return;
    lastRemoteLyricsWasActive = true;
    lastRemoteLyricsStatePush = now;
    chrome.runtime
      .sendMessage({
        type: 'easyEffects',
        payload: {
          action: 'updateRemoteLyricsState',
          active: true,
          title: src.title,
          artist: src.artist,
          deviceName: src.peer?.deviceName || 'Remote',
          playing: src.playing,
          position: src.posSec,
          duration: src.durSec,
        },
      })
      .catch(() => {});
  }

  async function seekEffectiveLyricsSource(targetSec) {
    const src = getEffectiveLyricsSource();
    if (src.isRemote && src.peer) {
      await chrome.runtime
        .sendMessage({
          type: 'easyEffects',
          payload: {
            action: 'lanControlPeer',
            deviceId: src.peer.deviceId,
            host: src.peer.host,
            port: src.peer.port,
            control: 'Seek',
            position: targetSec,
          },
        })
        .catch(() => {});
      if (src.np) {
        src.np.position = targetSec;
        src.np._basePos = targetSec;
        src.np._receivedAtPerf = performance.now();
        src.np.updated_at = Date.now() / 1000;
      }
      lastActiveLyricIdx = -2;
      highlightActiveLyricLine();
      updateRemoteBarUI();
      pushRemoteLyricsStateToPopout(true);
      showToast(`Jumped ${src.peer.deviceName} to ${formatClock(targetSec)}`);
      return;
    }
    window.dispatchEvent(new CustomEvent('ytmd-seek', { detail: targetSec }));
    showToast(`Jumped to ${formatClock(targetSec)}`);
  }

  function renderLyricsSourceSwitcher() {
    const row = document.querySelector('#ytmd-now-playing-panel .ytmd-lyrics-source-row');
    if (!row) return;
    const remote = getActiveRemotePeer();
    if (!remote) {
      row.style.display = 'none';
      while (row.firstChild) row.removeChild(row.firstChild);
      return;
    }
    const src = getEffectiveLyricsSource();
    const stateKey = `${src.isRemote ? 'R' : 'L'}::${remote.peer.deviceId}::${remote.peer.deviceName}::${remote.np.playing ? 1 : 0}`;
    if (row.dataset.stateKey === stateKey) return;
    row.dataset.stateKey = stateKey;
    row.style.display = 'flex';
    while (row.firstChild) row.removeChild(row.firstChild);

    row.appendChild(
      el('button', {
        className: `ytmd-chip${!src.isRemote ? ' active' : ''}`,
        textContent: 'This PC',
        style: { fontSize: '11px', padding: '3px 8px' },
        onClick: () => {
          lyricsUseRemotePref = false;
          row.dataset.stateKey = '';
          syncEffectiveLyrics(true);
          updateNowPlayingPanel();
          updateAmbientOverlay();
        },
      })
    );
    row.appendChild(
      el('button', {
        className: `ytmd-chip${src.isRemote ? ' active' : ''}`,
        textContent: remote.np.playing ? `${remote.peer.deviceName} · Live` : remote.peer.deviceName,
        style: { fontSize: '11px', padding: '3px 8px' },
        onClick: () => {
          lyricsUseRemotePref = true;
          row.dataset.stateKey = '';
          syncEffectiveLyrics(true);
          updateNowPlayingPanel();
          updateAmbientOverlay();
        },
      })
    );
  }

  function syncEffectiveLyrics(forceUi = false) {
    renderLyricsSourceSwitcher();
    const src = getEffectiveLyricsSource();
    if (src.title) {
      ensureLyricsForTrack(src.title, src.artist, src.durSec);
    }
    if (forceUi) {
      lastActiveLyricIdx = -2;
      renderSyncedLyricsContainers(true);
    }
    highlightActiveLyricLine();
    pushRemoteLyricsStateToPopout(forceUi);
  }

  async function ensureLyricsForTrack(title, artist, duration) {
    if (!config.syncedLyrics || !title) return;
    const key = `${title}::${artist}`;
    if (key === currentLyricsTrackKey) return;
    currentLyricsTrackKey = key;
    lastActiveLyricIdx = -2;

    if (lyricsCache.has(key)) {
      currentLyricsData = lyricsCache.get(key);
      renderSyncedLyricsContainers(true);
      pushLyricsToPopout(title, artist, currentLyricsData);
      return;
    }

    currentLyricsData = { loading: true, lines: [], plain: '', instrumental: false };
    renderSyncedLyricsContainers(true);

    try {
      // Route via native host first (immune to cached MV3 service worker / host_permissions)
      let res = await chrome.runtime.sendMessage({
        type: 'easyEffects',
        payload: { action: 'fetchLyrics', title, artist, duration },
      });
      if (!res?.ok) {
        res = await chrome.runtime.sendMessage({
          type: 'fetchLyrics',
          title,
          artist,
          duration,
        });
      }
      if (currentLyricsTrackKey !== key) return;
      const parsed = res?.ok && res.syncedLyrics ? parseLRC(res.syncedLyrics) : [];
      const entry = {
        loading: false,
        lines: parsed,
        plain: res?.ok ? res.plainLyrics || '' : '',
        instrumental: !!(res?.ok && res.instrumental),
      };
      lyricsCache.set(key, entry);
      if (lyricsCache.size > 40) {
        lyricsCache.delete(lyricsCache.keys().next().value);
      }
      currentLyricsData = entry;
      renderSyncedLyricsContainers(true);
      pushLyricsToPopout(title, artist, entry);
    } catch {
      if (currentLyricsTrackKey === key) {
        currentLyricsData = { loading: false, lines: [], plain: '', instrumental: false };
        renderSyncedLyricsContainers(true);
      }
    }
  }

  function renderSyncedLyricsInto(box, data, isCompact) {
    if (!box) return false;
    while (box.firstChild) box.removeChild(box.firstChild);

    if (!data) {
      if (isCompact) box.appendChild(el('div', { textContent: 'Play a song to load synced lyrics.' }));
      return false;
    }
    if (data.loading) {
      box.appendChild(el('div', { textContent: 'Searching synced lyrics (LRCLIB)...', style: { opacity: '0.6' } }));
      return !isCompact;
    }
    if (data.lines && data.lines.length > 0) {
      data.lines.forEach((line, idx) => {
        box.appendChild(
          el('div', {
            className: 'ytmd-sync-line',
            'data-idx': String(idx),
            textContent: line.text,
            title: `Jump to ${formatClock(line.time)}`,
            onClick: () => {
              seekEffectiveLyricsSource(line.time);
            },
          })
        );
      });
      return true;
    }
    if (data.instrumental) {
      box.appendChild(el('div', { textContent: '♪ Instrumental track', style: { opacity: '0.7' } }));
      return true;
    }
    if (data.plain) {
      box.appendChild(el('div', { textContent: data.plain, style: { whiteSpace: 'pre-wrap', opacity: '0.88' } }));
      return true;
    }
    if (isCompact) {
      box.appendChild(el('div', { textContent: 'No synced lyrics found for this track.', style: { opacity: '0.55' } }));
    }
    return false;
  }

  function renderSyncedLyricsContainers(forceRebuild = false) {
    const npBox = document.querySelector('#ytmd-now-playing-panel .ytmd-np-lyrics-box');
    const npBadge = document.querySelector('#ytmd-now-playing-panel .ytmd-lyrics-badge');
    const ambBox = document.querySelector('#ytmd-ambient-overlay .ytmd-ambient-lyrics');

    if (forceRebuild) {
      if (npBox) {
        if (config.syncedLyrics) {
          renderSyncedLyricsInto(npBox, currentLyricsData, true);
        } else {
          npBox.textContent = 'Synced lyrics disabled in Studio → Visuals.';
        }
      }
      if (npBadge) {
        const src = getEffectiveLyricsSource();
        if (src.isRemote && src.peer && currentLyricsData?.lines?.length) {
          npBadge.textContent = `${src.peer.deviceName.toUpperCase()} SYNC`;
        } else {
          npBadge.textContent = currentLyricsData?.lines?.length ? 'LRCLIB SYNC' : currentLyricsData?.plain ? 'PLAIN' : 'LRCLIB';
        }
      }
      if (ambBox && config.syncedLyrics && currentLyricsData && (currentLyricsData.lines?.length || currentLyricsData.plain || currentLyricsData.instrumental)) {
        renderSyncedLyricsInto(ambBox, currentLyricsData, false);
        ambBox.classList.add('has-lyrics');
        ambBox.dataset.syncedRendered = '1';
      } else if (ambBox) {
        ambBox.dataset.syncedRendered = '0';
      }
    }
  }

  function highlightActiveLyricLine() {
    if (!config.syncedLyrics || !currentLyricsData?.lines?.length) return;
    const src = getEffectiveLyricsSource();
    const posSec = src.posSec;
    const lines = currentLyricsData.lines;
    let activeIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (posSec + 0.25 >= lines[i].time) activeIdx = i;
      else break;
    }
    if (activeIdx === lastActiveLyricIdx) return;
    lastActiveLyricIdx = activeIdx;

    const containers = [
      document.querySelector('#ytmd-ambient-overlay.open .ytmd-ambient-lyrics'),
      document.querySelector('#ytmd-now-playing-panel.visible .ytmd-np-lyrics-box'),
    ].filter(Boolean);

    for (const box of containers) {
      const nodes = box.querySelectorAll('.ytmd-sync-line');
      nodes.forEach((node, idx) => {
        node.classList.toggle('active', idx === activeIdx);
        node.classList.toggle('past', idx < activeIdx);
      });
      if (activeIdx >= 0 && nodes[activeIdx]) {
        nodes[activeIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  function placeStudioControls() {
    const fabGroup = document.getElementById('ytmd-fab-group');
    if (!fabGroup) return;
    const pos = config.controlsPosition || 'header';

    if (pos === 'header') {
      const target = document.querySelector('ytmusic-nav-bar .right-content');
      if (target) {
        fabGroup.classList.add('docked');
        if (fabGroup.parentElement !== target) {
          target.insertBefore(fabGroup, target.firstChild);
        }
        return;
      }
    } else if (pos === 'playerbar') {
      const target = document.querySelector('ytmusic-player-bar .right-controls-buttons');
      if (target) {
        fabGroup.classList.add('docked');
        if (fabGroup.parentElement !== target) {
          target.insertBefore(fabGroup, target.firstChild);
        }
        return;
      }
    }

    // Fallback or explicit 'floating'
    fabGroup.classList.remove('docked');
    if (fabGroup.parentElement !== document.documentElement) {
      document.documentElement.appendChild(fabGroup);
    }
  }

  function cleanPrimaryArtist(artistStr) {
    return String(artistStr || '')
      .split(/\s*(?:•|·|&|,|\band\b|\bfeat\.?|\bft\.?)\s*/i)[0]
      .replace(/\s*-\s*Topic$/i, '')
      .trim();
  }

  function getArtistLogoMode() {
    if (config.artistLogoMode === 'text' || config.artistLogoMode === 'logo' || config.artistLogoMode === 'logo-text') {
      return config.artistLogoMode;
    }
    return config.artistLogos === false ? 'text' : 'logo';
  }

  function requestArtistLogo(artistStr, onReady) {
    if (getArtistLogoMode() === 'text') return null;
    const clean = cleanPrimaryArtist(artistStr);
    if (!clean) return null;
    const key = clean.toLowerCase();
    if (artistLogoCache.has(key)) return artistLogoCache.get(key) || null;
    if (artistLogoInFlight.has(key)) return null;
    artistLogoInFlight.add(key);

    chrome.runtime
      .sendMessage({
        type: 'easyEffects',
        payload: { action: 'fetchArtistLogo', artist: clean },
      })
      .then((res) => {
        const url = res?.ok && res.logoUrl ? res.logoUrl : '';
        artistLogoCache.set(key, url);
        if (url && typeof onReady === 'function') onReady(url);
      })
      .catch(() => {
        artistLogoCache.set(key, '');
      })
      .finally(() => {
        artistLogoInFlight.delete(key);
      });
    return null;
  }

  function applyArtistBannerLogo() {
    const mode = getArtistLogoMode();
    const headers = document.querySelectorAll(
      'ytmusic-immersive-header-renderer .title, ytmusic-visual-header-renderer .title'
    );
    for (const titleEl of headers) {
      const existingImg = titleEl.parentElement?.querySelector('.ytmd-artist-banner-logo');
      if (mode === 'text') {
        if (existingImg) existingImg.remove();
        titleEl.style.display = '';
        continue;
      }
      const artistName = (titleEl.textContent || '').trim();
      if (!artistName) continue;
      const clean = cleanPrimaryArtist(artistName);
      if (existingImg && existingImg.dataset.artist === clean.toLowerCase()) {
        titleEl.style.display = mode === 'logo-text' ? '' : 'none';
        continue;
      }
      const logoUrl = requestArtistLogo(artistName, () => applyArtistBannerLogo());
      if (logoUrl) {
        if (existingImg) existingImg.remove();
        const img = el('img', {
          className: 'ytmd-artist-banner-logo',
          src: logoUrl,
          alt: artistName,
          title: artistName,
          'data-artist': clean.toLowerCase(),
        });
        img.addEventListener('error', () => {
          img.remove();
          titleEl.style.display = '';
        });
        titleEl.parentElement.insertBefore(img, titleEl);
        titleEl.style.display = mode === 'logo-text' ? '' : 'none';
      } else {
        if (existingImg) existingImg.remove();
        titleEl.style.display = '';
      }
    }
  }

  function renderArtistTextOrLogo(containerEl, artistText, logoClass, fallbackText) {
    if (!containerEl) return;
    const mode = getArtistLogoMode();
    const display = artistText || fallbackText;
    const clean = cleanPrimaryArtist(artistText);
    const logoUrl = artistText
      ? requestArtistLogo(artistText, () => {
          updateNowPlayingPanel();
          updateAmbientOverlay();
        })
      : null;

    if (logoUrl && mode !== 'text') {
      const renderKey = `${mode}|${logoUrl}|${display}`;
      if (containerEl.dataset.logoRenderKey === renderKey) return;
      containerEl.dataset.logoRenderKey = renderKey;
      while (containerEl.firstChild) containerEl.removeChild(containerEl.firstChild);
      const img = el('img', {
        className: logoClass,
        src: logoUrl,
        alt: display,
        title: display,
        'data-artist': clean.toLowerCase(),
      });
      img.addEventListener('error', () => {
        containerEl.dataset.logoRenderKey = '';
        containerEl.textContent = display;
      });
      if (mode === 'logo-text') {
        const wrap = el('span', { className: 'ytmd-np-artist-wrap' }, [
          img,
          el('span', { textContent: display }),
        ]);
        containerEl.appendChild(wrap);
      } else {
        containerEl.appendChild(img);
      }
    } else {
      containerEl.dataset.logoRenderKey = '';
      if (containerEl.querySelector('img') || containerEl.textContent !== display) {
        containerEl.textContent = display;
      }
    }
  }

  function getProgressBarColors() {
    const mode = config.progressBarStyle || 'aurora';
    if (mode === 'aurora') {
      return {
        bg: 'linear-gradient(90deg, #2DD4BF 0%, #38BDF8 50%, #A855F7 100%)',
        stops: ['#2DD4BF', '#38BDF8', '#A855F7'],
        knob: '#5EEAD4',
      };
    }
    if (mode === 'emerald') return { bg: 'linear-gradient(90deg, #10B981, #34D399)', stops: ['#10B981', '#34D399'], knob: '#34D399' };
    if (mode === 'violet') return { bg: 'linear-gradient(90deg, #8B5CF6, #D946EF)', stops: ['#8B5CF6', '#D946EF'], knob: '#C084FC' };
    if (mode === 'rose') return { bg: 'linear-gradient(90deg, #F43F5E, #FB7185)', stops: ['#F43F5E', '#FB7185'], knob: '#FB7185' };
    if (mode === 'amber') return { bg: 'linear-gradient(90deg, #F59E0B, #FBBF24)', stops: ['#F59E0B', '#FBBF24'], knob: '#FBBF24' };
    if (mode === 'custom') {
      const c = config.progressBarCustomColor || '#38bdf8';
      return { bg: c, stops: [c, c], knob: c };
    }
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--ytmd-accent').trim() || '#38bdf8';
    return { bg: accent, stops: [accent, accent], knob: accent };
  }

  function applyProgressBarStyle() {
    const { bg, stops, knob } = getProgressBarColors();
    const isGrad = bg.includes('gradient');
    const css = `
      html,
      body,
      ytmusic-app,
      ytmusic-player-bar,
      .ytMusicMiniPlayerProgressBarWrapper,
      .ytMusicMiniPlayerProgressBar {
        --paper-slider-active-color: ${knob} !important;
        --paper-slider-knob-color: ${knob} !important;
        --paper-slider-knob-start-color: ${knob} !important;
        --paper-progress-active-color: ${knob} !important;
        --ytmusic-player-bar-progress-color: ${bg} !important;
        --yt-spec-static-brand-red: ${knob} !important;
        accent-color: ${knob} !important;
      }
      input.ytMusicMiniPlayerProgressBar::-webkit-slider-thumb {
        background: ${knob} !important;
        background-color: ${knob} !important;
        border-color: ${knob} !important;
        box-shadow: 0 0 10px ${knob} !important;
      }
      #primaryProgress,
      #primaryProgress::before,
      #primaryProgress::after,
      [data-ytmd-prog="1"],
      [data-ytmd-prog="1"]::before,
      [data-ytmd-prog="1"]::after {
        background: ${bg} !important;
        background-color: ${knob} !important;
        background-image: ${isGrad ? bg : 'none'} !important;
      }
      #sliderKnobInner,
      .slider-knob-inner,
      [data-ytmd-knob="1"] {
        background: ${knob} !important;
        background-color: ${knob} !important;
        border-color: ${knob} !important;
        box-shadow: 0 0 10px ${knob} !important;
      }
    `;

    let tag = document.head?.querySelector('#ytmd-prog-override');
    if (!tag && document.head) {
      tag = document.createElement('style');
      tag.id = 'ytmd-prog-override';
      document.head.appendChild(tag);
    }
    if (tag && tag.textContent !== css) tag.textContent = css;

    // 1. Modern Wiz MiniPlayer (<input class="ytMusicMiniPlayerProgressBar"> inside .ytMusicMiniPlayerProgressBarWrapper)
    const wizInput = document.querySelector('input.ytMusicMiniPlayerProgressBar');
    if (wizInput) {
      const applyWizStyle = (force = false) => {
        const { stops: curStops, knob: curKnob } = getProgressBarColors();
        const val = parseFloat(wizInput.value || '0') || 0;
        const max = parseFloat(wizInput.max || '100') || 100;
        const pct = max > 0 ? Math.max(0, Math.min(100, (val / max) * 100)) : 0;
        const pctStr = pct.toFixed(1);
        const styleKey = `${config.progressBarStyle || 'aurora'}|${config.progressBarCustomColor || ''}|${pctStr}`;
        if (!force && wizInput.dataset.ytmdProgKey === styleKey) return;

        let trackGrad;
        if (curStops.length >= 3) {
          trackGrad = `linear-gradient(90deg, ${curStops[0]} 0%, ${curStops[1]} ${(pct * 0.5).toFixed(1)}%, ${curStops[2]} ${pctStr}%, rgba(255,255,255,0.22) ${pctStr}%, rgba(255,255,255,0.22) 100%)`;
        } else {
          trackGrad = `linear-gradient(90deg, ${curStops[0]} 0%, ${curStops[1]} ${pctStr}%, rgba(255,255,255,0.22) ${pctStr}%, rgba(255,255,255,0.22) 100%)`;
        }
        if (wizInput._ytmdObs) wizInput._ytmdObs.disconnect();
        wizInput.dataset.ytmdProgKey = styleKey;
        wizInput.style.setProperty('background', trackGrad, 'important');
        wizInput.style.setProperty('background-image', trackGrad, 'important');
        wizInput.style.setProperty('accent-color', curKnob, 'important');
        if (wizInput._ytmdObs) wizInput._ytmdObs.observe(wizInput, { attributes: true, attributeFilter: ['style', 'aria-valuenow'] });
      };

      if (!wizInput._ytmdObs) {
        wizInput._ytmdObs = new MutationObserver(() => {
          applyWizStyle(true);
        });
        wizInput._ytmdObs.observe(wizInput, { attributes: true, attributeFilter: ['style', 'aria-valuenow'] });
        wizInput.addEventListener('input', () => applyWizStyle(true), { passive: true });
      }
      applyWizStyle(false);

      // Also check any sibling fill divs inside .ytMusicMiniPlayerProgressBarWrapper
      const wrapper = wizInput.closest('.ytMusicMiniPlayerProgressBarWrapper');
      if (wrapper) {
        for (const child of wrapper.querySelectorAll('*')) {
          if (child === wizInput) continue;
          const cs = getComputedStyle(child);
          const allBg = `${cs.backgroundImage} ${cs.backgroundColor}`;
          if (child.dataset?.ytmdProg === '1' || allBg.includes('255, 0,') || allBg.includes('255, 22,') || allBg.includes('255, 39,') || allBg.includes('240, 0,')) {
            child.dataset.ytmdProg = '1';
            child.style.setProperty('background', bg, 'important');
            child.style.setProperty('background-image', isGrad ? bg : 'none', 'important');
            child.style.setProperty('background-color', knob, 'important');
          }
        }
      }
    }

    // 2. Classic ytmusic-player-bar fallback
    const playerBar = document.querySelector('ytmusic-player-bar');
    if (playerBar) {
      playerBar.style.setProperty('--paper-slider-active-color', knob);
      playerBar.style.setProperty('--paper-slider-knob-color', knob);
      playerBar.style.setProperty('--paper-progress-active-color', knob);
      for (const elNode of playerBar.querySelectorAll('#primaryProgress')) {
        elNode.style.setProperty('background', bg, 'important');
        elNode.style.setProperty('background-image', isGrad ? bg : 'none', 'important');
      }
      for (const elNode of playerBar.querySelectorAll('#sliderKnobInner')) {
        elNode.style.setProperty('background', knob, 'important');
        elNode.style.setProperty('border-color', knob, 'important');
      }
    }
  }

  function getPeerLivePos(np) {
    if (!np) return { pos: 0, dur: 0 };
    const dur = Number(np.duration || 0);
    let pos = Number(typeof np._basePos === 'number' ? np._basePos : np.position || 0);
    if (np.playing && typeof np._receivedAtPerf === 'number') {
      const elapsedSec = Math.max(0, (performance.now() - np._receivedAtPerf) / 1000);
      pos += elapsedSec;
    } else if (np.playing && Number(np.updated_at || 0) > 0) {
      const delta = Math.max(0, Math.min(15, Date.now() / 1000 - Number(np.updated_at)));
      pos += delta;
    }
    if (dur > 0) pos = Math.min(pos, dur);
    return { pos: Math.max(0, pos), dur };
  }

  async function handoffPeerToThisPC(peer) {
    const np = lanPeerNowPlaying[peer.deviceId];
    if (!np?.title) return;
    const { pos } = getPeerLivePos(np);
    // 1. Pause remote device if playing
    if (np.playing) {
      await chrome.runtime.sendMessage({
        type: 'easyEffects',
        payload: { action: 'lanControlPeer', deviceId: peer.deviceId, host: peer.host, port: peer.port, control: 'PlayPause' },
      });
    }
    // 2. If the same track is already loaded on this PC, seek & play immediately
    const cur = getNowPlayingInfo();
    const sameTrack =
      cur.title &&
      cur.title.toLowerCase().trim() === String(np.title || '').toLowerCase().trim();
    if (sameTrack) {
      if (pos > 1) window.dispatchEvent(new CustomEvent('ytmd-seek', { detail: pos }));
      const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
      if (video && video.paused) {
        video.play().catch(() => document.querySelector('#play-pause-button')?.click());
      } else {
        document.querySelector('#play-pause-button')?.click();
      }
      showToast(`Continued "${np.title}" here at ${formatClock(pos)}`);
    } else {
      // Save pending handoff so we auto-play the top search result and seek to exact timestamp
      try {
        sessionStorage.setItem(
          'ytmdPendingHandoff',
          JSON.stringify({ title: np.title, artist: np.artist || '', pos, ts: Date.now(), clicked: false })
        );
      } catch {}
      const q = encodeURIComponent(`${np.title} ${np.artist || ''}`.trim());
      window.location.href = `https://music.youtube.com/search?q=${q}`;
      showToast(`Loading "${np.title}" from ${peer.deviceName}…`);
    }
  }

  function processPendingHandoff() {
    let raw = '';
    try {
      raw = sessionStorage.getItem('ytmdPendingHandoff') || '';
    } catch {
      return;
    }
    if (!raw) return;
    let h = null;
    try {
      h = JSON.parse(raw);
    } catch {
      sessionStorage.removeItem('ytmdPendingHandoff');
      return;
    }
    if (!h || Date.now() - (h.ts || 0) > 25000) {
      sessionStorage.removeItem('ytmdPendingHandoff');
      return;
    }

    if (!h.clicked) {
      const playTarget = document.querySelector(
        'ytmusic-card-shelf-renderer ytmusic-play-button-renderer, ytmusic-card-shelf-renderer .play-button, ytmusic-responsive-list-item-renderer ytmusic-play-button-renderer, ytmusic-shelf-renderer ytmusic-responsive-list-item-renderer ytmusic-thumbnail-renderer'
      );
      if (playTarget) {
        h.clicked = true;
        h.clickedAt = Date.now();
        try {
          sessionStorage.setItem('ytmdPendingHandoff', JSON.stringify(h));
        } catch {}
        playTarget.click();
        showToast(`Playing "${h.title}"…`);
      }
      return;
    }

    // Once clicked, wait for video to start playing and seek to the handed-off timestamp
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (video && !video.paused && video.readyState >= 2) {
      if (h.pos > 1) {
        window.dispatchEvent(new CustomEvent('ytmd-seek', { detail: h.pos }));
        showToast(`Resumed at ${formatClock(h.pos)}`);
      }
      sessionStorage.removeItem('ytmdPendingHandoff');
    } else if (Date.now() - (h.clickedAt || h.ts) > 10000) {
      sessionStorage.removeItem('ytmdPendingHandoff');
    }
  }

  async function handoffThisPCToPeer(peer) {
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    const { posSec } = getLivePlaybackTime(video);
    const isPlaying = !!(video && !video.paused && !video.ended);
    if (isPlaying) {
      document.querySelector('#play-pause-button')?.click();
    }
    if (posSec > 1) {
      await chrome.runtime.sendMessage({
        type: 'easyEffects',
        payload: {
          action: 'lanControlPeer',
          deviceId: peer.deviceId,
          host: peer.host,
          port: peer.port,
          control: 'Seek',
          position: posSec,
        },
      });
    }
    const peerNp = lanPeerNowPlaying[peer.deviceId];
    if (!peerNp?.playing) {
      await chrome.runtime.sendMessage({
        type: 'easyEffects',
        payload: {
          action: 'lanControlPeer',
          deviceId: peer.deviceId,
          host: peer.host,
          port: peer.port,
          control: 'PlayPause',
        },
      });
    }
    showToast(`Handed off to ${peer.deviceName} at ${formatClock(posSec)}`);
  }

  function updateRemoteBarUI() {
    const bar = document.getElementById('ytmd-remote-bar');
    if (!bar) return;

    const peers = (lanConnectState?.peers || []).filter((p) => p.paired);
    // Prefer an actively playing peer, otherwise first paired peer with a track
    let activePeer = peers.find((p) => lanPeerNowPlaying[p.deviceId]?.playing && lanPeerNowPlaying[p.deviceId]?.title);
    if (!activePeer) {
      activePeer = peers.find((p) => lanPeerNowPlaying[p.deviceId]?.title);
    }

    if (!activePeer || remoteBarDismissedPeer === activePeer.deviceId) {
      bar.classList.remove('visible');
      return;
    }

    const np = lanPeerNowPlaying[activePeer.deviceId];
    const { pos, dur } = getPeerLivePos(np);
    bar.classList.add('visible');
    bar.classList.toggle('minimized', remoteBarMinimized);

    while (bar.firstChild) bar.removeChild(bar.firstChild);

    if (remoteBarMinimized) {
      bar.appendChild(
        el('span', {
          className: 'ytmd-rb-device',
          textContent: `${np.playing ? '▶' : '⏸'} ${activePeer.deviceName}: ${np.title}`,
          style: { maxWidth: '240px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'pointer' },
          onClick: () => {
            remoteBarMinimized = false;
            updateRemoteBarUI();
          },
        })
      );
      bar.appendChild(
        el('button', {
          className: 'ytmd-chip',
          textContent: np.playing ? '⏸' : '▶',
          onClick: async () => {
            await chrome.runtime.sendMessage({
              type: 'easyEffects',
              payload: { action: 'lanControlPeer', deviceId: activePeer.deviceId, host: activePeer.host, port: activePeer.port, control: 'PlayPause' },
            });
            pollPairedLanPeers();
          },
        })
      );
      bar.appendChild(
        el('button', {
          className: 'ytmd-close-btn',
          textContent: '⤢',
          title: 'Expand remote bar',
          onClick: () => {
            remoteBarMinimized = false;
            updateRemoteBarUI();
          },
        })
      );
      return;
    }

    if (np.art_url) {
      bar.appendChild(el('img', { className: 'ytmd-rb-art', src: np.art_url, alt: '' }));
    }

    const seekInput = el('input', {
      type: 'range',
      className: 'ytmd-rb-seek',
      min: '0',
      max: String(Math.max(1, Math.round(dur))),
      value: String(Math.round(pos)),
      onChange: async (e) => {
        const target = Number(e.target.value) || 0;
        await chrome.runtime.sendMessage({
          type: 'easyEffects',
          payload: { action: 'lanControlPeer', deviceId: activePeer.deviceId, host: activePeer.host, port: activePeer.port, control: 'Seek', position: target },
        });
        np.position = target;
        np._basePos = target;
        np._receivedAtPerf = performance.now();
        np.updated_at = Date.now() / 1000;
        updateRemoteBarUI();
        highlightActiveLyricLine();
        pushRemoteLyricsStateToPopout(true);
      },
    });

    bar.appendChild(
      el('div', { className: 'ytmd-rb-meta' }, [
        el('div', {
          className: 'ytmd-rb-device',
          textContent: `${np.playing ? 'PLAYING ON' : 'PAUSED ON'} ${activePeer.deviceName}`,
        }),
        el('div', {
          className: 'ytmd-rb-track',
          textContent: `${np.title}${np.artist ? ` · ${np.artist}` : ''}`,
        }),
        el('div', { className: 'ytmd-rb-seek-row' }, [
          el('span', { textContent: formatClock(pos) }),
          seekInput,
          el('span', { textContent: formatClock(dur) }),
        ]),
      ])
    );

    const sendCtrl = async (ctrl) => {
      await chrome.runtime.sendMessage({
        type: 'easyEffects',
        payload: { action: 'lanControlPeer', deviceId: activePeer.deviceId, host: activePeer.host, port: activePeer.port, control: ctrl },
      });
      setTimeout(pollPairedLanPeers, 220);
    };

    bar.appendChild(
      el('div', { className: 'ytmd-chip-row', style: { flexWrap: 'nowrap' } }, [
        el('button', { className: 'ytmd-chip', textContent: '⏮', title: 'Previous', onClick: () => sendCtrl('Previous') }),
        el('button', { className: 'ytmd-chip active', textContent: np.playing ? '⏸' : '▶', title: 'Play / Pause', onClick: () => sendCtrl('PlayPause') }),
        el('button', { className: 'ytmd-chip', textContent: '⏭', title: 'Next', onClick: () => sendCtrl('Next') }),
        el('button', {
          className: 'ytmd-chip',
          textContent: '♪ Lyrics',
          title: 'Show live synced lyrics for this remote device',
          onClick: () => {
            lyricsUseRemotePref = true;
            if (config.layoutMode !== 'spotify') {
              saveConfig({ layoutMode: 'spotify', zenMode: false });
            }
            syncEffectiveLyrics(true);
            updateNowPlayingPanel();
            showToast(`Synced lyrics following ${activePeer.deviceName}`);
          },
        }),
        el('button', {
          className: 'ytmd-chip',
          textContent: 'Play Here',
          title: 'Pause remote device and continue on this PC',
          onClick: () => handoffPeerToThisPC(activePeer),
        }),
        el('button', {
          className: 'ytmd-close-btn',
          textContent: '—',
          title: 'Minimize remote bar',
          onClick: () => {
            remoteBarMinimized = true;
            updateRemoteBarUI();
          },
        }),
        el('button', {
          className: 'ytmd-close-btn',
          textContent: '✕',
          title: 'Hide remote bar for this device',
          onClick: () => {
            remoteBarDismissedPeer = activePeer.deviceId;
            updateRemoteBarUI();
          },
        }),
      ])
    );
  }

  async function pollPairedLanPeers() {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'lanStatus' } });
      if (!res?.ok) return;
      lanConnectState = res;
      if (!res.enabled) {
        updateRemoteBarUI();
        return;
      }
      const paired = (res.peers || []).filter((p) => p.paired);
      for (const p of paired) {
        try {
          const st = await chrome.runtime.sendMessage({
            type: 'easyEffects',
            payload: { action: 'lanPeerStatus', deviceId: p.deviceId, host: p.host, port: p.port },
          });
          if (st?.ok) {
            const np = st.nowPlaying || {};
            const rawPos = Math.max(0, Number(np.position || 0));
            const dur = Math.max(0, Number(np.duration || 0));
            const updatedAt = Number(np.updated_at || 0);
            let ageSec = 0;
            if (np.playing && updatedAt > 1e9) {
              const diff = Date.now() / 1000 - updatedAt;
              if (diff >= 0 && diff <= 15) ageSec = diff;
            }
            const basePos = dur > 0 ? Math.min(dur, rawPos + ageSec) : rawPos + ageSec;
            lanPeerNowPlaying[p.deviceId] = {
              ...np,
              _basePos: basePos,
              _receivedAtPerf: performance.now(),
            };
            if (np.playing && remoteBarDismissedPeer === p.deviceId) {
              remoteBarDismissedPeer = '';
            }
          }
        } catch {}
      }
      updateRemoteBarUI();
      syncEffectiveLyrics(false);
    } catch {}
  }

  function updateNowPlayingPanel() {
    placeStudioControls();
    const panel = document.getElementById('ytmd-now-playing-panel');
    if (!panel) return;

    const panelBtn = document.getElementById('ytmd-panel-fab');
    if (panelBtn) panelBtn.classList.toggle('active', config.layoutMode === 'spotify');
    const hideBtn = document.getElementById('ytmd-hide-fab');
    if (hideBtn) hideBtn.style.display = config.showHideToTrayBtn === false ? 'none' : 'inline-flex';

    const playerPageOpen = !!document.querySelector('ytmusic-app[is-mweb-player-bar-modernization-enabled][player-page-open], ytmusic-player-page[player-page-open_], ytmusic-app[player-page-open]');
    const shouldShow = config.layoutMode === 'spotify' && !playerPageOpen;
    panel.classList.toggle('visible', shouldShow);
    if (!shouldShow) return;

    const src = getEffectiveLyricsSource();
    const info = src.isRemote
      ? { title: src.title, artist: src.artist, artworkUrl: src.artworkUrl }
      : getNowPlayingInfo();
    renderLyricsSourceSwitcher();
    const artEl = panel.querySelector('.ytmd-np-art');
    const titleEl = panel.querySelector('.ytmd-np-title');
    const artistEl = panel.querySelector('.ytmd-np-artist');
    const audioInfoEl = panel.querySelector('.ytmd-np-audio-info');

    const hiRes = getHiResArtwork(info.artworkUrl);
    if (artEl) {
      if (hiRes) {
        artEl.style.display = 'block';
        if (artEl.src !== hiRes) artEl.src = hiRes;
      } else {
        artEl.style.display = 'none';
      }
    }
    if (titleEl) titleEl.textContent = info.title || 'Nothing Playing';
    renderArtistTextOrLogo(artistEl, info.artist, 'ytmd-np-artist-logo', 'Pick a song to start listening');
    if (audioInfoEl) {
      const eeText =
        config.audioEngine === 'easyeffects' && easyEffectsState?.running
          ? `EasyEffects: ${easyEffectsState.bypassed ? 'Bypassed' : easyEffectsState.activePreset || 'Active'}`
          : `Built-in EQ: ${config.eqPreset || 'Flat'} · Speed: ${Number(config.playbackSpeed || 1).toFixed(2)}×`;
      audioInfoEl.textContent = eeText;
    }
  }

  function formatClock(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, '0')}`;
  }

  function updateAmbientOverlay() {
    const overlay = document.getElementById('ytmd-ambient-overlay');
    if (!overlay || !overlay.classList.contains('open')) return;

    const src = getEffectiveLyricsSource();
    const info = src.isRemote
      ? { title: src.title, artist: src.artist, artworkUrl: src.artworkUrl }
      : getNowPlayingInfo();
    const hiRes = getHiResArtwork(info.artworkUrl);
    const bg = document.getElementById('ytmd-ambient-bg');
    const art = overlay.querySelector('.ytmd-ambient-art');
    const title = overlay.querySelector('.ytmd-ambient-title');
    const artist = overlay.querySelector('.ytmd-ambient-artist');
    const playBtn = overlay.querySelector('.ytmd-ambient-btn-play');
    const elap = overlay.querySelector('.ytmd-ambient-elapsed');
    const dur = overlay.querySelector('.ytmd-ambient-duration');
    const fill = overlay.querySelector('.ytmd-ambient-prog-fill');
    const lyricsBox = overlay.querySelector('.ytmd-ambient-lyrics');

    if (bg && hiRes) bg.style.backgroundImage = `url("${hiRes}")`;
    if (art && hiRes && art.src !== hiRes) art.src = hiRes;
    if (title) title.textContent = info.title || 'Horizon YT Music';
    renderArtistTextOrLogo(artist, info.artist, 'ytmd-ambient-artist-logo', 'Pick a song to start listening');

    const playing = src.playing;
    if (playBtn) playBtn.textContent = playing ? '⏸' : '▶';

    const cur = src.posSec;
    const total = src.durSec;
    if (elap) elap.textContent = formatClock(cur);
    if (dur) dur.textContent = formatClock(total);
    if (fill) fill.style.width = total > 0 ? `${Math.min(100, (cur / total) * 100).toFixed(1)}%` : '0%';

    if (lyricsBox && lyricsBox.dataset.syncedRendered !== '1') {
      const lyricsEl = document.querySelector(
        '#tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"] .description.ytmusic-description-shelf-renderer, ytmusic-description-shelf-renderer .non-expandable.description'
      );
      const lyricsText = lyricsEl ? lyricsEl.textContent.trim() : '';
      if (lyricsText && lyricsText.length > 20) {
        lyricsBox.textContent = lyricsText;
        lyricsBox.classList.add('has-lyrics');
      } else {
        lyricsBox.classList.remove('has-lyrics');
      }
    }
    highlightActiveLyricLine();
  }

  function stopAmbientReactiveLoop() {
    if (ambientRafId) {
      cancelAnimationFrame(ambientRafId);
      ambientRafId = null;
    }
    smoothBass = 0;
    const art = document.querySelector('#ytmd-ambient-overlay .ytmd-ambient-art');
    const bg = document.getElementById('ytmd-ambient-bg');
    if (art) {
      art.style.transform = '';
      art.style.boxShadow = '';
    }
    if (bg) bg.style.filter = '';
  }

  function startAmbientReactiveLoop() {
    if (ambientRafId) return;
    const draw = () => {
      const overlay = document.getElementById('ytmd-ambient-overlay');
      if (!overlay || !overlay.classList.contains('open') || config.ambientReactive === false) {
        stopAmbientReactiveLoop();
        return;
      }
      ambientRafId = requestAnimationFrame(draw);

      const art = overlay.querySelector('.ytmd-ambient-art');
      const bg = document.getElementById('ytmd-ambient-bg');
      const canvas = overlay.querySelector('.ytmd-ambient-spectrum');
      const sample = window.YTM_AUDIO?.getSpectrumSample ? window.YTM_AUDIO.getSpectrumSample() : null;

      const targetBass = sample ? sample.bass : 0;
      smoothBass = smoothBass * 0.78 + targetBass * 0.22;

      if (art) {
        const scale = 1 + smoothBass * 0.048;
        const glowRadius = Math.round(22 + smoothBass * 58);
        const glowAlpha = (0.14 + smoothBass * 0.46).toFixed(2);
        art.style.transform = `scale(${scale.toFixed(4)})`;
        art.style.boxShadow = `0 24px 70px rgba(0, 0, 0, 0.65), 0 0 ${glowRadius}px rgba(56, 189, 248, ${glowAlpha})`;
      }
      if (bg) {
        const bright = (0.42 + smoothBass * 0.22).toFixed(2);
        bg.style.filter = `blur(48px) saturate(1.5) brightness(${bright})`;
      }

      if (canvas) {
        const ctx = canvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth || 340;
        const h = canvas.clientHeight || 44;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        if (sample && sample.bins) {
          const halfBars = 18;
          const totalBars = halfBars * 2;
          const gap = 3;
          const barW = Math.max(2, (w - gap * (totalBars - 1)) / totalBars);
          const grad = ctx.createLinearGradient(0, 0, w, 0);
          grad.addColorStop(0, '#2dd4bf');
          grad.addColorStop(0.5, '#38bdf8');
          grad.addColorStop(1, '#a855f7');
          ctx.fillStyle = grad;

          for (let i = 0; i < halfBars; i++) {
            const binIdx = Math.min(sample.bins.length - 1, Math.floor(i * 1.4));
            const val = sample.bins[binIdx] / 255;
            const barH = Math.max(3, val * (h - 6));
            const y = (h - barH) / 2;
            const rightX = (halfBars + i) * (barW + gap);
            const leftX = (halfBars - 1 - i) * (barW + gap);

            for (const x of [leftX, rightX]) {
              ctx.beginPath();
              if (ctx.roundRect) ctx.roundRect(x, y, barW, barH, 3);
              else ctx.rect(x, y, barW, barH);
              ctx.fill();
            }
          }
        }
        ctx.restore();
      }
    };
    ambientRafId = requestAnimationFrame(draw);
  }

  function toggleAmbientMode(forceState) {
    const overlay = document.getElementById('ytmd-ambient-overlay');
    if (!overlay) return;
    const open = typeof forceState === 'boolean' ? forceState : !overlay.classList.contains('open');
    overlay.classList.toggle('open', open);
    if (open) {
      updateAmbientOverlay();
      if (config.ambientReactive !== false) startAmbientReactiveLoop();
    } else {
      stopAmbientReactiveLoop();
    }
  }

  function parseTimeStr(str) {
    const parts = String(str || '')
      .trim()
      .split(':')
      .map((n) => parseInt(n, 10));
    if (parts.some((n) => !Number.isFinite(n))) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function getLivePlaybackTime(video) {
    // 1. Prefer YouTube Music's own displayed "1:01 / 3:02" readout in <ytmusic-player-bar>
    //    (immune to gapless MSE cumulative timestamps and partial segment durations)
    const bar = document.querySelector('ytmusic-player-bar');
    if (bar) {
      const timeEl = bar.querySelector('.time-info, span.time-info, #left-controls .time-info');
      const rawText = (timeEl && timeEl.textContent) || bar.textContent || '';
      const match = rawText.match(/(\d+:\d{2}(?::\d{2})?)\s*\/\s*(\d+:\d{2}(?::\d{2})?)/);
      if (match) {
        const cur = parseTimeStr(match[1]);
        const dur = parseTimeStr(match[2]);
        if (cur !== null && dur !== null && dur > 0) {
          return { posSec: cur, durSec: dur };
        }
      }
    }
    // 2. Fallback: #movie_player.getCurrentTime()/getDuration() mirrored from MAIN world
    const ds = document.documentElement.dataset || {};
    const mpPos = Number(ds.ytmdPos);
    const mpDur = Number(ds.ytmdDur);
    if (ds.ytmdPos !== '' && ds.ytmdDur !== '' && Number.isFinite(mpPos) && Number.isFinite(mpDur) && mpDur > 0) {
      return { posSec: Math.max(0, mpPos), durSec: mpDur };
    }
    // 3. Last resort: HTML5 <video>
    const posSec = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const durSec = video && Number.isFinite(video.duration) ? video.duration : 0;
    return { posSec, durSec };
  }

  function syncTrayNow(forceResetPos = false) {
    const info = getNowPlayingInfo();
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    const ds = document.documentElement.dataset || {};
    const isPlaying = ds.ytmdPlaying === '1' || !!(video && !video.paused && !video.ended);
    const trackId = `${info.title}::${info.artist}`;
    const trackJustChanged = !!(info.title && lastSyncedTrackId && trackId !== lastSyncedTrackId);
    if (info.title) lastSyncedTrackId = trackId;

    let { posSec, durSec } = getLivePlaybackTime(video);

    if (forceResetPos || (video && video.readyState < 1) || (trackJustChanged && posSec > 10)) {
      posSec = 0;
    }

    const hiResArt = getHiResArtwork(info.artworkUrl);
    const trayKey = `${info.title}|${info.artist}|${hiResArt}|${isPlaying}|${Math.floor(posSec)}|${Math.floor(durSec)}`;
    const forcePoll = trayKey !== lastTraySyncKey || isPlaying || forceResetPos || (Date.now() % 1000 < 600);
    if (forcePoll) {
      lastTraySyncKey = trayKey;
      chrome.runtime
        .sendMessage({
          type: 'easyEffects',
          payload: {
            action: 'updateNowPlaying',
            title: info.title,
            artist: info.artist,
            artworkUrl: hiResArt,
            playing: isPlaying,
            position: posSec,
            duration: durSec,
          },
        })
        .then((res) => {
          if (res && typeof res.seekTo === 'number') {
            window.dispatchEvent(new CustomEvent('ytmd-seek', { detail: res.seekTo }));
            setTimeout(() => syncTrayNow(false), 150);
          }
          if (res && typeof res.mediaCommand === 'string' && res.mediaCommand) {
            const selMap = {
              PlayPause: '#play-pause-button',
              Next: '.next-button',
              Previous: '.previous-button',
            };
            const btn = document.querySelector(selMap[res.mediaCommand] || '');
            if (btn) btn.click();
            setTimeout(() => syncTrayNow(false), 180);
          }
        })
        .catch(() => {});
    }
  }

  function attachVideoTrayListeners() {
    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    if (!video || video === hookedTrayVideo) return;
    hookedTrayVideo = video;
    video.addEventListener('loadedmetadata', () => syncTrayNow(true));
    video.addEventListener('durationchange', () => syncTrayNow(false));
    video.addEventListener('emptied', () => syncTrayNow(true));
    video.addEventListener('seeked', () => syncTrayNow(false));
    video.addEventListener('play', () => syncTrayNow(false));
    video.addEventListener('pause', () => syncTrayNow(false));
  }

  function startTrackWatcher() {
    setInterval(async () => {
      const info = getNowPlayingInfo();
      attachVideoTrayListeners();
      updateNowPlayingPanel();
      updateAmbientOverlay();
      applyArtistBannerLogo();
      applyProgressBarStyle();
      processPendingHandoff();
      if (info.title) {
        const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
        const playingNow = !!(v && !v.paused && !v.ended);
        recordListeningTick(info, playingNow);
        ensureSponsorSegmentsForCurrentTrack();
      }
      syncEffectiveLyrics(false);

      // Dynamic album-art color extraction
      if (info.artworkUrl && info.artworkUrl !== lastArtworkUrl) {
        lastArtworkUrl = info.artworkUrl;
        if (!config.customAccentEnabled) {
          const rgb = await extractDominantColor(info.artworkUrl);
          if (rgb) {
            document.documentElement.style.setProperty('--ytmd-album-r', String(rgb[0]));
            document.documentElement.style.setProperty('--ytmd-album-g', String(rgb[1]));
            document.documentElement.style.setProperty('--ytmd-album-b', String(rgb[2]));
          }
        }
      }

      // Sync live Now Playing state + track time to the KDE tray mini-player
      syncTrayNow(false);

      // Track-change desktop notifications
      if (info.title) {
        const key = `${info.title}::${info.artist}`;
        if (key !== lastNotifiedTrackKey) {
          const wasInitialized = lastNotifiedTrackKey !== '';
          lastNotifiedTrackKey = key;
          if (wasInitialized && config.notifications) {
            chrome.runtime.sendMessage({
              type: 'showTrackNotification',
              title: info.title,
              artist: info.artist,
              artworkUrl: info.artworkUrl,
            });
          }
        }
      }
    }, 500);
  }

  function makeToggle(labelText, checked, onChange) {
    const input = el('input', {
      type: 'checkbox',
      onChange: (e) => onChange(e.target.checked),
    });
    input.checked = !!checked;
    return el('label', { className: 'ytmd-toggle-row' }, [
      el('span', { textContent: labelText }),
      input,
    ]);
  }

  function renderThemesTab(container, rerender) {
    const themes = Object.values(window.YTM_THEMES || {});
    const themeSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Theme Presets' }),
    ]);

    const grid = el('div', { className: 'ytmd-theme-grid' });
    for (const t of themes) {
      const swatches = el(
        'div',
        { className: 'ytmd-swatches' },
        t.swatches.map((hex) => el('span', { className: 'ytmd-swatch', style: { background: hex } }))
      );
      grid.appendChild(
        el(
          'button',
          {
            className: `ytmd-theme-card${config.theme === t.id ? ' active' : ''}`,
            onClick: async () => {
              await saveConfig({ theme: t.id });
              rerender();
            },
          },
          [
            el('div', {}, [
              el('div', { className: 'ytmd-theme-card-title', textContent: t.name }),
              el('div', { className: 'ytmd-theme-card-desc', textContent: t.description }),
            ]),
            swatches,
          ]
        )
      );
    }
    themeSection.appendChild(grid);
    container.appendChild(themeSection);

    // Visual Theme Builder (no CSS required)
    const ct = { ...DEFAULT_CONFIG.customTheme, ...(config.customTheme || {}) };
    const builderSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label' }, [
        el('span', { textContent: 'Visual Theme Builder' }),
        el('span', {
          className: 'ytmd-slider-value',
          textContent: config.theme === 'custom-builder' ? 'Active' : 'Custom',
        }),
      ]),
    ]);

    const colorFields = [
      ['bg', 'Background Color'],
      ['panel', 'Sidebar & Panels'],
      ['text', 'Primary Text'],
      ['progStart', 'Progress Bar Start'],
      ['progEnd', 'Progress Bar End'],
    ];

    for (const [key, label] of colorFields) {
      const picker = el('input', {
        type: 'color',
        className: 'ytmd-color-input',
        onInput: (e) => {
          const nextCt = { ...ct, [key]: e.target.value };
          saveConfig({ theme: 'custom-builder', customTheme: nextCt });
        },
      });
      picker.value = ct[key];
      builderSection.appendChild(
        el('div', { className: 'ytmd-color-row' }, [
          el('span', { textContent: label }),
          picker,
        ])
      );
    }

    builderSection.appendChild(
      el('button', {
        className: `ytmd-chip${config.theme === 'custom-builder' ? ' active' : ''}`,
        textContent: config.theme === 'custom-builder' ? '✓ Custom Theme Active' : 'Use Custom Theme',
        style: { alignSelf: 'flex-start' },
        onClick: async () => {
          await saveConfig({ theme: 'custom-builder', customTheme: ct });
          showToast('Activated Custom Theme');
          rerender();
        },
      })
    );
    container.appendChild(builderSection);

    // Custom CSS
    const cssSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Custom CSS Override' }),
    ]);
    const textarea = el('textarea', {
      id: 'ytmd-custom-css',
      placeholder: '/* Add your own CSS tweaks here */\nbody { font-family: "Inter", sans-serif; }',
    });
    textarea.value = config.customCss || '';

    const applyBtn = el('button', {
      className: 'ytmd-apply-btn',
      textContent: 'Apply Custom CSS',
      onClick: async () => {
        await saveConfig({ customCss: textarea.value });
        applyBtn.textContent = 'Applied ✓';
        setTimeout(() => {
          applyBtn.textContent = 'Apply Custom CSS';
        }, 1400);
      },
    });
    cssSection.appendChild(textarea);
    cssSection.appendChild(applyBtn);
    container.appendChild(cssSection);
  }

  async function queryEasyEffects(payload) {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'easyEffects', payload });
      easyEffectsState = res || { available: false, installed: false };
      return easyEffectsState;
    } catch {
      easyEffectsState = { available: false, installed: false };
      return easyEffectsState;
    }
  }

  function applyCustomFavicon() {
    try {
      const iconUrl = `${chrome.runtime.getURL('icon.png')}?v=2`;
      document.querySelectorAll('link[rel*="icon"]').forEach((link) => {
        if (link.href !== iconUrl) link.href = iconUrl;
      });
      if (!document.querySelector('link[rel*="icon"]')) {
        const link = document.createElement('link');
        link.rel = 'icon';
        link.type = 'image/png';
        link.href = iconUrl;
        (document.head || document.documentElement).appendChild(link);
      }
    } catch {}
  }

  function renderAudioTab(container, rerender) {
    const audio = window.YTM_AUDIO;
    const activeEngine = config.audioEngine === 'easyeffects' ? 'easyeffects' : 'builtin';

    // Audio Processing Engine Switcher (Built-in vs EasyEffects)
    container.appendChild(
      el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label', textContent: 'Audio Processing Engine' }),
        el(
          'div',
          { className: 'ytmd-chip-row' },
          [
            { id: 'builtin', label: 'Built-in Studio Audio' },
            { id: 'easyeffects', label: 'EasyEffects (PipeWire)' },
          ].map((eng) =>
            el('button', {
              className: `ytmd-chip${activeEngine === eng.id ? ' active' : ''}`,
              textContent: eng.label,
              onClick: async () => {
                await saveConfig({ audioEngine: eng.id });
                if (eng.id === 'builtin' && easyEffectsState?.running && !easyEffectsState.bypassed) {
                  await queryEasyEffects({ action: 'toggleBypass', targetBypass: true });
                } else if (eng.id === 'easyeffects' && easyEffectsState?.running && easyEffectsState.bypassed) {
                  await queryEasyEffects({ action: 'toggleBypass', targetBypass: false });
                }
                updateNowPlayingPanel();
                showToast(`Audio Engine: ${eng.label}`);
                rerender();
              },
            })
          )
        ),
        el('div', {
          className: 'ytmd-theme-card-desc',
          textContent:
            activeEngine === 'easyeffects'
              ? 'Using EasyEffects PipeWire presets (built-in EQ & booster automatically bypassed).'
              : 'Using built-in 5-band EQ, volume booster & normalization (EasyEffects bypassed if running).',
        }),
      ])
    );

    if (!easyEffectsState && !easyEffectsLoading) {
      easyEffectsLoading = true;
      queryEasyEffects({ action: 'status' }).then(() => {
        easyEffectsLoading = false;
        rerender();
      });
    }

    // EasyEffects (PipeWire) Integration — shown when EasyEffects engine is selected
    if (activeEngine === 'easyeffects') {
      const eeSection = el('div', { className: 'ytmd-section' });
      const eeStatusText = easyEffectsLoading
        ? 'Checking…'
        : !easyEffectsState
        ? 'Click Refresh'
        : !easyEffectsState.available
        ? 'Host not registered'
        : !easyEffectsState.installed
        ? 'Not installed'
        : easyEffectsState.running
        ? easyEffectsState.bypassed
          ? 'Running (Bypassed)'
          : 'Running'
        : 'Installed (Stopped)';

      eeSection.appendChild(
        el('div', { className: 'ytmd-section-label' }, [
          el('span', { textContent: 'EasyEffects (PipeWire)' }),
          el('span', { className: 'ytmd-slider-value', textContent: eeStatusText }),
        ])
      );

      if (easyEffectsState?.installed) {
        const eeActions = el('div', { className: 'ytmd-chip-row' });

        if (!easyEffectsState.running) {
          eeActions.appendChild(
            el('button', {
              className: 'ytmd-chip',
              textContent: '▶ Start EasyEffects Service',
              onClick: async () => {
                await queryEasyEffects({ action: 'startService' });
                showToast('Starting EasyEffects…');
                setTimeout(async () => {
                  await queryEasyEffects({ action: 'status' });
                  rerender();
                }, 1200);
              },
            })
          );
        } else {
          eeActions.appendChild(
            el('button', {
              className: `ytmd-chip${easyEffectsState.bypassed ? ' active' : ''}`,
              textContent: easyEffectsState.bypassed ? 'Bypass: ON' : 'Bypass: OFF',
              onClick: async () => {
                const targetBypass = !easyEffectsState.bypassed;
                await queryEasyEffects({ action: 'toggleBypass', targetBypass });
                showToast(easyEffectsState.bypassed ? 'EasyEffects Bypassed' : 'EasyEffects Active');
                updateNowPlayingPanel();
                rerender();
              },
            })
          );
        }

        eeActions.appendChild(
          el('button', {
            className: 'ytmd-chip',
            textContent: '↻ Refresh',
            onClick: async () => {
              easyEffectsLoading = true;
              rerender();
              await queryEasyEffects({ action: 'status' });
              easyEffectsLoading = false;
              rerender();
            },
          })
        );
        eeSection.appendChild(eeActions);

        if (Array.isArray(easyEffectsState.presets) && easyEffectsState.presets.length > 0) {
          const presetChips = el(
            'div',
            { className: 'ytmd-chip-row' },
            easyEffectsState.presets.map((presetName) =>
              el('button', {
                className: `ytmd-chip${easyEffectsState.activePreset === presetName ? ' active' : ''}`,
                textContent: presetName,
                onClick: async () => {
                  await queryEasyEffects({ action: 'loadPreset', preset: presetName });
                  showToast(`EasyEffects: ${presetName}`);
                  rerender();
                },
              })
            )
          );
          eeSection.appendChild(presetChips);
        } else {
          eeSection.appendChild(
            el('div', {
              className: 'ytmd-theme-card-desc',
              textContent: 'No output presets found in ~/.local/share/easyeffects/output.',
            })
          );
        }
      } else {
        eeSection.appendChild(
          el('div', {
            className: 'ytmd-theme-card-desc',
            textContent: 'EasyEffects is only available on Linux with PipeWire. Switch to Built-in Studio Audio above.',
          })
        );
      }

      container.appendChild(eeSection);
    }

    // Sleep Timer
    const timerStatus = audio ? audio.getSleepTimerStatus() : { mode: 'off', label: '' };
    const timerSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label' }, [
        el('span', { textContent: 'Sleep Timer' }),
        el('span', {
          className: 'ytmd-slider-value',
          textContent: timerStatus.mode === 'off' ? 'Off' : timerStatus.label,
        }),
      ]),
    ]);

    const timerOptions = [
      { label: 'Off', mode: 'off', min: 0 },
      { label: 'End of track', mode: 'track', min: 0 },
      { label: '15m', mode: 'minutes', min: 15 },
      { label: '30m', mode: 'minutes', min: 30 },
      { label: '45m', mode: 'minutes', min: 45 },
      { label: '60m', mode: 'minutes', min: 60 },
    ];

    const timerChips = el(
      'div',
      { className: 'ytmd-chip-row' },
      timerOptions.map((opt) => {
        const isActive =
          (opt.mode === 'off' && timerStatus.mode === 'off') ||
          (opt.mode === 'track' && timerStatus.mode === 'track');
        return el('button', {
          className: `ytmd-chip${isActive ? ' active' : ''}`,
          textContent: opt.label,
          onClick: () => {
            if (audio) audio.setSleepTimer(opt.mode, opt.min);
            showToast(opt.mode === 'off' ? 'Sleep Timer: Off' : `Sleep Timer: ${opt.label}`);
            rerender();
          },
        });
      })
    );
    timerSection.appendChild(timerChips);
    container.appendChild(timerSection);

    // Equalizer, Volume Booster & Normalization — shown when Built-in Studio Audio is selected
    if (audio && activeEngine === 'builtin') {
      const eqSection = el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label', textContent: 'Equalizer' }),
      ]);

      const presetChips = el(
        'div',
        { className: 'ytmd-chip-row' },
        Object.entries(audio.EQ_PRESETS).map(([id, preset]) =>
          el('button', {
            className: `ytmd-chip${config.eqPreset === id ? ' active' : ''}`,
            textContent: preset.name,
            onClick: async () => {
              const gains = id === 'custom' ? [...config.eqGains] : [...preset.gains];
              await saveConfig({ eqPreset: id, eqGains: gains });
              rerender();
            },
          })
        )
      );
      eqSection.appendChild(presetChips);

      const eqGrid = el('div', { className: 'ytmd-eq-grid' });
      audio.EQ_LABELS.forEach((label, idx) => {
        const val = Number(config.eqGains?.[idx]) || 0;
        const dbLabel = el('span', { className: 'ytmd-eq-db', textContent: `${val > 0 ? '+' : ''}${val}dB` });
        const slider = el('input', {
          type: 'range',
          min: '-12',
          max: '12',
          step: '0.5',
          onInput: async (e) => {
            const next = Number(e.target.value);
            dbLabel.textContent = `${next > 0 ? '+' : ''}${next}dB`;
            const nextGains = [...(config.eqGains || [0, 0, 0, 0, 0])];
            nextGains[idx] = next;
            await saveConfig({ eqPreset: 'custom', eqGains: nextGains });
          },
        });
        slider.value = String(val);

        eqGrid.appendChild(
          el('div', { className: 'ytmd-eq-band' }, [dbLabel, slider, el('span', { textContent: label })])
        );
      });
      eqSection.appendChild(eqGrid);
      container.appendChild(eqSection);
    }

    // Volume Booster & Normalization (Built-in Studio Audio only)
    if (activeEngine === 'builtin') {
      const boostVal = el('span', { className: 'ytmd-slider-value', textContent: `${config.volumeBoost}%` });
      const boostSlider = el('input', {
        type: 'range',
        className: 'ytmd-range',
        min: '50',
        max: '200',
        step: '5',
        onInput: (e) => {
          const val = Number(e.target.value);
          boostVal.textContent = `${val}%`;
          saveConfig({ volumeBoost: val });
        },
      });
      boostSlider.value = String(config.volumeBoost);

      container.appendChild(
        el('div', { className: 'ytmd-slider-card' }, [
          el('div', { className: 'ytmd-slider-header' }, [el('span', { textContent: 'Volume Booster' }), boostVal]),
          boostSlider,
        ])
      );

      // Built-in Volume Normalization (Web Audio DynamicsCompressorNode)
      container.appendChild(
        makeToggle('Volume Normalization (Audio Compressor)', !!config.normalizeAudio, (checked) => {
          saveConfig({ normalizeAudio: checked });
          showToast(checked ? 'Volume Normalization: ON' : 'Volume Normalization: OFF');
        })
      );
    }

    // Playback Speed
    const speedVal = el('span', {
      className: 'ytmd-slider-value',
      textContent: `${Number(config.playbackSpeed).toFixed(2)}×`,
    });
    const speedSlider = el('input', {
      type: 'range',
      className: 'ytmd-range',
      min: '0.5',
      max: '2.0',
      step: '0.05',
      onInput: (e) => {
        const val = Number(e.target.value);
        speedVal.textContent = `${val.toFixed(2)}×`;
        saveConfig({ playbackSpeed: val });
      },
    });
    speedSlider.value = String(config.playbackSpeed);

    const speedQuick = el(
      'div',
      { className: 'ytmd-chip-row' },
      [0.75, 1.0, 1.25, 1.5, 2.0].map((rate) =>
        el('button', {
          className: `ytmd-chip${Math.abs(config.playbackSpeed - rate) < 0.02 ? ' active' : ''}`,
          textContent: `${rate}×`,
          onClick: async () => {
            await saveConfig({ playbackSpeed: rate });
            rerender();
          },
        })
      )
    );

    container.appendChild(
      el('div', { className: 'ytmd-slider-card' }, [
        el('div', { className: 'ytmd-slider-header' }, [el('span', { textContent: 'Playback Speed' }), speedVal]),
        speedSlider,
        speedQuick,
      ])
    );

    // SponsorBlock (Auto-Skip Non-Music Intros, Skits & Outros)
    const sbEnabled = config.sponsorBlock !== false;
    const sbCats = Array.isArray(config.sponsorBlockCategories)
      ? config.sponsorBlockCategories
      : ['music_offtopic', 'intro', 'outro', 'sponsor', 'selfpromo'];

    const sbSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label' }, [
        el('span', { textContent: 'SponsorBlock (Non-Music Skipper)' }),
        el('span', {
          className: 'ytmd-slider-value',
          textContent: sbEnabled
            ? currentSponsorSegments.length
              ? `${currentSponsorSegments.length} seg(s) on track`
              : 'Active'
            : 'Off',
        }),
      ]),
      makeToggle('Auto-skip non-music intros, skits & outros', sbEnabled, (checked) => {
        saveConfig({ sponsorBlock: checked });
        if (checked) {
          currentSponsorVideoId = '';
          ensureSponsorSegmentsForCurrentTrack();
        }
        showToast(checked ? 'SponsorBlock: ON' : 'SponsorBlock: OFF');
        rerender();
      }),
    ]);

    if (sbEnabled) {
      const catDefs = [
        { id: 'music_offtopic', label: 'Non-Music' },
        { id: 'intro', label: 'Intro' },
        { id: 'outro', label: 'Outro' },
        { id: 'sponsor', label: 'Sponsor' },
        { id: 'selfpromo', label: 'Self-Promo' },
      ];
      sbSection.appendChild(
        el(
          'div',
          { className: 'ytmd-chip-row' },
          catDefs.map((cat) => {
            const active = sbCats.includes(cat.id);
            return el('button', {
              className: `ytmd-chip${active ? ' active' : ''}`,
              textContent: cat.label,
              onClick: () => {
                const next = active ? sbCats.filter((c) => c !== cat.id) : [...sbCats, cat.id];
                saveConfig({ sponsorBlockCategories: next });
                rerender();
              },
            });
          })
        )
      );
    }
    container.appendChild(sbSection);

    // Auto-dismiss Still Listening
    container.appendChild(
      makeToggle('Auto-dismiss "Still listening?"', config.autoDismissStillListening, (checked) =>
        saveConfig({ autoDismissStillListening: checked })
      )
    );
  }

  function renderVisualsTab(container, rerender) {
    // Layout Arrangement Switcher
    const layouts = [
      { id: 'default', label: 'Default' },
      { id: 'spotify', label: 'Spotify 3-Pane' },
      { id: 'zen', label: 'Zen / Minimal' },
    ];

    const layoutSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Window Layout' }),
      el(
        'div',
        { className: 'ytmd-chip-row' },
        layouts.map((l) =>
          el('button', {
            className: `ytmd-chip${(config.layoutMode || 'default') === l.id ? ' active' : ''}`,
            textContent: l.label,
            onClick: async () => {
              await saveConfig({ layoutMode: l.id, zenMode: l.id === 'zen' });
              showToast(`Layout: ${l.label}`);
              rerender();
            },
          })
        )
      ),
    ]);
    container.appendChild(layoutSection);

    // Toggles
    const toggles = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Visual Effects & Layout' }),
      el('button', {
        className: 'ytmd-apply-btn',
        textContent: '✦ Open Ambient / Second-Monitor Mode (Alt+A)',
        style: { marginBottom: '4px' },
        onClick: () => {
          const backdrop = document.getElementById('ytmd-drawer-backdrop');
          if (backdrop) backdrop.classList.remove('open');
          toggleAmbientMode(true);
        },
      }),
      makeToggle('Live Audio Visualizer (Player Bar)', config.visualizer, (checked) =>
        saveConfig({ visualizer: checked })
      ),
      makeToggle('Beat-Reactive Ambient Glow & Spectrum', config.ambientReactive !== false, (checked) => {
        saveConfig({ ambientReactive: checked });
        if (!checked) stopAmbientReactiveLoop();
        else if (document.getElementById('ytmd-ambient-overlay')?.classList.contains('open')) startAmbientReactiveLoop();
      }),
      makeToggle('Live Synced Lyrics (LRCLIB)', config.syncedLyrics !== false, (checked) => {
        saveConfig({ syncedLyrics: checked });
        currentLyricsTrackKey = '';
        renderSyncedLyricsContainers(true);
      }),
      makeToggle('Enhanced Lyrics View (Centered & Larger)', config.enhancedLyrics, (checked) =>
        saveConfig({ enhancedLyrics: checked })
      ),
      makeToggle('Hide Upgrade / Promo Banners', config.hideUpgrade, (checked) =>
        saveConfig({ hideUpgrade: checked })
      ),
    ]);

    const controlsPosSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Studio Controls Position' }),
      el(
        'div',
        { className: 'ytmd-chip-row' },
        [
          { id: 'header', label: 'Top Header Bar' },
          { id: 'playerbar', label: 'Bottom Player Bar' },
          { id: 'floating', label: 'Floating' },
        ].map((opt) =>
          el('button', {
            className: `ytmd-chip${(config.controlsPosition || 'header') === opt.id ? ' active' : ''}`,
            textContent: opt.label,
            onClick: () => {
              saveConfig({ controlsPosition: opt.id });
              placeStudioControls();
              showToast(`Studio Controls: ${opt.label}`);
              rerender();
            },
          })
        )
      ),
    ]);
    container.appendChild(controlsPosSection);

    const artistLogoSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Artist Name Display' }),
      el(
        'div',
        { className: 'ytmd-chip-row' },
        [
          { id: 'logo', label: 'Band Logo' },
          { id: 'logo-text', label: 'Logo + Text' },
          { id: 'text', label: 'Default Text' },
        ].map((opt) =>
          el('button', {
            className: `ytmd-chip${getArtistLogoMode() === opt.id ? ' active' : ''}`,
            textContent: opt.label,
            onClick: () => {
              saveConfig({ artistLogoMode: opt.id });
              applyArtistBannerLogo();
              updateNowPlayingPanel();
              updateAmbientOverlay();
              showToast(`Artist Display: ${opt.label}`);
              rerender();
            },
          })
        )
      ),
    ]);
    container.appendChild(artistLogoSection);

    const progColorOptions = [
      { id: 'aurora', label: 'Horizon Aurora' },
      { id: 'accent', label: 'Theme Accent' },
      { id: 'emerald', label: 'Emerald' },
      { id: 'violet', label: 'Violet' },
      { id: 'rose', label: 'Rose' },
      { id: 'amber', label: 'Amber' },
      { id: 'custom', label: 'Custom' },
    ];
    const progSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Progress Bar Color' }),
      el(
        'div',
        { className: 'ytmd-chip-row' },
        progColorOptions.map((opt) =>
          el('button', {
            className: `ytmd-chip${(config.progressBarStyle || 'aurora') === opt.id ? ' active' : ''}`,
            textContent: opt.label,
            onClick: () => {
              saveConfig({ progressBarStyle: opt.id });
              applyProgressBarStyle();
              showToast(`Progress Bar: ${opt.label}`);
              rerender();
            },
          })
        )
      ),
    ]);
    if (config.progressBarStyle === 'custom') {
      const progPicker = el('input', {
        type: 'color',
        className: 'ytmd-color-input',
        value: config.progressBarCustomColor || '#38bdf8',
        onInput: (e) => {
          saveConfig({ progressBarCustomColor: e.target.value });
          applyProgressBarStyle();
        },
      });
      progSection.appendChild(
        el('div', { className: 'ytmd-toggle-row' }, [
          el('span', { textContent: 'Custom Progress Bar Color' }),
          progPicker,
        ])
      );
    }
    container.appendChild(progSection);

    // Music Video Resolution & Size
    const qualityOptions = [
      { id: 'auto', label: 'Auto' },
      { id: 'hd2160', label: '2160p (4K)' },
      { id: 'hd1440', label: '1440p' },
      { id: 'hd1080', label: '1080p' },
      { id: 'hd720', label: '720p' },
      { id: 'large', label: '480p' },
      { id: 'medium', label: '360p' },
    ];
    const videoSizeOptions = [
      { id: 'compact', label: 'Compact' },
      { id: 'default', label: 'Default' },
      { id: 'large', label: 'Large' },
      { id: 'theater', label: 'Theater / Wide' },
    ];
    container.appendChild(
      el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label', textContent: 'Music Video Resolution' }),
        el(
          'div',
          { className: 'ytmd-chip-row' },
          qualityOptions.map((opt) =>
            el('button', {
              className: `ytmd-chip${(config.videoQuality || 'auto') === opt.id ? ' active' : ''}`,
              textContent: opt.label,
              onClick: () => {
                saveConfig({ videoQuality: opt.id });
                window.dispatchEvent(new CustomEvent('ytmd-set-quality', { detail: opt.id }));
                showToast(`Video Resolution: ${opt.label}`);
                rerender();
              },
            })
          )
        ),
        el('div', {
          className: 'ytmd-theme-card-desc',
          textContent: 'Automatically picks the closest available resolution at or below your choice for music videos.',
        }),
      ])
    );
    container.appendChild(
      el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label', textContent: 'Music Video Size (Player Page)' }),
        el(
          'div',
          { className: 'ytmd-chip-row' },
          videoSizeOptions.map((opt) =>
            el('button', {
              className: `ytmd-chip${(config.videoSize || 'default') === opt.id ? ' active' : ''}`,
              textContent: opt.label,
              onClick: () => {
                saveConfig({ videoSize: opt.id });
                showToast(`Video Size: ${opt.label}`);
                rerender();
              },
            })
          )
        ),
      ])
    );
    container.appendChild(toggles);

    // Custom Accent Color Picker
    const accentToggle = el('input', {
      type: 'checkbox',
      onChange: async (e) => {
        await saveConfig({ customAccentEnabled: e.target.checked });
        rerender();
      },
    });
    accentToggle.checked = !!config.customAccentEnabled;

    const colorInput = el('input', {
      type: 'color',
      className: 'ytmd-color-input',
      onInput: (e) => {
        saveConfig({ customAccentEnabled: true, customAccentColor: e.target.value });
        accentToggle.checked = true;
      },
    });
    colorInput.value = config.customAccentColor || '#ff4e6a';

    const glassSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Color & Glass Fine-Tuning' }),
      el('div', { className: 'ytmd-color-row' }, [
        el('span', { textContent: 'Override Accent Color' }),
        el('div', { className: 'ytmd-color-controls' }, [colorInput, accentToggle]),
      ]),
    ]);

    // Glass Blur slider
    const blurVal = el('span', { className: 'ytmd-slider-value', textContent: `${config.glassBlur}px` });
    const blurSlider = el('input', {
      type: 'range',
      className: 'ytmd-range',
      min: '0',
      max: '36',
      step: '2',
      onInput: (e) => {
        const val = Number(e.target.value);
        blurVal.textContent = `${val}px`;
        saveConfig({ glassBlur: val });
      },
    });
    blurSlider.value = String(config.glassBlur);

    glassSection.appendChild(
      el('div', { className: 'ytmd-slider-card' }, [
        el('div', { className: 'ytmd-slider-header' }, [el('span', { textContent: 'Glass Blur Intensity' }), blurVal]),
        blurSlider,
      ])
    );

    // Ambient Tint Opacity slider
    const tintVal = el('span', { className: 'ytmd-slider-value', textContent: `${config.tintAlpha}%` });
    const tintSlider = el('input', {
      type: 'range',
      className: 'ytmd-range',
      min: '0',
      max: '70',
      step: '2',
      onInput: (e) => {
        const val = Number(e.target.value);
        tintVal.textContent = `${val}%`;
        saveConfig({ tintAlpha: val });
      },
    });
    tintSlider.value = String(config.tintAlpha);

    glassSection.appendChild(
      el('div', { className: 'ytmd-slider-card' }, [
        el('div', { className: 'ytmd-slider-header' }, [el('span', { textContent: 'Ambient Color Glow' }), tintVal]),
        tintSlider,
      ])
    );

    // UI Scale / Font Size slider
    const scaleVal = el('span', { className: 'ytmd-slider-value', textContent: `${config.uiScale || 100}%` });
    const scaleSlider = el('input', {
      type: 'range',
      className: 'ytmd-range',
      min: '75',
      max: '130',
      step: '5',
      onInput: (e) => {
        const val = Number(e.target.value);
        scaleVal.textContent = `${val}%`;
        saveConfig({ uiScale: val });
      },
    });
    scaleSlider.value = String(config.uiScale || 100);

    const scaleQuick = el(
      'div',
      { className: 'ytmd-chip-row' },
      [85, 90, 100, 110].map((pct) =>
        el('button', {
          className: `ytmd-chip${(config.uiScale || 100) === pct ? ' active' : ''}`,
          textContent: `${pct}%`,
          onClick: async () => {
            await saveConfig({ uiScale: pct });
            rerender();
          },
        })
      )
    );

    glassSection.appendChild(
      el('div', { className: 'ytmd-slider-card' }, [
        el('div', { className: 'ytmd-slider-header' }, [el('span', { textContent: 'UI & Font Scale' }), scaleVal]),
        scaleSlider,
        scaleQuick,
      ])
    );

    container.appendChild(glassSection);
  }

  function renderDesktopTab(container, rerender) {
    // Horizon Connect (LAN Wi-Fi Remote Control & Auto Stats Sync)
    if (!lanConnectState && !lanConnectLoading) {
      lanConnectLoading = true;
      chrome.runtime
        .sendMessage({ type: 'easyEffects', payload: { action: 'lanStatus' } })
        .then((res) => {
          lanConnectState = res?.ok ? res : { enabled: false, peers: [] };
          lanConnectLoading = false;
          rerender();
        })
        .catch(() => {
          lanConnectLoading = false;
        });
    }

    const connectSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label' }, [
        el('span', { textContent: 'Horizon Connect (Wi-Fi Sync & Remote)' }),
        el('span', {
          className: 'ytmd-slider-value',
          textContent: lanConnectLoading
            ? 'Scanning…'
            : lanConnectState?.pin
            ? `PIN: ${lanConnectState.pin}`
            : 'Offline',
        }),
      ]),
    ]);

    if (lanConnectState) {
      connectSection.appendChild(
        makeToggle('Enable Wi-Fi Discovery & Remote Control', lanConnectState.enabled !== false, async (checked) => {
          const res = await chrome.runtime.sendMessage({
            type: 'easyEffects',
            payload: { action: 'lanSetConfig', enabled: checked },
          });
          if (res?.ok) lanConnectState.enabled = res.enabled;
          showToast(checked ? 'Horizon Connect: ON' : 'Horizon Connect: OFF');
          rerender();
        })
      );

      connectSection.appendChild(
        el('div', { className: 'ytmd-chip-row' }, [
          el('button', {
            className: 'ytmd-chip',
            textContent: '↻ Scan Wi-Fi',
            onClick: async () => {
              lanConnectLoading = true;
              rerender();
              const res = await chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'lanStatus' } });
              if (res?.ok) lanConnectState = res;
              lanConnectLoading = false;
              // Refresh status of paired peers
              for (const p of lanConnectState?.peers || []) {
                if (p.paired) {
                  chrome.runtime
                    .sendMessage({
                      type: 'easyEffects',
                      payload: { action: 'lanPeerStatus', deviceId: p.deviceId, host: p.host, port: p.port },
                    })
                    .then((st) => {
                      if (st?.ok) {
                        lanPeerNowPlaying[p.deviceId] = st.nowPlaying || {};
                        if (activeTab === 'desktop') rerender();
                      }
                    })
                    .catch(() => {});
                }
              }
              rerender();
            },
          }),
          el('button', {
            className: 'ytmd-chip',
            textContent: '↻ New PIN',
            onClick: async () => {
              const res = await chrome.runtime.sendMessage({
                type: 'easyEffects',
                payload: { action: 'lanSetConfig', regeneratePin: true },
              });
              if (res?.ok) {
                lanConnectState.pin = res.pin;
                showToast(`New Pairing PIN: ${res.pin}`);
                rerender();
              }
            },
          }),
        ])
      );

      const peers = lanConnectState.peers || [];
      if (peers.length === 0) {
        connectSection.appendChild(
          el('div', {
            className: 'ytmd-theme-card-desc',
            textContent: `This device: ${lanConnectState.deviceName || 'Horizon'} (port ${lanConnectState.port || 45872}). Open Horizon on another PC or Android phone on the same Wi-Fi to connect.`,
          })
        );
      } else {
        for (const peer of peers) {
          const np = lanPeerNowPlaying[peer.deviceId];
          const peerCard = el('div', { className: 'ytmd-stat-row', style: { gap: '7px' } }, [
            el('div', { className: 'ytmd-stat-row-top', style: { justifyContent: 'space-between' } }, [
              el('span', {
                textContent: `${peer.deviceName} (${peer.platform || 'device'})`,
                style: { fontSize: '12.5px', fontWeight: '700' },
              }),
              el('span', {
                className: 'ytmd-cmd-cat',
                textContent: peer.paired ? 'Paired' : peer.host,
              }),
            ]),
          ]);

          if (!peer.paired) {
            const pinInput = el('input', {
              type: 'text',
              maxlength: '4',
              placeholder: '4-digit PIN',
              style: {
                width: '92px',
                padding: '5px 8px',
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,0.16)',
                background: 'rgba(0,0,0,0.35)',
                color: '#f8fafc',
                fontSize: '12px',
              },
            });
            peerCard.appendChild(
              el('div', { className: 'ytmd-chip-row', style: { alignItems: 'center' } }, [
                pinInput,
                el('button', {
                  className: 'ytmd-chip active',
                  textContent: 'Pair',
                  onClick: async () => {
                    const res = await chrome.runtime.sendMessage({
                      type: 'easyEffects',
                      payload: {
                        action: 'lanPairPeer',
                        deviceId: peer.deviceId,
                        deviceName: peer.deviceName,
                        host: peer.host,
                        port: peer.port,
                        pin: pinInput.value.trim(),
                      },
                    });
                    if (res?.ok) {
                      peer.paired = true;
                      if (res.status?.nowPlaying) lanPeerNowPlaying[peer.deviceId] = res.status.nowPlaying;
                      showToast(`Paired with ${peer.deviceName}!`);
                      rerender();
                    } else {
                      showToast(res?.error || 'Wrong PIN');
                    }
                  },
                }),
              ])
            );
          } else {
            if (np?.title) {
              const { pos, dur } = getPeerLivePos(np);
              peerCard.appendChild(
                el('div', {
                  textContent: `${np.playing ? '▶' : '⏸'} ${np.title} — ${np.artist || ''}`,
                  style: { fontSize: '11.5px', color: '#cbd5e1', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                })
              );
              const peerSeek = el('input', {
                type: 'range',
                className: 'ytmd-rb-seek',
                min: '0',
                max: String(Math.max(1, Math.round(dur))),
                value: String(Math.round(pos)),
                onChange: async (e) => {
                  const target = Number(e.target.value) || 0;
                  await chrome.runtime.sendMessage({
                    type: 'easyEffects',
                    payload: { action: 'lanControlPeer', deviceId: peer.deviceId, host: peer.host, port: peer.port, control: 'Seek', position: target },
                  });
                  np.position = target;
                  np.updated_at = Date.now() / 1000;
                  rerender();
                },
              });
              peerCard.appendChild(
                el('div', { className: 'ytmd-rb-seek-row' }, [
                  el('span', { textContent: formatClock(pos) }),
                  peerSeek,
                  el('span', { textContent: formatClock(dur) }),
                ])
              );
            }
            const sendCtrl = async (ctrl) => {
              const res = await chrome.runtime.sendMessage({
                type: 'easyEffects',
                payload: { action: 'lanControlPeer', deviceId: peer.deviceId, host: peer.host, port: peer.port, control: ctrl },
              });
              showToast(res?.ok ? `${peer.deviceName}: ${ctrl}` : `Control failed: ${res?.error || ''}`);
              setTimeout(pollPairedLanPeers, 250);
            };
            peerCard.appendChild(
              el('div', { className: 'ytmd-chip-row' }, [
                el('button', { className: 'ytmd-chip', textContent: '⏮', title: 'Previous', onClick: () => sendCtrl('Previous') }),
                el('button', { className: 'ytmd-chip', textContent: np?.playing ? '⏸' : '▶', title: 'Play / Pause', onClick: () => sendCtrl('PlayPause') }),
                el('button', { className: 'ytmd-chip', textContent: '⏭', title: 'Next', onClick: () => sendCtrl('Next') }),
                el('button', {
                  className: 'ytmd-chip',
                  textContent: 'Play Here',
                  title: 'Pause remote device & continue here',
                  onClick: () => handoffPeerToThisPC(peer),
                }),
                el('button', {
                  className: 'ytmd-chip',
                  textContent: `Play on ${peer.deviceName.slice(0, 12)}`,
                  title: 'Pause here & resume on remote device at current timestamp',
                  onClick: () => handoffThisPCToPeer(peer),
                }),
                el('button', {
                  className: 'ytmd-chip active',
                  textContent: '↻ Sync Stats',
                  onClick: async () => {
                    const res = await chrome.runtime.sendMessage({
                      type: 'easyEffects',
                      payload: {
                        action: 'lanSyncStats',
                        deviceId: peer.deviceId,
                        host: peer.host,
                        port: peer.port,
                        stats: listeningStats,
                      },
                    });
                    if (res?.ok && res.peerStats) {
                      syncedPeerStats = res.peerStats;
                      showToast(`Synced stats with ${peer.deviceName}!`);
                    } else {
                      showToast(`Sync failed: ${res?.error || 'Unreachable'}`);
                    }
                  },
                }),
                el('button', {
                  className: 'ytmd-chip',
                  textContent: 'Unpair',
                  onClick: async () => {
                    await chrome.runtime.sendMessage({
                      type: 'easyEffects',
                      payload: { action: 'lanUnpairPeer', deviceId: peer.deviceId },
                    });
                    peer.paired = false;
                    delete lanPeerNowPlaying[peer.deviceId];
                    updateRemoteBarUI();
                    showToast(`Unpaired ${peer.deviceName}`);
                    rerender();
                  },
                }),
              ])
            );
          }
          connectSection.appendChild(peerCard);
        }
      }
    }
    container.appendChild(connectSection);

    // System Tray Icon Style selector
    const trayStyles = [
      { id: 'color', label: 'Colour' },
      { id: 'white', label: 'White' },
      { id: 'black', label: 'Black' },
    ];

    const traySection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'System Tray Icon' }),
      el(
        'div',
        { className: 'ytmd-chip-row' },
        trayStyles.map((s) =>
          el('button', {
            className: `ytmd-chip${(config.trayIconStyle || 'color') === s.id ? ' active' : ''}`,
            textContent: s.label,
            onClick: async () => {
              await saveConfig({ trayIconStyle: s.id });
              await chrome.runtime.sendMessage({
                type: 'easyEffects',
                payload: { action: 'setTrayIcon', style: s.id },
              });
              showToast(`Tray Icon: ${s.label}`);
              if (rerender) rerender();
            },
          })
        )
      ),
    ]);
    container.appendChild(traySection);

    // Display Backend selector (XWayland vs Native Wayland)
    const backends = [
      { id: 'x11', label: 'XWayland (Custom Icon)' },
      { id: 'wayland', label: 'Native Wayland' },
    ];
    const backendSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Display Backend (Relaunch to Apply)' }),
      el(
        'div',
        { className: 'ytmd-chip-row' },
        backends.map((b) =>
          el('button', {
            className: `ytmd-chip${(config.displayBackend || 'x11') === b.id ? ' active' : ''}`,
            textContent: b.label,
            onClick: async () => {
              await saveConfig({ displayBackend: b.id });
              await chrome.runtime.sendMessage({
                type: 'easyEffects',
                payload: { action: 'setBackend', backend: b.id },
              });
              showToast(`Backend: ${b.label} (relaunch app)`);
              if (rerender) rerender();
            },
          })
        )
      ),
    ]);
    container.appendChild(backendSection);

    // Startup Window Mode selector
    const startupModes = [
      { id: 'normal', label: 'Normal' },
      { id: 'maximized', label: 'Maximized' },
      { id: 'fullscreen', label: 'Fullscreen (F11)' },
    ];
    const startupSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Startup Window Mode (Relaunch to Apply)' }),
      el(
        'div',
        { className: 'ytmd-chip-row' },
        startupModes.map((m) =>
          el('button', {
            className: `ytmd-chip${(config.startupMode || 'normal') === m.id ? ' active' : ''}`,
            textContent: m.label,
            onClick: async () => {
              await saveConfig({ startupMode: m.id });
              await chrome.runtime.sendMessage({
                type: 'easyEffects',
                payload: { action: 'setStartupMode', mode: m.id },
              });
              showToast(`Startup: ${m.label}`);
              if (rerender) rerender();
            },
          })
        )
      ),
    ]);
    container.appendChild(startupSection);

    const notifSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Linux Desktop Integration' }),
      makeToggle('Autostart on Login', !!config.autostart, async (checked) => {
        await saveConfig({ autostart: checked });
        await chrome.runtime.sendMessage({
          type: 'easyEffects',
          payload: { action: 'setAutostart', enabled: checked, startHidden: !!config.startHidden },
        });
        showToast(checked ? 'Autostart: Enabled' : 'Autostart: Disabled');
      }),
      makeToggle('Start Hidden in Tray on Autostart', !!config.startHidden, async (checked) => {
        await saveConfig({ startHidden: checked });
        if (config.autostart) {
          await chrome.runtime.sendMessage({
            type: 'easyEffects',
            payload: { action: 'setAutostart', enabled: true, startHidden: checked },
          });
        }
        showToast(checked ? 'Autostart will start hidden in tray' : 'Autostart will show window');
      }),
      makeToggle('Show "Hide to Tray" Quick Button (Alt+H)', config.showHideToTrayBtn !== false, (checked) =>
        saveConfig({ showHideToTrayBtn: checked })
      ),
      makeToggle('Track-Change Desktop Notifications', config.notifications, (checked) =>
        saveConfig({ notifications: checked })
      ),
      el('button', {
        className: 'ytmd-chip',
        textContent: 'Send Test Notification',
        style: { alignSelf: 'flex-start' },
        onClick: () => {
          const info = getNowPlayingInfo();
          chrome.runtime.sendMessage({
            type: 'showTrackNotification',
            title: info.title || 'Horizon YT Music',
            artist: info.artist || 'Desktop notifications are working!',
            artworkUrl: info.artworkUrl,
          });
          showToast('Notification sent');
        },
      }),
    ]);
    container.appendChild(notifSection);

    const shortcuts = [
      ['Open / Close Studio Panel', 'Alt + T'],
      ['Ambient / Second-Monitor Mode', 'Alt + A'],
      ['Pop-out Floating Mini Player', 'Alt + M'],
      ['Hide Window to Tray', 'Alt + H'],
      ['Toggle Now Playing Side Panel', 'Alt + P'],
      ['Toggle Zen Mode', 'Alt + Z'],
      ['Toggle Audio Visualizer', 'Alt + V'],
      ['Like / Unlike Current Track', 'Alt + L'],
      ['Sleep Timer (15m / Off)', 'Alt + S'],
    ];

    const shortcutSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label', textContent: 'Keyboard Shortcuts' }),
      makeToggle('Disable Browser Shortcuts (Ctrl+D/S/P/H/J/U/F)', config.blockBrowserShortcuts !== false, (checked) => {
        saveConfig({ blockBrowserShortcuts: checked });
        showToast(checked ? 'Browser shortcuts blocked' : 'Browser shortcuts enabled');
      }),
      makeToggle('Enable Custom Shortcuts', config.shortcutsEnabled, (checked) =>
        saveConfig({ shortcutsEnabled: checked })
      ),
      el(
        'div',
        { className: 'ytmd-shortcut-list' },
        shortcuts.map(([desc, key]) =>
          el('div', { className: 'ytmd-shortcut-row' }, [
            el('span', { textContent: desc }),
            el('span', { className: 'ytmd-kbd', textContent: key }),
          ])
        )
      ),
    ]);
    container.appendChild(shortcutSection);
  }

  function renderAboutTab(container, rerender) {
    const version = chrome.runtime.getManifest?.().version || '2.2.0';
    const iconUrl = `${chrome.runtime.getURL('icon.png')}?v=2`;

    container.appendChild(
      el('div', { className: 'ytmd-about-hero' }, [
        el('img', { className: 'ytmd-about-icon', src: iconUrl, alt: 'Horizon YT Music' }),
        el('div', {}, [
          el('div', { className: 'ytmd-about-name', textContent: 'Horizon YT Music' }),
          el('span', { className: 'ytmd-about-ver', textContent: `v${version} · Linux AppImage` }),
          el('div', {
            className: 'ytmd-theme-card-desc',
            style: { marginTop: '5px' },
            textContent: 'Standalone YouTube Music for Linux with live themes, Spotify 3-Pane layout, EasyEffects, EQ, and KDE tray mini-player.',
          }),
        ]),
      ])
    );

    const activeThemeName =
      config.theme === 'custom-builder'
        ? 'Visual Theme Builder'
        : window.YTM_THEMES?.[config.theme]?.name || config.theme;
    const layoutLabels = { default: 'Default', spotify: 'Spotify 3-Pane', zen: 'Zen / Minimal' };
    const envRows = [
      ['Active Theme', activeThemeName],
      ['Window Layout', layoutLabels[config.layoutMode] || 'Default'],
      ['Display Backend', config.displayBackend === 'wayland' ? 'Native Wayland' : 'XWayland'],
      ['Startup Mode', (config.startupMode || 'maximized').replace(/^./, (c) => c.toUpperCase())],
      ['UI Scale', `${config.uiScale || 100}%`],
      ['EasyEffects', easyEffectsState?.installed ? (easyEffectsState.running ? 'Running' : 'Installed') : 'Not Checked'],
    ];

    container.appendChild(
      el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label', textContent: 'Current Configuration' }),
        el(
          'div',
          { className: 'ytmd-shortcut-list' },
          envRows.map(([label, val]) =>
            el('div', { className: 'ytmd-shortcut-row' }, [
              el('span', { textContent: label }),
              el('span', { className: 'ytmd-kbd', textContent: val }),
            ])
          )
        ),
      ])
    );

    // In-App GitHub Releases Update Checker
    const compareVer = (a, b) => {
      const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
      const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
      }
      return 0;
    };

    const runUpdateCheck = async () => {
      try {
        const res = await chrome.runtime.sendMessage({
          type: 'easyEffects',
          payload: { action: 'checkUpdates' },
        });
        if (res?.ok && res.latestVersion) {
          return {
            ok: true,
            currentVersion: version,
            latestVersion: res.latestVersion,
            hasUpdate: compareVer(res.latestVersion, version) > 0,
            releaseUrl: res.releaseUrl || 'https://github.com/darkside281/HorizonYTMusic/releases/latest',
          };
        }
        return { ok: false, currentVersion: version, error: res?.error || 'Unavailable' };
      } catch (err) {
        return { ok: false, currentVersion: version, error: String(err) };
      }
    };

    if (!updateCheckState && !updateCheckLoading) {
      updateCheckLoading = true;
      runUpdateCheck().then((res) => {
        updateCheckState = res;
        updateCheckLoading = false;
        rerender();
      });
    }

    const updateStatusText = updateCheckLoading
      ? 'Checking GitHub…'
      : !updateCheckState
      ? 'Not checked'
      : !updateCheckState.ok
      ? `Error: ${updateCheckState.error || 'Check failed'}`
      : updateCheckState.hasUpdate
      ? `Update available: v${updateCheckState.latestVersion}`
      : `Up to date (v${updateCheckState.currentVersion})`;

    const updateSection = el('div', { className: 'ytmd-section' }, [
      el('div', { className: 'ytmd-section-label' }, [
        el('span', { textContent: 'App Updates (GitHub)' }),
        el('span', { className: 'ytmd-slider-value', textContent: updateStatusText }),
      ]),
    ]);

    const updateRow = el('div', { className: 'ytmd-chip-row' }, [
      el('button', {
        className: 'ytmd-chip',
        textContent: '↻ Check for Updates',
        onClick: async () => {
          updateCheckLoading = true;
          rerender();
          updateCheckState = await runUpdateCheck();
          updateCheckLoading = false;
          rerender();
        },
      }),
    ]);

    if (updateCheckState?.ok && updateCheckState.hasUpdate) {
      updateRow.appendChild(
        el('button', {
          className: 'ytmd-chip active',
          textContent: `Download v${updateCheckState.latestVersion} ↗`,
          onClick: () => window.open(updateCheckState.releaseUrl, '_blank', 'noopener'),
        })
      );
    }

    updateSection.appendChild(updateRow);
    updateSection.appendChild(
      el('div', {
        className: 'ytmd-theme-card-desc',
        textContent: 'Tip: Use Gear Lever to apply GitHub AppImage updates with one click.',
      })
    );
    container.appendChild(updateSection);

    // Export / Import Settings (.json)
    const exportSettings = () => {
      const payload = {
        app: 'Horizon YT Music',
        version: chrome.runtime.getManifest().version || '2.5.0',
        exportedAt: new Date().toISOString(),
        config,
        stats: listeningStats,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `horizon-yt-music-settings-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Exported Studio settings (.json)');
    };

    const importInput = el('input', {
      type: 'file',
      accept: '.json,application/json',
      style: { display: 'none' },
      onChange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const src = parsed && typeof parsed.config === 'object' ? parsed.config : parsed;
          if (!src || typeof src !== 'object') throw new Error('Invalid settings file');
          const merged = {};
          for (const key of Object.keys(DEFAULT_CONFIG)) {
            if (Object.prototype.hasOwnProperty.call(src, key)) {
              merged[key] = src[key];
            }
          }
          await saveConfig(merged);
          if (parsed?.stats && typeof parsed.stats === 'object') {
            listeningStats = { ...DEFAULT_STATS(), ...parsed.stats };
            saveStats();
          }
          if (merged.trayIconStyle) {
            chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'setTrayIcon', style: merged.trayIconStyle } });
          }
          if (merged.startupMode) {
            chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'setStartupMode', mode: merged.startupMode } });
          }
          showToast('Settings imported successfully!');
          rerender();
        } catch (err) {
          showToast(`Import failed: ${err.message || 'Invalid JSON'}`);
        } finally {
          importInput.value = '';
        }
      },
    });

    container.appendChild(
      el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label', textContent: 'Backup & Sync Settings' }),
        el('div', { className: 'ytmd-chip-row' }, [
          el('button', {
            className: 'ytmd-chip',
            textContent: '⬇ Export Settings (.json)',
            onClick: exportSettings,
          }),
          el('button', {
            className: 'ytmd-chip',
            textContent: '⬆ Import Settings (.json)',
            onClick: () => importInput.click(),
          }),
        ]),
        el('div', {
          className: 'ytmd-theme-card-desc',
          textContent: 'Transfer themes, custom CSS, EQ presets, and layouts between Linux and Windows.',
        }),
        importInput,
      ])
    );

    const resetBtn = el('button', {
      className: 'ytmd-chip',
      textContent: 'Reset All Studio Settings',
      style: { alignSelf: 'flex-start', marginTop: '4px' },
      onClick: async () => {
        if (resetBtn.dataset.armed !== '1') {
          resetBtn.dataset.armed = '1';
          resetBtn.textContent = 'Click again to confirm reset';
          resetBtn.classList.add('active');
          setTimeout(() => {
            resetBtn.dataset.armed = '0';
            resetBtn.textContent = 'Reset All Studio Settings';
            resetBtn.classList.remove('active');
          }, 3500);
          return;
        }
        await saveConfig({ ...DEFAULT_CONFIG });
        showToast('Studio settings reset to defaults');
        rerender();
      },
    });
    container.appendChild(resetBtn);
  }

  function formatDurationHours(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m`;
    return `${s}s`;
  }

  const attemptedArtistAvatars = new Set();

  async function ensureArtistAvatar(artistName, onLoaded) {
    const ar = listeningStats.artists?.[artistName];
    if (!ar || ar.avatarUrl || attemptedArtistAvatars.has(artistName)) return;
    attemptedArtistAvatars.add(artistName);
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'easyEffects',
        payload: { action: 'fetchArtistAvatar', artist: artistName },
      });
      if (res?.ok && res.avatarUrl) {
        ar.avatarUrl = res.avatarUrl;
        saveStats();
        if (typeof onLoaded === 'function') onLoaded();
      }
    } catch {}
  }

  function renderStatsTab(container, rerender) {
    const combined = getCombinedStats();
    const tracksArr = Object.values(combined.tracks || {});
    const artistsArr = Object.values(combined.artists || {});

    const topTracks = [...tracksArr]
      .sort((a, b) => (b.seconds || 0) - (a.seconds || 0))
      .slice(0, 5);
    const topArtists = [...artistsArr]
      .sort((a, b) => (b.seconds || 0) - (a.seconds || 0))
      .slice(0, 5);

    container.appendChild(
      el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label' }, [
          el('span', {
            textContent:
              combined.deviceCount > 1
                ? `Private Wrapped (${combined.deviceCount} Devices Synced)`
                : 'Private Wrapped (Local Only)',
          }),
          el('span', { className: 'ytmd-slider-value', textContent: `Since ${combined.since || 'today'}` }),
        ]),
        el('div', { className: 'ytmd-stats-grid' }, [
          el('div', { className: 'ytmd-stat-card' }, [
            el('div', { className: 'ytmd-stat-value', textContent: formatDurationHours(combined.totalSeconds) }),
            el('div', { className: 'ytmd-stat-label', textContent: 'Listening Time' }),
          ]),
          el('div', { className: 'ytmd-stat-card' }, [
            el('div', { className: 'ytmd-stat-value', textContent: String(combined.totalPlays || 0) }),
            el('div', { className: 'ytmd-stat-label', textContent: 'Tracks Played' }),
          ]),
          el('div', { className: 'ytmd-stat-card' }, [
            el('div', { className: 'ytmd-stat-value', textContent: String(artistsArr.length) }),
            el('div', { className: 'ytmd-stat-label', textContent: 'Unique Artists' }),
          ]),
        ]),
      ])
    );

    const maxTrackSec = topTracks[0]?.seconds || 1;
    container.appendChild(
      el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label', textContent: 'Top Tracks' }),
        ...(topTracks.length === 0
          ? [el('div', { className: 'ytmd-theme-card-desc', textContent: 'Play music for at least 10 seconds to start building your private stats.' })]
          : topTracks.map((tr) => {
              const pct = Math.max(6, Math.round(((tr.seconds || 0) / maxTrackSec) * 100));
              return el('div', { className: 'ytmd-stat-row' }, [
                el('div', { className: 'ytmd-stat-row-top' }, [
                  tr.artworkUrl
                    ? el('img', { className: 'ytmd-stat-thumb', src: tr.artworkUrl, alt: '' })
                    : el('div', { className: 'ytmd-stat-thumb' }),
                  el('div', { style: { flex: '1', minWidth: '0' } }, [
                    el('div', {
                      textContent: tr.title,
                      style: { fontSize: '12.5px', fontWeight: '700', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                    }),
                    el('div', {
                      textContent: `${tr.artist} · ${tr.plays || 0} plays · ${formatDurationHours(tr.seconds)}`,
                      style: { fontSize: '11px', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                    }),
                  ]),
                ]),
                el('div', { className: 'ytmd-stat-bar-track' }, [
                  el('div', { className: 'ytmd-stat-bar-fill', style: { width: `${pct}%` } }),
                ]),
              ]);
            })),
      ])
    );

    const maxArtistSec = topArtists[0]?.seconds || 1;
    container.appendChild(
      el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label', textContent: 'Top Artists' }),
        ...(topArtists.length === 0
          ? [el('div', { className: 'ytmd-theme-card-desc', textContent: 'Your top artists will appear here automatically.' })]
          : topArtists.map((ar) => {
              const pct = Math.max(6, Math.round(((ar.seconds || 0) / maxArtistSec) * 100));
              const imgUrl = ar.avatarUrl || ar.artworkUrl || '';
              if (!ar.avatarUrl) {
                ensureArtistAvatar(ar.name, () => {
                  if (activeTab === 'stats') rerender();
                });
              }
              return el('div', { className: 'ytmd-stat-row' }, [
                el('div', { className: 'ytmd-stat-row-top' }, [
                  imgUrl
                    ? el('img', {
                        className: 'ytmd-stat-thumb',
                        src: imgUrl,
                        alt: ar.name,
                        style: { borderRadius: '50%' },
                      })
                    : el('div', {
                        className: 'ytmd-stat-thumb',
                        textContent: (ar.name || '?').slice(0, 1).toUpperCase(),
                        style: {
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: '800',
                          fontSize: '13px',
                          color: '#38bdf8',
                        },
                      }),
                  el('div', { style: { flex: '1', minWidth: '0' } }, [
                    el('div', {
                      textContent: ar.name,
                      style: { fontSize: '12.5px', fontWeight: '700', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
                    }),
                    el('div', {
                      textContent: `${ar.plays || 0} plays · ${formatDurationHours(ar.seconds)}`,
                      style: { fontSize: '11px', color: '#94a3b8' },
                    }),
                  ]),
                ]),
                el('div', { className: 'ytmd-stat-bar-track' }, [
                  el('div', { className: 'ytmd-stat-bar-fill', style: { width: `${pct}%` } }),
                ]),
              ]);
            })),
      ])
    );

    const exportStatsOnly = () => {
      const payload = {
        app: 'Horizon YT Music',
        type: 'stats',
        version: chrome.runtime.getManifest().version || '2.5.0',
        exportedAt: new Date().toISOString(),
        stats: listeningStats,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `horizon-yt-music-stats-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Exported listening stats (.json)');
    };

    const mergeStatsFromObj = (src) => {
      const merged = {
        totalSeconds: (listeningStats.totalSeconds || 0) + (Number(src.totalSeconds) || 0),
        totalPlays: (listeningStats.totalPlays || 0) + (Number(src.totalPlays) || 0),
        since:
          listeningStats.since && src.since
            ? listeningStats.since < src.since
              ? listeningStats.since
              : src.since
            : listeningStats.since || src.since || new Date().toISOString().slice(0, 10),
        tracks: { ...(listeningStats.tracks || {}) },
        artists: { ...(listeningStats.artists || {}) },
      };

      for (const [k, tr] of Object.entries(src.tracks || {})) {
        if (!tr || typeof tr !== 'object') continue;
        if (!merged.tracks[k]) {
          merged.tracks[k] = { ...tr };
        } else {
          const cur = merged.tracks[k];
          merged.tracks[k] = {
            ...cur,
            plays: (cur.plays || 0) + (tr.plays || 0),
            seconds: (cur.seconds || 0) + (tr.seconds || 0),
            artworkUrl: cur.artworkUrl || tr.artworkUrl || '',
            lastPlayed: Math.max(cur.lastPlayed || 0, tr.lastPlayed || 0),
          };
        }
      }

      for (const [k, ar] of Object.entries(src.artists || {})) {
        if (!ar || typeof ar !== 'object') continue;
        if (!merged.artists[k]) {
          merged.artists[k] = { ...ar };
        } else {
          const cur = merged.artists[k];
          merged.artists[k] = {
            ...cur,
            plays: (cur.plays || 0) + (ar.plays || 0),
            seconds: (cur.seconds || 0) + (ar.seconds || 0),
            artworkUrl: cur.artworkUrl || ar.artworkUrl || '',
            avatarUrl: cur.avatarUrl || ar.avatarUrl || '',
          };
        }
      }
      return merged;
    };

    const handleStatsFile = async (file, mode) => {
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const src = parsed?.stats && typeof parsed.stats === 'object' ? parsed.stats : parsed;
        if (!src || typeof src !== 'object' || (typeof src.totalSeconds !== 'number' && typeof src.tracks !== 'object')) {
          throw new Error('Not a valid stats backup');
        }
        listeningStats = mode === 'merge' ? mergeStatsFromObj(src) : { ...DEFAULT_STATS(), ...src };
        saveStats();
        showToast(mode === 'merge' ? 'Stats merged from backup!' : 'Listening stats replaced!');
        rerender();
      } catch (err) {
        showToast(`Import failed: ${err.message || 'Invalid JSON'}`);
      }
    };

    const importStatsInput = el('input', {
      type: 'file',
      accept: '.json,application/json',
      style: { display: 'none' },
      onChange: async (e) => {
        await handleStatsFile(e.target.files?.[0], 'replace');
        importStatsInput.value = '';
      },
    });

    const mergeStatsInput = el('input', {
      type: 'file',
      accept: '.json,application/json',
      style: { display: 'none' },
      onChange: async (e) => {
        await handleStatsFile(e.target.files?.[0], 'merge');
        mergeStatsInput.value = '';
      },
    });

    const resetStatsBtn = el('button', {
      className: 'ytmd-chip',
      textContent: 'Reset Listening Stats',
      style: { alignSelf: 'flex-start' },
      onClick: () => {
        if (resetStatsBtn.dataset.armed !== '1') {
          resetStatsBtn.dataset.armed = '1';
          resetStatsBtn.textContent = 'Click again to clear stats';
          resetStatsBtn.classList.add('active');
          setTimeout(() => {
            resetStatsBtn.dataset.armed = '0';
            resetStatsBtn.textContent = 'Reset Listening Stats';
            resetStatsBtn.classList.remove('active');
          }, 3500);
          return;
        }
        listeningStats = DEFAULT_STATS();
        saveStats();
        showToast('Listening stats cleared');
        rerender();
      },
    });
    container.appendChild(
      el('div', { className: 'ytmd-section' }, [
        el('div', { className: 'ytmd-section-label', textContent: 'Stats Backup & Multi-PC Merge' }),
        el('div', { className: 'ytmd-chip-row' }, [
          el('button', {
            className: 'ytmd-chip',
            textContent: '⬇ Export Stats (.json)',
            onClick: exportStatsOnly,
          }),
          el('button', {
            className: 'ytmd-chip',
            textContent: '⊕ Merge Stats (.json)',
            title: 'Combine stats from another PC into your current stats',
            onClick: () => mergeStatsInput.click(),
          }),
          el('button', {
            className: 'ytmd-chip',
            textContent: '⬆ Replace Stats (.json)',
            title: 'Overwrite current stats with a backup file',
            onClick: () => importStatsInput.click(),
          }),
        ]),
        el('div', {
          className: 'ytmd-theme-card-desc',
          textContent: '100% private & stored locally. Use Merge to combine listening history across Linux & Windows without overwriting themes.',
        }),
        importStatsInput,
        mergeStatsInput,
        resetStatsBtn,
      ])
    );
  }

  function renderDrawer(drawer, backdrop) {
    while (drawer.firstChild) drawer.removeChild(drawer.firstChild);

    drawer.appendChild(
      el('div', { className: 'ytmd-header' }, [
        el('h2', { textContent: 'Horizon YT Music' }),
        el('button', {
          className: 'ytmd-close-btn',
          textContent: '✕',
          title: 'Close (Esc)',
          onClick: () => backdrop.classList.remove('open'),
        }),
      ])
    );

    const tabs = [
      { id: 'themes', label: 'Themes' },
      { id: 'audio', label: 'Audio' },
      { id: 'visuals', label: 'Visuals' },
      { id: 'desktop', label: 'Desktop' },
      { id: 'stats', label: 'Stats' },
      { id: 'about', label: 'About' },
    ];

    drawer.appendChild(
      el(
        'div',
        { className: 'ytmd-tabs' },
        tabs.map((t) =>
          el('button', {
            className: `ytmd-tab-btn${activeTab === t.id ? ' active' : ''}`,
            textContent: t.label,
            onClick: () => {
              activeTab = t.id;
              renderDrawer(drawer, backdrop);
            },
          })
        )
      )
    );

    const body = el('div', { className: 'ytmd-section', style: { gap: '14px' } });
    const rerender = () => renderDrawer(drawer, backdrop);

    if (activeTab === 'themes') renderThemesTab(body, rerender);
    else if (activeTab === 'audio') renderAudioTab(body, rerender);
    else if (activeTab === 'visuals') renderVisualsTab(body, rerender);
    else if (activeTab === 'desktop') renderDesktopTab(body, rerender);
    else if (activeTab === 'stats') renderStatsTab(body, rerender);
    else if (activeTab === 'about') renderAboutTab(body, rerender);

    drawer.appendChild(body);
  }

  let cmdPaletteOpen = false;
  let cmdSelectedIdx = 0;

  function getCommandPaletteActions(drawer, backdrop) {
    const actions = [
      {
        label: 'Play / Pause',
        cat: 'Playback',
        run: () => document.querySelector('#play-pause-button')?.click(),
      },
      {
        label: 'Next Track',
        cat: 'Playback',
        run: () => document.querySelector('ytmusic-player-bar .next-button')?.click(),
      },
      {
        label: 'Previous Track',
        cat: 'Playback',
        run: () => document.querySelector('ytmusic-player-bar .previous-button')?.click(),
      },
      {
        label: 'Toggle Like / Thumbs Up (Alt+L)',
        cat: 'Playback',
        run: () => {
          const btn = document.querySelector(
            'ytmusic-player-bar like-button-view-model button, ytmusic-player-bar ytmusic-like-button-renderer #button-shape-like button, ytmusic-player-bar .like button'
          );
          if (btn) {
            btn.click();
            showToast('Toggled Like ♥');
          }
        },
      },
      {
        label: 'Open Floating Mini-Player (Alt+M)',
        cat: 'Window',
        run: () => {
          chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'openMiniPlayer' } });
          showToast('Opened Floating Mini Player');
        },
      },
      {
        label: 'Open Pop-out Synced Lyrics Window (Alt+Y)',
        cat: 'Lyrics',
        run: () => {
          chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'openLyricsWindow' } });
          showToast('Opened Pop-out Synced Lyrics');
        },
      },
      {
        label: 'Hide to System Tray (Alt+H)',
        cat: 'Window',
        run: () => chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'minimizeWindow' } }),
      },
      {
        label: 'Toggle Ambient / Second-Monitor Mode (Alt+A)',
        cat: 'Layout',
        run: () => toggleAmbientMode(),
      },
      {
        label: 'Toggle Spotify 3-Pane Sidebar (Alt+P)',
        cat: 'Layout',
        run: () => {
          const next = config.layoutMode !== 'spotify';
          saveConfig({ layoutMode: next ? 'spotify' : 'default', zenMode: false });
          showToast(next ? 'Spotify 3-Pane: ON' : 'Layout: Default');
        },
      },
      {
        label: 'Toggle Zen / Minimal Mode (Alt+Z)',
        cat: 'Layout',
        run: () => {
          const next = config.layoutMode !== 'zen';
          saveConfig({ layoutMode: next ? 'zen' : 'default', zenMode: next });
          showToast(`Zen Mode: ${next ? 'ON' : 'OFF'}`);
        },
      },
      {
        label: 'Open Horizon Connect (Wi-Fi Devices & Sync)',
        cat: 'Connect',
        run: () => {
          activeTab = 'desktop';
          lanConnectState = null;
          renderDrawer(drawer, backdrop);
          backdrop.classList.add('open');
        },
      },
      {
        label: 'Open Listening Stats ("Private Wrapped")',
        cat: 'Stats',
        run: () => {
          activeTab = 'stats';
          renderDrawer(drawer, backdrop);
          backdrop.classList.add('open');
        },
      },
      {
        label: 'Open Horizon Studio Drawer (Alt+T)',
        cat: 'Studio',
        run: () => {
          renderDrawer(drawer, backdrop);
          backdrop.classList.add('open');
        },
      },
      {
        label: 'Toggle Live Audio Visualizer (Alt+V)',
        cat: 'Audio',
        run: () => {
          const next = !config.visualizer;
          saveConfig({ visualizer: next });
          showToast(`Visualizer: ${next ? 'ON' : 'OFF'}`);
        },
      },
      {
        label: 'Toggle SponsorBlock (Skip Non-Music Sections)',
        cat: 'Audio',
        run: () => {
          const next = config.sponsorBlock === false;
          saveConfig({ sponsorBlock: next });
          if (next) {
            currentSponsorVideoId = '';
            ensureSponsorSegmentsForCurrentTrack();
          }
          showToast(`SponsorBlock: ${next ? 'ON' : 'OFF'}`);
        },
      },
      {
        label: 'Toggle Volume Normalization',
        cat: 'Audio',
        run: () => {
          const next = !config.normalizeAudio;
          saveConfig({ normalizeAudio: next });
          showToast(`Volume Normalization: ${next ? 'ON' : 'OFF'}`);
        },
      },
      {
        label: 'Toggle Live Synced Lyrics (LRCLIB)',
        cat: 'Lyrics',
        run: () => {
          const next = config.syncedLyrics === false;
          saveConfig({ syncedLyrics: next });
          currentLyricsTrackKey = '';
          renderSyncedLyricsContainers(true);
          showToast(`Synced Lyrics: ${next ? 'ON' : 'OFF'}`);
        },
      },
      {
        label: 'Go to Home',
        cat: 'Navigate',
        run: () => {
          const link = document.querySelector('ytmusic-guide-entry-renderer a[href="/"], ytmusic-pivot-bar-item-renderer[tab-id="FEmusic_home"]');
          if (link) link.click();
          else window.location.href = 'https://music.youtube.com/';
        },
      },
      {
        label: 'Go to Explore',
        cat: 'Navigate',
        run: () => {
          const link = document.querySelector('ytmusic-guide-entry-renderer a[href="/explore"], ytmusic-pivot-bar-item-renderer[tab-id="FEmusic_explore"]');
          if (link) link.click();
          else window.location.href = 'https://music.youtube.com/explore';
        },
      },
      {
        label: 'Go to Library',
        cat: 'Navigate',
        run: () => {
          const link = document.querySelector('ytmusic-guide-entry-renderer a[href="/library"], ytmusic-pivot-bar-item-renderer[tab-id="FEmusic_library_landing"]');
          if (link) link.click();
          else window.location.href = 'https://music.youtube.com/library';
        },
      },
      {
        label: 'Focus YouTube Music Search',
        cat: 'Navigate',
        run: () => {
          const searchInput = document.querySelector('ytmusic-search-box input');
          if (searchInput) {
            searchInput.click();
            searchInput.focus();
          }
        },
      },
      {
        label: 'Export Studio Settings & Stats (.json)',
        cat: 'Backup',
        run: () => {
          const payload = {
            app: 'Horizon YT Music',
            version: chrome.runtime.getManifest().version || '2.5.0',
            exportedAt: new Date().toISOString(),
            config,
            stats: listeningStats,
          };
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `horizon-yt-music-settings-${new Date().toISOString().slice(0, 10)}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast('Exported Studio settings & stats (.json)');
        },
      },
      {
        label: 'Export Listening Stats Only (.json)',
        cat: 'Backup',
        run: () => {
          const payload = {
            app: 'Horizon YT Music',
            type: 'stats',
            version: chrome.runtime.getManifest().version || '2.5.0',
            exportedAt: new Date().toISOString(),
            stats: listeningStats,
          };
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `horizon-yt-music-stats-${new Date().toISOString().slice(0, 10)}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast('Exported listening stats (.json)');
        },
      },
    ];

    // Add all themes
    const themes = window.YTM_THEMES || {};
    for (const [id, theme] of Object.entries(themes)) {
      actions.push({
        label: `Theme: ${theme.name || id}`,
        cat: 'Theme',
        run: () => {
          saveConfig({ theme: id });
          showToast(`Theme: ${theme.name || id}`);
        },
      });
    }

    // Add EQ presets
    const eqPresets = window.YTM_AUDIO?.EQ_PRESETS || {};
    for (const [id, preset] of Object.entries(eqPresets)) {
      actions.push({
        label: `EQ Preset: ${preset.label || id}`,
        cat: 'Audio',
        run: () => {
          saveConfig({ eqPreset: id, eqGains: [...preset.gains] });
          showToast(`EQ: ${preset.label || id}`);
        },
      });
    }

    // Add Sleep Timer shortcuts
    if (window.YTM_AUDIO) {
      actions.push(
        {
          label: 'Sleep Timer: 15 minutes',
          cat: 'Timer',
          run: () => {
            window.YTM_AUDIO.setSleepTimer('minutes', 15);
            showToast('Sleep Timer: 15 min');
          },
        },
        {
          label: 'Sleep Timer: 30 minutes',
          cat: 'Timer',
          run: () => {
            window.YTM_AUDIO.setSleepTimer('minutes', 30);
            showToast('Sleep Timer: 30 min');
          },
        },
        {
          label: 'Sleep Timer: End of Track',
          cat: 'Timer',
          run: () => {
            window.YTM_AUDIO.setSleepTimer('end-of-track', 0);
            showToast('Sleep Timer: End of Track');
          },
        },
        {
          label: 'Sleep Timer: Off',
          cat: 'Timer',
          run: () => {
            window.YTM_AUDIO.setSleepTimer('off', 0);
            showToast('Sleep Timer: Off');
          },
        }
      );
    }

    // Add EasyEffects presets if installed
    if (easyEffectsState?.installed && Array.isArray(easyEffectsState.presets)) {
      actions.push({
        label: `EasyEffects: ${easyEffectsState.bypassed ? 'Disable Bypass' : 'Enable Bypass'}`,
        cat: 'EasyEffects',
        run: async () => {
          await queryEasyEffects({ action: 'toggleBypass', targetBypass: !easyEffectsState.bypassed });
          showToast(easyEffectsState.bypassed ? 'EasyEffects Bypassed' : 'EasyEffects Active');
        },
      });
      for (const p of easyEffectsState.presets) {
        actions.push({
          label: `EasyEffects Preset: ${p}`,
          cat: 'EasyEffects',
          run: async () => {
            await queryEasyEffects({ action: 'loadPreset', preset: p });
            showToast(`EasyEffects: ${p}`);
          },
        });
      }
    }

    return actions;
  }

  function toggleCommandPalette(drawer, backdrop, forceState) {
    const cmdBackdrop = document.getElementById('ytmd-cmd-backdrop');
    const cmdInput = document.getElementById('ytmd-cmd-input');
    const cmdList = document.getElementById('ytmd-cmd-list');
    if (!cmdBackdrop || !cmdInput || !cmdList) return;

    const open = typeof forceState === 'boolean' ? forceState : !cmdBackdrop.classList.contains('open');
    cmdPaletteOpen = open;
    cmdBackdrop.classList.toggle('open', open);
    if (!open) return;

    cmdInput.value = '';
    cmdSelectedIdx = 0;
    renderCommandPaletteList(drawer, backdrop, '');
    setTimeout(() => cmdInput.focus(), 10);
  }

  function renderCommandPaletteList(drawer, backdrop, query) {
    const cmdList = document.getElementById('ytmd-cmd-list');
    if (!cmdList) return;
    while (cmdList.firstChild) cmdList.removeChild(cmdList.firstChild);

    const q = (query || '').trim().toLowerCase();
    const all = getCommandPaletteActions(drawer, backdrop);
    const filtered = q
      ? all.filter((item) => `${item.label} ${item.cat}`.toLowerCase().includes(q))
      : all;

    if (filtered.length === 0) {
      cmdList.appendChild(
        el('div', {
          textContent: 'No matching commands.',
          style: { padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' },
        })
      );
      cmdList._items = [];
      return;
    }

    cmdSelectedIdx = Math.max(0, Math.min(cmdSelectedIdx, filtered.length - 1));
    cmdList._items = filtered;

    filtered.forEach((item, idx) => {
      const row = el(
        'button',
        {
          className: `ytmd-cmd-item${idx === cmdSelectedIdx ? ' selected' : ''}`,
          onClick: () => {
            toggleCommandPalette(drawer, backdrop, false);
            item.run();
          },
        },
        [
          el('span', { textContent: item.label }),
          el('span', { className: 'ytmd-cmd-cat', textContent: item.cat }),
        ]
      );
      cmdList.appendChild(row);
    });

    const selectedNode = cmdList.children[cmdSelectedIdx];
    if (selectedNode) selectedNode.scrollIntoView({ block: 'nearest' });
  }

  function bindShortcuts(drawer, backdrop) {
    // Capture-phase blocker for Chromium browser shortcuts so Horizon feels like a native app
    window.addEventListener(
      'keydown',
      (e) => {
        if (config.blockBrowserShortcuts === false) return;
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const k = e.key.toLowerCase();
        // Redirect Ctrl+F to YouTube Music's own Search bar
        if (k === 'f' && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          const searchInput = document.querySelector('ytmusic-search-box input');
          if (searchInput) {
            searchInput.click();
            searchInput.focus();
          }
          return;
        }
        // Block common Chromium browser shortcuts (keep Copy/Paste/Undo/SelectAll, Ctrl+K, Ctrl+R)
        const blocked = new Set(['t', 'n', 'w', 'h', 'j', 'd', 's', 'p', 'u', 'o', 'l', 'g', 'e']);
        if (blocked.has(k)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );

    window.addEventListener('keydown', (e) => {
      // Command Palette: Ctrl+K / Cmd+K
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        toggleCommandPalette(drawer, backdrop);
        return;
      }

      if (e.key === 'Escape') {
        if (cmdPaletteOpen) {
          toggleCommandPalette(drawer, backdrop, false);
          return;
        }
        const amb = document.getElementById('ytmd-ambient-overlay');
        if (amb && amb.classList.contains('open')) {
          amb.classList.remove('open');
          return;
        }
        if (backdrop.classList.contains('open')) {
          backdrop.classList.remove('open');
          return;
        }
      }
      if (!config.shortcutsEnabled || !e.altKey || e.ctrlKey || e.metaKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;

      const key = e.key.toLowerCase();
      if (key === 't') {
        e.preventDefault();
        renderDrawer(drawer, backdrop);
        backdrop.classList.toggle('open');
      } else if (key === 'a') {
        e.preventDefault();
        toggleAmbientMode();
      } else if (key === 'm') {
        e.preventDefault();
        chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'openMiniPlayer' } });
        showToast('Opened Floating Mini Player');
      } else if (key === 'y') {
        e.preventDefault();
        chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'openLyricsWindow' } });
        showToast('Opened Pop-out Synced Lyrics');
      } else if (key === 'h') {
        e.preventDefault();
        chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'minimizeWindow' } });
      } else if (key === 'p') {
        e.preventDefault();
        const nextSpotify = config.layoutMode !== 'spotify';
        saveConfig({ layoutMode: nextSpotify ? 'spotify' : 'default', zenMode: false });
        showToast(nextSpotify ? 'Now Playing Panel: ON' : 'Now Playing Panel: OFF');
        if (backdrop.classList.contains('open')) renderDrawer(drawer, backdrop);
      } else if (key === 'z') {
        e.preventDefault();
        const nextZen = config.layoutMode !== 'zen';
        saveConfig({ layoutMode: nextZen ? 'zen' : 'default', zenMode: nextZen });
        showToast(`Zen Mode: ${nextZen ? 'ON' : 'OFF'}`);
        if (backdrop.classList.contains('open')) renderDrawer(drawer, backdrop);
      } else if (key === 'v') {
        e.preventDefault();
        const next = !config.visualizer;
        saveConfig({ visualizer: next });
        showToast(`Visualizer: ${next ? 'ON' : 'OFF'}`);
        if (backdrop.classList.contains('open')) renderDrawer(drawer, backdrop);
      } else if (key === 'l') {
        e.preventDefault();
        const likeBtn = document.querySelector(
          'ytmusic-player-bar ytmusic-like-button-renderer #button-shape-like button, ytmusic-player-bar .like button'
        );
        if (likeBtn) {
          likeBtn.click();
          showToast('Toggled Like ♥');
        }
      } else if (key === 's' && window.YTM_AUDIO) {
        e.preventDefault();
        const st = window.YTM_AUDIO.getSleepTimerStatus();
        if (st.mode === 'off') {
          window.YTM_AUDIO.setSleepTimer('minutes', 15);
          showToast('Sleep Timer: 15 min');
        } else {
          window.YTM_AUDIO.setSleepTimer('off');
          showToast('Sleep Timer: Off');
        }
        if (backdrop.classList.contains('open')) renderDrawer(drawer, backdrop);
      }
    });
  }

  function mountUI() {
    if (document.getElementById('ytmd-theme-fab')) return;

    const drawer = el('div', { id: 'ytmd-drawer' });
    const backdrop = el(
      'div',
      {
        id: 'ytmd-drawer-backdrop',
        onClick: (e) => {
          if (e.target === backdrop) backdrop.classList.remove('open');
        },
      },
      [drawer]
    );

    const timerBadge = el('span', { className: 'ytmd-timer-badge' });
    const fab = el(
      'button',
      {
        id: 'ytmd-theme-fab',
        title: 'Open Horizon YT Music Studio (Alt+T)',
        onClick: () => {
          renderDrawer(drawer, backdrop);
          backdrop.classList.toggle('open');
        },
      },
      [el('span', { className: 'ytmd-dot' }), el('span', { textContent: 'Studio' }), timerBadge]
    );

    const npPanel = el('aside', { id: 'ytmd-now-playing-panel' }, [
      el('div', { className: 'ytmd-np-header' }, [
        el('span', { textContent: 'Now Playing' }),
        el('button', {
          className: 'ytmd-close-btn',
          textContent: '✕',
          title: 'Switch back to Default layout',
          onClick: () => {
            saveConfig({ layoutMode: 'default', zenMode: false });
            showToast('Layout: Default');
          },
        }),
      ]),
      el('div', { className: 'ytmd-np-art-wrap' }, [
        el('img', { className: 'ytmd-np-art', alt: 'Album Artwork' }),
      ]),
      el('div', {}, [
        el('div', { className: 'ytmd-np-title', textContent: 'Nothing Playing' }),
        el('div', { className: 'ytmd-np-artist', textContent: 'Pick a song to start listening' }),
      ]),
      el('div', { className: 'ytmd-np-actions' }, [
        el('button', {
          className: 'ytmd-chip',
          textContent: '♥ Like',
          onClick: () => {
            const likeBtn = document.querySelector(
              'ytmusic-player-bar like-button-view-model button, ytmusic-player-bar ytmusic-like-button-renderer #button-shape-like button, ytmusic-player-bar .like button, ytmusic-player-bar button[aria-label="Like"], ytmusic-player-bar button[aria-label*="like" i]'
            );
            if (likeBtn) {
              likeBtn.click();
              showToast('Toggled Like ♥');
            }
          },
        }),
        el('button', {
          className: 'ytmd-chip',
          textContent: '♫ Queue / Lyrics',
          onClick: () => {
            const toggleBtn = document.querySelector(
              'ytmusic-player-bar .toggle-player-page-button button, ytmusic-player-bar yt-icon-button.toggle-player-page-button, ytmusic-player-bar .toggle-player-page-button, ytmusic-player-bar button[aria-label*="player page" i]'
            );
            if (toggleBtn) toggleBtn.click();
          },
        }),
        el('button', {
          className: 'ytmd-chip',
          textContent: '⧉ Mini Player',
          onClick: () => {
            chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'openMiniPlayer' } });
            showToast('Opened Floating Mini Player');
          },
        }),
        el('button', {
          className: 'ytmd-chip',
          textContent: '⧉ Lyrics',
          onClick: () => {
            chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'openLyricsWindow' } });
            showToast('Opened Pop-out Synced Lyrics');
          },
        }),
        el('button', {
          className: 'ytmd-chip',
          textContent: '✦ Ambient',
          onClick: () => toggleAmbientMode(true),
        }),
        el('button', {
          className: 'ytmd-chip',
          textContent: '✦ Studio',
          onClick: () => {
            renderDrawer(drawer, backdrop);
            backdrop.classList.toggle('open');
          },
        }),
      ]),
      el('div', { className: 'ytmd-np-card' }, [
        el('div', { className: 'ytmd-np-card-title', textContent: 'Audio Engine' }),
        el('div', { className: 'ytmd-np-audio-info', textContent: 'EQ: Flat · Speed: 1.00×' }),
      ]),
      el('div', { className: 'ytmd-np-card' }, [
        el('div', { className: 'ytmd-np-card-title', style: { display: 'flex', alignItems: 'center' } }, [
          el('span', { textContent: 'Synced Lyrics' }),
          el('span', { className: 'ytmd-lyrics-badge', textContent: 'LRCLIB' }),
        ]),
        el('div', {
          className: 'ytmd-lyrics-source-row',
          style: { display: 'none', gap: '6px', marginBottom: '8px', flexWrap: 'wrap' },
        }),
        el('div', { className: 'ytmd-np-lyrics-box', textContent: 'Play a song to load synced lyrics.' }),
      ]),
    ]);

    const hideFab = el('button', {
      id: 'ytmd-hide-fab',
      textContent: '—',
      title: 'Hide to System Tray (Alt+H)',
      onClick: () => {
        chrome.runtime.sendMessage({ type: 'easyEffects', payload: { action: 'minimizeWindow' } });
      },
    });
    const panelFab = el('button', {
      id: 'ytmd-panel-fab',
      textContent: '◫',
      title: 'Toggle Now Playing Side Panel (Alt+P)',
      onClick: () => {
        const nextSpotify = config.layoutMode !== 'spotify';
        saveConfig({ layoutMode: nextSpotify ? 'spotify' : 'default', zenMode: false });
        showToast(nextSpotify ? 'Now Playing Panel: ON' : 'Now Playing Panel: OFF');
      },
    });
    const fabGroup = el('div', { id: 'ytmd-fab-group' }, [hideFab, panelFab, fab]);

    const ambientOverlay = el('div', { id: 'ytmd-ambient-overlay' }, [
      el('div', { id: 'ytmd-ambient-bg' }),
      el('button', {
        id: 'ytmd-ambient-exit',
        textContent: '✕ Exit Ambient (Esc)',
        onClick: () => toggleAmbientMode(false),
      }),
      el('div', { className: 'ytmd-ambient-content' }, [
        el('div', { className: 'ytmd-ambient-left' }, [
          el('img', { className: 'ytmd-ambient-art', alt: 'Album Artwork' }),
          el('div', { className: 'ytmd-ambient-title', textContent: 'Horizon YT Music' }),
          el('div', { className: 'ytmd-ambient-artist', textContent: 'Pick a song to start listening' }),
          el('div', { className: 'ytmd-ambient-prog-row' }, [
            el('span', { className: 'ytmd-ambient-elapsed', textContent: '0:00' }),
            (() => {
              let dragging = false;
              const seekFromEvent = (e) => {
                const track = e.currentTarget;
                const rect = track.getBoundingClientRect();
                if (!rect || rect.width <= 0) return;
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
                const { durSec } = getLivePlaybackTime(video);
                if (durSec > 0) {
                  const target = ratio * durSec;
                  window.dispatchEvent(new CustomEvent('ytmd-seek', { detail: target }));
                  const fill = track.querySelector('.ytmd-ambient-prog-fill');
                  if (fill) fill.style.width = `${(ratio * 100).toFixed(1)}%`;
                  const elap = track.parentElement?.querySelector('.ytmd-ambient-elapsed');
                  if (elap) elap.textContent = formatClock(target);
                }
              };
              return el(
                'div',
                {
                  className: 'ytmd-ambient-prog-track',
                  title: 'Click or drag to seek',
                  style: { cursor: 'pointer', padding: '5px 0', backgroundClip: 'content-box', height: '15px', boxSizing: 'border-box' },
                  onPointerdown: (e) => {
                    dragging = true;
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    seekFromEvent(e);
                  },
                  onPointermove: (e) => {
                    if (dragging) seekFromEvent(e);
                  },
                  onPointerup: () => {
                    dragging = false;
                  },
                },
                [el('div', { className: 'ytmd-ambient-prog-fill' })]
              );
            })(),
            el('span', { className: 'ytmd-ambient-duration', textContent: '0:00' }),
          ]),
          el('div', { className: 'ytmd-ambient-controls' }, [
            el('button', {
              className: 'ytmd-ambient-btn',
              textContent: '⏮',
              title: 'Previous',
              onClick: () => document.querySelector('ytmusic-player-bar .previous-button')?.click(),
            }),
            el('button', {
              className: 'ytmd-ambient-btn ytmd-ambient-btn-play',
              textContent: '▶',
              title: 'Play / Pause',
              onClick: () => {
                document.querySelector('#play-pause-button')?.click();
                setTimeout(updateAmbientOverlay, 150);
              },
            }),
            el('button', {
              className: 'ytmd-ambient-btn',
              textContent: '⏭',
              title: 'Next',
              onClick: () => document.querySelector('ytmusic-player-bar .next-button')?.click(),
            }),
            el('button', {
              className: 'ytmd-ambient-btn',
              textContent: '♥',
              title: 'Like Track',
              onClick: () => {
                const likeBtn = document.querySelector(
                  'ytmusic-player-bar like-button-view-model button, ytmusic-player-bar ytmusic-like-button-renderer #button-shape-like button, ytmusic-player-bar .like button'
                );
                if (likeBtn) {
                  likeBtn.click();
                  showToast('Toggled Like ♥');
                }
              },
            }),
          ]),
          el('canvas', { className: 'ytmd-ambient-spectrum' }),
        ]),
        el('div', { className: 'ytmd-ambient-lyrics' }),
      ]),
    ]);

    const cmdInput = el('input', {
      id: 'ytmd-cmd-input',
      type: 'text',
      placeholder: 'Type a command, theme, EQ preset, or action...',
      autocomplete: 'off',
      onInput: (e) => {
        cmdSelectedIdx = 0;
        renderCommandPaletteList(drawer, backdrop, e.target.value);
      },
      onKeydown: (e) => {
        const cmdList = document.getElementById('ytmd-cmd-list');
        const items = cmdList?._items || [];
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (items.length) {
            cmdSelectedIdx = (cmdSelectedIdx + 1) % items.length;
            renderCommandPaletteList(drawer, backdrop, cmdInput.value);
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (items.length) {
            cmdSelectedIdx = (cmdSelectedIdx - 1 + items.length) % items.length;
            renderCommandPaletteList(drawer, backdrop, cmdInput.value);
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const chosen = items[cmdSelectedIdx];
          if (chosen) {
            toggleCommandPalette(drawer, backdrop, false);
            chosen.run();
          }
        }
      },
    });

    const cmdBackdrop = el(
      'div',
      {
        id: 'ytmd-cmd-backdrop',
        onClick: (e) => {
          if (e.target === cmdBackdrop) toggleCommandPalette(drawer, backdrop, false);
        },
      },
      [
        el('div', { id: 'ytmd-cmd-modal' }, [
          el('div', { id: 'ytmd-cmd-input-wrap' }, [
            el('span', { textContent: '⌘', style: { color: '#38bdf8', fontSize: '16px', fontWeight: '700' } }),
            cmdInput,
            el('span', { textContent: 'ESC', className: 'ytmd-cmd-cat' }),
          ]),
          el('div', { id: 'ytmd-cmd-list' }),
          el('div', { className: 'ytmd-cmd-hint' }, [
            el('span', { textContent: '↑↓ Navigate · Enter Run · Esc Close' }),
            el('span', { textContent: 'Ctrl+K' }),
          ]),
        ]),
      ]
    );

    const remoteBar = el('div', { id: 'ytmd-remote-bar' });

    document.documentElement.appendChild(ambientOverlay);
    document.documentElement.appendChild(npPanel);
    document.documentElement.appendChild(fabGroup);
    document.documentElement.appendChild(remoteBar);
    document.documentElement.appendChild(backdrop);
    document.documentElement.appendChild(cmdBackdrop);
    updateNowPlayingPanel();
    setInterval(() => {
      highlightActiveLyricLine();
      applyProgressBarStyle();
      checkAndSkipSponsorSegment();
    }, 250);
    setInterval(pollPairedLanPeers, 1500);
    setTimeout(pollPairedLanPeers, 1200);

    if (window.YTM_AUDIO) {
      window.YTM_AUDIO.onSleepTimerChange((status) => {
        if (status.mode === 'off') {
          timerBadge.style.display = 'none';
          timerBadge.textContent = '';
        } else {
          timerBadge.style.display = 'inline-block';
          timerBadge.textContent = `⏱ ${status.label}`;
        }
      });
    }

    bindShortcuts(drawer, backdrop);
    startTrackWatcher();
    applyCustomFavicon();
    setInterval(applyCustomFavicon, 5000);
  }

  loadConfig();
  loadStats();
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', mountUI, { once: true });
  } else {
    mountUI();
  }
})();
