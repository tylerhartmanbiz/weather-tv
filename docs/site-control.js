// How the TV remote drives the video website (the full-screen site you use after ▶ Open).
//
// This file is LIVE: edit it, push, and the TV uses the new version on its next launch (or
// press Menu ☰). No reinstall. The app (APK) only does the basic actions it is asked for, inside
// its sandbox: move the cursor, tap, put the "finger" down / lift it, scroll, show a text bar,
// close. Everything about WHEN and HOW is decided here.
//
// Two modes (press OK 3 times quickly to switch). The website opens in button mode.
//   cursor mode   a round cursor: arrows move it, OK clicks, hold OK to drag
//   button mode   no cursor: arrows jump between the site's own buttons (play, timeline, captions,
//                 settings...), like a TV browser. On a timeline / volume slider, ◀ ▶ change it
//                 and ▲ ▼ leave it (OK on a slider: ◀ ▶ go past it). OK presses the outlined button.
//                 ⏪ ⏩ rewind / fast-forward the video (both modes; held = keeps going). Menu ☰ removes
//                 whatever lies on top of the video (press again to put it back).
//                 How it finds the buttons: site-nav.js, which the app puts into the website. That
//                 file also removes overlays (popups, ad layers over the video) in both modes.
//
// Hold Back for 3 seconds to close the website even if this file is broken.
(function () {
  'use strict';

  // ---------- settings: change these freely ----------
  const S = {
    autoClick: true,          // click the middle of the screen once, after the page shows...
    // ...as soon as site-nav.js says the player is ready, at the latest this long after it shows
    autoClickAfterMs: 3000,
    quickStart: true,         // false = always wait the full times (autoClickAfterMs, buttonsAfterMs)
    noClicksFirstMs: 6000,    // your clicks are ignored this long after the website starts loading (the auto click isn't)
    autoHold: false,          // put the finger down in the middle as soon as the page shows (hold mode)
    autoHoldAfterMs: 150,     // ...this long after the page shows (after the click, if autoClick)
    holdToGrabMs: 800,        // hold OK this long to grab (start dragging)
    moveStep: repeat => 14 + Math.min(repeat * 8, 60),   // pixels per arrow press (faster when held)
    dragStep: repeat => 8 + Math.min(repeat * 4, 40),    // same, while holding (finer)
    hint: '',                 // text for a bar at the bottom while the site is shown ('' = no bar)
    // Hide the round cursor after this long without a button press (null = always show).
    // The next arrow / OK press only brings it back, in the same place.
    hideCursorAfterMs: 3000,
    multiPressMs: 400,        // OK presses this close together count as a triple press (switch mode)
    modeHintMs: 3500,         // how long the "button mode" / "cursor mode" note shows
    startMode: 'buttons',     // 'buttons' or 'cursor': the mode the website opens in
    buttonsAfterMs: 15000,    // ...then button mode when the video plays, at the latest this long after the page appeared
                              //    (null = never; not if you already switched yourself with OK x3)
    backTwiceMs: 2000,        // Back closes the website only when pressed twice within this long
    // Sent to the app (newer app versions; older ones ignore it):
    timeoutMin: 0,            // close the website by itself after this many minutes (0 = never)
    sniff: false,             // also catch video links hidden without .m3u8/.mp4 in their name
  };

  // ---------- talking to the app ----------
  let chain = Promise.resolve();
  let state = {};               // {open, w, h, x, y, dragging, density} from the app
  let holding = false;          // finger down? (known right away, not only after the app answers)
  let swallow = null;          // a key whose press only revealed the cursor
  // Commands run one after another, in order (so a "down" never overtakes a "move").
  let shownAt = 0, locked = true;   // locked: see onKey
  const isClick = (op, params) => op === 'tap' || op === 'down' ||
    (op === 'key' && params && (params.code === 'enter' || params.code === 'space'));
  function cmd(op, params, auto) {   // auto = the program's own click (never held back)
    if (!auto && locked && isClick(op, params) && Date.now() - shownAt < S.noClicksFirstMs) return chain;   // yours, too soon: ignored
    if (op === 'down') holding = true;
    else if (op === 'up' || op === 'close') holding = false;
    const q = Object.entries(params || {}).map(([k, v]) => '&' + k + '=' + encodeURIComponent(v)).join('');
    chain = chain.then(() => fetch('api/site?op=' + op + q, { cache: 'no-store' })
      .then(r => r.json()).then(s => { state = s; return s; }).catch(() => state));
    return chain;
  }

  // ---------- behaviour ----------
  let autoDone = false;
  let okStartedDrag = false;   // this OK press began the drag (its release keeps holding)
  let mode = S.startMode;      // 'cursor' | 'buttons'
  let entered = false;         // button mode really begun (on this website / episode)
  let started = false;         // the video plays

  // ---------- OK pressed 3 times quickly = switch mode ----------
  // Each press waits that long before it clicks, so a triple press never clicks anything.
  let okCount = 0, lastOkAt = 0, pendingOk = null, pendingFns = [], hintTimer = null;
  function countOk() {           // on each new OK press; true = it was the 3rd (mode switched)
    const now = Date.now();
    okCount = now - lastOkAt < S.multiPressMs ? okCount + 1 : 1;
    lastOkAt = now;
    if (okCount < 3) return false;
    okCount = 0;
    clearTimeout(pendingOk); pendingOk = null; pendingFns = [];
    if (mode === 'cursor' && !(state.nav && state.navReady)) {
      if (state.nav) {           // app can do it, the page script just hadn't arrived: send it now
        sendNav(true).then(() => cmd('hello')).then(s => {
          note(s && s.navReady ? 'Button mode is ready from the next website you open'
            : 'Button mode couldn\'t start (no connection?) · try again');
        });
      } else {                   // the app on the TV predates button mode (it can't reach into the website)
        note('Button mode needs the app update from Nov 26 (one install, then it updates live)');
      }
      return true;
    }
    switchedByHand = true;
    setMode(mode === 'cursor' ? 'buttons' : 'cursor');
    return true;
  }
  function okAction(fn) {        // on OK release: do it once it's clear this isn't a triple press
    pendingFns.push(fn);
    clearTimeout(pendingOk);
    pendingOk = setTimeout(() => { pendingOk = null; const f = pendingFns; pendingFns = []; f.forEach(g => g()); },
      Math.max(0, S.multiPressMs - (Date.now() - lastOkAt)));
  }
  // The button-mode banner: drawn inside the website by site-nav.js (lighter than the app's own
  // bar). The app can only press keys there, so the End key is the signal to show it.
  function banner() { cmd('key', { code: 'end' }); }
  function note(text) {
    clearTimeout(hintTimer);
    cmd('hint', { text });
    hintTimer = setTimeout(() => cmd('hint', { text: S.hint }), S.modeHintMs);
  }
  function setMode(m, quiet) {
    mode = m;
    clearTimeout(hideTimer);
    if (holding) cmd('up');
    if (m === 'buttons') {
      if (!hiddenAt && state.w) hiddenAt = { x: state.x, y: state.y };
      if (state.w) cmd('cursor', { x: state.w + 500, y: state.h + 500 });   // cursor off screen
      cmd('focus');
      if (!quiet) banner();
    } else {
      if (state.nav) cmd('key', { code: 'home' });  // tell site-nav.js: not button mode any more
      if (!reveal()) cmd('center');
      idle();
      if (!quiet) note('Cursor mode · OK ×3 = button mode');
    }
  }

  // ---------- hiding the cursor when the remote isn't used ----------
  let hideTimer = null, hiddenAt = null;   // hiddenAt = where the cursor was when hidden
  function idle() {
    clearTimeout(hideTimer);
    if (S.hideCursorAfterMs == null || mode !== 'cursor') return;
    hideTimer = setTimeout(() => {
      if (hiddenAt || !state.open || !state.w) return;
      hiddenAt = { x: state.x, y: state.y };
      cmd('cursor', { x: state.w + 500, y: state.h + 500 });   // parked off screen
    }, S.hideCursorAfterMs);
  }
  // Cursor out of sight until it's needed (the next arrow / OK press brings it back to the middle).
  function park() {
    clearTimeout(hideTimer);
    if (!state.open || !state.w) return;
    hiddenAt = { x: state.w + 500, y: state.h + 500 };
    cmd('cursor', hiddenAt);
  }
  function reveal() {          // true if the cursor was hidden (this press only shows it)
    if (!hiddenAt) return false;
    if (state.w && (hiddenAt.x > state.w || hiddenAt.y > state.h)) cmd('center');   // was never on screen
    else cmd('cursor', hiddenAt);
    hiddenAt = null;
    return true;
  }

  let modeTimer = null, switchedByHand = false, backAt = 0, modeTimerStarted = false;
  // Until button mode has come on (S.buttonsAfterMs after the page loaded) the remote does
  // nothing but Back, so nothing is pressed or moved by accident while the page sets itself up.
  let lockFallback = null;
  // Back closes the website only when pressed twice (one press could be a mistake).
  function backPressed() {
    const now = Date.now();
    if (now - backAt < S.backTwiceMs) { backAt = 0; closeNow(); return; }
    backAt = now;
    note('Press Back again to close the website');
  }
  // ---------- preloading (index.html decides when) ----------
  // The website is open but covered by a copy of the title page, so the remote still belongs to
  // the title page: keys go there (window.preKey). 'closing' = told to close, not gone yet.
  let pre = null, preStarted = false, revealing = false;       // null | 'open' | 'closing'
  const say = n => cmd('scroll', { dx: 7654321, dy: n });     // to site-nav.js, see there
  // The app shows the website's empty (white) page until it answers. Its hint box is drawn above
  // the website and is nearly black, so blank text as big as the screen makes that dark instead.
  // With the title's name and first words, as the title page is about to appear.
  let card = '';
  const darkBox = () => ('\u2003'.repeat(70) + '\u2800' + '\n\u2800'.repeat(4) + card + '\n\u2800'.repeat(38)).slice(0, 299);
  let dark = false, darkTimer = null;
  function setDark(on) {
    clearTimeout(darkTimer);
    if (on) darkTimer = setTimeout(() => setDark(false), 15000);
    if (on === dark) return;
    dark = on;
    cmd('hint', { text: on ? darkBox() : '' });
  }
  function preStart(title, about) {
    pre = 'open'; preStarted = false;
    const cut = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '\u2026' : t; };
    card = title ? '\n\u2003\u2003' + cut(title, 40) + (about ? '\n\u2800\n\u2003\u2003' + cut(about, 85) : '') : '';
  }
  // say(2) first: otherwise the app may take up to a second to notice that it was closed.
  function closeNow() { if (state.nav) say(2); cmd('close'); }
  function preCancel() { if (pre === 'open') { pre = 'closing'; closeNow(); } }
  function preEnd() { pre = null; revealing = false; dark = false; clearTimeout(darkTimer); }
  function uncover() {
    pre = null;
    swallow = 'ok';                         // (the OK press that did this isn't for the website)
    setTimeout(() => { if (swallow === 'ok') swallow = null; }, 1500);
    if (preStarted) { say(1); return unlock(); }
    revealing = true;
    // Sent once the page is there (before that it would get lost), and again until the video runs.
    const lift = () => {
      if (!revealing) return;
      if (visibleAt) { if (Date.now() - visibleAt > 250) setDark(false); say(1); }
      setTimeout(lift, visibleAt ? 1000 : 60);
    };
    lift();
    clearTimeout(modeTimer);
    modeTimer = setTimeout(unlock, 10500);
  }
  function onShown() {
    if (pre === 'open') setDark(true);
    shownAt = Date.now();
    holding = false;
    hiddenAt = null;
    mode = S.startMode; entered = started = false; taps = 0; clearTimeout(tapAgain);
    okCount = 0; clearTimeout(pendingOk); pendingOk = null; pendingFns = []; clearTimeout(hintTimer);
    idle();
    autoDone = false; clearTimeout(autoTimer);
    okStartedDrag = false;
    cmd('hello').then(s => {
      // Button mode needs the app version that can press keys on the website (s.nav), and the
      // page script (site-nav.js). If the script never arrived (e.g. no connection at launch),
      // send it again now; it applies to the next website opened.
      if (s && s.nav && !s.navReady) sendNav(true);
      if (s && s.navFrames === false && pre === 'open' && window.noPreload) window.noPreload();
      if (!(s && s.nav && s.navReady)) mode = 'cursor';   // (button mode isn't possible then)
      park();                                         // no cursor while the page sets itself up
    });
    cmd('cursor', { x: 9999, y: 9999 });              // (right away)
    clearTimeout(modeTimer); switchedByHand = false; backAt = 0; modeTimerStarted = false;
    locked = true; clearTimeout(lockFallback); visibleAt = tapAt = 0; readyEarly = false; clearTimeout(pinged); pinged = null;
    if (waitTab) waitTab.done(false);
    lockFallback = setTimeout(() => { if (!modeTimerStarted) { modeTimerStarted = true; startButtonsTimer(); } }, 25000);
    if (S.hint) cmd('hint', { text: S.hint });
  }

  let autoTimer = null;
  function startButtonsTimer() {
    clearTimeout(modeTimer);
    modeTimer = setTimeout(unlock, S.buttonsAfterMs == null ? 0 : S.buttonsAfterMs);
  }
  function unlock() {
    if (pre) return;
    if (revealing) { setDark(false); say(1); }
    revealing = false;
    clearTimeout(modeTimer);
    locked = false;                                     // the remote works from now on
    if (switchedByHand || entered || !state.open || !(state.nav && state.navReady)) return;
    entered = true;
    setMode('buttons');
  }
  // "checking" from the app: site-nav.js says "ready for the click", then "the video plays" (or the
  // player itself asked for its video, which means the same).
  let visibleAt = 0, tapAt = 0, readyEarly = false, waitTab = null, pinged = null;
  function onChecking() {
    if (waitTab) {                                       // two pings = switched, only one = not possible
      if (++waitTab.n >= 2) waitTab.done(true);
      else { const w = waitTab; setTimeout(() => { if (waitTab === w) w.done(false); }, 1500); }
      return;
    }
    if (!S.quickStart && !pre || started) return;
    if (!visibleAt) { readyEarly = true; return; }
    if (pre && preStarted) return;
    if (pinged) {                                        // two in a row: the video plays
      clearTimeout(pinged); pinged = null;
      clearTimeout(autoTimer);
      started = true;
      if (pre) preStarted = true; else unlock();
      return;
    }
    const first = !tapAt;                                // one: click, please
    if (first) { clearTimeout(autoTimer); autoTimer = setTimeout(autoTap, Math.max(0, 300 - (Date.now() - visibleAt))); }
    // (site-nav.js drops clicks once the video runs, so one click too many does no harm)
    if (!first) setTimeout(() => { if (!started && state.open) { tapAt = 0; autoTap(); } }, 800);
    pinged = setTimeout(() => { pinged = null; }, 1700);
  }
  // The next episode is loaded in a hidden tab inside the website (site-nav.js): switch to it and
  // click it. false = not possible (then the website is closed and opened again, as before).
  let tabFails = 0;
  function nextTab() {
    if (tabFails >= 2 || !state.open || !state.nav || !state.navReady || waitTab) return Promise.resolve(false);
    return new Promise(res => {
      const timer = setTimeout(() => waitTab && waitTab.done(false), 6800);
      waitTab = { n: 0, done: ok => {
        clearTimeout(timer); waitTab = null; tabFails = ok ? 0 : tabFails + 1;
        if (ok) { locked = true; entered = started = false; tapAt = taps = 0; startButtonsTimer(); autoTap(); }
        res(ok);
      } };
      cmd('key', { code: 'tab' });
    });
  }
  function onVisible() {         // the website's page just appeared (loaded)
    if (!modeTimerStarted) { modeTimerStarted = true; startButtonsTimer(); }
    visibleAt = Date.now();
    clearTimeout(darkTimer);
    if (dark) darkTimer = setTimeout(() => setDark(false), 250);      // (the copy is drawn by then)
    if (!pre && !revealing && S.startMode === 'buttons') unlock();     // opened without the copy: button mode at once
    if ((!S.autoClick && !S.autoHold) || autoDone) return;
    autoDone = true;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(autoTap, S.quickStart && readyEarly ? 300 : pre ? 8000 : S.autoClickAfterMs || 0);
  }
  let tapAgain = null, taps = 0;
  function autoTap() {
      if (!state.open || tapAt) return;
      tapAt = Date.now();
      // Nothing after a moment (the player wasn't ready for it): once more. (Only where site-nav.js is
      // in the player too: there it drops clicks once the video runs.)
      clearTimeout(tapAgain);
      if (S.autoClick && state.navFrames && ++taps < 4) tapAgain = setTimeout(() => { if (!started && state.open && tapAt) { tapAt = 0; autoTap(); } }, 1500);
      if (S.autoClick) {           // one click in the middle
        cmd('tap', { x: Math.round(state.w / 2), y: Math.round(state.h / 2) }, true);   // (no cursor to be seen)
      }
      if (S.autoHold) setTimeout(() => { cmd('center'); cmd('down', null, true); }, S.autoHoldAfterMs);
  }

  // Menu ☰: pressed twice = the next episode now; hold it (about 1 s) = remove whatever lies on
  // top of the video (press-and-hold again to put it back).
  let menuHeld = false, menuAt = 0;
  function menuKey(k) {
    if (k.down) {
      if (k.repeat === 0) menuHeld = false;
      else if (!menuHeld && k.held >= 800) {
        menuHeld = true;
        if (state.nav) { cmd('key', { code: 'escape' }); note('Removed what was on top of the video'); }
      }
      return;
    }
    if (menuHeld) { menuHeld = false; return; }
    // Pressed twice (within 2 s) = the next episode; once only asks for the second press.
    const now = Date.now();
    if (now - menuAt > 2000) { menuAt = now; note('Press Menu ☰ again for the next episode'); if (state.nav && tabFails < 2) cmd('key', { code: 'tab', shift: 1 }); return; }
    menuAt = 0;
    const why = window.nextEpisodeNow ? window.nextEpisodeNow() : 'No next episode';
    if (why) note(why);
  }
  // A held key repeats faster than the page may handle it: repeats are dropped while one is still
  // on its way, so nothing keeps moving after you let go.
  let keyBusy = false;
  function pageKey(k, code) {
    if (k.repeat > 0 && keyBusy) return;
    keyBusy = true;
    cmd('key', { code }).then(() => { keyBusy = false; });
  }
  function onButtonsKey(k) {     // button mode: real key presses on the page
    switch (k.key) {
      case 'left': case 'right': case 'up': case 'down':
        if (k.down) pageKey(k, k.key);   // held = repeats (e.g. keeps seeking)
        break;
      case 'ok':
        if (!k.down) okAction(() => cmd('key', { code: 'enter' }));
        break;
      case 'playpause':
        if (k.down && k.repeat === 0) cmd('key', { code: 'space' });
        break;
      case 'rewind': case 'forward':                 // ⏪ ⏩: rewind / fast-forward the video (held = keeps going)
        if (k.down) pageKey(k, k.key === 'rewind' ? 'pageup' : 'pagedown');
        break;
      case 'back':
        if (!k.down) backPressed();
        break;
    }
  }

  function onKey(k) {
    if (revealing && k.key === 'back') { if (k.down) { revealing = false; closeNow(); } return; }   // still starting: once is enough
    if (pre) { if (window.preKey) window.preKey(k); return; }
    if (locked && k.key !== 'back') return;            // not yet: only Back works
    if (k.key === 'menu') { menuKey(k); return; }
    if (k.key === 'ok' && k.down && k.repeat === 0 && countOk()) { swallow = 'ok'; return; }
    if (swallow === 'ok' && k.key === 'ok') { if (!k.down) swallow = null; return; }
    if (mode === 'buttons') { onButtonsKey(k); return; }
    idle();
    if (k.key !== 'back' && k.down && k.repeat === 0 && reveal()) { swallow = k.key; return; }
    if (swallow === k.key) { if (!k.down) swallow = null; return; }   // the rest of that press
    if (k.key === 'back') reveal();
    const step = holding ? S.dragStep(k.repeat) : S.moveStep(k.repeat);
    switch (k.key) {
      case 'left':  if (k.down) cmd('move', { dx: -step, dy: 0 }); break;
      case 'right': if (k.down) cmd('move', { dx: step, dy: 0 }); break;
      case 'up':    if (k.down) cmd('move', { dx: 0, dy: -step }); break;
      case 'down':  if (k.down) cmd('move', { dx: 0, dy: step }); break;
      case 'ok':
        // Short press = click. Hold = grab (then arrows drag). Press again = let go.
        if (k.down) {
          if (k.repeat === 0) okStartedDrag = false;
          else if (!holding && !okStartedDrag && k.held >= S.holdToGrabMs) { okStartedDrag = true; cmd('down'); }
        } else if (okStartedDrag) {
          okStartedDrag = false;            // keep holding after the long press ends
        } else if (holding) {
          cmd('up');
        } else {
          okAction(() => cmd('tap'));
        }
        break;
      case 'rewind': case 'forward':        // ⏪ ⏩: rewind / fast-forward the video (newer app)
        if (k.down && state.nav) pageKey(k, k.key === 'rewind' ? 'pageup' : 'pagedown');
        break;
      case 'playpause':                     // also grabs / lets go
        if (k.down && k.repeat === 0) cmd(holding ? 'up' : 'down');
        break;
      case 'back':                          // while holding: let go; otherwise close the website (press twice)
        if (!k.down) { if (holding) cmd('up'); else backPressed(); }
        break;
    }
  }

  // The page script for the website (overlay remover + button mode), sent to the app once.
  // next = the episodes after this one, for the hidden tab. Only sent again when that list changed.
  let navSrc = null, navNext = '[]', navPre = 'null', navSent = null;
  function sendNav(fresh) {
    const got = navSrc && !fresh ? Promise.resolve(navSrc) : fetch('site-nav.js?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : null)
      .then(src => src && src.replace(/^\s*\/\/.*\n/gm, '').replace(/^\s+/gm, ''));   // (without the comment lines: the app takes 200000 characters)
    return got.then(src => {
      if (!src) return null;
      navSrc = src; navSent = navNext + navPre;
      return cmd('navscript', { src: src.replace('/*NEXT*/[]/*END*/', () => navNext).replace('/*PRE*/null/*END*/', () => navPre) });
    }).catch(() => null);
  }
  function prepare(next, copy) {
    navNext = JSON.stringify(next || []);
    navPre = JSON.stringify(copy || null);
    return navSent === navNext + navPre ? Promise.resolve() : sendNav();
  }
  sendNav();
  cmd('settings', { timeoutMin: S.timeoutMin, sniff: S.sniff ? 1 : 0 });   // newer app: live settings

  window.SiteControl = {
    settings: S,
    onEvent(ev) {
      if (ev.type === 'shown') onShown();
      else if (ev.type === 'visible') onVisible();
      else if (ev.type === 'key') onKey(ev);
      else if (ev.type === 'checking') onChecking();
      // also: 'loaded' (page finished), 'rejected' (a checked video link wasn't one)
    },
    prepare, nextTab, closeNow, room: () => 196000 - (navSrc || '').length - 4000, preStart, preCancel, preEnd, reveal: uncover,
    follow: n => { if (pre === 'open' && visibleAt) say(n); },
    get pre() { return pre; }, get preStarted() { return preStarted; },
    get mode() { return mode; },
    get locked() { return locked; },
  };
})();
