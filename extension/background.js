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

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'fetchImageDataUrl') {
    fetchAsDataUrl(message.url).then((dataUrl) => sendResponse({ dataUrl }));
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
