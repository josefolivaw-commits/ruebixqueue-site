/* ============================================================
   rbq-shell.js — Rue Bix Queue site shell for the game page
   Keep this file and rbq-shell.css when a new game build goes in.

   Two jobs:
     1. a Full screen button that works on an iPhone, where the
        Fullscreen API exists for <video> and nothing else
     2. no pinch or double-tap zoom while the game has the screen

   Loaded with defer, so it runs after the game's inline script.
   ============================================================ */
(function () {
  'use strict';
  var doc = document, root = doc.documentElement, body = doc.body;
  var btn = doc.getElementById('fs');
  var bez = doc.getElementById('bezel');
  var cab = false, keptScroll = 0;

  function nativeReq() {
    return root.requestFullscreen || root.webkitRequestFullscreen || null;
  }
  function nativeOn() {
    return !!(doc.fullscreenElement || doc.webkitFullscreenElement);
  }
  function label() {
    // short in cabinet mode: the label has to fit beside the picture
    if (btn) btn.textContent = cab ? 'Exit' : 'Full screen';
  }
  function focusGame() {
    var c = doc.getElementById('game');
    if (c && c.focus) { try { c.focus({ preventScroll: true }); } catch (e) { c.focus(); } }
  }

  function enter() {
    if (cab) return;
    keptScroll = window.scrollY || window.pageYOffset || 0;
    cab = true;
    root.classList.add('rbq-cab');
    body.classList.add('rbq-cab');
    label();

    // Ask for real fullscreen as well where it exists. On the whole
    // document, not the bezel, so the sound and exit buttons — which
    // sit outside it — stay on screen.
    var req = nativeReq();
    if (req) {
      try { var p = req.call(root); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }
    // Android Chrome can hold it sideways; everyone else ignores this.
    try {
      if (screen.orientation && screen.orientation.lock) {
        var q = screen.orientation.lock('landscape');
        if (q && q.catch) q.catch(function () {});
      }
    } catch (e) {}

    tip();
    setTimeout(focusGame, 60);
  }

  // Shown once per visit, and only on a touch screen held upright,
  // where the picture ends up about half the size it could be.
  var tipShown = false;
  function tip() {
    if (tipShown) return;
    if (!window.matchMedia || !matchMedia('(pointer:coarse)').matches) return;
    tipShown = true;
    var t = doc.createElement('div');
    t.className = 'rbq-tip';
    t.setAttribute('role', 'status');
    t.textContent = 'Turn your phone sideways for a bigger picture';
    body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 5000);
  }

  function leave() {
    if (!cab) return;
    cab = false;
    root.classList.remove('rbq-cab');
    body.classList.remove('rbq-cab');
    label();
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
    if (nativeOn()) {
      try { (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); } catch (e) {}
    }
    window.scrollTo(0, keptScroll);
    focusGame();
  }

  // The game binds its own handler to #fs that asks for fullscreen on
  // the bezel: a no-op on iOS, and a second competing request
  // elsewhere. Cloning the node leaves that listener behind.
  if (btn) {
    var fresh = btn.cloneNode(true);
    btn.parentNode.replaceChild(fresh, btn);
    btn = fresh;
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      if (cab) leave(); else enter();
    });
    label();
  }

  // If the browser drops out of fullscreen on its own, come back too.
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) {
    doc.addEventListener(ev, function () {
      if (cab && nativeReq() && !nativeOn()) leave();
    });
  });
  doc.addEventListener('keydown', function (e) {
    if (cab && !nativeOn() && (e.key === 'Escape' || e.key === 'Esc')) leave();
  });

  // --- zoom guards ------------------------------------------------
  // touch-action in the stylesheet covers current browsers; these are
  // Safari's own pinch events, for the ones it doesn't.
  function onGame(t) { return cab || (bez && t && bez.contains(t)); }
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (ev) {
    doc.addEventListener(ev, function (e) {
      if (onGame(e.target)) e.preventDefault();
    }, { passive: false });
  });
  doc.addEventListener('dblclick', function (e) {
    if (onGame(e.target)) e.preventDefault();
  }, { passive: false });
})();
