// Runs inside the video website (every page and embedded frame) to:
//  * remove overlays (always): popups, dimmed backdrops and see-through ad "click catchers"
//    lying over the page or the video
//  * button mode: the remote's arrows jump between the site's own buttons.
//
// This file is LIVE (like site-control.js): the app downloads it when it starts and puts it into
// every page and every embedded frame (players are often inside another site's frame) of the
// website, before the site's own scripts run. It only reacts to the key presses the app sends
// in button mode; in cursor mode no keys reach the website at all.
//
//   ◀ ▲ ▼ ▶   go to the nearest button / link / slider in that direction (into and out of frames)
//   on a slider (timeline, volume): ◀ ▶ change it, ▲ ▼ leave it; at its end ◀ ▶ go past it;
//                                   OK = ◀ ▶ go past it instead (OK again: change it again)
//   in a text box: ◀ ▶ move in the text
//   Enter     press the outlined thing
//
// It runs inside the (untrusted) website, so it has no access to the app and nothing it does
// leaves the website view.
(function () {
  'use strict';
  if (window.__vtvNav) return;
  window.__vtvNav = 1;
  const TOP = window === window.top;
  const MSG = '__vtvNav';

  // ---------- no fullscreen ----------
  // The website already fills the TV. If a player goes "fullscreen" anyway (often on a double
  // click), Android hands the video to a fullscreen view the app doesn't show: black picture,
  // sound still playing. So fullscreen requests do nothing, and the page says it can't.
  (function noFullscreen() {
    const ok = function () { return Promise.resolve(); };
    const P = window.Element && Element.prototype;
    try {
      for (const k of ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen', 'mozRequestFullScreen', 'msRequestFullscreen']) {
        if (P && k in P) Object.defineProperty(P, k, { value: ok, configurable: false, writable: false });
      }
      const V = window.HTMLVideoElement && HTMLVideoElement.prototype;
      for (const k of ['webkitEnterFullscreen', 'webkitEnterFullScreen']) {
        if (V && k in V) Object.defineProperty(V, k, { value: function () { }, configurable: false, writable: false });
      }
      for (const k of ['fullscreenEnabled', 'webkitFullscreenEnabled']) {
        if (k in Document.prototype || k in document) Object.defineProperty(document, k, { get: () => false, configurable: false });
      }
    } catch (x) { }
    const leave = () => {
      try {
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => { });
        else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
      } catch (x) { }
    };
    document.addEventListener('fullscreenchange', leave, true);
    document.addEventListener('webkitfullscreenchange', leave, true);
    setInterval(leave, 1000);
  })();
  // The next episodes' addresses, [{k:'1:5', u:'https://...'}], filled in by site-control.js.
  const NEXT = /*NEXT*/[]/*END*/;
  // Preloading: a copy of the app's title page {css, html, scroll}, drawn over the website while it
  // loads, is clicked and waits, paused at the start. null = opened normally.
  const PRE = /*PRE*/null/*END*/;
  const DIRS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

  const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,iframe,video[controls],' +
    '[tabindex]:not([tabindex="-1"]),[contenteditable=""],[contenteditable=true],' +
    '[role=button],[role=link],[role=slider],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],' +
    '[role=option],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=scrollbar],[onclick]';

  // ---------- finding the things you can press ----------
  function parentOf(e) { return e.parentNode instanceof ShadowRoot ? e.parentNode.host : e.parentElement; }
  function deepActive() {
    let e = document.activeElement;
    while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement;
    return e === document.body || e === document.documentElement ? null : e;
  }
  function all(root, out) {
    const els = root.querySelectorAll('*');
    for (let i = 0; i < els.length && out.length < 6000; i++) {
      out.push(els[i]);
      if (els[i].shadowRoot) all(els[i].shadowRoot, out);
    }
    return out;
  }
  function shown(e, r) {
    // Timelines can be very thin (2-3 px) until focused; other things must be at least 4 px.
    if (isSlider(e) ? r.width < 2 && r.height < 2 || r.width < 1 || r.height < 1 : r.width < 4 || r.height < 4) return false;
    if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
    const st = getComputedStyle(e);
    if (st.visibility === 'hidden' || st.display === 'none') return false;
    if (e.disabled) return false;
    // A control hidden on top of the video (auto-hiding player bars) still counts: it shows
    // again when focused. Anything else that's fully see-through doesn't.
    return true;
  }
  // Something you'd actually want to press shows something: text, an icon (picture, svg, icon
  // font), a label for screen readers, or it's a slider / text box / player frame. Empty boxes
  // (click catchers, spacers, invisible layers) aren't buttons.
  function hasContent(e) {
    if (e.tagName === 'IFRAME' || isSlider(e) || /^(INPUT|SELECT|TEXTAREA|VIDEO|IMG|svg|CANVAS)$/.test(e.tagName)) return true;
    if (isTimeline(e)) return true;              // a plain bar, but it's the video's timeline
    if ((e.getAttribute('aria-label') || e.getAttribute('title') || e.getAttribute('alt') || '').trim()) return true;
    if ((e.textContent || '').trim()) return true;
    if (e.querySelector('img,svg,canvas,picture,video,input')) return true;
    const st = getComputedStyle(e);
    if (st.backgroundImage && st.backgroundImage !== 'none' && !/gradient/.test(st.backgroundImage)) return true;
    if (st.maskImage && st.maskImage !== 'none' || st.webkitMaskImage && st.webkitMaskImage !== 'none') return true;
    // Icon fonts draw the icon in ::before / ::after (on it or on a child)
    const icon = x => { for (const ps of ['::before', '::after']) { const c = getComputedStyle(x, ps).content; if (c && c !== 'none' && c !== 'normal' && c !== '""' && c !== "''") return true; } return false; };
    if (icon(e)) return true;
    const kids = e.querySelectorAll('*');
    for (let i = 0; i < kids.length && i < 30; i++) {
      if (icon(kids[i])) return true;
      const ks = getComputedStyle(kids[i]);
      if (ks.backgroundImage && ks.backgroundImage !== 'none' && !/gradient/.test(ks.backgroundImage)) return true;
      if (ks.maskImage && ks.maskImage !== 'none' || ks.webkitMaskImage && ks.webkitMaskImage !== 'none') return true;
    }
    return false;
  }
  // Not hidden underneath something else (an overlay, another layer): at least one spot of it
  // is on top. (Auto-hiding player bars are see-through but still on top, so they count.)
  function onTop(e, r) {
    const pts = [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.2], [0.5, 0.8]];
    let tried = 0;
    for (const [fx, fy] of pts) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      tried++;
      let t = document.elementFromPoint(x, y);
      while (t && t.shadowRoot) { const d = t.shadowRoot.elementFromPoint(x, y); if (!d || d === t) break; t = d; }
      if (!t || t === e || contains(e, t) || contains(t, e) || isOurs(t)) return true;
      if (getComputedStyle(t).pointerEvents === 'none') return true;
      // The video (or the player frame / its background) is what's "on top" when a player's
      // auto-hidden control bar ignores the mouse: the control lies over the video, so it counts.
      if (t.tagName === 'VIDEO' || isPlayer(t) || holdsPlayer(t)) return true;
    }
    return tried === 0;
  }
  // Strict first (only things that show something and aren't covered). If that finds nothing at
  // all, the looser rules, so the arrows always have something to go to.
  function candidates() {
    const strict = candidatesBy(true);
    return strict.length ? strict : candidatesBy(false);
  }
  function candidatesBy(strict) {
    const list = [], seen = new Set();
    for (const e of all(document, [])) {
      if (e.id === '__vtvRing') continue;
      let ok = e.matches(SEL);
      if (!ok) {
        // Things made clickable by a script: the outermost element with a hand cursor.
        const tag = e.tagName;
        if (tag !== 'DIV' && tag !== 'SPAN' && tag !== 'LI' && tag !== 'IMG' && tag !== 'svg' && tag !== 'I') continue;
        if (getComputedStyle(e).cursor !== 'pointer') continue;
        const p = parentOf(e);
        if (p && p.nodeType === 1 && getComputedStyle(p).cursor === 'pointer') continue;
        ok = true;
      }
      const r = e.getBoundingClientRect();
      if (!shown(e, r)) continue;
      if (e.tagName === 'IFRAME' && (r.width < 40 || r.height < 30 || (e === tab && !tabShown))) continue;
      if (strict && (!hasContent(e) || !onTop(e, r))) continue;
      list.push({ e, r });
      seen.add(e);
    }
    // Prefer the innermost: drop anything that contains another candidate (e.g. a whole player
    // box with a tabindex, or a link around a button). Frames and sliders stay.
    const parents = new Set();
    for (const c of list) for (let p = parentOf(c.e); p && p.nodeType === 1; p = parentOf(p)) {
      if (parents.has(p)) break;
      parents.add(p);
    }
    return list.filter(c => !parents.has(c.e) || c.e.tagName === 'IFRAME' || isSlider(c.e));
  }

  function huge(e) {
    const r = e.getBoundingClientRect();
    return e.tagName === 'VIDEO' || r.width * r.height > innerWidth * innerHeight * 0.3;
  }
  function isSlider(e) {
    if (!e) return false;
    const role = (e.getAttribute && e.getAttribute('role')) || '';
    return role === 'slider' || role === 'scrollbar' || (e.tagName === 'INPUT' && e.type === 'range') ||
      /^MEDIA-.*-RANGE$/.test(e.tagName);
  }
  function isText(e) {
    if (!e) return false;
    if (e.isContentEditable) return true;
    if (e.tagName === 'TEXTAREA') return true;
    return e.tagName === 'INPUT' && /^(text|search|email|url|tel|password|number|)$/.test(e.type || '');
  }

  // ---------- picking the nearest one in a direction ----------
  function score(from, r, dir) {
    const fcx = (from.left + from.right) / 2, fcy = (from.top + from.bottom) / 2;
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    let major, minor, overlap, same;
    if (dir === 'right' || dir === 'left') {
      if (dir === 'right' ? cx <= fcx + 1 || r.right <= from.right : cx >= fcx - 1 || r.left >= from.left) return Infinity;
      major = dir === 'right' ? Math.max(0, r.left - from.right) : Math.max(0, from.left - r.right);
      overlap = Math.min(r.bottom, from.bottom) - Math.max(r.top, from.top);
      minor = overlap > 0 ? 0 : Math.abs(cy - fcy);
      // Same row (they share some height, or their middles line up): always before anything in
      // another row, however far apart (e.g. audio on the left, settings on the far right).
      const fh = from.bottom - from.top, h = r.bottom - r.top;
      same = overlap > Math.min(fh, h) * 0.3 || Math.abs(cy - fcy) < Math.max(8, Math.min(fh, h) / 2);
    } else {
      if (dir === 'down' ? cy <= fcy + 1 || r.bottom <= from.bottom : cy >= fcy - 1 || r.top >= from.top) return Infinity;
      major = dir === 'down' ? Math.max(0, r.top - from.bottom) : Math.max(0, from.top - r.bottom);
      overlap = Math.min(r.right, from.right) - Math.max(r.left, from.left);
      minor = overlap > 0 ? 0 : Math.abs(cx - fcx);
      same = true;                      // ▲ ▼: simply the nearest (a strict column rule skips close buttons)
    }
    return (same ? 0 : 1e6) + major + minor * 3;
  }
  function best(from, dir, skip) {
    let top = null, s = Infinity;
    for (const c of candidates()) {
      if (c.e === skip || c.e === current) continue;
      const v = score(from, c.r, dir);
      if (v < s) { s = v; top = c; }
    }
    return top;
  }
  function nearestToMiddle() {   // nothing chosen yet: the button nearest the middle of the video
    let x = innerWidth / 2, y = innerHeight / 2, big = 0;
    for (const v of document.querySelectorAll('video,iframe')) {
      const r = v.getBoundingClientRect(), a = r.width * r.height;
      if (a > big && a > innerWidth * innerHeight * 0.05) { big = a; x = r.left + r.width / 2; y = r.top + r.height / 2; }
    }
    let top = null, s = Infinity;
    for (const c of candidates()) {
      const dx = Math.max(c.r.left - x, 0, x - c.r.right), dy = Math.max(c.r.top - y, 0, y - c.r.bottom);
      const v = Math.hypot(dx, dy) + (c.e.tagName === 'IFRAME' ? 0 : 1);   // a player frame first
      if (v < s) { s = v; top = c; }
    }
    return top;
  }

  // ---------- moving ----------
  let current = null, lastRect = null, passSlider = null;
  function go(target, dir, from) {
    const e = target.e;
    if (e.tagName === 'IFRAME' && e.contentWindow) {
      // Into an embedded frame: it picks its own button, starting from where we are.
      const r = target.r, b = e.getBoundingClientRect();
      const ox = b.left + e.clientLeft, oy = b.top + e.clientTop;
      current = e;
      focusEl(e);
      ring();
      e.contentWindow.postMessage({ [MSG]: 'enter', dir, from: from ?
        { left: from.left - ox, right: from.right - ox, top: from.top - oy, bottom: from.bottom - oy } : null }, '*');
      return;
    }
    current = e;
    passSlider = null;
    lastRect = target.r;
    active();
    focusEl(e);
    wake(e);
    ring();
  }
  function rectOf(e) {   // where it is (or was, if the site just hid it, e.g. a play button)
    const r = e.getBoundingClientRect();
    if (r.width || r.height) { lastRect = r; return r; }
    return lastRect || r;
  }
  function atEnd(e, dir) {   // a slider already at its start (◀) or end (▶)
    let v, min, max;
    if (e.tagName === 'INPUT') { v = +e.value; min = e.min === '' ? 0 : +e.min; max = e.max === '' ? 100 : +e.max; }
    else { v = +e.getAttribute('aria-valuenow'); min = +(e.getAttribute('aria-valuemin') || 0); max = +(e.getAttribute('aria-valuemax') || 100); }
    if (!isFinite(v) || !isFinite(min) || !isFinite(max) || max <= min) return false;
    return dir === 'right' ? v >= max - (max - min) * 0.005 : v <= min + (max - min) * 0.005;
  }
  function focusEl(e) {
    if (!e.matches(SEL) || e.getAttribute('tabindex') === '-1' || (!e.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA|IFRAME|SUMMARY)$/.test(e.tagName)))
      if (!e.hasAttribute('tabindex')) e.setAttribute('tabindex', '-1');
    try { e.focus({ preventScroll: false, focusVisible: true }); } catch (x) { try { e.focus(); } catch (y) { } }
    try { e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (x) { }
  }
  // Players hide their buttons when the mouse is still: tell them the "mouse" moved there.
  function wake(e) {
    try {
      const r = e.getBoundingClientRect();
      const o = { bubbles: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      e.dispatchEvent(new PointerEvent('pointermove', o));
      e.dispatchEvent(new MouseEvent('mousemove', o));
      e.dispatchEvent(new MouseEvent('mouseover', o));
    } catch (x) { }
  }
  function move(dir, from) {
    if (current && !current.isConnected) current = null;
    const cur = current || deepActive();
    if (!from && !cur) {
      const first = nearestToMiddle();
      if (first) go(first, dir, null);
      else if (!TOP) leave(dir, { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2 });
      return;
    }
    if (!from) from = rectOf(cur);
    const t = best(from, dir, null);
    if (t) go(t, dir, from);
    else leave(dir, from);
  }
  function leave(dir, from) {     // nothing more this way here: let the page around us continue
    if (!TOP) { window.parent.postMessage({ [MSG]: 'exit', dir, from }, '*'); return; }
    // At the top page: scroll to show more.
    if (dir === 'down' || dir === 'up') window.scrollBy(0, (dir === 'down' ? 1 : -1) * innerHeight * 0.6);
  }

  window.addEventListener('message', ev => {
    const d = ev.data;
    if (!d || typeof d !== 'object' || !d[MSG] || !DIRS['Arrow' + (d.dir || '').replace(/^./, c => c.toUpperCase())]) return;
    const n = v => (typeof v === 'number' && isFinite(v) ? v : 0);
    const f = d.from && typeof d.from === 'object'
      ? { left: n(d.from.left), right: n(d.from.right), top: n(d.from.top), bottom: n(d.from.bottom) } : null;
    if (d[MSG] === 'enter' && ev.source === window.parent) {
      current = null;
      const t = f ? best(f, d.dir, null) : null;
      const pick = t || nearestToMiddle();
      if (pick) go(pick, d.dir, f);
      else window.parent.postMessage({ [MSG]: 'exit', dir: d.dir, from: f, empty: 1 }, '*');
    } else if (d[MSG] === 'exit') {
      // A frame of ours ran out of buttons that way: carry on from it, in our coordinates.
      const fr = [...document.querySelectorAll('iframe')].find(x => x.contentWindow === ev.source);
      if (!fr || !f) return;
      const b = fr.getBoundingClientRect(), ox = b.left + fr.clientLeft, oy = b.top + fr.clientTop;
      const from = d.empty ? b : { left: f.left + ox, right: f.right + ox, top: f.top + oy, bottom: f.bottom + oy };
      current = fr;
      const t = best(from, d.dir, fr);
      if (t) go(t, d.dir, from);
      else leave(d.dir, from);
    }
  });

  // ---------- seeking the video (timeline ◀ ▶, and ⏪ ⏩ on the remote) ----------
  // The video is often in another frame than the button you're on, so a seek goes to every
  // frame of the website; each moves its own movie (the longest / biggest video it has).
  function theVideo() {
    let top = null, s = -1;
    for (const v of document.querySelectorAll('video')) {
      const d = isFinite(v.duration) ? v.duration : 0, a = area(v.getBoundingClientRect());
      const sc = (d > 300 ? 1e9 : 0) + (v.paused ? 0 : 1e8) + a + d;
      if (d > 60 && sc > s) { s = sc; top = v; }   // not short ad clips
    }
    return top;
  }
  const fmt = t => { t = Math.max(0, Math.floor(t)); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  let bubble = null, bubbleTimer = null;
  function showTime(v, delta, label) {      // a small "▶▶ 12:34 / 1:45:00" in the corner of the video
    try {
      if (!bubble || !bubble.isConnected) {
        bubble = document.createElement('div');
        bubble.id = '__vtvTime';
        bubble.style.cssText = 'position:fixed;z-index:2147483647;left:50%;bottom:12%;transform:translateX(-50%);' +
          'background:rgba(0,0,0,.75);color:#fff;font:600 22px system-ui,sans-serif;padding:8px 18px;border-radius:10px;pointer-events:none';
        (document.body || document.documentElement).appendChild(bubble);
      }
      bubble.textContent = (label || (delta < 0 ? '◀◀ ' : '▶▶ ')) + fmt(v.currentTime) + ' / ' + fmt(v.duration);
      bubble.style.display = 'block';
      clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(() => { if (bubble) bubble.style.display = 'none'; }, 1500);
    } catch (x) { }
  }
  function seekHere(delta) {
    const v = theVideo();
    if (v) {
      v.currentTime = Math.max(0, Math.min(v.duration - 1, v.currentTime + delta));
      showTime(v, delta);
      wake(v);
    }
    for (const f of kids()) { try { f.contentWindow.postMessage({ [MSG]: 'seek', delta }, '*'); } catch (x) { } }
  }
  function playPauseHere() {
    const v = theVideo();
    if (v) { if (v.paused) v.play().catch(() => { }); else v.pause(); showTime(v, 0, v.paused ? '❚❚ ' : '▶ '); }
    for (const f of kids()) { try { f.contentWindow.postMessage({ [MSG]: 'pp' }, '*'); } catch (x) { } }
  }
  function playPause() { if (TOP) playPauseHere(); else window.top.postMessage({ [MSG]: 'pptop' }, '*'); }
  window.addEventListener('message', ev => {
    const d = ev.data;
    if (!d || typeof d !== 'object') return;
    if (d[MSG] === 'pp' && ev.source === window.parent) playPauseHere();
    else if (d[MSG] === 'pptop' && TOP) playPauseHere();
  });
  // One press = 10 s. Held = a jump about 4 times a second (the remote repeats a held key far
  // faster than that, the rest is dropped): 10 s each for the first 3 s, then smoothly growing to
  // 50 s each after 10 s of holding, and no faster. (index.html has the same curve.)
  const holdStep = ms => Math.round(10 + 40 * Math.min(1, Math.max(0, (ms - 3000) / 7000)));
  let lastSeek = 0, lastSeekKey = 0, holdFrom = 0, holdDir = 0;
  function seek(dir) {
    const now = Date.now();
    if (now - lastSeekKey > 350 || dir !== holdDir) { holdFrom = now; holdDir = dir; }   // a new press
    lastSeekKey = now;
    if (now - lastSeek < 230) return;
    lastSeek = now;
    const delta = dir * holdStep(now - holdFrom);
    if (TOP) seekHere(delta); else window.top.postMessage({ [MSG]: 'seektop', delta }, '*');
  }
  window.addEventListener('message', ev => {
    const d = ev.data;
    if (!d || typeof d !== 'object' || typeof d.delta !== 'number' || !isFinite(d.delta) || Math.abs(d.delta) > 600) return;
    if (d[MSG] === 'seek' && ev.source === window.parent) seekHere(d.delta);
    else if (d[MSG] === 'seektop' && TOP) seekHere(d.delta);
  });
  // ---------- preloading behind a copy of the title page ----------
  // soft = the website is behind that copy: 'hold' = it loads and starts, but silently, and the
  // movie is paused as soon as it runs; 'go' = Play was pressed: it may run, still silently; '' =
  // the copy is gone. Rule: SOUND ONLY WITHOUT THE COPY. The copy goes when a video really runs
  // (any big one, also an ad), and in that same moment the sound comes on.
  // Commands come through window.scrollBy, which the app can call with two numbers.
  let soft = '', softMovie = null, began = false, running = false, titleCopy = null, pressed = false;
  try { if (PRE) soft = TOP && sessionStorage.getItem('__vtvShown') === '1' ? '' : 'hold'; } catch (x) { soft = 'hold'; }
  // Silent for real: the site may set muted / unmuted as it likes, that's only noted meanwhile.
  const MP = HTMLMediaElement.prototype, realMuted = Object.getOwnPropertyDescriptor(MP, 'muted'), realPlay = MP.play;
  const wants = new Map();
  function quiet(v) { if (!wants.has(v)) wants.set(v, realMuted.get.call(v)); realMuted.set.call(v, true); }
  if (soft) {
    Object.defineProperty(MP, 'muted', { configurable: true, enumerable: true,
      get() { return soft && wants.has(this) ? wants.get(this) : realMuted.get.call(this); },
      set(on) { if (soft) { quiet(this); wants.set(this, !!on); } else realMuted.set.call(this, on); } });
    MP.play = function () { if (soft) quiet(this); return realPlay.apply(this, arguments); };
  }
  const bigVideo = v => v.tagName === 'VIDEO' && area(v.getBoundingClientRect()) > innerWidth * innerHeight * .25;
  // The movie (long), or a big stream without a known length. (Not a short ad: that may run out, silently.)
  const mainVideo = v => isMovie(v) || (bigVideo(v) && !isFinite(v.duration) && v.readyState >= 2);
  function setSoft(to) {
    if (to === soft) return;
    soft = to;
    if (!to) { for (const [v, m] of wants) realMuted.set.call(v, m); wants.clear(); }
    else for (const v of document.querySelectorAll('video,audio')) quiet(v);
    if (to !== 'hold' && softMovie) {      // resume; again if the site's player stops it once more
      const v = softMovie, at = v.currentTime;
      let tries = 0;
      softMovie = null;
      const go = () => { if (v.paused) v.play().catch(() => { }); if (++tries < 8 && !(v.currentTime > at + .3)) setTimeout(go, 250); };
      go();
    }
    for (const f of kids()) try { f.contentWindow.postMessage({ [MSG]: 'soft', to }, '*'); } catch (x) { }
  }
  document.addEventListener('play', ev => {
    const v = ev.target;
    if (!soft || !v.pause) return;
    quiet(v);
    if (soft === 'hold' && v === softMovie) v.pause();
  }, true);
  const tellTop = what => { if (TOP) heard(what); else window.top.postMessage({ [MSG]: what }, '*'); };
  function heard(what) { if (what === 'began') began = true; else if (what === 'running') running = true; }
  for (const t of ['timeupdate', 'playing']) document.addEventListener(t, ev => {
    const v = ev.target;
    if (!soft || held || v.paused || !(v.currentTime > 0)) return;
    if (soft === 'hold' && mainVideo(v)) { softMovie = v; v.pause(); tellStarted(); tellTop('began'); }
    else if (soft === 'go' && (isMovie(v) || bigVideo(v))) tellTop('running');
  }, true);
  if (TOP && soft) {
    let root = null;
    const draw = () => {
      if (titleCopy || !document.documentElement) return;
      titleCopy = document.createElement('div');
      titleCopy.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:#000;pointer-events:none;margin:0;padding:0;display:block';
      root = titleCopy.attachShadow({ mode: 'closed' });
      const css = '*{pointer-events:none!important}' + PRE.css;
      try { const sh = new CSSStyleSheet(); sh.replaceSync(css); root.adoptedStyleSheets = [sh]; } catch (x) { const st = document.createElement('style'); st.textContent = css; root.append(st); }
      const d = document.createElement('div');
      d.className = 'appcopy'; d.innerHTML = PRE.html;
      root.append(d);
      document.documentElement.appendChild(titleCopy);
      // A small note next to Play: is the video ready? (And back in place if the site removes the copy.)
      const st = root.getElementById('dstatus'), sig = document.createElement('span');
      if (st) st.append(sig);
      const mine = titleCopy, tick = () => {
        if (titleCopy !== mine) return;
        if (!mine.isConnected) document.documentElement.appendChild(mine);
        const say = (st && st.textContent !== sig.textContent ? '   ·   ' : '') + (pressed ? 'Starting…' : began ? '● Ready' : 'Getting ready…');
        if (sig.textContent !== say) sig.textContent = say;
        setTimeout(tick, 100);
      };
      tick();
      for (const [id, x, y] of PRE.scroll) { const e = root.getElementById(id); if (e) { e.scrollLeft = x; e.scrollTop = y; } }
    };
    draw();
    if (!titleCopy) { const o = new MutationObserver(() => { draw(); if (titleCopy) o.disconnect(); }); o.observe(document, { childList: true }); }
    // You move around the title page: the copy follows (100000 + n = the n-th button has the focus,
    // 200000 + x = its row is scrolled to x, 300000 + y = the page is scrolled to y).
    copyMove = n => {
      if (!root) return;
      const all = [...root.querySelectorAll('[tabindex]')], now = root.querySelector('.isfocus');
      if (n < 200000) {
        const e = all[n - 100000];
        if (!e) return;
        if (now) now.classList.remove('isfocus');
        e.classList.add('isfocus');
        const info = root.getElementById('epinfo'), text = PRE.info && PRE.info[n - 100000];
        if (info && text) info.textContent = text;
      } else if (n < 300000) { const row = now && now.closest('.drow'); if (row) row.scrollLeft = n - 200000; }
      else root.getElementById('detail').scrollTop = n - 300000;
    };
  }
  var copyMove;
  function reveal() {                      // Play was pressed: the website, playing, instead of the copy
    if (pressed) return;
    pressed = true;
    try { sessionStorage.setItem('__vtvShown', '1'); } catch (x) { }
    setSoft('go');
    const t0 = Date.now();
    const look = () => {                   // the title page stays until a video runs (at most 10 s)
      if (!running && Date.now() - t0 < 10000) return setTimeout(look, 30);
      if (titleCopy) titleCopy.remove();
      titleCopy = null;
      setSoft('');
      if (running) tellStarted();
    };
    look();
  }
  if (TOP) {
    const scroll = window.scrollBy;
    window.scrollBy = function (x, y) {
      if (x !== 7654321) return scroll.apply(this, arguments);
      if (y === 1) reveal();
      else if (y === 2) setTimeout(() => ping('bye'), 60);     // makes the app notice at once that it was closed
      else if (y >= 100000 && copyMove && !pressed) copyMove(y);
    };
    window.addEventListener('message', ev => {
      const d = ev.data;
      if (!d || typeof d !== 'object') return;
      heard(d[MSG]);
      if (d[MSG] === 'soft?' && ev.source) ev.source.postMessage({ [MSG]: 'soft', to: soft }, '*');
    });
  } else {
    // Every frame starts silent and asks the top page (again and again: a message may get lost).
    window.addEventListener('message', ev => {
      if ((ev.source === window.parent || ev.source === window.top) && ev.data && typeof ev.data === 'object' && ev.data[MSG] === 'soft') setSoft(ev.data.to || '');
    });
    const again = () => { if (soft) { window.top.postMessage({ [MSG]: 'soft?' }, '*'); setTimeout(again, 400); } };
    again();
  }

  // ---------- the button-mode banner (light, short) ----------
  let bannerEl = null, bannerTimer = null;
  function showBanner(text, ms) {
    try {
      if (!bannerEl || !bannerEl.isConnected) {
        bannerEl = document.createElement('div');
        bannerEl.id = '__vtvBanner';
        bannerEl.style.cssText = 'position:fixed;z-index:2147483647;left:50%;bottom:4%;transform:translateX(-50%);' +
          'background:rgba(0,0,0,.56);color:#f2f4f7;font:600 13px/1.3 system-ui,sans-serif;letter-spacing:.02em;padding:5px 14px;' +
          'border-radius:999px;border:1px solid rgba(255,255,255,.14);box-shadow:0 2px 10px rgba(0,0,0,.35);' +
          'pointer-events:none;white-space:nowrap';
        (document.body || document.documentElement).appendChild(bannerEl);
      }
      bannerEl.textContent = text || 'Button mode on  ·  OK ×3 → cursor mode  ·  Menu ☰ ×2 → next episode';
      bannerEl.style.display = 'block';
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => { if (bannerEl) bannerEl.style.display = 'none'; }, ms || 6000);
    } catch (x) { }
  }
  // The button-mode info already showed right after "Please wait…": the first switch
  // to button mode (automatic) doesn't show it again; switching yourself (OK x3) does.
  let skipNextInfo = false;
  function infoBanner() { if (skipNextInfo) { skipNextInfo = false; return; } showBanner(); }
  if (TOP) window.addEventListener('message', ev => { if (ev.data && typeof ev.data === 'object' && ev.data[MSG] === 'banner') infoBanner(); });
  // As soon as the page loads (once per visit): "Please wait…" for 3 s, then the info.
  if (TOP) {
    const first = () => {
      if (soft) return;                         // (preloading: nobody is looking at the website yet)
      try { if (sessionStorage.getItem('__vtvHello')) return; sessionStorage.setItem('__vtvHello', '1'); } catch (x) { }
      showBanner('Please wait…', 3000);
      setTimeout(() => { showBanner(); skipNextInfo = true; }, 3000);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', first, { once: true }); else first();
  }

  // ---------- when the video starts playing (in button mode): go to the timeline ----------
  // Always at least two moves (so the player notices): already on the timeline = up, then down;
  // otherwise toward it (normally down) until it's reached (one more up + down if that took only
  // one move).
  let buttonsOn = false;
  function setButtons(on) {          // shared by every frame of the website
    if (TOP) broadcastMode(on); else window.top.postMessage({ [MSG]: 'mode', on: !!on }, '*');
  }
  function broadcastMode(on) {
    buttonsOn = !!on;
    for (const f of kids()) { try { f.contentWindow.postMessage({ [MSG]: 'mode', on: !!on }, '*'); } catch (x) { } }
  }
  window.addEventListener('message', ev => {
    const d = ev.data;
    if (!d || typeof d !== 'object' || d[MSG] !== 'mode') return;
    if (TOP) broadcastMode(d.on);
    else if (ev.source === window.parent) broadcastMode(d.on);
  });
  const onTimeline = () => current && current.isConnected && isTimeline(current);
  function timelineHere() { return candidates().map(c => c.e).find(isTimeline) || null; }
  let toTimelineBusy = false;
  function goToTimeline() {
    const tl = timelineHere();
    if (toTimelineBusy || !tl) return;
    toTimelineBusy = true;
    const cr = current && current.isConnected ? current.getBoundingClientRect() : null;
    const way = cr && tl.getBoundingClientRect().bottom <= cr.top ? 'up' : 'down';   // toward the timeline
    const steps = onTimeline() ? ['up', 'down'] : [way];
    let i = 0, moves = 0;
    const next = () => {
      if (i < steps.length) { move(steps[i++], null); moves++; ring(); return setTimeout(next, 40); }
      if (onTimeline()) {
        if (moves < 2) { steps.push('up', 'down'); return next(); }     // always at least two moves
        toTimelineBusy = false; return;
      }
      if (moves < 6) { steps.push(way); return next(); }
      const t = timelineHere();                     // not reachable that way: straight to it
      if (t) go({ e: t, r: t.getBoundingClientRect() }, 'down', null);
      ring();
      toTimelineBusy = false;
    };
    next();
  }
  document.addEventListener('play', ev => {
    if (!buttonsOn || !isMovie(ev.target)) return;
    // Right away; some players only add their controls a moment later, so look again until then.
    let tries = 0;
    const look = () => { if (timelineHere()) goToTimeline(); else if (tries++ < 20) setTimeout(look, 80); };
    setTimeout(look, 30);
  }, true);

  // ---------- quick start + the next episode in a second, hidden tab ----------
  // One request for a .m3u8 that doesn't exist = one "checking" event in the app's page (see tell()).
  function ping(name) { try { (new Image()).src = 'https://tylerhartmanbiz.github.io/weather-tv/signal/' + name + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.m3u8'; } catch (x) { } }
  const up = m => window.parent.postMessage({ [MSG]: m }, '*');
  // tab = a full-size frame with the next episode's page: invisible, silent and paused until it's
  // switched to. kids() = every frame except that one while it's still hidden.
  let tab = null, tabShown = false, tabReady = false, tabAlive = false, tabAt = 0, nextAt = 0, held = false;
  function kids() { return [...document.querySelectorAll('iframe')].filter(f => f !== tab || tabShown); }
  function setHeld(on) {
    held = on;
    if (on) for (const v of document.querySelectorAll('video,audio')) v.pause();
    for (const f of kids()) try { f.contentWindow.postMessage({ [MSG]: 'held', on }, '*'); } catch (x) { }
  }
  document.addEventListener('play', ev => { if (held && ev.target.pause) ev.target.pause(); }, true);
  let oldTab = null;
  function warmNext() {                     // load the next episode in the hidden tab
    if (!TOP || (tab && !tabShown) || !NEXT[nextAt]) return;
    oldTab = tab;
    tabShown = tabReady = tabAlive = false; tabAt = Date.now();
    tab = document.createElement('iframe');
    tab.id = '__vtvTab';
    tab.setAttribute('allow', 'autoplay; encrypted-media; fullscreen');
    tab.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;background:#000;z-index:2147483000;opacity:0;pointer-events:none';
    tab.src = NEXT[nextAt].u;
    document.documentElement.appendChild(tab);
  }
  let switching = false;
  function switchToNext() {                 // show it instead of the current episode
    if (!TOP || switching) return;
    warmNext();
    if (!tab || tabShown) return;           // no next one known: no answer, the app reopens the website
    switching = true;
    const t0 = Date.now();
    const look = () => {
      // Loading: wait up to 6 s. No sign of life 2 s after it was opened = the site refuses it.
      if (!tabReady && (tabAlive ? Date.now() - t0 < 6000 : Date.now() - tabAt < 2000)) return setTimeout(look, 50);
      switching = false;
      if (!tabReady) { tab.remove(); tab = oldTab; tabShown = !!tab; oldTab = null; ping('failed'); return; }   // (one ping = no)
      for (const v of document.querySelectorAll('video,audio')) v.pause();
      if (oldTab) oldTab.remove(); else if (document.body) document.body.replaceChildren();
      oldTab = null; tabShown = true; nextAt++;
      tab.style.opacity = '1'; tab.style.pointerEvents = 'auto';
      current = null;
      setHeld(false);
      broadcastMode(buttonsOn);
      try { tab.focus(); } catch (x) { }
      ping('switched'); setTimeout(() => ping('switched'), 60);
    };
    look();
  }
  // Is the middle of the page ready for the click? The innermost frame in the middle decides and
  // asks for it (one ping). It asks again when the click never arrived, or did nothing: slow
  // players appear late, and some sites swallow the first click.
  let changedAt = Date.now(), clickedAt = 0;
  new MutationObserver(() => { changedAt = Date.now(); }).observe(document, { childList: true, subtree: true });
  const middle = () => document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  const ask = () => { if (TOP) ping('ready'); else up('ready'); };
  function watchReady() {
    const t0 = Date.now();
    let asks = 0, askedAt = 0;
    const look = () => {
      const now = Date.now(), age = now - t0;
      if (startTold || asks >= 14 || age > 90000) return;
      setTimeout(look, asks ? 200 : 60);
      if (held && asks) { askedAt = now; return; }              // (hidden tab: clicked when it's switched to)
      const m = middle();
      if (!m || m === document.body || m === document.documentElement || m.tagName === 'IFRAME') return;
      if ([...document.querySelectorAll('video')].some(v => !v.paused)) return;      // plays or loads already
      if (!asks) {
        if (age < 250 || (document.readyState !== 'complete' && age < 1500) || (now - changedAt < 250 && age < 2500)) return;
      } else if (now - askedAt < (clickedAt > askedAt ? 2400 : 3000)) return;
      asks++; askedAt = now;
      ask();
    };
    look();
  }
  // Started: two pings (one = "click, please").
  let startTold = false, startedAt = 0;
  function tellStarted() {
    if (startTold) return;
    startTold = true; startedAt = Date.now();
    ping('started'); setTimeout(() => ping('started'), 60);
  }
  // A click asked for just before the movie started must not pause it again.
  for (const t of ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click']) window.addEventListener(t, ev => {
    if (!ev.isTrusted) return;
    clickedAt = Date.now();
    const mid = Math.abs(ev.clientX - innerWidth / 2) < 6 && Math.abs(ev.clientY - innerHeight / 2) < 6;    // (touchstart has none)
    const runs = (soft === 'hold' || (mid && !startTold)) && [...document.querySelectorAll('video')].some(v => !v.paused);   // loading: a click would stop it
    if (runs || startTold && (soft === 'hold' || Date.now() - startedAt < 2500)) { ev.stopImmediatePropagation(); if (ev.cancelable) ev.preventDefault(); }
  }, { capture: true, passive: false });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchReady, { once: true }); else watchReady();
  if (!TOP && /^https?:$|^about:$/.test(location.protocol)) up('hello');      // (not the browser's "refused" page)
  window.addEventListener('message', ev => {
    const d = ev.data;
    if (!d || typeof d !== 'object' || !d[MSG]) return;
    if (d[MSG] === 'held' && ev.source === window.parent && !TOP) setHeld(!!d.on);
    else if (TOP && d[MSG] === 'warm') warmNext();
    else if (TOP && d[MSG] === 'next') switchToNext();
    else if (d[MSG] === 'hello' || d[MSG] === 'ready') {
      const f = [...document.querySelectorAll('iframe')].find(x => x.contentWindow === ev.source);
      if (!f) return;
      if (d[MSG] === 'ready') { if (f === tab && !tabShown) tabReady = true; else if (f === middle()) ask(); return; }
      if (f === tab) tabAlive = true;
      ev.source.postMessage({ [MSG]: 'held', on: held || (f === tab && !tabShown) }, '*');
      if (buttonsOn) ev.source.postMessage({ [MSG]: 'mode', on: true }, '*');
    }
  });
  // The movie really plays: the remote can be unlocked.
  document.addEventListener('timeupdate', ev => {
    const v = ev.target;
    if (held || v.paused || !isMovie(v)) return;
    if (v.currentTime > 0) tellStarted();
    if (v.duration - v.currentTime <= 120) { if (TOP) warmNext(); else window.top.postMessage({ [MSG]: 'warm' }, '*'); }
  }, true);

  // ---------- tell the app when the episode is ending (for autoplay of the next one) ----------
  // 20 s before the end (the credits) and at the end. Newer app versions pass this on to the app's
  // page; older ones ignore it. Nothing else about the website is sent.
  const told = new WeakMap();
  function tell(name) {
    try { (new Image()).src = '/__videotv_event__?n=' + name + '&t=' + Date.now(); } catch (x) { }   // newer app
    // Every app version: three quick requests for .m3u8 addresses on the app's own site that don't
    // exist. The app notices any .m3u8 request, checks it (not a video: rejected) and tells its page
    // ("checking"); three in a row is the signal. Nothing about the website is sent.
    const t = Date.now();
    for (let i = 0; i < 3; i++) setTimeout(() => {
      try { (new Image()).src = 'https://tylerhartmanbiz.github.io/weather-tv/signal/' + name + '-' + t + '-' + i + '.m3u8'; } catch (x) { }
    }, i * 60);
  }
  document.addEventListener('timeupdate', ev => {
    const v = ev.target;
    if (!isMovie(v) || v.paused) return;
    const key = (v.currentSrc || '') + '|' + Math.round(v.duration);
    if (v.duration - v.currentTime <= 20 && v.currentTime > 60 && told.get(v) !== key) { told.set(v, key); tell('nearend'); }
  }, true);
  document.addEventListener('ended', ev => { if (isMovie(ev.target)) tell('ended'); }, true);

  // A slider that's the video's timeline (not volume): wide, or named like one, or as long as the video.
  // Many players' timelines aren't marked as sliders at all (just a bar you click), so it's
  // also recognised by its name (on it or just around it: the bar, its handle, its track) or
  // by its shape: a wide, thin bar.
  function nameOf(e) {
    const c = e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className;
    return ((e.getAttribute && e.getAttribute('aria-label') || '') + ' ' + (typeof c === 'string' ? c : '') + ' ' + (e.id || '') +
      ' ' + (e.getAttribute && e.getAttribute('data-plyr') || '')).toLowerCase();
  }
  const NOT_TIME = /volume|sound|audio|mute|bright|speed|caption|subtitle|quality|setting/;
  const TIME = /seek|progress|scrub|timeline|time-?bar|time-?rail|time-?slider|position|playbar|track|rail|slider|buffer/;
  function isTimeline(e) {
    if (!e || e.nodeType !== 1 || e.tagName === 'IFRAME' || e.tagName === 'VIDEO' || !theVideo()) return false;
    const r = e.getBoundingClientRect();
    let x = e;
    for (let i = 0; i < 4 && x && x.nodeType === 1 && x !== document.body; i++, x = parentOf(x)) {
      const n = nameOf(x);
      if (NOT_TIME.test(n)) return false;
      if (TIME.test(n) && x.getBoundingClientRect().width > innerWidth * 0.2) return true;
    }
    if (isSlider(e)) {
      const max = +(e.getAttribute('aria-valuemax') || (e.tagName === 'INPUT' ? e.max : 0)), v = theVideo();
      if (v && max > 60 && Math.abs(max - v.duration) < 5) return true;
      return r.width > innerWidth * 0.3;
    }
    // A wide, thin bar in a page that has the movie.
    return r.width > innerWidth * 0.35 && r.height > 0 && r.height <= Math.max(32, innerHeight * 0.06) && !!theVideo();
  }

  // ---------- keys ----------
  window.addEventListener('keydown', ev => {
    if (!ev.isTrusted) return;
    const dir = DIRS[ev.key];
    const el = current && current.isConnected && current.tagName !== 'IFRAME' ? current : deepActive();
    if ((dir || ev.key === 'Enter') && idle && current && current.isConnected && current.tagName !== 'IFRAME') {
      active();
      // Hidden: this press only shows the outline again (◀ ▶ on the timeline still seek at once).
      if (!(isTimeline(el) && (dir === 'left' || dir === 'right'))) {
        ev.preventDefault(); ev.stopImmediatePropagation(); ring();
        return;
      }
    }
    if (dir || ev.key === 'Enter') active();
    if (dir) {
      if (dir === 'left' || dir === 'right') {
        if (isTimeline(el) && el !== passSlider) {       // the timeline: we move the video ourselves
          ev.preventDefault(); ev.stopImmediatePropagation();
          wake(el); seek(dir === 'left' ? -1 : 1);
          return;
        }
        if (isText(el) || (isSlider(el) && el !== passSlider && !atEnd(el, dir))) { wake(el); return; }  // the site changes it
      }
      if (el && el.tagName === 'SELECT') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      move(dir, null);
    } else if (ev.key === 'End') {                // site-control.js: button mode is on (+ its banner)
      ev.preventDefault();
      ev.stopImmediatePropagation();
      setButtons(true);
      if (TOP) infoBanner(); else window.top.postMessage({ [MSG]: 'banner' }, '*');
    } else if (ev.key === 'Tab') {                // site-control.js: Tab = the next episode's tab, Shift+Tab = load it
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (!TOP) window.top.postMessage({ [MSG]: ev.shiftKey ? 'warm' : 'next' }, '*'); else if (ev.shiftKey) warmNext(); else switchToNext();
    } else if (ev.key === 'Home') {               // site-control.js: back to cursor mode
      ev.preventDefault();
      ev.stopImmediatePropagation();
      setButtons(false);
    } else if (ev.key === 'PageUp' || ev.key === 'PageDown') {   // ⏪ ⏩ on the remote (sent by site-control.js)
      ev.preventDefault();
      ev.stopImmediatePropagation();
      seek(ev.key === 'PageUp' ? -1 : 1);
    } else if (ev.key === 'Enter') {
      const t = current && current.isConnected && current.tagName !== 'IFRAME' ? current : el;
      if (!t || isText(t) || t.tagName === 'SELECT') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (isTimeline(t)) { playPause(); return; }      // OK on the timeline: pause / play (no jump to the middle)
      if (isSlider(t)) { passSlider = passSlider === t ? null : t; ring(); return; }   // ◀ ▶: change it / go past it
      press(t);
    }
  }, true);

  function press(e) {
    wake(e);
    const r = e.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, composed: true, view: window, button: 0,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    try {
      e.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ pointerId: 1, isPrimary: true, pointerType: 'mouse' }, o)));
      e.dispatchEvent(new MouseEvent('mousedown', o));
      e.dispatchEvent(new PointerEvent('pointerup', Object.assign({ pointerId: 1, isPrimary: true, pointerType: 'mouse' }, o)));
      e.dispatchEvent(new MouseEvent('mouseup', o));
    } catch (x) { }
    if (typeof e.click === 'function') e.click(); else e.dispatchEvent(new MouseEvent('click', o));
    setTimeout(ring, 50);
  }

  // ---------- the blue outline around the chosen button ----------
  // Hidden after 3 s without a key press (like the cursor in cursor mode); the next press only
  // brings it back, in the same place.
  const HIDE_AFTER_MS = 3000;
  let box = null, lastActive = Date.now(), idle = false;
  function idleCss() {
    if (document.getElementById('__vtvIdleCss') || !document.documentElement) return;
    const st = document.createElement('style');
    st.id = '__vtvIdleCss';
    st.textContent = 'html.__vtvIdle *:focus,html.__vtvIdle *:focus-visible{outline:none !important;box-shadow:none !important}';
    (document.head || document.documentElement).appendChild(st);
  }
  function active() {
    lastActive = Date.now();
    if (!idle) return;
    idle = false;
    document.documentElement.classList.remove('__vtvIdle');
  }
  function ring() {
    if (Date.now() - lastActive > HIDE_AFTER_MS) {
      if (!idle) { idle = true; idleCss(); document.documentElement.classList.add('__vtvIdle'); }
      if (box) box.style.display = 'none';
      return;
    }
    const e = current;
    const host = document.fullscreenElement || document.documentElement;
    if (!e || !e.isConnected || e.tagName === 'IFRAME' || !document.hasFocus()) { if (box) box.style.display = 'none'; return; }
    if (!box || !box.isConnected || box.parentNode !== host) {
      if (box) box.remove();
      box = document.createElement('div');
      box.id = '__vtvRing';
      box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:4px solid #3d7cff;' +
        'border-radius:6px;box-shadow:0 0 0 3px rgba(255,255,255,.8),0 0 14px 4px rgba(61,124,255,.7);' +
        'box-sizing:border-box;margin:0;padding:0;transition:all .08s';
      host.appendChild(box);
    }
    const r = e.getBoundingClientRect();
    box.style.display = 'block';
    box.style.borderStyle = e === passSlider || (passSlider && passSlider === deepActive()) ? 'dashed' : 'solid';
    box.style.left = (r.left - 5) + 'px';
    box.style.top = (r.top - 5) + 'px';
    box.style.width = (r.width + 10) + 'px';
    box.style.height = (r.height + 10) + 'px';
  }
  setInterval(ring, 250);
  window.addEventListener('blur', () => { if (box) box.style.display = 'none'; });
  window.addEventListener('focus', ring);
  // ---------- overlays: removed, always (both modes, every page and frame) ----------
  // Sites lay things over the page or the video: tinted "screens" with a QR code or a countdown
  // X, popups, dimmed backdrops, see-through "click catchers" that open ads. Anything lying on
  // top of the video or on top of the page is hidden as soon as it shows, and kept hidden.
  // Kept: the player itself (anything that holds the video or a player-sized frame / canvas),
  // the player's own controls, and normal page layout (something that isn't on top of anything).
  function isOurs(e) { return e.id === '__vtvRing' || e.id === '__vtvBanner' || e.id === '__vtvTime' || e === tab || (titleCopy && e === titleCopy); }
  function area(r) { return Math.max(0, r.width) * Math.max(0, r.height); }
  function coverage(r, m) {   // how much of rect m is covered by rect r (0..1)
    const w = Math.min(r.right, m.right) - Math.max(r.left, m.left), h = Math.min(r.bottom, m.bottom) - Math.max(r.top, m.top);
    return w > 0 && h > 0 ? (w * h) / Math.max(1, area(m)) : 0;
  }
  function screenRect() { return { left: 0, top: 0, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight }; }
  // The video player: a video, or a frame / canvas / plugin big enough to be one. (A QR code
  // drawn on a canvas, or a small ad frame, isn't.)
  function isPlayer(m) {
    if (!m || m.nodeType !== 1 || !m.matches('video,iframe,embed,object,canvas')) return false;
    const a = area(m.getBoundingClientRect()), sa = innerWidth * innerHeight;
    return m.tagName === 'VIDEO' ? a > sa * 0.03 : a > sa * 0.25;
  }
  function holdsPlayer(e) {
    if (isPlayer(e)) return true;
    for (const m of e.querySelectorAll('video,iframe,embed,object,canvas')) if (isPlayer(m)) return true;
    return holdsMovie(e);
  }
  // The movie itself: a video longer than 5 minutes (ads and QR clips are short). Whatever holds
  // it is never hidden, at any size (players often start at 0 x 0 and grow once it loads).
  const isMovie = v => v.tagName === 'VIDEO' && isFinite(v.duration) && v.duration > 300;
  const isEndless = v => v.tagName === 'VIDEO' && v.duration === Infinity && bigVideo(v);     // a stream without a known length
  function holdsMovie(e) {
    if (isMovie(e) || isEndless(e)) return true;
    for (const v of e.querySelectorAll('video')) if (isMovie(v) || isEndless(v)) return true;
    return false;
  }
  function playerBox(m) {     // the player's own box: the video's ancestor that's about its size
    let box = m;
    const v = area(m.getBoundingClientRect());
    for (let p = parentOf(m); p && p.nodeType === 1 && p !== document.body && p !== document.documentElement; p = parentOf(p)) {
      if (area(p.getBoundingClientRect()) > v * 2.2 + 20000) break;
      box = p;
    }
    return box;
  }
  function contains(a, b) {   // a contains b (through shadow roots too)
    for (let x = b; x; x = parentOf(x)) if (x === a) return true;
    return false;
  }
  // A see-through tint (e.g. 50% white or black) rather than buttons or a picture.
  const tintSince = new WeakMap();
  function lastingTint(e, st) {   // tinted for over 0.6 s (not just a player's fade-in / fade-out)
    if (!tint(e, st)) { tintSince.delete(e); return false; }
    const now = Date.now();
    if (!tintSince.has(e)) { tintSince.set(e, now); soonAgain(); return false; }
    return now - tintSince.get(e) > 600;
  }
  function tint(e, st) {
    if (st.backgroundImage && st.backgroundImage !== 'none') return false;   // a poster / picture
    if (e.querySelector('video')) return false;
    // A poster (a picture filling most of it) isn't a tint; a small picture (a QR code) is fine.
    const ea = area(e.getBoundingClientRect());
    for (const i of e.querySelectorAll('img,picture')) if (area(i.getBoundingClientRect()) > ea * 0.5) return false;
    const m = /rgba?\(([^)]+)\)/.exec(st.backgroundColor || '');
    const alpha = m ? (m[1].split(',')[3] === undefined ? 1 : parseFloat(m[1].split(',')[3])) : 0;
    const op = parseFloat(st.opacity || '1'), seen = alpha * (isFinite(op) ? op : 1);
    return seen > 0.15 && seen < 0.97;    // part see-through, like a 50% white screen
  }

  // ---------- captions stay ----------
  // Players often draw captions in a see-through layer as big as the video, with only the text at
  // the bottom (and nothing in it between lines). So what counts is where the TEXT is, not the
  // layer: just text, in the bottom 30% of the video, no pictures / frames / buttons / links and
  // no tint or background over the screen. Once recognised, a layer stays recognised.
  const captions = new WeakSet(), probed = new WeakMap();
  const CAPTION_NAME = /caption|subtitle|text-?track|\bcues?\b|\bvtt/i;
  const named = e => CAPTION_NAME.test((e.id || '') + ' ' + (e.getAttribute('class') || ''));
  const NOT_CAPTION = 'img,picture,video,iframe,embed,object,canvas,button,input,select,textarea,a[href],[role=button],[onclick]';
  function plain(e) {            // nothing in it that captions don't have
    if (e.matches(NOT_CAPTION) || e.querySelector(NOT_CAPTION)) return false;
    const all = [e, ...e.querySelectorAll('*')];
    if (all.length > 80) return false;
    for (const x of all) {       // a background (tint, solid, picture) is fine behind a line, not over the screen
      if (x.getBoundingClientRect().height < innerHeight * 0.5) continue;
      const st = getComputedStyle(x), m = /rgba?\(([^)]+)\)/.exec(st.backgroundColor || ''), a = m && m[1].split(',')[3];
      if ((m && (a === undefined || parseFloat(a) > 0.05)) || st.backgroundImage !== 'none' ||
        (st.backdropFilter && st.backdropFilter !== 'none')) return false;
    }
    return true;
  }
  function textBox(e) {          // where its visible text is (null = none)
    let top = Infinity, bottom = -Infinity;
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), r = document.createRange();
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.data.trim() || getComputedStyle(n.parentElement).visibility === 'hidden') continue;
      r.selectNodeContents(n);
      for (const c of r.getClientRects()) if (c.width && c.height) { top = Math.min(top, c.top); bottom = Math.max(bottom, c.bottom); }
    }
    return bottom > top ? { top, bottom } : null;
  }
  function isCaptions(e) {
    if (!plain(e)) { captions.delete(e); return false; }
    if (captions.has(e)) return true;
    const t = textBox(e);
    // Empty: harmless if clicks go through it, or if it's called captions / subtitles.
    if (!t) return getComputedStyle(e).pointerEvents === 'none' || named(e);
    let v = null;
    for (const m of document.querySelectorAll('video')) { const r = m.getBoundingClientRect(); if (!v || area(r) > area(v)) v = r; }
    if (!v || area(v) < innerWidth * innerHeight * 0.03) v = screenRect();
    if ((t.top + t.bottom) / 2 < v.top + v.height * 0.7) return false;
    captions.add(e);
    return true;
  }
  // Captions and an ad in the same wrapper: hide the rest of it, keep the captions.
  function spareCaptions(e, why) {
    const c = [...e.querySelectorAll('[class],[id]')].find(x => named(x) && isCaptions(x));
    if (!c) return false;
    for (let x = c; x !== e; x = parentOf(x)) for (const o of parentOf(x).children)
      if (o !== x && !named(o) && !/^(STYLE|SCRIPT)$/.test(o.tagName)) hide(o, why);
    return true;
  }
  // A layer hidden while it was empty: did caption text turn up in it? (Looked at only when its
  // text changed; shown and hidden again at once, so nothing is painted.)
  function wasCaptions(e) {
    const t = (e.textContent || '').trim();
    if (!t || t === probed.get(e)) return false;
    probed.set(e, t);
    const now = e.style.cssText;
    for (const [k, v, pr] of before.get(e) || []) { if (v) e.style.setProperty(k, v, pr); else e.style.removeProperty(k); }
    const yes = isCaptions(e);
    e.style.cssText = now;
    return yes;
  }

  const hidden = new Set(), before = new Map();
  function hide(e, why) {
    if (holdsMovie(e)) return;                   // never the movie (or what holds it)
    if (!hidden.has(e)) {
      if (isCaptions(e)) {                       // captions stay, but can't catch clicks (ads can't hide as them)
        if (getComputedStyle(e).pointerEvents !== 'none') e.style.setProperty('pointer-events', 'none', 'important');
        return;
      }
      if (spareCaptions(e, why)) return;
    }
    if (!before.has(e)) before.set(e, ['display', 'visibility', 'pointer-events'].map(k =>
      [k, e.style.getPropertyValue(k), e.style.getPropertyPriority(k)]));
    e.style.setProperty('display', 'none', 'important');
    e.style.setProperty('visibility', 'hidden', 'important');
    e.style.setProperty('pointer-events', 'none', 'important');
    if (hidden.has(e)) return;
    hidden.add(e);
    try { console.log('[video tv] overlay removed (' + why + ')', e.tagName, String(e.className || '').slice(0, 60)); } catch (x) { }
    for (const r of [document.documentElement, document.body]) {   // popups often lock scrolling
      if (r && getComputedStyle(r).overflow === 'hidden') r.style.setProperty('overflow', 'auto', 'important');
    }
  }
  function unhide(e, why) {      // put it back exactly as the site had it
    hidden.delete(e);
    for (const [k, v, pr] of before.get(e) || []) { if (v) e.style.setProperty(k, v, pr); else e.style.removeProperty(k); }
    before.delete(e);
    try { console.log('[video tv] overlay put back (' + why + ')', e.tagName); } catch (x) { }
  }
  // The movie loaded or started inside something hidden: that was the player, show it again.
  for (const t of ['loadedmetadata', 'durationchange', 'playing']) document.addEventListener(t, ev => {
    if (!isMovie(ev.target)) return;
    for (const e of [...hidden]) if (contains(e, ev.target)) unhide(e, 'the movie is in it');
  }, true);

  // The biggest thing around `hit` that still doesn't hold the player = the whole overlay.
  function overlayRoot(hit, stopAt) {
    let o = hit;
    for (let p = parentOf(o); p && p.nodeType === 1 && p !== document.body && p !== document.documentElement; p = parentOf(p)) {
      if (p === stopAt || holdsPlayer(p) || contains(p, stopAt)) break;
      o = p;
    }
    return o;
  }
  // Is e on top of something else (not just the page's own layout)? Looks at what's underneath.
  function onTopOfSomething(e, r) {
    const pts = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
    for (const [fx, fy] of pts) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      for (const u of document.elementsFromPoint(x, y)) {
        if (u === e || contains(e, u) || contains(u, e) || isOurs(u)) continue;
        if (u === document.body || u === document.documentElement) continue;
        const ur = u.getBoundingClientRect();
        if (area(ur) > 2500) return true;       // a real thing lies under it
      }
    }
    return false;
  }

  function sweep() {
    if (!document.body) return;
    for (const e of [...hidden]) {
      if (!e.isConnected) { hidden.delete(e); before.delete(e); continue; }
      if (holdsMovie(e)) { unhide(e, 'it holds the movie'); continue; }
      if (wasCaptions(e)) { unhide(e, 'captions'); hide(e, 'captions'); continue; }   // (hide: only stops it catching clicks)
      if (getComputedStyle(e).display !== 'none') hide(e, 'came back');
    }
    if (document.fullscreenElement) return;
    const sa = innerWidth * innerHeight, scr = screenRect();
    const players = [...document.querySelectorAll('video,iframe,embed,object,canvas')].filter(m => m !== tab || tabShown).filter(isPlayer)
      .map(m => ({ m, r: m.getBoundingClientRect(), box: playerBox(m) }));

    // 1) Whatever is on top of the video: check a few spots on it.
    for (const p of players) {
      if (p.m.getClientRects().length === 0) continue;          // hidden by now (e.g. an ad frame just removed)
      const r = p.r;
      for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        const stack = document.elementsFromPoint(x, y);
        for (const u of stack) {
          if (u === p.m || contains(u, p.m)) break;              // reached the player: nothing more on top
          if (isOurs(u) || hidden.has(u)) continue;
          const o = overlayRoot(u, p.m);
          const ost = getComputedStyle(o), or = o.getBoundingClientRect();
          if (contains(p.box, o)) {
            // Inside the player's own box: its controls / poster stay, but a tinted screen
            // over (nearly) the whole video goes.
            if (coverage(or, r) > 0.8 && !o.querySelector('video') && lastingTint(o, ost)) hide(o, 'tinted screen over the video');
            break;
          }
          if (coverage(or, r) > 0.3 || area(or) > sa * 0.2) hide(o, 'on top of the video');
          break;
        }
      }
    }

    // 2) Big layers over the page (popups, backdrops, tinted screens), video or not.
    const els = document.body.getElementsByTagName('*');
    for (let i = 0; i < els.length && i < 8000; i++) {
      const e = els[i];
      if (hidden.has(e) || isOurs(e)) continue;
      const st = getComputedStyle(e);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      if (st.position !== 'fixed' && st.position !== 'absolute') continue;
      const r = e.getBoundingClientRect();
      if (coverage(r, scr) < 0.5) continue;
      if (holdsPlayer(e)) continue;                               // the player (or the whole page) itself
      if (players.some(p => contains(p.box, e))) continue;        // the player's own layers (rule 1 handles tints)
      // Fixed to the screen: on top of anything, or tinted. Otherwise (absolute) only when it's
      // tinted or forced to the very front (players build their own full-size layers like this).
      const front = parseInt(st.zIndex, 10) >= 1000;
      if (st.position === 'fixed' ? onTopOfSomething(e, r) || lastingTint(e, st)
          : lastingTint(e, st) || (front && onTopOfSomething(e, r))) hide(e, 'covers the screen');
    }
  }
  // Menu ☰ on the remote (site-control.js presses Escape on the page): remove whatever lies on
  // top of the player, no questions asked (never the movie / player itself). In every frame.
  const zapped = new Set();
  function zap() {
    if (!document.body) return;
    const isP = m => m && m.nodeType === 1 && (isPlayer(m) || isMovie(m));
    let n = 0;
    for (let i = 1; i <= 4; i++) for (let j = 1; j <= 4; j++) {
      const stack = document.elementsFromPoint(innerWidth * i / 5, innerHeight * j / 5);
      // The player at this spot = the bottom-most video / player-sized frame. Everything lying on
      // top of it goes, even another big frame (ads come as full-screen frames too).
      let k = -1;
      for (let x = stack.length - 1; x >= 0; x--) if (isP(stack[x])) { k = x; break; }
      if (k < 0) continue;
      const player = stack[k];
      for (let x = 0; x < k; x++) {
        const u = stack[x];
        if (isOurs(u) || hidden.has(u) || contains(u, player) || area(u.getBoundingClientRect()) < 1500) continue;
        let o = u;                                                  // the whole layer, up to the player
        for (let p = parentOf(o); p && p.nodeType === 1 && p !== document.body && p !== document.documentElement; p = parentOf(p)) {
          if (contains(p, player) || holdsMovie(p)) break;
          o = p;
        }
        if (holdsMovie(o) || hidden.has(o)) continue;
        hide(o, 'Menu: removed by hand');
        if (hidden.has(o)) { zapped.add(o); n++; }        // (captions stay)
      }
    }
    for (const f of kids()) { try { f.contentWindow.postMessage({ [MSG]: 'zap' }, '*'); } catch (x) { } }
    return n;
  }
  function unzap() { for (const e of zapped) if (hidden.has(e)) unhide(e, 'Menu: put back'); zapped.clear(); }
  function menuKey() {             // remove what's on top; if there's nothing left, put it all back
    if (zap() || !zapped.size) return;
    unzap();
    for (const f of kids()) { try { f.contentWindow.postMessage({ [MSG]: 'unzap' }, '*'); } catch (x) { } }
  }
  window.addEventListener('message', ev => {
    if (!ev.data || typeof ev.data !== 'object' || ev.source !== window.parent) return;
    if (ev.data[MSG] === 'zap') zap(); else if (ev.data[MSG] === 'unzap') unzap();
  });
  window.addEventListener('keydown', ev => {
    if (!ev.isTrusted || ev.key !== 'Escape') return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (!TOP) { window.top.postMessage({ [MSG]: 'zaptop' }, '*'); return; }
    menuKey();
  }, true);
  if (TOP) window.addEventListener('message', ev => { if (ev.data && typeof ev.data === 'object' && ev.data[MSG] === 'zaptop') menuKey(); });

  function soonAgain() { setTimeout(soon, 700); }
  let sweepQueued = false;
  function soon() { if (!sweepQueued) { sweepQueued = true; setTimeout(() => { sweepQueued = false; try { sweep(); } catch (x) { } }, 150); } }
  new MutationObserver(soon).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
  setInterval(soon, 1000);
  document.addEventListener('DOMContentLoaded', soon);

  document.addEventListener('focusin', () => {
    const a = deepActive();
    // The site moved focus itself (e.g. to the next menu item): follow it, unless it's something
    // huge like the whole video or player box (from there ▲ ▼ ◀ ▶ would lead nowhere useful).
    if (a && a !== current && a.tagName !== 'IFRAME' && a.id !== '__vtvRing' && !huge(a)) current = a;
    ring();
  }, true);
})();
