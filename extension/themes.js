(() => {
  const BASE_CSS = `
    :root {
      --ytmd-bar-bg: rgba(15, 15, 20, 0.92);
      --ytmd-bar-fg: #f1f5f9;
      --ytmd-bar-muted: #94a3b8;
      --ytmd-bar-border: rgba(255, 255, 255, 0.1);
      --ytmd-accent: #ff4e6a;
      --ytmd-accent-soft: rgba(255, 78, 106, 0.18);
      --ytmd-panel-bg: rgba(16, 16, 22, 0.95);
      --ytmd-card-bg: rgba(255, 255, 255, 0.055);
      --ytmd-album-r: 138;
      --ytmd-album-g: 79;
      --ytmd-album-b: 255;
      --ytmd-blur: 22px;
      --ytmd-tint-alpha: 0.28;
    }

    /* Live Audio Visualizer Canvas */
    #ytmd-visualizer {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 72px;
      width: 100vw;
      height: 34px;
      pointer-events: none;
      z-index: 2147483635;
      display: none;
    }

    /* Floating Studio & Panel Pill Bar */
    #ytmd-fab-group {
      position: fixed;
      right: 18px;
      bottom: 88px;
      z-index: 2147483640;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    #ytmd-fab-group.docked {
      position: static !important;
      right: auto !important;
      bottom: auto !important;
      z-index: auto !important;
      margin-right: 10px;
      flex-shrink: 0;
    }

    #ytmd-fab-group.docked #ytmd-hide-fab,
    #ytmd-fab-group.docked #ytmd-panel-fab,
    #ytmd-fab-group.docked #ytmd-theme-fab {
      height: 32px;
      box-shadow: none;
      opacity: 0.92;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.14);
    }

    #ytmd-fab-group.docked #ytmd-hide-fab:hover,
    #ytmd-fab-group.docked #ytmd-panel-fab:hover,
    #ytmd-fab-group.docked #ytmd-theme-fab:hover {
      background: rgba(255, 255, 255, 0.16);
      border-color: var(--ytmd-accent);
      transform: none;
    }

    #ytmd-hide-fab,
    #ytmd-panel-fab,
    #ytmd-theme-fab {
      height: 34px;
      padding: 0 13px;
      border-radius: 999px;
      background: var(--ytmd-panel-bg);
      color: var(--ytmd-bar-fg);
      border: 1px solid var(--ytmd-bar-border);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12.5px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      cursor: pointer;
      opacity: 0.82;
      transition: opacity 0.18s ease, transform 0.18s ease, border-color 0.25s ease, background 0.18s ease;
    }

    #ytmd-hide-fab,
    #ytmd-panel-fab {
      padding: 0 11px;
      font-size: 14px;
    }

    #ytmd-panel-fab.active {
      border-color: var(--ytmd-accent);
      background: var(--ytmd-accent-soft);
    }

    #ytmd-hide-fab:hover,
    #ytmd-panel-fab:hover,
    #ytmd-theme-fab:hover {
      opacity: 1;
      transform: translateY(-2px);
      border-color: var(--ytmd-accent);
    }

    #ytmd-theme-fab .ytmd-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--ytmd-accent);
      box-shadow: 0 0 10px var(--ytmd-accent);
      transition: background 0.35s ease, box-shadow 0.35s ease;
    }

    #ytmd-theme-fab .ytmd-timer-badge {
      font-size: 11px;
      padding: 2px 6px;
      border-radius: 999px;
      background: var(--ytmd-accent-soft);
      color: var(--ytmd-bar-fg);
      display: none;
    }

    /* Slide-Over Studio Drawer */
    #ytmd-drawer-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.48);
      backdrop-filter: blur(4px);
      z-index: 2147483641;
      display: none;
      justify-content: flex-end;
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    #ytmd-drawer-backdrop.open {
      display: flex;
    }

    #ytmd-drawer {
      width: 400px;
      max-width: 94vw;
      height: 100%;
      background: var(--ytmd-panel-bg);
      color: var(--ytmd-bar-fg);
      border-left: 1px solid var(--ytmd-bar-border);
      backdrop-filter: blur(26px);
      padding: 18px 20px 24px;
      box-sizing: border-box;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 16px;
      box-shadow: -12px 0 40px rgba(0, 0, 0, 0.6);
    }

    .ytmd-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .ytmd-header h2 {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }

    .ytmd-close-btn {
      background: rgba(255, 255, 255, 0.08);
      border: none;
      color: var(--ytmd-bar-fg);
      width: 28px;
      height: 28px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 13px;
    }

    .ytmd-close-btn:hover {
      background: rgba(255, 255, 255, 0.16);
    }

    /* Navigation Tabs */
    .ytmd-tabs {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 4px;
      background: rgba(0, 0, 0, 0.25);
      padding: 4px;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.06);
    }

    .ytmd-tab-btn {
      background: transparent;
      border: none;
      color: var(--ytmd-bar-muted);
      padding: 7px 4px;
      border-radius: 8px;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
    }

    .ytmd-about-hero {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 14px;
      background: var(--ytmd-card-bg);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 14px;
    }

    .ytmd-about-icon {
      width: 56px;
      height: 56px;
      border-radius: 14px;
      flex-shrink: 0;
      box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45);
    }

    .ytmd-about-name {
      font-size: 15.5px;
      font-weight: 700;
      color: var(--ytmd-bar-fg);
    }

    .ytmd-about-ver {
      display: inline-block;
      margin-top: 3px;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--ytmd-accent-soft);
      color: var(--ytmd-bar-fg);
    }

    .ytmd-tab-btn:hover {
      color: var(--ytmd-bar-fg);
    }

    .ytmd-tab-btn.active {
      background: var(--ytmd-accent);
      color: #0b0b0f;
    }

    .ytmd-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .ytmd-section-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--ytmd-bar-muted);
      font-weight: 650;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .ytmd-theme-grid {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .ytmd-theme-card {
      background: var(--ytmd-card-bg);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 12px;
      padding: 11px 13px;
      cursor: pointer;
      text-align: left;
      color: var(--ytmd-bar-fg);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      transition: transform 0.12s ease, border-color 0.15s ease, background 0.15s ease;
    }

    .ytmd-theme-card:hover {
      background: rgba(255, 255, 255, 0.09);
      transform: translateY(-1px);
    }

    .ytmd-theme-card.active {
      border-color: var(--ytmd-accent);
      background: var(--ytmd-accent-soft);
    }

    .ytmd-theme-card-title {
      font-size: 13.5px;
      font-weight: 600;
      margin-bottom: 2px;
    }

    .ytmd-theme-card-desc {
      font-size: 11.5px;
      color: var(--ytmd-bar-muted);
      line-height: 1.3;
    }

    .ytmd-swatches {
      display: flex;
      gap: 4px;
      flex-shrink: 0;
    }

    .ytmd-swatch {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.22);
    }

    .ytmd-toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 12px;
      background: var(--ytmd-card-bg);
      border-radius: 10px;
      font-size: 13px;
      cursor: pointer;
    }

    .ytmd-toggle-row input[type="checkbox"] {
      accent-color: var(--ytmd-accent);
      width: 16px;
      height: 16px;
      cursor: pointer;
    }

    .ytmd-slider-card {
      background: var(--ytmd-card-bg);
      border-radius: 11px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .ytmd-slider-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12.5px;
      font-weight: 500;
    }

    .ytmd-slider-value {
      font-family: "JetBrains Mono", monospace;
      font-size: 12px;
      color: var(--ytmd-accent);
      font-weight: 600;
    }

    .ytmd-range {
      width: 100%;
      accent-color: var(--ytmd-accent);
      cursor: pointer;
    }

    .ytmd-chip-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .ytmd-chip {
      background: var(--ytmd-card-bg);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: var(--ytmd-bar-fg);
      border-radius: 999px;
      padding: 5px 11px;
      font-size: 12px;
      font-weight: 550;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
    }

    .ytmd-chip:hover {
      background: rgba(255, 255, 255, 0.12);
    }

    .ytmd-chip.active {
      background: var(--ytmd-accent);
      color: #0b0b0f;
      border-color: var(--ytmd-accent);
    }

    .ytmd-eq-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 8px;
      background: var(--ytmd-card-bg);
      border-radius: 12px;
      padding: 12px 10px;
    }

    .ytmd-eq-band {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      color: var(--ytmd-bar-muted);
    }

    .ytmd-eq-band input[type="range"] {
      writing-mode: vertical-lr;
      direction: rtl;
      height: 92px;
      width: 18px;
      accent-color: var(--ytmd-accent);
      cursor: pointer;
    }

    .ytmd-eq-db {
      font-family: "JetBrains Mono", monospace;
      font-size: 10.5px;
      color: var(--ytmd-bar-fg);
    }

    .ytmd-color-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 12px;
      background: var(--ytmd-card-bg);
      border-radius: 10px;
      font-size: 13px;
    }

    .ytmd-color-controls {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .ytmd-color-input {
      width: 32px;
      height: 24px;
      border: none;
      border-radius: 6px;
      background: transparent;
      cursor: pointer;
      padding: 0;
    }

    .ytmd-shortcut-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .ytmd-shortcut-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 12px;
      background: var(--ytmd-card-bg);
      border-radius: 9px;
      font-size: 12.5px;
    }

    .ytmd-kbd {
      font-family: "JetBrains Mono", monospace;
      font-size: 11px;
      padding: 3px 7px;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.1);
      border: 1px solid rgba(255, 255, 255, 0.16);
      color: var(--ytmd-bar-fg);
    }

    #ytmd-custom-css {
      width: 100%;
      min-height: 110px;
      background: rgba(0, 0, 0, 0.35);
      color: #e2e8f0;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 10px;
      padding: 10px;
      box-sizing: border-box;
      font-family: "JetBrains Mono", "Fira Code", monospace;
      font-size: 12px;
      resize: vertical;
    }

    .ytmd-apply-btn {
      width: 100%;
      padding: 9px 14px;
      border-radius: 9px;
      border: none;
      background: var(--ytmd-accent);
      color: #0b0b0f;
      font-weight: 650;
      font-size: 13px;
      cursor: pointer;
    }

    /* Right Now-Playing Sidebar (Spotify 3-Pane Layout) */
    #ytmd-now-playing-panel {
      position: fixed;
      top: 72px;
      right: 8px;
      bottom: 84px;
      width: 300px;
      background: var(--ytmd-panel-bg);
      border: 1px solid var(--ytmd-bar-border);
      border-radius: 12px;
      padding: 16px;
      box-sizing: border-box;
      display: none;
      flex-direction: column;
      gap: 14px;
      z-index: 200;
      overflow-y: auto;
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: var(--ytmd-bar-fg);
      backdrop-filter: blur(var(--ytmd-blur));
      -webkit-backdrop-filter: blur(var(--ytmd-blur));
    }

    #ytmd-now-playing-panel.visible {
      display: flex;
    }

    .ytmd-np-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 13px;
      font-weight: 700;
      color: var(--ytmd-bar-fg);
    }

    .ytmd-np-art-wrap {
      width: 100%;
      aspect-ratio: 1 / 1;
      border-radius: 12px;
      overflow: hidden;
      background: rgba(255, 255, 255, 0.05);
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
      flex-shrink: 0;
    }

    .ytmd-np-art {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .ytmd-np-title {
      font-size: 18px;
      font-weight: 700;
      line-height: 1.25;
      color: var(--ytmd-bar-fg);
      word-break: break-word;
    }

    .ytmd-np-artist {
      font-size: 13.5px;
      color: var(--ytmd-bar-muted);
      line-height: 1.35;
      margin-top: 3px;
    }

    .ytmd-np-actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    .ytmd-np-card {
      background: var(--ytmd-card-bg);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 10px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12.5px;
      color: var(--ytmd-bar-muted);
    }

    .ytmd-np-card-title {
      font-size: 12px;
      font-weight: 700;
      color: var(--ytmd-bar-fg);
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    /* Ambient / Second-Monitor Fullscreen Overlay */
    #ytmd-ambient-overlay {
      position: fixed;
      inset: 0;
      z-index: 2147483630;
      display: none;
      align-items: center;
      justify-content: center;
      background: #070913;
      color: #f8fafc;
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      overflow: hidden;
    }

    #ytmd-ambient-overlay.open {
      display: flex;
    }

    #ytmd-ambient-bg {
      position: absolute;
      inset: -60px;
      background-size: cover;
      background-position: center;
      filter: blur(52px) brightness(0.36) saturate(1.45);
      transform: scale(1.12);
      transition: background-image 0.8s ease;
    }

    #ytmd-ambient-exit {
      position: absolute;
      top: 22px;
      right: 26px;
      z-index: 3;
      background: rgba(15, 23, 42, 0.72);
      color: #f8fafc;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 999px;
      padding: 8px 16px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      backdrop-filter: blur(16px);
    }

    #ytmd-ambient-exit:hover {
      background: rgba(255, 255, 255, 0.18);
    }

    .ytmd-ambient-content {
      position: relative;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 56px;
      max-width: 1180px;
      width: 90vw;
      padding: 24px;
      box-sizing: border-box;
    }

    .ytmd-ambient-left {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      max-width: 440px;
      width: 100%;
    }

    .ytmd-ambient-art {
      width: min(340px, 44vh);
      height: min(340px, 44vh);
      border-radius: 22px;
      object-fit: cover;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.14);
      margin-bottom: 24px;
    }

    .ytmd-ambient-title {
      font-size: clamp(22px, 3vw, 32px);
      font-weight: 750;
      line-height: 1.2;
      letter-spacing: -0.02em;
      color: #ffffff;
      margin-bottom: 8px;
    }

    .ytmd-ambient-artist {
      font-size: clamp(14px, 1.6vw, 18px);
      color: rgba(241, 245, 249, 0.78);
      margin-bottom: 22px;
    }

    .ytmd-ambient-prog-row {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 20px;
      font-family: "JetBrains Mono", monospace;
      font-size: 12px;
      color: rgba(226, 232, 240, 0.75);
    }

    .ytmd-ambient-prog-track {
      flex: 1;
      height: 5px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.16);
      overflow: hidden;
    }

    .ytmd-ambient-prog-fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: linear-gradient(90deg, #2DD4BF, #38BDF8, #A855F7);
      transition: width 0.35s linear;
    }

    .ytmd-ambient-controls {
      display: flex;
      align-items: center;
      gap: 16px;
    }

    .ytmd-ambient-btn {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.1);
      color: #ffffff;
      font-size: 17px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(12px);
      transition: transform 0.14s ease, background 0.14s ease;
    }

    .ytmd-ambient-btn:hover {
      transform: scale(1.07);
      background: rgba(255, 255, 255, 0.22);
    }

    .ytmd-ambient-btn-play {
      width: 56px;
      height: 56px;
      background: #ffffff;
      color: #090d1c;
      font-size: 20px;
      border: none;
    }

    .ytmd-ambient-btn-play:hover {
      background: #e2e8f0;
    }

    .ytmd-ambient-lyrics {
      flex: 1;
      max-width: 520px;
      max-height: 70vh;
      overflow-y: auto;
      padding: 18px 22px;
      border-radius: 18px;
      background: rgba(9, 13, 28, 0.42);
      border: 1px solid rgba(255, 255, 255, 0.1);
      backdrop-filter: blur(18px);
      font-size: 20px;
      line-height: 1.75;
      color: rgba(248, 250, 252, 0.92);
      white-space: pre-wrap;
      display: none;
    }

    .ytmd-ambient-lyrics.has-lyrics {
      display: block;
    }

    #ytmd-ambient-overlay.open ~ #ytmd-fab-group,
    #ytmd-ambient-overlay.open ~ #ytmd-remote-bar {
      display: none !important;
    }

    /* Horizon Connect Floating Remote Bar */
    #ytmd-remote-bar {
      position: fixed;
      left: 50%;
      bottom: 84px;
      transform: translateX(-50%);
      z-index: 2147483636;
      display: none;
      align-items: center;
      gap: 12px;
      padding: 8px 14px;
      min-width: 360px;
      max-width: min(640px, 92vw);
      border-radius: 16px;
      background: var(--ytmd-panel-bg);
      border: 1px solid var(--ytmd-accent);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.55), 0 0 0 1px var(--ytmd-accent-soft);
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: var(--ytmd-bar-fg);
    }

    #ytmd-remote-bar.visible {
      display: flex;
    }

    #ytmd-remote-bar.minimized {
      min-width: 0;
      padding: 6px 12px;
      gap: 8px;
    }

    .ytmd-rb-art {
      width: 40px;
      height: 40px;
      border-radius: 8px;
      object-fit: cover;
      flex-shrink: 0;
      background: rgba(255, 255, 255, 0.08);
    }

    .ytmd-rb-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .ytmd-rb-device {
      font-size: 10px;
      font-weight: 750;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--ytmd-accent);
    }

    .ytmd-rb-track {
      font-size: 12.5px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .ytmd-rb-seek-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 10px;
      font-family: "JetBrains Mono", monospace;
      color: var(--ytmd-bar-muted);
    }

    .ytmd-rb-seek {
      flex: 1;
      height: 4px;
      accent-color: var(--ytmd-accent);
      cursor: pointer;
    }

    .ytmd-ambient-spectrum {
      width: 100%;
      max-width: 340px;
      height: 44px;
      margin-top: 10px;
      display: block;
      opacity: 0.92;
    }

    /* Stylized Band / Artist Clearlogos */
    .ytmd-artist-banner-logo {
      max-height: 74px;
      max-width: 340px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      margin: -18px 0 14px 0;
      align-self: flex-start;
      filter: drop-shadow(0 4px 18px rgba(0, 0, 0, 0.72));
    }

    .ytmd-np-artist-wrap {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-top: 3px;
    }

    .ytmd-np-artist-logo {
      max-height: 26px;
      max-width: 185px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.55));
    }

    .ytmd-ambient-artist-logo {
      max-height: 42px;
      max-width: 280px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      margin: 4px auto 0;
      filter: drop-shadow(0 4px 14px rgba(0, 0, 0, 0.65));
    }

    /* Private Wrapped Stats Tab */
    .ytmd-stats-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }

    .ytmd-stat-card {
      padding: 10px 10px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.09);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .ytmd-stat-value {
      font-size: 16px;
      font-weight: 800;
      background: linear-gradient(90deg, #2dd4bf, #38bdf8, #a855f7);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .ytmd-stat-label {
      font-size: 10.5px;
      color: #94a3b8;
      font-weight: 600;
    }

    .ytmd-stat-row {
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 8px 10px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.07);
    }

    .ytmd-stat-row-top {
      display: flex;
      align-items: center;
      gap: 9px;
    }

    .ytmd-stat-thumb {
      width: 32px;
      height: 32px;
      border-radius: 7px;
      object-fit: cover;
      flex-shrink: 0;
      background: rgba(255, 255, 255, 0.08);
    }

    .ytmd-stat-bar-track {
      height: 4px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
    }

    .ytmd-stat-bar-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #2dd4bf, #38bdf8, #a855f7);
    }

    /* Live Synced Lyrics (LRCLIB) */
    .ytmd-sync-line {
      padding: 6px 10px;
      border-radius: 10px;
      color: rgba(248, 250, 252, 0.42);
      cursor: pointer;
      transition: color 0.22s ease, transform 0.22s ease, background 0.22s ease;
      line-height: 1.45;
      white-space: normal;
    }

    .ytmd-sync-line:hover {
      color: rgba(248, 250, 252, 0.8);
      background: rgba(255, 255, 255, 0.06);
    }

    .ytmd-sync-line.past {
      color: rgba(248, 250, 252, 0.56);
    }

    .ytmd-sync-line.active {
      color: var(--ytmd-bar-fg, #ffffff);
      font-weight: 700;
      transform: scale(1.02);
      transform-origin: left center;
      background: linear-gradient(90deg, var(--ytmd-accent-soft), transparent);
      border-left: 2px solid var(--ytmd-accent);
      text-shadow: 0 0 16px var(--ytmd-accent-soft);
    }

    .ytmd-np-lyrics-box {
      max-height: 210px;
      overflow-y: auto;
      overflow-x: hidden;
      font-size: 12.5px;
      line-height: 1.5;
      color: rgba(248, 250, 252, 0.65);
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding-right: 4px;
    }

    .ytmd-np-lyrics-box .ytmd-sync-line {
      padding: 4px 8px;
      font-size: 12.5px;
    }

    .ytmd-np-lyrics-box .ytmd-sync-line.active {
      font-size: 13px;
    }

    .ytmd-lyrics-badge {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--ytmd-accent);
      background: var(--ytmd-accent-soft);
      border: 1px solid var(--ytmd-accent);
      border-radius: 999px;
      padding: 2px 7px;
      margin-left: auto;
    }

    /* Command Palette (Ctrl+K) */
    #ytmd-cmd-backdrop {
      position: fixed;
      inset: 0;
      z-index: 100001;
      background: rgba(4, 7, 18, 0.62);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      display: none;
      align-items: flex-start;
      justify-content: center;
      padding-top: 12vh;
      font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
    }

    #ytmd-cmd-backdrop.open {
      display: flex;
    }

    #ytmd-cmd-modal {
      width: min(560px, 92vw);
      max-height: 70vh;
      display: flex;
      flex-direction: column;
      background: rgba(15, 23, 42, 0.94);
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 18px;
      box-shadow: 0 24px 70px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(56, 189, 248, 0.16);
      overflow: hidden;
    }

    #ytmd-cmd-input-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 14px 16px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.09);
    }

    #ytmd-cmd-input {
      flex: 1;
      background: transparent;
      border: none;
      outline: none;
      color: #f8fafc;
      font-size: 15px;
      font-weight: 500;
    }

    #ytmd-cmd-input::placeholder {
      color: rgba(148, 163, 184, 0.72);
    }

    #ytmd-cmd-list {
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .ytmd-cmd-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      color: #e2e8f0;
      font-size: 13.5px;
      text-align: left;
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease;
    }

    .ytmd-cmd-item:hover,
    .ytmd-cmd-item.selected {
      background: var(--ytmd-accent-soft);
      border-color: var(--ytmd-accent);
      color: #ffffff;
    }

    .ytmd-cmd-cat {
      font-size: 10.5px;
      font-weight: 600;
      color: #94a3b8;
      background: rgba(255, 255, 255, 0.07);
      padding: 2px 8px;
      border-radius: 999px;
      white-space: nowrap;
    }

    .ytmd-cmd-hint {
      display: flex;
      justify-content: space-between;
      padding: 8px 14px;
      border-top: 1px solid rgba(255, 255, 255, 0.07);
      font-size: 11px;
      color: #94a3b8;
    }

    /* Toast Feedback */
    #ytmd-toast {
      position: fixed;
      left: 50%;
      bottom: 92px;
      transform: translateX(-50%) translateY(10px);
      background: var(--ytmd-panel-bg);
      color: var(--ytmd-bar-fg);
      border: 1px solid var(--ytmd-accent);
      padding: 7px 14px;
      border-radius: 999px;
      font-family: Inter, system-ui, sans-serif;
      font-size: 12.5px;
      font-weight: 600;
      z-index: 2147483645;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s ease, transform 0.2s ease;
    }

    #ytmd-toast.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }

    ::-webkit-scrollbar {
      width: 8px;
      height: 8px;
    }
    ::-webkit-scrollbar-track {
      background: transparent;
    }
    ::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.18);
      border-radius: 999px;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: rgba(255, 255, 255, 0.32);
    }
  `;

  const THEMES = {
    'horizon-aurora': {
      id: 'horizon-aurora',
      name: 'Horizon Aurora',
      description: 'Signature deep indigo-to-teal sky with teal, sky-blue, and violet aurora accents.',
      swatches: ['#1E1B4B', '#38BDF8', '#2DD4BF'],
      css: `
        :root {
          --ytmd-panel-bg: rgba(9, 13, 28, 0.94);
          --ytmd-bar-fg: #f1f5f9;
          --ytmd-bar-muted: #94a3b8;
          --ytmd-accent: #38BDF8;
          --ytmd-accent-soft: rgba(56, 189, 248, 0.2);
          --ytmd-bar-border: rgba(94, 234, 212, 0.16);
        }

        body,
        ytmusic-app,
        ytmusic-browse-response {
          background:
            radial-gradient(circle at 20% 15%, rgba(56, 189, 248, 0.18) 0%, transparent 48%),
            radial-gradient(circle at 82% 85%, rgba(168, 85, 247, 0.15) 0%, transparent 48%),
            linear-gradient(135deg, #1E1B4B 0%, #0F172A 52%, #042F2E 100%) !important;
        }

        #nav-bar-background,
        ytmusic-nav-bar,
        #guide-wrapper,
        ytmusic-guide-renderer,
        #mini-guide-background {
          background: rgba(9, 13, 28, 0.72) !important;
          backdrop-filter: blur(var(--ytmd-blur)) saturate(145%) !important;
          border-color: rgba(94, 234, 212, 0.14) !important;
        }

        ytmusic-player-bar {
          background: rgba(9, 13, 28, 0.86) !important;
          backdrop-filter: blur(var(--ytmd-blur)) saturate(150%) !important;
          border-top: 1px solid rgba(56, 189, 248, 0.24) !important;
        }

        ytmusic-player-page {
          background:
            radial-gradient(circle at 35% 30%, rgba(45, 212, 191, 0.2) 0%, transparent 55%),
            linear-gradient(135deg, #1E1B4B 0%, #0F172A 55%, #042F2E 100%) !important;
        }

        #progress-bar #primaryProgress.tp-yt-paper-progress {
          background: linear-gradient(90deg, #2DD4BF, #38BDF8, #A855F7) !important;
        }

        #progress-bar #sliderKnobInner.tp-yt-paper-slider {
          background: #5EEAD4 !important;
          border-color: #38BDF8 !important;
        }

        ytmusic-chip-cloud-chip-renderer a {
          background: rgba(30, 41, 59, 0.75) !important;
          border: 1px solid rgba(94, 234, 212, 0.15) !important;
          border-radius: 999px !important;
        }

        ytmusic-responsive-list-item-renderer:hover {
          background: rgba(56, 189, 248, 0.12) !important;
          border-radius: 10px !important;
        }

        ytmusic-two-row-item-renderer img,
        ytmusic-player-bar img.image {
          border-radius: 12px !important;
        }
      `,
    },

    'dynamic-glass': {
      id: 'dynamic-glass',
      name: 'Dynamic Album-Art Glass',
      description: 'Adapts ambient glow & accents to the playing track’s cover art.',
      swatches: ['#12101c', '#8a4fff', '#c4b5fd'],
      css: `
        :root {
          --ytmd-accent: rgb(var(--ytmd-album-r), var(--ytmd-album-g), var(--ytmd-album-b));
          --ytmd-accent-soft: rgba(var(--ytmd-album-r), var(--ytmd-album-g), var(--ytmd-album-b), 0.22);
        }

        body,
        ytmusic-app,
        ytmusic-browse-response {
          background:
            radial-gradient(
              circle at 18% 12%,
              rgba(var(--ytmd-album-r), var(--ytmd-album-g), var(--ytmd-album-b), var(--ytmd-tint-alpha)) 0%,
              rgba(12, 12, 18, 0.96) 58%
            ),
            #0c0c12 !important;
          transition: background 0.8s ease !important;
        }

        #nav-bar-background,
        ytmusic-nav-bar,
        #guide-wrapper,
        ytmusic-guide-renderer,
        #mini-guide-background {
          background: rgba(14, 14, 22, 0.62) !important;
          backdrop-filter: blur(var(--ytmd-blur)) saturate(140%) !important;
          border-color: rgba(255, 255, 255, 0.07) !important;
        }

        ytmusic-player-bar {
          background: rgba(16, 16, 24, 0.8) !important;
          backdrop-filter: blur(var(--ytmd-blur)) saturate(160%) !important;
          border-top: 1px solid rgba(var(--ytmd-album-r), var(--ytmd-album-g), var(--ytmd-album-b), 0.32) !important;
        }

        ytmusic-player-page {
          background:
            radial-gradient(
              circle at 35% 30%,
              rgba(var(--ytmd-album-r), var(--ytmd-album-g), var(--ytmd-album-b), var(--ytmd-tint-alpha)) 0%,
              rgba(10, 10, 15, 0.96) 70%
            ) !important;
        }

        #progress-bar #primaryProgress.tp-yt-paper-progress,
        #progress-bar #sliderKnobInner.tp-yt-paper-slider {
          background: var(--ytmd-accent) !important;
          border-color: var(--ytmd-accent) !important;
        }

        ytmusic-two-row-item-renderer,
        ytmusic-responsive-list-item-renderer {
          border-radius: 12px !important;
          transition: background 0.2s ease !important;
        }

        ytmusic-responsive-list-item-renderer:hover {
          background: var(--ytmd-accent-soft) !important;
        }

        ytmusic-two-row-item-renderer img,
        ytmusic-player-bar img.image {
          border-radius: 10px !important;
        }
      `,
    },

    oled: {
      id: 'oled',
      name: 'Minimalist OLED Black',
      description: 'True pitch-black surfaces with crisp contrast and zero clutter.',
      swatches: ['#000000', '#161616', '#ffffff'],
      css: `
        :root {
          --ytmd-panel-bg: #080808;
          --ytmd-accent: #ffffff;
          --ytmd-accent-soft: rgba(255, 255, 255, 0.14);
          --ytmd-bar-border: rgba(255, 255, 255, 0.12);
        }

        body,
        ytmusic-app,
        ytmusic-browse-response,
        #nav-bar-background,
        ytmusic-nav-bar,
        #guide-wrapper,
        ytmusic-guide-renderer,
        #mini-guide-background,
        ytmusic-player-page,
        ytmusic-player-bar {
          background: #000000 !important;
        }

        ytmusic-player-bar {
          border-top: 1px solid #1c1c1c !important;
        }

        #progress-bar #primaryProgress.tp-yt-paper-progress,
        #progress-bar #sliderKnobInner.tp-yt-paper-slider {
          background: var(--ytmd-accent) !important;
          border-color: var(--ytmd-accent) !important;
        }

        ytmusic-responsive-list-item-renderer:hover {
          background: #121212 !important;
          border-radius: 8px !important;
        }
      `,
    },

    catppuccin: {
      id: 'catppuccin',
      name: 'Catppuccin Mocha',
      description: 'Soothing pastel dark palette crafted for Linux desktops.',
      swatches: ['#1e1e2e', '#cba6f7', '#f5c2e7'],
      css: `
        :root {
          --ytmd-panel-bg: rgba(24, 24, 37, 0.96);
          --ytmd-bar-fg: #cdd6f4;
          --ytmd-bar-muted: #a6adc8;
          --ytmd-accent: #cba6f7;
          --ytmd-accent-soft: rgba(203, 166, 247, 0.2);
          --ytmd-bar-border: #313244;
        }

        body,
        ytmusic-app,
        ytmusic-browse-response,
        ytmusic-player-page {
          background: #1e1e2e !important;
          color: #cdd6f4 !important;
        }

        #nav-bar-background,
        ytmusic-nav-bar,
        #guide-wrapper,
        ytmusic-guide-renderer,
        #mini-guide-background {
          background: #181825 !important;
          border-color: #313244 !important;
        }

        ytmusic-player-bar {
          background: #11111b !important;
          border-top: 1px solid #313244 !important;
        }

        #progress-bar #primaryProgress.tp-yt-paper-progress,
        #progress-bar #sliderKnobInner.tp-yt-paper-slider {
          background: var(--ytmd-accent) !important;
          border-color: var(--ytmd-accent) !important;
        }

        ytmusic-chip-cloud-chip-renderer a {
          background: #313244 !important;
          color: #cdd6f4 !important;
          border-radius: 999px !important;
        }

        ytmusic-responsive-list-item-renderer:hover {
          background: #313244 !important;
          border-radius: 10px !important;
        }

        ytmusic-two-row-item-renderer img,
        ytmusic-player-bar img.image {
          border-radius: 12px !important;
        }
      `,
    },

    spotify: {
      id: 'spotify',
      name: 'Emerald Dark',
      description: 'Charcoal surfaces with vivid emerald accents and pill controls.',
      swatches: ['#121212', '#1db954', '#282828'],
      css: `
        :root {
          --ytmd-panel-bg: rgba(18, 18, 18, 0.96);
          --ytmd-accent: #1db954;
          --ytmd-accent-soft: rgba(29, 185, 84, 0.2);
          --ytmd-bar-border: #242424;
        }

        body,
        ytmusic-app,
        ytmusic-browse-response,
        ytmusic-player-page {
          background: linear-gradient(180deg, #1f1f1f 0%, #121212 240px, #121212 100%) !important;
        }

        #nav-bar-background,
        ytmusic-nav-bar,
        #guide-wrapper,
        ytmusic-guide-renderer,
        #mini-guide-background {
          background: #000000 !important;
        }

        ytmusic-player-bar {
          background: #181818 !important;
          border-top: 1px solid #282828 !important;
        }

        #progress-bar #primaryProgress.tp-yt-paper-progress,
        #progress-bar #sliderKnobInner.tp-yt-paper-slider {
          background: var(--ytmd-accent) !important;
          border-color: var(--ytmd-accent) !important;
        }

        ytmusic-responsive-list-item-renderer:hover {
          background: rgba(255, 255, 255, 0.08) !important;
          border-radius: 6px !important;
        }
      `,
    },

    default: {
      id: 'default',
      name: 'YouTube Music Default',
      description: 'Original YouTube Music dark styling.',
      swatches: ['#030303', '#ff0033', '#212121'],
      css: `
        :root {
          --ytmd-accent: #ff0033;
          --ytmd-accent-soft: rgba(255, 0, 51, 0.2);
        }
      `,
    },
  };

  const FEATURE_CSS = {
    hideUpgrade: `
      ytmusic-pivot-bar-item-renderer[tab-id="SPunlimited"],
      ytmusic-guide-entry-renderer:has(a[href*="music_premium"]),
      ytmusic-mealbar-promo-renderer,
      .ytmusic-mealbar-promo-renderer,
      #upgrade-button {
        display: none !important;
      }
    `,
    zenMode: `
      #guide-wrapper,
      ytmusic-guide-renderer,
      #mini-guide-background,
      ytmusic-app-layout #mini-guide {
        display: none !important;
      }
      ytmusic-app-layout {
        --ytmusic-guide-width: 0px !important;
      }
      ytmusic-player-bar {
        height: 62px !important;
      }
      #ytmd-visualizer {
        bottom: 62px !important;
      }
    `,
    enhancedLyrics: `
      ytmusic-section-list-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"] ytmusic-description-shelf-renderer,
      #tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"] ytmusic-description-shelf-renderer {
        max-width: 720px !important;
        margin: 0 auto !important;
        text-align: center !important;
        padding: 24px 16px !important;
      }
      #tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"] .description.ytmusic-description-shelf-renderer,
      ytmusic-description-shelf-renderer .non-expandable.description {
        font-size: 21px !important;
        line-height: 1.75 !important;
        font-weight: 500 !important;
        letter-spacing: -0.01em !important;
        color: #f8fafc !important;
      }
    `,
    spotifyLayout: `
      /* Spotify-style 3-pane floating rounded cards with dark gutters */
      body,
      ytmusic-app {
        background: #000000 !important;
      }

      ytmusic-nav-bar,
      #nav-bar-background {
        background: #000000 !important;
        border-bottom: none !important;
      }

      /* Center the search bar pill */
      ytmusic-nav-bar .center-content {
        justify-content: center !important;
      }

      ytmusic-search-box {
        border-radius: 999px !important;
        overflow: hidden !important;
      }

      /* Left Library Sidebar as a rounded card */
      #guide-wrapper,
      ytmusic-guide-renderer {
        top: 72px !important;
        left: 8px !important;
        bottom: 84px !important;
        height: calc(100vh - 156px) !important;
        padding-top: 0 !important;
        border-radius: 12px !important;
        border: 1px solid var(--ytmd-bar-border) !important;
        overflow: hidden !important;
      }

      ytmusic-guide-renderer #sections,
      #guide-inner-content,
      ytmusic-app-layout #guide-wrapper #guide-content {
        padding-top: 8px !important;
        margin-top: 0 !important;
      }

      /* Center Browse Content as a rounded card with room for Right Now-Playing panel */
      #browse-page,
      ytmusic-browse-response {
        margin-top: 8px !important;
        margin-left: 12px !important;
        margin-right: 316px !important;
        margin-bottom: 12px !important;
        border-radius: 12px !important;
        border: 1px solid var(--ytmd-bar-border) !important;
        min-height: calc(100vh - 160px) !important;
        overflow-x: hidden !important;
      }

      @media (max-width: 1120px) {
        #ytmd-now-playing-panel.visible {
          display: none !important;
        }
        #browse-page,
        ytmusic-browse-response {
          margin-right: 12px !important;
        }
      }

      /* Spotify-style Bottom Player Bar: Track Info on Left, Controls in Center, Volume on Right */
      ytmusic-player-bar {
        background: #000000 !important;
        border-top: none !important;
        height: 76px !important;
        grid-template-areas: "middle start end" !important;
        grid-template-columns: 1fr 1.1fr 1fr !important;
      }

      ytmusic-player-bar .middle-controls {
        justify-content: flex-start !important;
        padding-left: 14px !important;
        gap: 10px !important;
      }

      ytmusic-player-bar .left-controls {
        justify-content: center !important;
      }

      ytmusic-player-bar #play-pause-button {
        background: #ffffff !important;
        color: #000000 !important;
        border-radius: 50% !important;
        width: 36px !important;
        height: 36px !important;
        margin: 0 6px !important;
      }

      ytmusic-player-bar #play-pause-button tp-yt-iron-icon,
      ytmusic-player-bar #play-pause-button svg {
        fill: #000000 !important;
        color: #000000 !important;
      }

      /* Keep floating Studio pills cleanly positioned when not docked */
      #ytmd-fab-group:not(.docked) {
        bottom: 92px !important;
        right: 20px !important;
      }
    `,
  };

  window.YTM_BASE_CSS = BASE_CSS;
  window.YTM_THEMES = THEMES;
  window.YTM_FEATURE_CSS = FEATURE_CSS;
})();
