// What the sign-in pages share (login, signup, forgot-password, reset-password, continue): the server's address, the
// plan the visitor picked, how a sign-in goes on to Google or to payment, and what a refused sign-in says.
//
// One copy since 2026-12-04 (Ed: "Must make sure the sign in works perfectly across all avenues"). Each page had its
// own, so a plan picked on maketzo.co survived a password and was lost by Google, a magic link and a password reset.
//
// Load it without defer, before the page's own script. window.MKT (mkt-analytics.js) is deferred, so nothing here
// reads it until a visitor acts.
//
//   MaketzoSignIn.api               the server for this site (dev, staging, live)
//   MaketzoSignIn.plan              the picked plan, or null: { tier, interval, name, amount, indicator, query, token }
//   MaketzoSignIn.withPlan(url)     the same url, carrying the picked plan
//   MaketzoSignIn.referred          a friend's link brought them, so the trial is 14 days
//   MaketzoSignIn.take(name)        a one-time code or an email address, read and taken out of the address
//   MaketzoSignIn.startCheckout()   to payment. Resolves '' when the page is leaving, or the words to show
//   MaketzoSignIn.google()          to Google. Returns '' when the page is leaving, or the words to show
//   MaketzoSignIn.refused(res, data, email)   resolves the words for a sign-in the server refused
//   MaketzoSignIn.BLOCKED, .DELETING
;(function () {
  'use strict';

  var host = location.hostname.replace(/^www\./, '');
  function apiBase() {
    if (host === 'localhost' || host.indexOf('127.') === 0) return 'http://localhost:3000';
    if (host === 'maketzo.co') return 'https://api.maketzo.co';
    var parts = host.split('.');                                          // dev.maketzo.co -> dev-api.maketzo.co
    return 'https://' + parts[0] + '-api.' + parts.slice(1).join('.');
  }
  var api = apiBase();

  // ── The picked plan ────────────────────────────────────────────────────────────────────────────────────────────
  // ?tier=<tier>&interval=<month|year>. The server turns that into the real Stripe price. An old ?plan=<price id> link
  // is read as the plan it meant.
  var TIERS = {
    journal:    { name: 'Journal',      month: '$19.95/mo', year: '$199/yr' },
    pro:        { name: 'Pro',          month: '$49/mo',    year: '$399/yr' },
    elite:      { name: 'Elite',        month: '$79/mo',    year: '$649/yr' },
    indicators: { name: 'Edge + Pulse', month: '$29/mo',    year: '$290/yr', indicator: true }   // charged today, no trial
  };
  var OLD_PRICE = {
    'price_1Te3geJIDbUntZeXZjubg0EW': ['journal', 'month'],    'price_1Te3h3JIDbUntZeXLemKAiqu': ['journal', 'year'],
    'price_1TUWVpJIDbUntZeXyQD23z8W': ['pro', 'month'],        'price_1TUWZIJIDbUntZeXl4Xtfudj': ['pro', 'year'],
    'price_1TUWabJIDbUntZeXYh8IrvEa': ['elite', 'month'],      'price_1TUWc2JIDbUntZeXOIkeHml4': ['elite', 'year'],
    'price_1Tc8GNJIDbUntZeXS8JnCa3C': ['indicators', 'month'], 'price_1Tc8J0JIDbUntZeX1fYQ1ET6': ['indicators', 'year']
  };
  function readPlan(search) {
    var p = new URLSearchParams(search);
    var old = OLD_PRICE[p.get('plan') || ''] || [];
    var tier = (p.get('tier') || old[0] || '').toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(TIERS, tier)) return null;
    var interval = (p.get('tier') ? p.get('interval') : old[1]) === 'year' ? 'year' : 'month';
    return { tier: tier, interval: interval, name: TIERS[tier].name, amount: TIERS[tier][interval], indicator: !!TIERS[tier].indicator,
      query: 'tier=' + tier + '&interval=' + interval, token: tier + ':' + interval };
  }
  var plan = readPlan(location.search);
  function withPlan(url) { return plan ? url + (url.indexOf('?') < 0 ? '?' : '&') + plan.query : url; }

  // The address of every page goes to analytics, and into the browser's history and the next site's referrer. A reset
  // code (live for an hour) and an email address were going with it (2026-12-04). Taken here, before mkt-analytics.js
  // runs. history.state keeps the value, so a reload still works.
  function take(name) {
    var p = new URLSearchParams(location.search), kept = history.state || {};
    if (!p.has(name)) return kept[name] || '';
    var v = p.get(name), next = Object.assign({}, kept);
    p.delete(name); next[name] = v;
    history.replaceState(next, '', location.pathname + (p.toString() ? '?' + p : '') + location.hash);
    return v;
  }

  // Read from the cookie itself: a page writes its trial length before mkt-analytics.js, which is deferred, has loaded.
  var referred = /(?:^|;\s*)mkt_ref=[^;]/.test(document.cookie);

  // ── The visit behind a checkout ────────────────────────────────────────────────────────────────────────────────
  function track(name, props) { if (window.MKT && window.MKT.trackEvent) window.MKT.trackEvent(name, props || {}); }
  function quiet() { return navigator.globalPrivacyControl === true || navigator.doNotTrack === '1'; }
  function anonId() { return window.MKT && window.MKT.getAnonId ? window.MKT.getAnonId() : null; }
  // The pages that led here (for the Stripe webhook), and a deal code from maketzo.co/deals, kept for this tab by
  // mkt-analytics.js with where the tab met the deal. The server applies a code only where it fits.
  function visit() {
    var out = { mkt_anon_id: anonId(), mkt_session_id: window.MKT && window.MKT.getSessionId ? window.MKT.getSessionId() : null, mkt_source_path: location.pathname };
    try {
      var code = sessionStorage.getItem('mkt_deal_code');
      if (code && /^[A-Z0-9]{4,20}$/.test(code)) { out.code = code; out.code_source = sessionStorage.getItem('mkt_deal_src'); }
    } catch (e) {}
    return out;
  }

  // ── To payment ─────────────────────────────────────────────────────────────────────────────────────────────────
  // opts.payToken: an account made a moment ago, which has no session yet. Otherwise the signed-in session pays.
  // opts.replace: leave no page behind, so Back from payment does not come forward again.
  function startCheckout(opts) {
    opts = opts || {};
    var path = opts.payToken ? 'signup_paytoken' : 'signup_session';
    var csrf = (document.cookie.match(/(?:^|;\s*)mkt_csrf=([^;]+)/) || [])[1];
    var headers = { 'Content-Type': 'application/json' };
    if (!opts.payToken && csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf);
    var body = Object.assign({ tier: plan.tier, interval: plan.interval }, visit(), opts.payToken ? { payToken: opts.payToken } : {});
    return fetch(api + '/billing/create-checkout', { method: 'POST', credentials: 'include', headers: headers, body: JSON.stringify(body) })
      .then(function (res) { return res.json().catch(function () { return {}; }); })
      .then(function (data) {
        var to = data.url;
        // Two-step sign-in is on: the app asks for the code, then shows the plans.
        if (data.error === 'second_factor_required') to = '/app';
        if (!to) {
          track('mkt_checkout_fail', { path: path });
          return data.error === 'account_blocked' ? BLOCKED : 'We could not open the payment page. Try again.';
        }
        // hasPlan: a live plan already, so the server sends them to Account. No trial started.
        if (data.url && !data.hasPlan) track('trial_started', { source_path: location.pathname, path: path, tier: plan.tier, interval: plan.interval });
        if (opts.replace) location.replace(to); else location.href = to;
        return '';
      });
  }

  // ── To Google ──────────────────────────────────────────────────────────────────────────────────────────────────
  // Google refuses to sign anyone in inside another app's browser (a link opened in Instagram, Facebook, TikTok), and
  // says so on its own page with no way back. The first press says what to do instead; the second goes anyway.
  var IN_APP = [[/Instagram/, 'Instagram'], [/FBAN|FBAV|FB_IAB/, 'Facebook'], [/TikTok|musical_ly|BytedanceWebview/i, 'TikTok'], [/LinkedInApp/, 'LinkedIn'], [/Snapchat/, 'Snapchat']];
  var warned = false;
  function google() {
    var ua = navigator.userAgent, app = IN_APP.filter(function (a) { return a[0].test(ua); })[0];
    if (app && !warned) {
      warned = true;
      track('mkt_google_in_app', { source: app[1].toLowerCase() });
      return 'Google does not allow sign-in inside ' + app[1] + '. Use your email below, or open maketzo.co in ' + (/iPhone|iPad/.test(ua) ? 'Safari' : 'Chrome') + '.';
    }
    var q = [];
    if (plan) q.push('checkout=' + encodeURIComponent(plan.token));
    // aid: this browser's visitor id, so a Google signup is tied to the pages it read (2026-11-06).
    var aid = quiet() ? '' : anonId();
    if (aid) q.push('aid=' + encodeURIComponent(aid));
    location.href = api + '/auth/google' + (q.length ? '?' + q.join('&') : '');
    return '';
  }

  // ── A refused sign-in, in the trader's words ───────────────────────────────────────────────────────────────────
  var BLOCKED = 'This account is suspended. Email info@maketzo.co.';
  var DELETING = 'This account is scheduled for deletion. Email info@maketzo.co to restore it.';
  function refused(res, data, email) {
    if (data.code === 'PENDING_DELETION') return Promise.resolve(DELETING);
    if (data.code === 'ACCOUNT_BLOCKED') return Promise.resolve(BLOCKED);
    if (res.status === 429) return Promise.resolve(data.error || 'Too many tries. Wait a minute and try again.');
    if (res.status !== 401) return Promise.resolve('We could not sign you in. Try again.');
    // The server says only "Invalid email or password". Which one it was decides what to do next.
    return fetch(api + '/auth/check-email?email=' + encodeURIComponent(email || ''))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return 'Wrong email or password.';
        if (!d.exists) return 'No MAKETZO account uses that email. Check the spelling, or create an account below.';
        if (d.provider === 'google') return 'You signed up with Google, so press Continue with Google. To use a password instead, press Forgot password.';
        return 'Wrong password. Try again, or press Forgot password.';
      })
      .catch(function () { return 'Wrong email or password.'; });
  }

  window.MaketzoSignIn = { api: api, plan: plan, withPlan: withPlan, referred: referred, take: take, visit: visit, quiet: quiet, startCheckout: startCheckout, google: google, refused: refused,
    BLOCKED: BLOCKED, DELETING: DELETING, _readPlan: readPlan };
})();
