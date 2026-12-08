// Isolated-world script: passes settings from chrome.storage to the page script (inject.js).
const DEFAULTS = {
  enabled: true,
  primary: 'es',
  secondary: 'en',
  showSecondary: true,
  blurSecondary: false,
  fontSize: 24,
  delay: 0,
  pos: null // subtitles position set by dragging; null = default place
};

function send() {
  chrome.storage.sync.get(DEFAULTS, (settings) => {
    window.postMessage({ source: 'dualsubs-settings', settings }, '*');
  });
}

send();
chrome.storage.onChanged.addListener(send);
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data) return;
  if (e.data.source === 'dualsubs-request-settings') send();
  if (e.data.source === 'dualsubs-save-pos') {
    const p = e.data.pos;
    const ok = p && typeof p.x === 'number' && typeof p.y === 'number' && isFinite(p.x) && isFinite(p.y);
    chrome.storage.sync.set({ pos: ok ? { x: p.x, y: p.y } : null });
  }
});
