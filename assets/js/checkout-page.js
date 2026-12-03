/* checkout-page.js: draws maketzo.co/checkout, step 2 of the purchase path (Ed's pick A, 2026-12-02).
   The backend made a Stripe Checkout Session for this page (ui_mode 'elements', maketzo-backend lib/checkout-page.js);
   this script reads it by the ?session= id, mounts Stripe's Billing Address Element (the name filled in from step 1, free
   address suggestions) and Payment Element themed to Raised Slate, keeps the plan summary in step with Stripe's own
   numbers (a promo code changes them), saves the mobile number and the email opt-in, then confirms with Stripe, which
   sends the trader to /billing/checkout-success (logged in, into the app).
   Research it follows (2026-12-02): the total and the first charge date sit beside the button and in the summary
   (Baymard), the card has its own edged panel with the lock line (trust drops at the card), a field is checked when
   the trader leaves it and an error clears the moment it is fixed, nothing typed is ever cleared, the button is never
   disabled while the form is incomplete, it changes its words on the first press, and the promo code hides behind a
   link. */
(function () {
  'use strict';

  var API = (function () {
    var h = window.location.hostname;
    if (h === 'localhost' || h.indexOf('127.') === 0) return 'http://localhost:3000';
    if (h === 'maketzo.co') return 'https://api.maketzo.co';
    var parts = h.split('.');
    if (parts.length >= 3) return 'https://' + parts[0] + '-api.' + parts.slice(1).join('.');
    return 'https://api.' + h;
  })();

  var TIER_NAMES = { journal: 'Journal', pro: 'Pro', elite: 'Elite', indicators: 'Edge + Pulse' };
  var $ = function (id) { return document.getElementById(id); };
  var sessionId = new URLSearchParams(window.location.search).get('session') || '';
  var page = null;      // what GET /billing/checkout-page answered
  var checkout = null;  // Stripe's Checkout object
  var actions = null;   // its loaded actions
  var busy = false;
  var viewed = false;

  function track(name, props) {
    try { if (window.MKT && window.MKT.trackEvent) window.MKT.trackEvent(name, props || {}); } catch (e) {}
  }
  function planProps() { return { tier: page && page.tier || null, interval: page && page.interval || null }; }

  // ── Dates and money, the way the summary says them ───────────
  function longDate(d) { return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); }
  function shortDate(d) { return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  function per(interval) { return interval === 'year' ? 'a year' : interval === 'week' ? 'a week' : 'a month'; }
  function amt(o) { return o && typeof o.amount === 'string' ? o.amount : ''; }
  function minor(o) { return o && typeof o.minorUnitsAmount === 'number' ? o.minorUnitsAmount : null; }

  // ── End states ───────────────────────────────────────────────
  function showState(title, text, btnLabel, href) {
    $('coSummary').hidden = true;
    $('coMain').hidden = true;
    $('coStateTitle').textContent = title;
    $('coStateText').textContent = text;
    $('coStateBtn').textContent = btnLabel;
    $('coStateBtn').href = href;
    $('coState').hidden = false;
  }

  // ── The summary, from Stripe's session state ─────────────────
  function render(s) {
    if (!s) return;
    var li = (s.lineItems && s.lineItems[0]) || {};
    var rec = s.recurring || {};
    var trial = rec.trial || null;
    var interval = rec.interval || (li.recurring && li.recurring.interval) || page.interval || 'month';
    var today = amt(s.total && s.total.total);
    var next = amt(rec.dueNext && rec.dueNext.total) || amt(li.total) || '';
    var name = TIER_NAMES[page.tier] || li.name || 'MAKETZO';
    var trialEnd = trial && trial.trialEnd ? new Date(trial.trialEnd * 1000) : null;
    var days = trial && trial.trialPeriodDays ? trial.trialPeriodDays : (trialEnd ? Math.round((trialEnd - Date.now()) / 864e5) : 0);
    var isTrial = !!(trialEnd && days > 0);

    $('coPlanKicker').textContent = ('MAKETZO ' + name).toUpperCase();
    $('coPlanBig').textContent = isTrial ? days + ' Days Free' : today;
    $('coPlanThen').textContent = isTrial ? 'Then ' + next + ' ' + per(interval) + '.' : (next ? 'Then ' + next + ' ' + per(interval) + '.' : '');
    $('coPlanDesc').textContent = li.description || '';
    $('coDueToday').textContent = today;
    $('coSumToggleLabel').textContent = isTrial ? name + ', ' + days + ' days free' : 'MAKETZO ' + name;
    $('coSumToggleTotal').textContent = today + ' today';

    // A promo code or deal: its own line, in Stripe's words for it.
    var disc = s.total && s.total.discount;
    var discAmt = minor(disc);
    var dName = (li.discountAmounts && li.discountAmounts[0] && li.discountAmounts[0].displayName) || 'Discount';
    if (discAmt && discAmt > 0) {
      $('coDiscountName').textContent = dName;
      $('coDiscountAmt').textContent = '-' + amt(disc);
      $('coDiscountLine').hidden = false;
    } else if (rec.dueNext && minor(rec.dueNext.discount) > 0) {
      $('coDiscountName').textContent = dName + ' (after the trial)';
      $('coDiscountAmt').textContent = '-' + amt(rec.dueNext.discount);
      $('coDiscountLine').hidden = false;
    } else {
      $('coDiscountLine').hidden = true;
    }

    // What happens and when: today, the reminder, the first charge. The reminder is the trial-ending email the
    // backend sends three days before the end (Stripe's trial_will_end), so it is only named when the trial is longer.
    var tl = [];
    if (isTrial) {
      tl.push(['Today', 'Your trial starts. ' + today + ' today.']);
      if (days > 3) tl.push([longDate(new Date(trialEnd.getTime() - 3 * 864e5)), 'We email you a reminder.']);
      tl.push([longDate(trialEnd), 'First charge of ' + next + ', then ' + per(interval).replace('a ', 'every ') + '.']);
    } else {
      tl.push(['Today', 'Your plan starts. ' + today + ' today.']);
      if (next) tl.push(['Every ' + (interval === 'year' ? 'year' : 'month') + ' after', next + ', until you cancel.']);
    }
    var ol = $('coTimeline');
    ol.textContent = '';
    tl.forEach(function (row) {
      var item = document.createElement('li');
      var dot = document.createElement('span'); dot.className = 'co-dot'; dot.setAttribute('aria-hidden', 'true');
      var txt = document.createElement('div');
      var when = document.createElement('div'); when.className = 'co-tl-when'; when.textContent = row[0];
      var what = document.createElement('div'); what.className = 'co-tl-what'; what.textContent = row[1];
      txt.appendChild(when); txt.appendChild(what);
      item.appendChild(dot); item.appendChild(txt);
      ol.appendChild(item);
    });

    // The headline, the button and the promise under it say the same thing the summary does.
    $('coTitle').textContent = isTrial ? 'Start Your ' + name + ' Trial' : 'Start ' + name;
    $('coLede').textContent = isTrial
      ? days + ' days free, then ' + next + ' ' + per(interval) + '. Cancel before ' + shortDate(trialEnd) + ' and you pay nothing.'
      : today + ' today, then ' + (next || today) + ' ' + per(interval) + '. Cancel any time in Account.';
    if (!busy) $('coSubmitLabel').textContent = isTrial ? 'Start ' + days + '-Day Free Trial' : 'Subscribe for ' + today;
    var promise = $('coPromise');
    promise.textContent = '';
    var strong = document.createElement('strong');
    strong.textContent = today + ' today.';
    promise.appendChild(strong);
    promise.appendChild(document.createTextNode(isTrial
      ? ' Then ' + next + ' ' + per(interval) + ' from ' + longDate(trialEnd) + '. Cancel before then in Account and you pay nothing.'
      : ' Renews ' + per(interval).replace('a ', 'every ') + '. Cancel any time in Account.'));

    if (!viewed) { viewed = true; track('checkout_view', Object.assign({ step: isTrial ? 'trial' : 'paid' }, planProps())); }
  }

  // ── Stripe's elements, in Raised Slate ───────────────────────
  // Keep in step with assets/css/checkout.css (.mk-slate). Stripe takes hex only in variables.
  var appearance = {
    theme: 'night',
    labels: 'above',
    variables: {
      colorPrimary: '#D4AF37',
      colorBackground: '#1B212C',
      colorText: '#F6F7F9',
      colorTextSecondary: '#C9D1DD',
      colorTextPlaceholder: '#7E8794',
      colorDanger: '#F87171',
      colorSuccess: '#4ADE80',
      fontFamily: '"DM Sans", system-ui, sans-serif',
      fontSizeBase: '16px',
      spacingUnit: '4px',
      borderRadius: '8px'
    },
    rules: {
      '.Label': { color: '#C9D1DD', fontWeight: '500', fontSize: '14px', marginBottom: '6px' },
      '.Input': { border: '1px solid #3A4457', boxShadow: 'none', padding: '12px 14px' },
      '.Input:focus': { border: '1px solid #D4AF37', boxShadow: '0 0 0 3px rgba(212,175,55,0.22)' },
      '.Input--invalid': { border: '1px solid #F87171', boxShadow: '0 0 0 3px rgba(248,113,113,0.18)' },
      '.Error': { color: '#F87171', fontSize: '13px' },
      '.Tab': { border: '1px solid #3A4457', backgroundColor: '#1B212C', boxShadow: 'none' },
      '.Tab--selected': { border: '1px solid #D4AF37', backgroundColor: '#2F3849' }
    }
  };
  var fonts = [{ cssSrc: 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600&display=swap' }];

  // The billing name is one field, filled in from step 1, so nobody types their name twice. Stripe takes no name
  // prefill on its split first/last layout (it refuses both a full name and separate parts there, tested on dev
  // 2026-12-02), and first and last are already saved from step 1.
  function makeCheckout(stripe, fullName) {
    var opts = { clientSecret: page.clientSecret, elementsOptions: { appearance: appearance, fonts: fonts } };
    if (fullName) opts.defaultValues = { billingAddress: { name: fullName } };
    var co = stripe.initCheckoutElementsSdk(opts);
    // Card fields only. Link would add its own email and mobile boxes inside the card panel (both already asked above)
    // and a Bank tab; Stripe's own "you authorize" line is said once, in our line under the button.
    var payment = co.createPaymentElement({ layout: 'tabs', wallets: { link: 'never' }, terms: { card: 'never' } });
    return { co: co, address: co.createBillingAddressElement({ display: { name: 'full' } }), payment: payment };
  }

  function startStripe() {
    var stripe = window.Stripe(page.publishableKey);
    var fullName = [page.firstName, page.lastName].filter(Boolean).join(' ');
    var made;
    try { made = makeCheckout(stripe, fullName); }
    catch (e) { made = makeCheckout(stripe, ''); }   // a prefill Stripe will not take never costs the page
    checkout = made.co;
    checkout.on('change', render);
    $('coAddress').textContent = '';
    $('coPayment').textContent = '';
    made.address.mount('#coAddress');
    made.payment.mount('#coPayment');
    return checkout.loadActions().then(function (r) {
      if (!r || r.type !== 'success') throw new Error((r && r.error && r.error.message) || 'actions');
      actions = r.actions;
      render(actions.getSession());
      $('coSubmit').disabled = false;
    });
  }

  // ── Our fields: the mobile number ───────────────────────────
  var PHONE_MSG = 'Enter your mobile number with the area code, like (555) 555-0123.';
  function phoneProblem(v) {
    var t = (v || '').trim();
    if (!t) return '';
    var digits = t.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 15 ? '' : PHONE_MSG;
  }
  function setPhoneError(msg) {
    $('coPhoneError').textContent = msg || '';
    $('coPhone').setAttribute('aria-invalid', msg ? 'true' : 'false');
  }
  // Checked when the trader leaves it; once it shows an error, re-checked on every keystroke so it clears the moment
  // the number is whole.
  $('coPhone').addEventListener('blur', function () { setPhoneError(phoneProblem(this.value)); });
  $('coPhone').addEventListener('input', function () { if ($('coPhoneError').textContent) setPhoneError(phoneProblem(this.value)); });

  // ── Promo code ──────────────────────────────────────────────
  $('coPromoOpen').addEventListener('click', function () {
    var f = $('coPromoForm');
    f.hidden = !f.hidden;
    this.setAttribute('aria-expanded', f.hidden ? 'false' : 'true');
    if (!f.hidden) $('coPromoInput').focus();
  });
  function applyPromo() {
    var code = ($('coPromoInput').value || '').trim().toUpperCase();
    var msg = $('coPromoMsg');
    if (!code || !actions) return;
    msg.className = 'co-promo-msg';
    msg.textContent = 'Checking ' + code + '.';
    actions.applyPromotionCode(code).then(function (r) {
      if (r && r.type === 'error') {
        msg.className = 'co-promo-msg is-bad';
        msg.textContent = (r.error && r.error.message) || 'That code does not apply to this plan.';
        track('checkout_promo', Object.assign({ completed: false }, planProps()));
        return;
      }
      msg.className = 'co-promo-msg is-ok';
      msg.textContent = code + ' is applied. Your totals above include it.';
      track('checkout_promo', Object.assign({ completed: true }, planProps()));
    }).catch(function () {
      msg.className = 'co-promo-msg is-bad';
      msg.textContent = 'We could not check that code. Try again.';
    });
  }
  $('coPromoApply').addEventListener('click', applyPromo);
  $('coPromoInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyPromo(); } });

  // ── Mobile summary toggle ───────────────────────────────────
  $('coSumToggle').addEventListener('click', function () {
    var box = $('coSummary');
    var open = !box.classList.contains('is-open');
    box.classList.toggle('is-open', open);
    this.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  // ── Submit ──────────────────────────────────────────────────
  var slowTimer = null;
  function setBusy(on) {
    busy = on;
    var btn = $('coSubmit');
    btn.disabled = on;
    $('coSpin').hidden = !on;
    clearTimeout(slowTimer);
    if (on) {
      $('coSubmitLabel').textContent = 'Starting your plan';
      // After five seconds people wonder if it froze (Baymard), so say what is happening.
      slowTimer = setTimeout(function () { $('coSubmitLabel').textContent = 'Still working. Keep this page open.'; }, 5000);
    } else if (actions) {
      render(actions.getSession());
    }
  }
  function showError(msg) {
    var b = $('coError');
    b.textContent = msg;
    b.hidden = false;
    b.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  $('coForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy || !actions) return;
    $('coError').hidden = true;
    var phone = $('coPhone').value;
    var pErr = phoneProblem(phone);
    if (pErr) { setPhoneError(pErr); $('coPhone').focus(); track('mkt_checkout_fail', Object.assign({ reason: 'phone' }, planProps())); return; }
    setBusy(true);
    track('checkout_submit', planProps());
    var s = actions.getSession() || {};
    var country = s.billingAddress && s.billingAddress.address && s.billingAddress.address.country;
    fetch(API + '/billing/checkout-details', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: sessionId, phone: phone, country: country || null, emailOptIn: $('coOptIn').checked })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (d) {
        if (!res.ok) {
          if (d.field === 'phone') { setPhoneError(d.error); $('coPhone').focus(); }
          else showError(d.error || 'We could not save your details. Try again.');
          throw new Error('details');
        }
      });
    }).then(function () {
      // Stripe checks every field it owns, shows its own errors beside them, handles a bank's extra check, and on
      // success sends the browser to the session's return URL. It only comes back here with an error.
      return actions.confirm();
    }).then(function (r) {
      if (r && r.type === 'error') {
        showError((r.error && r.error.message) || 'Your card was not accepted. Check the details and try again.');
        track('mkt_checkout_fail', Object.assign({ reason: 'confirm' }, planProps()));
        setBusy(false);
      }
    }).catch(function (err) {
      if (!(err && err.message === 'details')) {
        showError('Something went wrong on our side. Nothing was charged. Try again.');
        track('mkt_checkout_fail', Object.assign({ reason: 'error' }, planProps()));
      }
      setBusy(false);
    });
  });

  // ── Boot ────────────────────────────────────────────────────
  function boot() {
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
      showState('Start From Your Plan', 'This checkout link is missing a piece. Pick your plan again and we will bring you right back here.', 'Back to Plans', '/pricing');
      return;
    }
    fetch(API + '/billing/checkout-page?session=' + encodeURIComponent(sessionId), { credentials: 'omit' })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) { return { res: res, d: d }; }); })
      .then(function (x) {
        if (!x.res.ok || !x.d.ok) {
          if (x.d.code === 'complete') { showState('You Are All Set', 'This checkout is already finished. Your plan is active.', 'Open MAKETZO', '/app'); return; }
          if (x.d.code === 'expired') { showState('This Checkout Expired', 'Checkout links last 24 hours. Pick your plan again and you are back here in seconds.', 'Back to Plans', '/pricing'); return; }
          showState('We Could Not Open This Checkout', x.d.error || 'Reload the page to try again.', 'Back to Plans', '/pricing');
          track('mkt_checkout_fail', { reason: 'load' });
          return;
        }
        page = x.d;
        $('coEmail').textContent = page.email || '';
        if (page.phone) $('coPhone').value = page.phone;
        $('coOptIn').checked = !!page.optedIn;
        if (page.note) { $('coGiftText').textContent = page.note; $('coGift').hidden = false; }
        $('coPromo').hidden = !page.promo;
        var plan = page.tier ? '?tier=' + encodeURIComponent(page.tier) + '&interval=' + encodeURIComponent(page.interval || 'month') : '';
        $('coStartOver').href = '/signup' + plan;
        if (!window.Stripe) throw new Error('stripe');
        return startStripe();
      })
      .catch(function () {
        showState('We Could Not Load Checkout', 'Check your connection and reload the page. Nothing was charged.', 'Reload', window.location.href);
        track('mkt_checkout_fail', { reason: 'load' });
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
