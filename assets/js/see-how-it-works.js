/* ═══════════════════════════════════════════════════════════════════════════
   SEE HOW IT WORKS PLAYER  ·  assets/js/see-how-it-works.js
   Any link or button with data-shiw opens the product video full screen. The
   video carries Ed's own soundtrack ("Rising Pulse"), and the click that opens
   it is the user gesture browsers require, so it starts WITH sound. A Mute
   control sits on the frame the whole time (Ed, 2026-10-16: "Make sure there's
   an easy way to mute it"), and the choice is remembered for the next visit.

   Every way in is a plain link to the watch page, /see-how-it-works (the
   homepage hero's still points at its own section), so with no script it still
   goes somewhere. data-shiw-from on a way in names it ("journal", "blog-end"),
   and every event carries that name as `from`, so the site report can say which
   ways in get watched (Ed, 2026-12-01: the video served in context across the
   site, "not pushy"; one way in per page, nothing opens by itself). Without it,
   from is the page.

   THE WATCH PAGE (see-how-it-works.html) plays the same video in the page, not
   over it: a [data-shiw-inline] block holds the <video> in its own HTML, because
   Google lists a video only when it finds it on the page. This player adopts
   that block (no dialog, no Close), and its ways in play it in place.

   A click on the picture pauses it, and a pause sign sits in the middle of the
   frame until the next click plays it again (Ed, 2026-10-16: "If i click the
   center it pauses, but should show the pause sign"; no separate button).

   Closes on the X, Escape, or a click outside the frame; closing pauses and
   rewinds. The last card's trial button is real (Ed, 2026-10-17: the painted
   one "is NOT clickable"): the video paints the card with that spot empty, and
   the real button and the line under it arrive on it with the card, CARD_LEAD
   seconds from the end. While the card is up a click on the picture does not
   pause it. Watch Again joins when the video ends. Pairs with
   assets/css/see-how-it-works.css.

   On a phone it plays full screen, held either way up (Ed, 2026-10-19: "in
   both portrait and landscape mode, the video plays full screen. Currently
   it's in browser mode"), through assets/js/phone-fullscreen.js. Android takes
   this whole player full screen, its controls and the real trial button
   included. An iPhone can put only a video full screen, in its own player, and
   only once the video has read its header, so on an iPhone the player is built
   and the header fetched (78 KB, it sits at the front of the file) as soon as a
   way in comes near the screen (at load when one is already in view), and the
   video comes back to this player when the end card arrives, so the trial
   button on the card is the real one. Leaving full screen (Done, or the back
   gesture) closes the video.

   On a desktop a Full Screen button sits beside Close (Ed, 2026-10-20: "Player
   needs a fullscreen control on desktop. Otherwise sizing is capped"). It takes
   the whole player full screen, and leaving (the button again, or Escape)
   returns to the frame rather than closing.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // v8 (2026-12-01, Ed: "Truly exceptional"): the journal first, then one trading day with the rules running, scored
  // to "Forward Momentum". A screen with 2560 or more device pixels across that is not a phone gets 2160p; everything
  // else gets 1080p, cut from the same 4K master. The files live on the CDN (Cloudflare R2, the bucket the music plays
  // from), never in this repo (Ed: "Shouldn't this be there for scalability"). v7 (maketzo-see-how-it-works-v7-1080/
  // -2160.mp4, poster maketzo-see-how-it-works-poster.jpg) is still there, so going back is these three lines.
  // v8b (2026-12-02) is v8's picture with a recorded exhale at the reset (Ed: "I just don't hear the breathing"; his
  // pick A). v8c adds a scanner as the playhead crosses the equity curve and a kung fu yell on the wall (his picks A
  // and B). v8d adds a rising tap as each rule lights Followed (his pick A); every other sound is unchanged, so the
  // events still say v8. The v8, v8b and v8c files stay on the CDN.
  var VERSION = 'v8';
  var CDN = 'https://media.maketzo.co/video/';
  var SRC_1080 = CDN + 'maketzo-see-how-it-works-v8d-1080.mp4';
  var SRC_2160 = CDN + 'maketzo-see-how-it-works-v8d-2160.mp4';
  var CARD_LEAD = 5.7;   // the end card is the last 5.8s of the cut, dissolving in over 0.8s
  // The site's own files are found from where this script was loaded, so the same file works on the homepage, one
  // folder down (blog/, badge/) and from https://maketzo.co/assets/js/ on a blog post. A relative path broke there.
  var SELF = (document.currentScript && document.currentScript.src) || '';
  var BASE = SELF.indexOf('assets/js/') > 0 ? SELF.slice(0, SELF.indexOf('assets/js/')) : '';
  var POSTER = BASE + 'assets/see-it-work/maketzo-see-how-it-works-v8-poster.jpg?v=1';
  var MUTE_KEY = 'mk_shiw_muted';
  var ICON_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>';
  var ICON_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="m23 9-6 6"/><path d="m17 9 6 6"/></svg>';
  var ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1.2"/><rect x="14" y="4.5" width="4" height="15" rx="1.2"/></svg>';
  var ICON_X ='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  var ICON_GROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/></svg>';
  var ICON_SHRINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4"/><path d="M15 4v5h5"/><path d="M9 20v-5H4"/><path d="M15 20v-5h5"/></svg>';

  var FULL = window.MKPhoneFull || null;
  var PRIME = !!(FULL && FULL.primeVideo);
  // A desktop's own Full Screen button (Ed, 2026-10-20: "Player needs a fullscreen control on desktop. Otherwise sizing
  // is capped"). A phone goes full screen on the tap already, so it never shows there. Leaving it returns to the frame.
  var DESK_FULL = !!(FULL && !FULL.phone && (document.fullscreenEnabled || document.webkitFullscreenEnabled));
  var BIG = !(FULL && FULL.phone) && Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1) >= 2560;
  var SRC = BIG ? SRC_2160 : SRC_1080;
  // The watch page's own block, when this page has one: the video plays there, in the page.
  var INLINE = document.querySelector('[data-shiw-inline]');

  var root = null, video = null, muteBtn = null, fullBtn = null, endBox = null, bar = null, opener = null;
  var from = '';   // the way in this viewing came through

  // The page, as the site's analytics names it: /journal, /blog/the-third-loss-cost, / for the homepage.
  function pageName() { return location.pathname.replace(/\.html$/, '').replace(/\/+$/, '') || '/'; }
  function track(name, props) {
    props = props || {}; if (!props.from) props.from = from || pageName();
    try { if (window.MKT && window.MKT.trackEvent) window.MKT.trackEvent(name, props); } catch (e) {}
  }
  function savedMuted() { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { return false; } }
  function saveMuted(v) { try { localStorage.setItem(MUTE_KEY, v ? '1' : '0'); } catch (e) {} }

  function paintMute() {
    var m = video.muted;
    muteBtn.innerHTML = (m ? ICON_OFF : ICON_ON) + '<span>' + (m ? 'Unmute' : 'Mute') + '</span>';
    muteBtn.setAttribute('aria-pressed', String(m));
    muteBtn.setAttribute('aria-label', m ? 'Unmute the video' : 'Mute the video');
  }

  function paintFull(on) {
    if (!fullBtn) return;
    fullBtn.innerHTML = on ? ICON_SHRINK : ICON_GROW;
    fullBtn.setAttribute('aria-label', on ? 'Exit Full Screen' : 'Full Screen');
    fullBtn.title = on ? 'Exit Full Screen' : 'Full Screen';
  }

  // The whole player goes full screen, so Mute, Close and the end card's real trial button come with it.
  function toggleFull() {
    var on = FULL.state(root, video) === 'page';
    if (on) FULL.exit(root, video);
    else { var p = (root.requestFullscreen || root.webkitRequestFullscreen).call(root); if (p && p.catch) p.catch(function () {}); }
    track('see_how_it_works_fullscreen', { on: !on, at_s: Math.round(video.currentTime) });
  }

  // The controls on the frame. The watch page has no Close: the video is the page.
  function controls() {
    return '<div class="shiw-paused" aria-hidden="true"><span>' + ICON_PAUSE + '</span></div>' +
      '<button type="button" class="shiw-btn shiw-mute"></button>' +
      (DESK_FULL ? '<button type="button" class="shiw-btn shiw-full"></button>' : '') +
      (INLINE ? '' : '<button type="button" class="shiw-btn shiw-close" aria-label="Close the video">' + ICON_X + '</button>') +
      '<div class="shiw-card">' +
        '<button type="button" class="btn-primary" data-shiw-trial tabindex="-1">Start 7-Day Free Trial &rarr;</button>' +
        '<p class="shiw-fine">No charge until day 8. Cancel anytime.</p>' +
      '</div>' +
      '<div class="shiw-end" hidden>' +
        '<button type="button" class="btn-secondary" data-shiw-again>Watch Again</button>' +
      '</div>' +
      '<div class="shiw-bar"><i></i></div>';
  }

  function build() {
    if (INLINE) {
      root = INLINE;
      var frame = root.querySelector('.shiw-frame');
      video = frame.querySelector('video');
      frame.insertAdjacentHTML('beforeend', controls());
      if (video.getAttribute('src') !== SRC) video.setAttribute('src', SRC);   // the page names 1080p; a 4K screen gets 2160p
    } else {
      root = document.createElement('div');
      root.className = 'shiw'; root.hidden = true;
      root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'See How It Works video');
      root.innerHTML = '<div class="shiw-frame">' +
        '<video class="shiw-video" data-mk-full playsinline preload="' + (PRIME ? 'metadata' : 'none') + '" poster="' + POSTER + '"></video>' +
        controls() + '</div>';
      document.body.appendChild(root);
      video = root.querySelector('.shiw-video');
    }
    muteBtn = root.querySelector('.shiw-mute'); fullBtn = root.querySelector('.shiw-full');
    endBox = root.querySelector('.shiw-end'); bar = root.querySelector('.shiw-bar i');
    if (fullBtn) { paintFull(false); fullBtn.addEventListener('click', toggleFull); }
    paintMute();

    muteBtn.addEventListener('click', function () {
      video.muted = !video.muted; saveMuted(video.muted); paintMute();
      track('see_how_it_works_mute', { muted: video.muted, at_s: Math.round(video.currentTime) });
    });
    if (!INLINE) {
      root.querySelector('.shiw-close').addEventListener('click', close);
      root.addEventListener('click', function (e) { if (e.target === root) close(); });
    }
    video.addEventListener('click', function (e) {
      if (INLINE && !root.classList.contains('is-started')) { open(e); return; }   // the first click on the watch page plays it
      if (root.classList.contains('is-card')) return;   // the end card is up: its button is the thing to press
      if (video.paused) video.play().catch(function () {}); else video.pause();
      track('see_how_it_works_pause', { paused: video.paused, at_s: Math.round(video.currentTime) });
    });
    // The pause sign shows only for a pause the viewer chose: not at the end (the end card takes over) and not on close.
    video.addEventListener('pause', function () { if (!video.ended && !root.hidden && root.classList.contains('is-started')) root.classList.add('is-paused'); });
    video.addEventListener('play', function () { root.classList.remove('is-paused'); endBox.hidden = true; });
    video.addEventListener('timeupdate', function () {
      if (!video.duration) return;
      bar.style.width = (100 * video.currentTime / video.duration) + '%';
      showCard(video.duration - video.currentTime <= CARD_LEAD);
    });
    video.addEventListener('ended', function () { showCard(true); endBox.hidden = false; track('see_how_it_works_complete', {}); });
    root.querySelector('[data-shiw-again]').addEventListener('click', function () {
      endBox.hidden = true; showCard(false); video.currentTime = 0; video.play().catch(function () {}); goFull(); track('see_how_it_works_replay', {});
    });
    // The iPhone's own player has its own mute: keep this button's word true, and remember the choice the same way.
    video.addEventListener('volumechange', function () { paintMute(); if (FULL && FULL.state(null, video) === 'video') saveMuted(video.muted); });
    // On a phone, leaving full screen closes the video, except when the iPhone player hands back at the end card. On a
    // desktop it only returns to the frame: the viewer chose full screen with the button and chose to leave it. On the
    // watch page it pauses where it is, in the page.
    if (FULL) FULL.watch(root, video, function (now, before) {
      root.classList.toggle('is-full', now === 'page'); paintFull(now === 'page');
      if (FULL.phone && !now && !root.hidden && !(before === 'video' && root.classList.contains('is-card'))) close();
    });
    root.querySelector('[data-shiw-trial]').addEventListener('click', function (e) {
      track('see_how_it_works_trial_click', { ended: video.ended });
      close();
      if (typeof window.handleCheckout === 'function') window.handleCheckout('pro', e);
    });
    // Escape in full screen belongs to the browser (it leaves full screen); otherwise it closes the video.
    if (!INLINE) document.addEventListener('keydown', function (e) {
      if (root.hidden || e.key !== 'Escape' || (FULL && FULL.state(root, video) === 'page')) return;
      close();
    });
  }

  // the end card's real button and line: on with the card, off again if the video goes back before it
  function showCard(on) {
    if (root.classList.contains('is-card') === on) return;
    root.classList.toggle('is-card', on);
    root.querySelector('[data-shiw-trial]').tabIndex = on ? 0 : -1;
    if (on) root.classList.remove('is-paused');
    if (on && FULL && FULL.state(root, video) === 'video') FULL.exit(root, video);   // the iPhone player cannot show the real button
  }

  // From a tap. Says how it went, for the open event: 'page', 'video', or 'none' (not a phone, or an iPhone tapped
  // before the header arrived, so it stays in the page).
  function goFull() { return FULL ? FULL.enter(root, video) : 'none'; }

  function open(e, way) {
    if (e) e.preventDefault();
    if (!root) build();
    from = (way && way.getAttribute('data-shiw-from')) || (INLINE ? 'watch-page' : pageName());
    opener = document.activeElement;
    if (!video.getAttribute('src')) video.setAttribute('src', SRC);
    video.muted = savedMuted(); paintMute();
    endBox.hidden = true; showCard(false); video.currentTime = 0; bar.style.width = '0'; root.classList.remove('is-paused');
    root.classList.add('is-started');
    if (INLINE) {
      if (way && way !== video && !way.closest('[data-shiw-inline]')) root.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      root.hidden = false; document.documentElement.style.overflow = 'hidden';
      requestAnimationFrame(function () { root.classList.add('is-open'); });
    }
    // Opened by a click, so sound is allowed; if the browser still refuses, start muted rather than not at all.
    video.play().catch(function () { video.muted = true; paintMute(); video.play().catch(function () {}); });
    var full = goFull();
    muteBtn.focus({ preventScroll: true });
    track('see_how_it_works_open', { muted: video.muted, fullscreen: full, cut: BIG ? '2160' : '1080', version: VERSION });
  }

  function close() {
    if (!root || root.hidden) return;
    track('see_how_it_works_close', { at_s: Math.round(video.currentTime), ended: !endBox.hidden });
    video.pause();
    if (FULL) FULL.exit(root, video);
    root.classList.remove('is-paused', 'is-full');
    if (INLINE) return;   // the watch page keeps the video where it stopped, in the page
    root.hidden = true; video.currentTime = 0;
    root.classList.remove('is-open'); document.documentElement.style.overflow = '';
    if (opener && opener.focus) opener.focus();
  }

  // iPhone: the video must have read its header before the tap. The watch page's video names its file with
  // preload="metadata", so it is ready at load. Elsewhere the header is read when a way in comes within about a screen
  // of view, so a long blog post costs nothing until its reader nears the end.
  function prime() { if (!root) build(); if (!video.getAttribute('src')) video.setAttribute('src', SRC); }
  if (INLINE) build();
  else if (PRIME) {
    var ways = document.querySelectorAll('[data-shiw]');
    if (ways.length && 'IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (seen) {
        for (var i = 0; i < seen.length; i++) if (seen[i].isIntersecting) { io.disconnect(); prime(); return; }
      }, { rootMargin: '900px 0px' });
      for (var w = 0; w < ways.length; w++) io.observe(ways[w]);
    } else if (ways.length) prime();
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-shiw]');
    if (t) open(e, t);
  });
})();

/* THE VIDEO CARDS (Ed, 2026-12-03; the CSS beside .shiw-film says what each one draws). A card holds its first frame until
   most of it is on screen, plays its moment once, about 3 seconds, and rests; pointing at it plays it once more. No timer
   repeats it, and the class comes off when the play button's ring ends, so nothing runs at rest. */
(function () {
  'use strict';
  // .is-still shows the finished frame and never plays: The System, where the strike cards under it already move
  // (Ed, 2026-12-03: "there's too much going on around it and it's distracting").
  var cards = document.querySelectorAll('.shiw-film:not(.is-still)');
  if (!cards.length || !('IntersectionObserver' in window)) return;   // without it, the finished frame simply shows
  function play(card) {
    card.classList.remove('is-armed', 'is-on'); void card.offsetWidth; card.classList.add('is-on');
  }
  var io = new IntersectionObserver(function (seen) {
    seen.forEach(function (s) {
      if (!s.isIntersecting) return;
      io.unobserve(s.target);
      setTimeout(function () { play(s.target); }, 600);   // after the section's own fade-in
    });
  }, { threshold: 0.7 });
  cards.forEach(function (card) {
    card.classList.add('is-armed'); io.observe(card);
    card.addEventListener('animationend', function (e) {
      if (e.animationName === 'sfRipple' || e.animationName === 'sfGlow') card.classList.remove('is-on');
    });
    card.addEventListener('mouseenter', function () {
      if (!card.classList.contains('is-armed') && !card.classList.contains('is-on')) play(card);
    });
  });
})();
