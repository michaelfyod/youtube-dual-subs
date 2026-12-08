// Page-world script: intercepts YouTube's own subtitle requests (to reuse their
// "pot" token), loads two caption tracks and renders them over the player.
(() => {
  if (window.__dualSubsLoaded) return;
  window.__dualSubsLoaded = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (...a) => console.debug('[DualSubs]', ...a);

  let settings = null;
  const captured = new Map(); // videoId -> timedtext URL seen from the player
  const state = { videoId: null, token: 0, primary: [], secondary: [], shown: ['', ''] };

  // ---------- intercept the player's timedtext requests ----------
  function noteUrl(url) {
    try {
      const u = new URL(url, location.href);
      if (!u.pathname.includes('/api/timedtext')) return;
      const v = u.searchParams.get('v');
      if (!v) return;
      if (!captured.has(v) || u.searchParams.has('pot')) captured.set(v, u.toString());
    } catch (_) {}
  }

  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    try { noteUrl(String(url)); } catch (_) {}
    return origOpen.apply(this, arguments);
  };
  const origFetch = window.fetch;
  window.fetch = function (input) {
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url;
      if (url) noteUrl(url);
    } catch (_) {}
    return origFetch.apply(this, arguments);
  };

  // ---------- settings from bridge.js ----------
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'dualsubs-settings') return;
    const prev = settings;
    settings = e.data.settings;
    if (!dragging) pos = validPos(settings.pos);
    applyStyle();
    if (!settings.enabled) { teardown(); return; }
    if (!prev || prev.primary !== settings.primary || prev.secondary !== settings.secondary || !prev.enabled) {
      state.videoId = null; // force reload
    }
  });
  window.postMessage({ source: 'dualsubs-request-settings' }, '*');

  // ---------- helpers ----------
  const getPlayer = () => document.getElementById('movie_player');

  async function waitFor(fn, timeout = 10000, interval = 200) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const r = fn();
      if (r) return r;
      await sleep(interval);
    }
    return null;
  }

  function currentVideoId(player) {
    try { return player.getVideoData().video_id || null; } catch (_) { return null; }
  }

  function getTracks(player, videoId) {
    let resp = null;
    try { resp = player.getPlayerResponse(); } catch (_) {}
    if (!resp || !resp.videoDetails || resp.videoDetails.videoId !== videoId) return null;
    const list = resp.captions && resp.captions.playerCaptionsTracklistRenderer;
    return (list && list.captionTracks) || [];
  }

  const langMatch = (t, lang) => t.languageCode === lang || t.languageCode.startsWith(lang + '-');

  // Prefer manual subtitles in the language, then auto-generated (asr).
  function findTrack(tracks, lang) {
    return tracks.find((t) => langMatch(t, lang) && t.kind !== 'asr') ||
           tracks.find((t) => langMatch(t, lang)) || null;
  }

  // Plan how to get each language. Falls back to YouTube's built-in auto-translate (tlang).
  function makePlans(tracks) {
    const original = tracks.find((t) => t.kind === 'asr') || tracks[0];
    const pTrack = findTrack(tracks, settings.primary);
    const primary = pTrack ? { track: pTrack } : { track: original, tlang: settings.primary };
    let secondary = null;
    if (settings.showSecondary) {
      const sTrack = findTrack(tracks, settings.secondary);
      secondary = sTrack ? { track: sTrack } : { track: primary.track, tlang: settings.secondary };
    }
    return { primary, secondary };
  }

  function buildUrl(plan, capturedUrl) {
    const u = new URL(plan.track.baseUrl, location.origin);
    if (capturedUrl) {
      const c = new URL(capturedUrl);
      for (const [k, v] of c.searchParams) {
        if (['lang', 'tlang', 'kind', 'name', 'fmt', 'v'].includes(k)) continue;
        if (!u.searchParams.has(k)) u.searchParams.set(k, v);
      }
    }
    u.searchParams.set('fmt', 'json3');
    if (plan.tlang) u.searchParams.set('tlang', plan.tlang);
    else u.searchParams.delete('tlang');
    return u.toString();
  }

  async function fetchCues(url) {
    const r = await origFetch(url, { credentials: 'include' });
    if (!r.ok) return null;
    const text = await r.text();
    if (!text.trim()) return null;
    const data = JSON.parse(text);
    const cues = [];
    for (const ev of data.events || []) {
      if (!ev.segs) continue;
      const txt = ev.segs.map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      const start = ev.tStartMs / 1000;
      cues.push({ start, end: start + (ev.dDurationMs || 0) / 1000, text: txt });
    }
    return cues.length ? cues : null;
  }

  async function loadPlans(plans, capturedUrl) {
    const primary = await fetchCues(buildUrl(plans.primary, capturedUrl)).catch(() => null);
    if (!primary) return null;
    const secondary = plans.secondary
      ? await fetchCues(buildUrl(plans.secondary, capturedUrl)).catch(() => null)
      : [];
    return { primary, secondary: secondary || [] };
  }

  // Make the player request subtitles itself so we can capture a valid URL (with token).
  async function captureFromPlayer(player, videoId) {
    const btn = player.querySelector('.ytp-subtitles-button');
    if (!btn) return null;
    const wasOn = btn.getAttribute('aria-pressed') === 'true';
    if (wasOn) { btn.click(); await sleep(250); }
    btn.click();
    const url = await waitFor(() => captured.get(videoId), 6000);
    if (!wasOn) btn.click(); // restore the user's CC state
    return url;
  }

  // ---------- loading ----------
  async function load(player, videoId) {
    const token = ++state.token;
    state.videoId = videoId;
    state.primary = [];
    state.secondary = [];
    player.classList.remove('dualsubs-active');
    setStatus('');

    const tracks = await waitFor(() => getTracks(player, videoId), 15000);
    if (token !== state.token) return;
    if (!tracks || !tracks.length) { setStatus('This video has no subtitles', 4000); return; }

    const plans = makePlans(tracks);
    let res = await loadPlans(plans, captured.get(videoId));
    if (token !== state.token) return;
    if (!res) {
      const url = await captureFromPlayer(player, videoId);
      if (token !== state.token) return;
      if (url) res = await loadPlans(plans, url);
      if (token !== state.token) return;
    }
    if (!res) { setStatus('Could not load subtitles', 4000); return; }

    state.primary = res.primary;
    state.secondary = res.secondary;
    player.classList.add('dualsubs-active');
    log('loaded', videoId, plans, res.primary.length, res.secondary.length);
  }

  // ---------- rendering ----------
  let overlay = null, lineP = null, lineS = null, statusEl = null, statusTimer = null;
  let handle = null;
  // Custom position set by dragging: { x, y } as fractions of the player size
  // (x = horizontal centre of the subtitles, y = their bottom edge from the player's bottom).
  // null = default place from overlay.css.
  let pos = null, dragging = false;
  const HANDLE_H = 30; // keep in sync with .dualsubs-handle height in overlay.css

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

  function validPos(p) {
    if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return null;
    if (!isFinite(p.x) || !isFinite(p.y)) return null;
    return { x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) };
  }

  function applyPos() {
    if (!overlay) return;
    overlay.style.left = pos ? (pos.x * 100) + '%' : '';
    overlay.style.bottom = pos ? (pos.y * 100) + '%' : '';
  }

  function savePos() {
    window.postMessage({ source: 'dualsubs-save-pos', pos }, '*');
  }

  // Built with DOM calls (not innerHTML): YouTube enforces Trusted Types.
  function makeHandlePill() {
    const NS = 'http://www.w3.org/2000/svg';
    const pill = document.createElement('span');
    pill.className = 'dualsubs-handle-pill';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(NS, 'path');
    // Four-way "move" arrows.
    path.setAttribute('d', 'M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20');
    svg.appendChild(path);
    const label = document.createElement('span');
    label.textContent = 'Move';
    pill.append(svg, label);
    return pill;
  }

  function setupDrag() {
    let start = null, moved = false;

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const pr = overlay.parentNode.getBoundingClientRect();
      const or = overlay.getBoundingClientRect();
      start = {
        px: e.clientX, py: e.clientY,
        cx: or.left + or.width / 2 - pr.left,
        bottom: pr.bottom - or.bottom,
        w: or.width, h: or.height, pw: pr.width, ph: pr.height
      };
      moved = false;
      dragging = true;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      overlay.classList.add('dualsubs-dragging');
    });

    handle.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.px, dy = e.clientY - start.py;
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      moved = true;
      // Keep the subtitles (and the handle above them) inside the player.
      const cx = clamp(start.cx + dx, start.w / 2, start.pw - start.w / 2);
      const bottom = clamp(start.bottom - dy, 0, start.ph - start.h - HANDLE_H);
      pos = { x: cx / start.pw, y: bottom / start.ph };
      applyPos();
    });

    const end = () => {
      if (!start) return;
      start = null;
      dragging = false;
      overlay.classList.remove('dualsubs-dragging');
      if (moved) savePos();
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);

    // Double click: back to the default place.
    handle.addEventListener('dblclick', () => {
      pos = null;
      applyPos();
      savePos();
    });
  }

  function ensureOverlay(player) {
    if (overlay && overlay.parentNode === player) return overlay;
    overlay = document.createElement('div');
    overlay.className = 'dualsubs-overlay';
    lineP = document.createElement('div');
    lineP.className = 'dualsubs-line dualsubs-primary';
    lineS = document.createElement('div');
    lineS.className = 'dualsubs-line dualsubs-secondary';
    statusEl = document.createElement('div');
    statusEl.className = 'dualsubs-status';
    handle = document.createElement('div');
    handle.className = 'dualsubs-handle';
    handle.title = 'Drag to move the subtitles. Double-click to reset the position';
    handle.appendChild(makeHandlePill());
    overlay.append(handle, lineP, lineS, statusEl);
    overlay.classList.add('dualsubs-empty');
    setupDrag();
    // Let the user select words without pausing / toggling the player.
    for (const t of ['mousedown', 'mouseup', 'click', 'dblclick']) {
      overlay.addEventListener(t, (e) => e.stopPropagation());
    }
    player.appendChild(overlay);
    state.shown = ['', ''];
    applyStyle();
    return overlay;
  }

  function applyStyle() {
    if (!overlay || !settings) return;
    overlay.style.setProperty('--ds-size', settings.fontSize + 'px');
    overlay.classList.toggle('dualsubs-blur', !!settings.blurSecondary);
    applyPos();
  }

  function setStatus(text, ms) {
    const player = getPlayer();
    if (!player) return;
    ensureOverlay(player);
    statusEl.textContent = text;
    clearTimeout(statusTimer);
    if (text && ms) statusTimer = setTimeout(() => { statusEl.textContent = ''; }, ms);
  }

  function activeText(cues, t) {
    const out = [];
    for (const c of cues) {
      if (c.start > t) break;
      if (t < c.end) out.push(c.text);
    }
    return out.join('\n');
  }

  function teardown() {
    state.token++;
    state.videoId = null;
    state.primary = [];
    state.secondary = [];
    const player = getPlayer();
    if (player) player.classList.remove('dualsubs-active');
    if (overlay) overlay.remove();
    overlay = null;
  }

  function render(player) {
    const video = player.querySelector('video');
    if (!video) return;
    ensureOverlay(player);
    // Delay: show subtitles N seconds after the speech they belong to.
    const t = video.currentTime - (Number(settings.delay) || 0);
    const hidden = player.classList.contains('ad-showing');
    const p = hidden ? '' : activeText(state.primary, t);
    const s = hidden || !settings.showSecondary ? '' : activeText(state.secondary, t);
    if (p !== state.shown[0]) { lineP.textContent = p; state.shown[0] = p; }
    if (s !== state.shown[1]) { lineS.textContent = s; state.shown[1] = s; }
    overlay.classList.toggle('dualsubs-empty', !p && !s);
  }

  // ---------- main loop ----------
  setInterval(() => {
    if (!settings || !settings.enabled) return;
    if (location.pathname !== '/watch') return;
    const player = getPlayer();
    if (!player || typeof player.getVideoData !== 'function') return;
    if (!player.classList.contains('ad-showing')) {
      const vid = currentVideoId(player);
      if (vid && vid !== state.videoId) load(player, vid);
    }
    render(player);
  }, 100);
})();
