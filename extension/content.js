(() => {
  const DEFAULT_CONFIG = {
    theme: 'horizon-aurora',
    layoutMode: 'default',
    customCss: '',
    hideUpgrade: true,
    zenMode: false,
    enhancedLyrics: true,
    customAccentEnabled: false,
    customAccentColor: '#ff4e6a',
    glassBlur: 22,
    tintAlpha: 28,
    uiScale: 100,
    eqPreset: 'flat',
    eqGains: [0, 0, 0, 0, 0],
    volumeBoost: 100,
    normalizeAudio: false,
    playbackSpeed: 1.0,
    visualizer: false,
    autoDismissStillListening: true,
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
    ensureStyleTag('ytmd-options-style').textContent = featureChunks.join('\n');

    updateNowPlayingPanel();

    ensureStyleTag('ytmd-custom-style').textContent = config.customCss || '';

    if (window.YTM_AUDIO) {
      window.YTM_AUDIO.applyAudioConfig({
        eqPreset: config.eqPreset,
        eqGains: config.eqGains,
        volumeBoost: config.volumeBoost,
        normalizeAudio: config.normalizeAudio,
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

  function updateNowPlayingPanel() {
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

    const info = getNowPlayingInfo();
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
    if (artistEl) artistEl.textContent = info.artist || 'Pick a song to start listening';
    if (audioInfoEl) {
      const eeText = easyEffectsState?.running
        ? `EasyEffects: ${easyEffectsState.bypassed ? 'Bypassed' : easyEffectsState.activePreset || 'Active'}`
        : `EQ: ${config.eqPreset || 'Flat'} · Speed: ${Number(config.playbackSpeed || 1).toFixed(2)}×`;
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

    const info = getNowPlayingInfo();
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
    if (artist) artist.textContent = info.artist || 'Pick a song to start listening';

    const video = document.querySelector('video.html5-main-video') || document.querySelector('video');
    const playing = !!(video && !video.paused && !video.ended);
    if (playBtn) playBtn.textContent = playing ? '⏸' : '▶';

    const { posSec: cur, durSec: total } = getLivePlaybackTime(video);
    if (elap) elap.textContent = formatClock(cur);
    if (dur) dur.textContent = formatClock(total);
    if (fill) fill.style.width = total > 0 ? `${Math.min(100, (cur / total) * 100).toFixed(1)}%` : '0%';

    if (lyricsBox) {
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
  }

  function toggleAmbientMode(forceState) {
    const overlay = document.getElementById('ytmd-ambient-overlay');
    if (!overlay) return;
    const open = typeof forceState === 'boolean' ? forceState : !overlay.classList.contains('open');
    overlay.classList.toggle('open', open);
    if (open) updateAmbientOverlay();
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

    // EasyEffects (PipeWire) Integration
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

    if (!easyEffectsState && !easyEffectsLoading) {
      easyEffectsLoading = true;
      queryEasyEffects({ action: 'status' }).then(() => {
        easyEffectsLoading = false;
        rerender();
      });
    }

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
                if (config.autoFlattenBrowserEq) {
                  await saveConfig({ eqPreset: 'flat', eqGains: [0, 0, 0, 0, 0] });
                }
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

      eeSection.appendChild(
        makeToggle('Auto-flatten browser EQ when using EasyEffects', config.autoFlattenBrowserEq, (checked) =>
          saveConfig({ autoFlattenBrowserEq: checked })
        )
      );
    }

    container.appendChild(eeSection);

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

    // Equalizer
    if (audio) {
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

    // Volume Booster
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
      makeToggle('Enhanced Lyrics View (Centered & Larger)', config.enhancedLyrics, (checked) =>
        saveConfig({ enhancedLyrics: checked })
      ),
      makeToggle('Hide Upgrade / Promo Banners', config.hideUpgrade, (checked) =>
        saveConfig({ hideUpgrade: checked })
      ),
    ]);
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
    else if (activeTab === 'about') renderAboutTab(body, rerender);

    drawer.appendChild(body);
  }

  function bindShortcuts(drawer, backdrop) {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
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
            el('div', { className: 'ytmd-ambient-prog-track' }, [
              el('div', { className: 'ytmd-ambient-prog-fill' }),
            ]),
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
        ]),
        el('div', { className: 'ytmd-ambient-lyrics' }),
      ]),
    ]);

    document.documentElement.appendChild(ambientOverlay);
    document.documentElement.appendChild(npPanel);
    document.documentElement.appendChild(fabGroup);
    document.documentElement.appendChild(backdrop);
    updateNowPlayingPanel();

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
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', mountUI, { once: true });
  } else {
    mountUI();
  }
})();
