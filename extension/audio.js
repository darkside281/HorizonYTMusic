(() => {
  const EQ_FREQS = [60, 230, 910, 3600, 14000];
  const EQ_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'];

  const EQ_PRESETS = {
    flat: { name: 'Flat', gains: [0, 0, 0, 0, 0] },
    bass: { name: 'Bass Boost', gains: [7, 4.5, 0, 1, 2] },
    vocal: { name: 'Vocal Clarity', gains: [-2, 1.5, 4.5, 3.5, 1] },
    rock: { name: 'Rock', gains: [5, 2, -1, 3.5, 5] },
    electronic: { name: 'Electronic', gains: [6, 3, -1.5, 2.5, 5.5] },
    acoustic: { name: 'Acoustic', gains: [3, 2, 1, 2.5, 3] },
    custom: { name: 'Custom', gains: [0, 0, 0, 0, 0] },
  };

  let audioCtx = null;
  let hookedVideo = null;
  let filters = [];
  let compressorNode = null;
  let gainNode = null;
  let analyser = null;

  let currentAudioConfig = {
    eqPreset: 'flat',
    eqGains: [0, 0, 0, 0, 0],
    volumeBoost: 100,
    normalizeAudio: false,
    playbackSpeed: 1.0,
    visualizer: false,
    autoDismissStillListening: true,
  };

  // Visualizer state
  let vizCanvas = null;
  let vizCtx = null;
  let vizRafId = null;
  let vizData = null;

  // Sleep timer state
  let sleepMode = 'off'; // 'off' | 'minutes' | 'track'
  let sleepEndTime = 0;
  let sleepTrackSnapshot = '';
  let sleepInterval = null;
  let sleepListeners = [];

  function getVideo() {
    return document.querySelector('video.html5-main-video') || document.querySelector('video');
  }

  function ensureAudioGraph() {
    const video = getVideo();
    if (!video) return false;

    if (hookedVideo === video && audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return true;
    }

    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!audioCtx) audioCtx = new AudioContextClass();

      const source = audioCtx.createMediaElementSource(video);
      filters = EQ_FREQS.map((freq, idx) => {
        const filter = audioCtx.createBiquadFilter();
        filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.0;
        filter.gain.value = currentAudioConfig.eqGains[idx] || 0;
        return filter;
      });

      compressorNode = audioCtx.createDynamicsCompressor();
      applyCompressorParams();

      gainNode = audioCtx.createGain();
      applyGainParams();

      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;
      vizData = new Uint8Array(analyser.frequencyBinCount);

      let node = source;
      for (const f of filters) {
        node.connect(f);
        node = f;
      }
      node.connect(compressorNode);
      compressorNode.connect(gainNode);
      gainNode.connect(analyser);
      analyser.connect(audioCtx.destination);

      hookedVideo = video;
      video.addEventListener('play', () => {
        if (audioCtx && audioCtx.state === 'suspended') {
          audioCtx.resume().catch(() => {});
        }
        applyPlaybackSpeed();
        if (currentAudioConfig.visualizer) startVisualizerLoop();
      });

      return true;
    } catch {
      return false;
    }
  }

  function applyCompressorParams() {
    if (!compressorNode) return;
    if (currentAudioConfig.normalizeAudio) {
      compressorNode.threshold.value = -22;
      compressorNode.knee.value = 24;
      compressorNode.ratio.value = 4.5;
      compressorNode.attack.value = 0.008;
      compressorNode.release.value = 0.25;
    } else {
      compressorNode.threshold.value = 0;
      compressorNode.knee.value = 0;
      compressorNode.ratio.value = 1;
      compressorNode.attack.value = 0.003;
      compressorNode.release.value = 0.25;
    }
  }

  function applyGainParams() {
    if (!gainNode) return;
    const boost = Math.max(50, Math.min(200, Number(currentAudioConfig.volumeBoost) || 100));
    const makeup = currentAudioConfig.normalizeAudio ? 1.18 : 1.0;
    gainNode.gain.value = (boost / 100) * makeup;
  }

  function needsAudioGraph(cfg) {
    const hasEq = Array.isArray(cfg.eqGains) && cfg.eqGains.some((g) => Math.abs(g) > 0.05);
    const hasBoost = (cfg.volumeBoost || 100) !== 100;
    return hasEq || hasBoost || !!cfg.normalizeAudio || !!cfg.visualizer;
  }

  function applyPlaybackSpeed() {
    const video = getVideo();
    if (!video) return;
    const rate = Math.max(0.5, Math.min(2.0, Number(currentAudioConfig.playbackSpeed) || 1.0));
    video.preservesPitch = true;
    if (Math.abs(video.playbackRate - rate) > 0.01) {
      video.playbackRate = rate;
    }
  }

  function applyAudioConfig(cfg) {
    currentAudioConfig = { ...currentAudioConfig, ...cfg };
    applyPlaybackSpeed();

    if (needsAudioGraph(currentAudioConfig)) {
      ensureAudioGraph();
    }

    if (filters.length === EQ_FREQS.length && Array.isArray(currentAudioConfig.eqGains)) {
      filters.forEach((f, idx) => {
        f.gain.value = Number(currentAudioConfig.eqGains[idx]) || 0;
      });
    }

    applyCompressorParams();
    applyGainParams();

    if (currentAudioConfig.visualizer) {
      mountVisualizerCanvas();
      startVisualizerLoop();
    } else {
      stopVisualizerLoop();
      if (vizCanvas) vizCanvas.style.display = 'none';
    }
  }

  function mountVisualizerCanvas() {
    if (vizCanvas && document.documentElement.contains(vizCanvas)) {
      vizCanvas.style.display = 'block';
      return;
    }
    vizCanvas = document.createElement('canvas');
    vizCanvas.id = 'ytmd-visualizer';
    vizCtx = vizCanvas.getContext('2d');
    document.documentElement.appendChild(vizCanvas);
  }

  function getAccentColorString() {
    const val = getComputedStyle(document.documentElement).getPropertyValue('--ytmd-accent').trim();
    return val || '#8a4fff';
  }

  function startVisualizerLoop() {
    if (vizRafId) return;
    mountVisualizerCanvas();

    const draw = () => {
      if (!currentAudioConfig.visualizer) {
        vizRafId = null;
        return;
      }
      vizRafId = requestAnimationFrame(draw);

      if (!vizCanvas || !vizCtx) return;
      const dpr = window.devicePixelRatio || 1;
      const width = window.innerWidth;
      const height = 34;
      if (vizCanvas.width !== Math.floor(width * dpr) || vizCanvas.height !== Math.floor(height * dpr)) {
        vizCanvas.width = Math.floor(width * dpr);
        vizCanvas.height = Math.floor(height * dpr);
      }

      vizCtx.save();
      vizCtx.scale(dpr, dpr);
      vizCtx.clearRect(0, 0, width, height);

      const video = getVideo();
      if (!analyser || !vizData || !video || video.paused) {
        vizCtx.restore();
        return;
      }

      analyser.getByteFrequencyData(vizData);
      const barCount = Math.min(56, vizData.length);
      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);
      const accent = getAccentColorString();

      vizCtx.fillStyle = accent;
      vizCtx.globalAlpha = 0.72;

      for (let i = 0; i < barCount; i++) {
        const value = vizData[i] / 255;
        const barH = Math.max(2, value * (height - 4));
        const x = i * (barWidth + gap);
        const y = height - barH;
        vizCtx.beginPath();
        if (vizCtx.roundRect) {
          vizCtx.roundRect(x, y, barWidth, barH, [3, 3, 0, 0]);
        } else {
          vizCtx.rect(x, y, barWidth, barH);
        }
        vizCtx.fill();
      }
      vizCtx.restore();
    };

    vizRafId = requestAnimationFrame(draw);
  }

  function stopVisualizerLoop() {
    if (vizRafId) {
      cancelAnimationFrame(vizRafId);
      vizRafId = null;
    }
    if (vizCtx && vizCanvas) {
      vizCtx.clearRect(0, 0, vizCanvas.width, vizCanvas.height);
    }
  }

  // Sleep Timer
  function getCurrentTrackTitle() {
    const titleEl = document.querySelector('ytmusic-player-bar .title');
    return titleEl ? titleEl.textContent.trim() : '';
  }

  function notifySleepListeners() {
    const status = getSleepTimerStatus();
    for (const fn of sleepListeners) {
      try {
        fn(status);
      } catch {}
    }
  }

  function pausePlayback() {
    const video = getVideo();
    if (video && !video.paused) {
      video.pause();
    } else {
      const btn = document.querySelector('#play-pause-button');
      if (btn && btn.getAttribute('aria-label')?.toLowerCase().includes('pause')) {
        btn.click();
      }
    }
  }

  function setSleepTimer(mode, minutes = 0) {
    if (sleepInterval) {
      clearInterval(sleepInterval);
      sleepInterval = null;
    }

    sleepMode = mode;
    if (mode === 'off') {
      sleepEndTime = 0;
      sleepTrackSnapshot = '';
      notifySleepListeners();
      return;
    }

    if (mode === 'minutes') {
      sleepEndTime = Date.now() + minutes * 60 * 1000;
      sleepInterval = setInterval(() => {
        if (Date.now() >= sleepEndTime) {
          pausePlayback();
          setSleepTimer('off');
        } else {
          notifySleepListeners();
        }
      }, 1000);
    } else if (mode === 'track') {
      sleepTrackSnapshot = getCurrentTrackTitle();
      sleepInterval = setInterval(() => {
        const nowTitle = getCurrentTrackTitle();
        if (sleepTrackSnapshot && nowTitle && nowTitle !== sleepTrackSnapshot) {
          pausePlayback();
          setSleepTimer('off');
        }
      }, 1000);
    }

    notifySleepListeners();
  }

  function getSleepTimerStatus() {
    if (sleepMode === 'minutes') {
      const remainingSec = Math.max(0, Math.ceil((sleepEndTime - Date.now()) / 1000));
      const m = Math.floor(remainingSec / 60);
      const s = String(remainingSec % 60).padStart(2, '0');
      return { mode: 'minutes', remainingSec, label: `${m}:${s}` };
    }
    if (sleepMode === 'track') {
      return { mode: 'track', remainingSec: 0, label: 'End of track' };
    }
    return { mode: 'off', remainingSec: 0, label: '' };
  }

  function onSleepTimerChange(fn) {
    sleepListeners.push(fn);
  }

  // Auto-dismiss "Still listening?" dialog
  function startStillListeningWatcher() {
    setInterval(() => {
      if (!currentAudioConfig.autoDismissStillListening) return;
      const youThere = document.querySelector('ytmusic-you-there-renderer');
      if (youThere) {
        const confirmBtn = youThere.querySelector('yt-button-renderer button, button');
        if (confirmBtn) confirmBtn.click();
      }
      // Also handle generic confirm dialog if visible
      const dialog = document.querySelector('tp-yt-paper-dialog:not([aria-hidden="true"])');
      if (dialog && /still listening|continue watching|video paused/i.test(dialog.textContent || '')) {
        const yesBtn = dialog.querySelector('#confirm-button button, yt-button-renderer#confirm-button, button');
        if (yesBtn) yesBtn.click();
      }
      // Keep playback speed enforced across track transitions
      if (Math.abs((currentAudioConfig.playbackSpeed || 1.0) - 1.0) > 0.01) {
        applyPlaybackSpeed();
      }
    }, 2000);
  }

  // Resume AudioContext on first user interaction
  window.addEventListener(
    'click',
    () => {
      if (needsAudioGraph(currentAudioConfig)) {
        ensureAudioGraph();
      }
    },
    { passive: true }
  );

  startStillListeningWatcher();

  function getSpectrumSample() {
    const video = getVideo();
    if (!video || video.paused || video.ended) return null;
    if (!analyser) {
      if (!ensureAudioGraph() || !analyser) return null;
    }
    if (!vizData || vizData.length !== analyser.frequencyBinCount) {
      vizData = new Uint8Array(analyser.frequencyBinCount);
    }
    analyser.getByteFrequencyData(vizData);
    // Low-end bass energy (first 6 bins) + overall energy
    let bassSum = 0;
    const bassBins = Math.min(6, vizData.length);
    for (let i = 0; i < bassBins; i++) bassSum += vizData[i];
    const bass = bassBins > 0 ? bassSum / (bassBins * 255) : 0;

    let totalSum = 0;
    for (let i = 0; i < vizData.length; i++) totalSum += vizData[i];
    const energy = vizData.length > 0 ? totalSum / (vizData.length * 255) : 0;

    return { bass, energy, bins: vizData };
  }

  window.YTM_AUDIO = {
    EQ_FREQS,
    EQ_LABELS,
    EQ_PRESETS,
    applyAudioConfig,
    setSleepTimer,
    getSleepTimerStatus,
    onSleepTimerChange,
    getSpectrumSample,
  };
})();
