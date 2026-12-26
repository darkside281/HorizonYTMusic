const NATIVE_HOST = 'com.ytmusic.linux.easyeffects';

async function fetchAsDataUrl(url) {
  try {
    if (typeof url !== 'string' || !url.startsWith('https://')) return null;
    const response = await fetch(url);
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return `data:${contentType};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

function queryEasyEffects(payload) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST, payload, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ available: false, installed: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve({ available: true, ...(response || {}) });
      });
    } catch (err) {
      resolve({ available: false, installed: false, error: String(err) });
    }
  });
}

function compareSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'fetchImageDataUrl') {
    fetchAsDataUrl(message.url).then((dataUrl) => sendResponse({ dataUrl }));
    return true;
  }

  if (message?.type === 'fetchSponsorSegments') {
    (async () => {
      const videoId = String(message.videoId || '').trim();
      const categories =
        Array.isArray(message.categories) && message.categories.length
          ? message.categories
          : ['music_offtopic', 'intro', 'outro', 'sponsor', 'selfpromo'];
      if (!videoId) {
        sendResponse({ ok: false, segments: [] });
        return;
      }
      const nativeRes = await queryEasyEffects({ action: 'fetchSponsorSegments', videoId, categories });
      if (nativeRes?.ok) {
        sendResponse(nativeRes);
        return;
      }
      try {
        const params = new URLSearchParams({ videoID: videoId, categories: JSON.stringify(categories) });
        const res = await fetch(`https://sponsor.ajay.app/api/skipSegments?${params.toString()}`);
        if (res.status === 404) {
          sendResponse({ ok: true, segments: [] });
          return;
        }
        if (!res.ok) {
          sendResponse({ ok: false, segments: [], error: `HTTP ${res.status}` });
          return;
        }
        const raw = await res.json();
        const segments = Array.isArray(raw)
          ? raw
              .filter((it) => Array.isArray(it?.segment) && it.segment.length === 2 && it.segment[1] > it.segment[0] + 0.5)
              .map((it) => ({
                start: Number(it.segment[0]),
                end: Number(it.segment[1]),
                category: String(it.category || 'music_offtopic'),
                uuid: String(it.UUID || `${it.segment[0]}-${it.segment[1]}`),
              }))
          : [];
        sendResponse({ ok: true, segments });
      } catch (err) {
        sendResponse({ ok: false, segments: [], error: String(err) });
      }
    })();
    return true;
  }

  if (message?.type === 'fetchLyrics') {
    (async () => {
      const title = String(message.title || '').trim();
      const artist = String(message.artist || '').trim();
      const duration = Number(message.duration || 0);
      if (!title) {
        sendResponse({ ok: false, error: 'Missing title' });
        return;
      }
      // 1. Try native host first (immune to Chromium MV3 host_permission caching)
      const nativeRes = await queryEasyEffects({ action: 'fetchLyrics', title, artist, duration });
      if (nativeRes?.ok) {
        sendResponse(nativeRes);
        return;
      }
      // 2. Fallback to direct fetch
      try {
        const cleanArtist = artist.split(/\s*[•·]\s*/)[0].replace(/\s*-\s*Topic$/i, '').trim();
        const cleanTitle = title.replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|hd|4k|remastered.*?)[\)\]]/gi, '').trim() || title;
        const params = new URLSearchParams({ track_name: cleanTitle, artist_name: cleanArtist || artist });
        if (duration > 10) params.set('duration', String(Math.round(duration)));
        let res = await fetch(`https://lrclib.net/api/get?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          if (data && (data.syncedLyrics || data.plainLyrics || data.instrumental)) {
            sendResponse({
              ok: true,
              syncedLyrics: data.syncedLyrics || '',
              plainLyrics: data.plainLyrics || '',
              instrumental: !!data.instrumental,
            });
            return;
          }
        }
        const sRes = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`.trim())}`);
        if (sRes.ok) {
          const items = await sRes.json();
          if (Array.isArray(items) && items.length > 0) {
            const best = items.find((it) => it.syncedLyrics) || items[0];
            sendResponse({
              ok: true,
              syncedLyrics: best.syncedLyrics || '',
              plainLyrics: best.plainLyrics || '',
              instrumental: !!best.instrumental,
            });
            return;
          }
        }
        sendResponse({ ok: false, error: 'Not found' });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (message?.type === 'checkUpdates') {
    (async () => {
      const currentVersion = chrome.runtime.getManifest().version || '2.3.0';
      // 1. Try native Python host first (immune to Chromium host_permission caching)
      const nativeRes = await queryEasyEffects({ action: 'checkUpdates' });
      if (nativeRes?.ok && nativeRes.latestVersion) {
        sendResponse({
          ok: true,
          currentVersion,
          latestVersion: nativeRes.latestVersion,
          hasUpdate: compareSemver(nativeRes.latestVersion, currentVersion) > 0,
          releaseUrl: nativeRes.releaseUrl || 'https://github.com/darkside281/HorizonYTMusic/releases/latest',
        });
        return;
      }
      // 2. Fallback to browser fetch
      try {
        const res = await fetch('https://api.github.com/repos/darkside281/HorizonYTMusic/releases/latest', {
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (!res.ok) {
          sendResponse({ ok: false, currentVersion, error: `HTTP ${res.status}` });
          return;
        }
        const data = await res.json();
        const latestVersion = String(data.tag_name || '').replace(/^v/i, '');
        sendResponse({
          ok: true,
          currentVersion,
          latestVersion: latestVersion || currentVersion,
          hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
          releaseUrl: data.html_url || 'https://github.com/darkside281/HorizonYTMusic/releases/latest',
        });
      } catch (err) {
        sendResponse({ ok: false, currentVersion, error: String(err) });
      }
    })();
    return true;
  }

  if (message?.type === 'easyEffects') {
    queryEasyEffects(message.payload || { action: 'status' }).then((res) => sendResponse(res));
    return true;
  }

  if (message?.type === 'showTrackNotification') {
    (async () => {
      try {
        const iconUrl =
          (message.artworkUrl && (await fetchAsDataUrl(message.artworkUrl))) ||
          chrome.runtime.getURL('icon.png');

        chrome.notifications.create('ytmd-now-playing', {
          type: 'basic',
          iconUrl,
          title: message.title || 'Horizon YT Music',
          message: message.artist || 'Now Playing',
          silent: true,
        });
        sendResponse({ ok: true });
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  return false;
});
