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

    // Credit on the account is spent first. Without its line, "$0.00 today" gave no reason (Ed's dev checkout, 2026-12-04).
    var credit = s.total && s.total.appliedBalance;
    $('coCreditLine').hidden = !(minor(credit) < 0);
    $('coCreditAmt').textContent = amt(credit);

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
    // The plan's name in the title and the offer in the line under it are MAKETZO gold.
    var title = $('coTitle');
    title.textContent = isTrial ? 'Start Your ' : 'Start ';
    var em = document.createElement('em');
    em.textContent = isTrial ? name + ' Trial' : name;
    title.appendChild(em);
    var lede = $('coLede');
    lede.textContent = '';
    var offer = document.createElement('strong');
    offer.textContent = isTrial ? days + ' days free' : today + ' today';
    lede.appendChild(offer);
    lede.appendChild(document.createTextNode(isTrial
      ? ', then ' + next + ' ' + per(interval) + '. Cancel before ' + shortDate(trialEnd) + ' and you pay nothing.'
      : ', then ' + (next || today) + ' ' + per(interval) + '. Cancel any time in Account.'));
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
  // Steel Slate (2026-12-02): Stripe's fields are the same off-white paper with slate ink as ours (assets/css/
  // checkout.css --sl-field*); their labels and errors sit on the steel page, so they get its light text and red.
  var appearance = {
    theme: 'stripe',
    labels: 'above',
    variables: {
      colorPrimary: '#C9A227',
      colorBackground: '#E7EAEF',
      colorText: '#1D2431',
      colorTextSecondary: '#3C4555',
      colorTextPlaceholder: '#697385',
      colorDanger: '#C9443C',
      colorSuccess: '#177D3C',
      fontFamily: '"DM Sans", system-ui, sans-serif',
      fontSizeBase: '16px',
      spacingUnit: '4px',
      borderRadius: '10px'
    },
    rules: {
      '.Label': { color: '#D9DFE8', fontWeight: '500', fontSize: '14px', marginBottom: '7px' },
      '.Input': { border: '1px solid #9DA7B6', boxShadow: 'inset 0 1px 2px rgba(20,28,40,0.10)', padding: '13px 15px', backgroundColor: '#E7EAEF', color: '#1D2431' },
      '.Input:hover': { border: '1px solid #7F8A9B' },
      '.Input:focus': { border: '1px solid #C9A227', backgroundColor: '#EEF0F4', boxShadow: '0 0 0 3px rgba(230,194,90,0.45)' },
      '.Input--invalid': { border: '1px solid #C9443C', boxShadow: '0 0 0 3px rgba(255,140,128,0.40)' },
      '.Error': { color: '#FFB3AB', fontSize: '13px' }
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
    made.address.on('change', function (e) { optInFor(e && e.value && e.value.address && e.value.address.country); });
    made.payment.mount('#coPayment');
    return checkout.loadActions().then(function (r) {
      if (!r || r.type !== 'success') throw new Error((r && r.error && r.error.message) || 'actions');
      actions = r.actions;
      render(actions.getSession());
      $('coSubmit').disabled = false;
    });
  }

  // ── Our fields: the mobile number ───────────────────────────
  // Ed's pick (2026-12-02): a country button set to US +1, the number formatted as it is typed, (555) 000-0000.
  // Research behind it: Baymard (89% type a number in more than one format even when shown one, so format for them)
  // and GOV.UK (never fight a paste; check with Google's libphonenumber). Letters never get in; a pasted or autofilled
  // "+1 646.555.0123" cleans itself up; a number starting with + picks its own country. The "mobile" rules reject
  // numbers that are not mobiles where a country's mobiles have their own ranges; in the US and Canada nothing tells a
  // mobile from a landline for free, so there it is a real 10-digit number.
  var LPN = window.libphonenumber || null;
  var phoneEl = $('coPhone');
  var ccBtn = $('coCcBtn');
  var ccPanel = $('coCcPanel');
  var ccSearch = $('coCcSearch');
  var ccList = $('coCcList');
  var cc = 'US';
  var NANP = { US: 1, CA: 1 };   // pinned at the top of the list
  // Every +1 country (US, Canada, the Caribbean) shares one 10-digit format.
  function isNanp(c) { try { return LPN ? LPN.getCountryCallingCode(c) === '1' : !!NANP[c]; } catch (e) { return false; } }
  var regionName = (function () {
    try { var dn = new Intl.DisplayNames(['en'], { type: 'region' }); return function (c) { return dn.of(c) || c; }; }
    catch (e) { return function (c) { return c; }; }
  })();
  function digitsOf(s) { return String(s || '').replace(/\D/g, ''); }
  function dialOf(c) { try { return LPN ? LPN.getCountryCallingCode(c) : '1'; } catch (e) { return ''; } }
  // The placeholder is a real mobile number shape for the country picked (Ed, 2026-12-02: international numbers are not
  // all 10 digits; E.164 allows up to 15 with the country code). The US keeps his (555) 000-0000.
  var EXAMPLES = window.LPN_EXAMPLES || {};
  function placeholderFor(c) {
    if (c === 'US') return '(555) 000-0000';
    if (!LPN || !EXAMPLES[c]) return '';
    try { return LPN.parsePhoneNumber(EXAMPLES[c], c).formatNational(); } catch (e) { return ''; }
  }
  // Longer than any number in this country (or, with +, the one the code names) is refused as it is typed.
  function fitLength(digits, country) {
    if (!LPN || !LPN.validatePhoneNumberLength) return digits;
    var d = digits;
    try { while (d && LPN.validatePhoneNumberLength(country ? d : '+' + d, country || undefined) === 'TOO_LONG') d = d.slice(0, -1); } catch (e) {}
    return d;
  }
  function setCountry(c) {
    cc = c;
    phoneEl.placeholder = placeholderFor(c);
    $('coCcFace').textContent = c + ' +' + dialOf(c);
    ccBtn.setAttribute('aria-label', 'Country code, ' + regionName(c) + ' +' + dialOf(c));
    [].forEach.call(ccList.querySelectorAll('[role=option]'), function (li) { li.setAttribute('aria-selected', li.getAttribute('data-cc') === c ? 'true' : 'false'); });
  }

  // ── The country list: MAKETZO's own searchable panel (native selects are banned in our UI) ──
  // US and Canada first, then every country by name. Type to filter by name, code or dialing code; arrows move,
  // Enter picks, Escape closes.
  var countries = [];
  if (LPN) {
    var rest = LPN.getCountries().filter(function (c) { return !NANP[c]; })
      .map(function (c) { return { cc: c, name: regionName(c), dial: dialOf(c) }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
    countries = [{ cc: 'US', name: regionName('US'), dial: '1' }, { cc: 'CA', name: regionName('CA'), dial: '1' }].concat(rest);
  } else {
    countries = [{ cc: 'US', name: 'United States', dial: '1' }];
  }
  var activeIdx = -1;
  function drawList(q) {
    var query = String(q || '').trim().toLowerCase().replace(/^\+/, '');
    ccList.textContent = '';
    // People type the start of a word ("uni" is United States, not Réunion), a two-letter code, or the dialing code.
    var plain = function (s) { return s.normalize ? s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() : s.toLowerCase(); };
    var shown = countries.filter(function (x) {
      if (!query) return true;
      var words = plain(x.name).split(/[\s,.()'-]+/);
      var asked = plain(query).split(/\s+/).filter(Boolean);   // "united kingdom", "u k", "kingdom": each typed word starts one
      var named = asked.every(function (q) { return words.some(function (w) { return w.indexOf(q) === 0; }); });
      return named || x.cc.toLowerCase() === query || x.dial.indexOf(query) === 0;
    });
    shown.forEach(function (x, i) {
      if (!query && i === 2) { var sep = document.createElement('li'); sep.className = 'co-cc-sep'; sep.setAttribute('role', 'presentation'); ccList.appendChild(sep); }
      var li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.setAttribute('data-cc', x.cc);
      li.id = 'coCcOpt-' + x.cc;
      li.setAttribute('aria-selected', x.cc === cc ? 'true' : 'false');
      var nm = document.createElement('span'); nm.textContent = x.name;
      var dl = document.createElement('span'); dl.className = 'co-cc-dial'; dl.textContent = '+' + x.dial;
      li.appendChild(nm); li.appendChild(dl);
      ccList.appendChild(li);
    });
    if (!shown.length) { var none = document.createElement('li'); none.className = 'co-cc-empty'; none.setAttribute('role', 'presentation'); none.textContent = 'No country by that name.'; ccList.appendChild(none); }
    var opts = ccList.querySelectorAll('[role=option]');
    var sel = -1;
    for (var i = 0; i < opts.length; i++) if (opts[i].getAttribute('data-cc') === cc) sel = i;
    setActive(query ? 0 : Math.max(0, sel));
  }
  function setActive(i, byPointer) {
    var opts = ccList.querySelectorAll('[role=option]');
    if (!opts.length) { activeIdx = -1; ccSearch.removeAttribute('aria-activedescendant'); return; }
    activeIdx = Math.max(0, Math.min(i, opts.length - 1));
    [].forEach.call(opts, function (li, j) { li.classList.toggle('is-active', j === activeIdx); });
    ccSearch.setAttribute('aria-activedescendant', opts[activeIdx].id);
    if (!byPointer) {   // keep the active row in view inside the list, without moving the page
      var li = opts[activeIdx];
      if (li.offsetTop < ccList.scrollTop) ccList.scrollTop = li.offsetTop - 6;
      else if (li.offsetTop + li.offsetHeight > ccList.scrollTop + ccList.clientHeight) ccList.scrollTop = li.offsetTop + li.offsetHeight - ccList.clientHeight + 6;
    }
  }
  function openList() {
    ccPanel.hidden = false;
    ccBtn.setAttribute('aria-expanded', 'true');
    ccSearch.value = '';
    drawList('');
    ccSearch.focus();
  }
  function closeList(refocus) {
    if (ccPanel.hidden) return;
    ccPanel.hidden = true;
    ccBtn.setAttribute('aria-expanded', 'false');
    if (refocus) ccBtn.focus();
  }
  function pick(c) {
    setCountry(c);
    closeList(false);
    formatPhone(phoneEl.value.length);
    if ($('coPhoneError').textContent) setPhoneError(phoneProblem());
    phoneEl.focus();
  }
  ccBtn.addEventListener('click', function () { if (ccPanel.hidden) openList(); else closeList(true); });
  ccBtn.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openList(); } });
  ccSearch.addEventListener('input', function () { drawList(this.value); });
  ccSearch.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(activeIdx + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(activeIdx - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); var o = ccList.querySelectorAll('[role=option]')[activeIdx]; if (o) pick(o.getAttribute('data-cc')); }
    else if (e.key === 'Escape') { e.preventDefault(); closeList(true); }
    else if (e.key === 'Tab') { closeList(false); }
  });
  ccList.addEventListener('mousedown', function (e) { e.preventDefault(); });   // keep focus in the search box
  ccList.addEventListener('click', function (e) { var li = e.target.closest('[role=option]'); if (li) pick(li.getAttribute('data-cc')); });
  ccList.addEventListener('mousemove', function (e) {
    var li = e.target.closest('[role=option]'); if (!li) return;
    var opts = ccList.querySelectorAll('[role=option]');
    for (var i = 0; i < opts.length; i++) if (opts[i] === li && i !== activeIdx) setActive(i, true);
  });
  document.addEventListener('mousedown', function (e) { if (!ccPanel.hidden && !ccPanel.contains(e.target) && !ccBtn.contains(e.target)) closeList(false); });
  setCountry('US');

  // Re-draw the number in its country's format and put the cursor back after the same digit it was after.
  function formatPhone(caret) {
    var raw = phoneEl.value;
    var before = digitsOf(raw.slice(0, caret)).length;
    var d = digitsOf(raw);
    var out;
    var plus = /^\s*\+/.test(raw) && LPN;
    if (plus && d.length > 1 && d.charAt(0) === '1') {
      // +1 typed, pasted or autofilled: the +1 belongs on the button and the field shows (646) 555-0123.
      var t1 = new LPN.AsYouType();
      t1.input('+' + d.slice(0, 11));
      setCountry(t1.getCountry() || (isNanp(cc) ? cc : 'US'));
      d = d.slice(1);
      before = Math.max(0, before - 1);
      plus = false;
    }
    if (plus) {
      // Any other + number stays international (+44 7911 123456) and the button follows its country.
      var t = new LPN.AsYouType();
      d = fitLength(d.slice(0, 15), null);
      out = d ? t.input('+' + d) : '+';   // a lone + stays while they type the country code
      if (d && t.getCountry()) setCountry(t.getCountry());
    } else {
      if (isNanp(cc) && d.length === 11 && d.charAt(0) === '1') { d = d.slice(1); before = Math.max(0, before - 1); }
      d = fitLength(d.slice(0, isNanp(cc) ? 10 : 15), cc);
      out = d && LPN ? new LPN.AsYouType(cc).input(d) : d;
    }
    phoneEl.value = out;
    // At the end it stays at the end; otherwise right after the same digit, and never in front of a leading +.
    var pos = 0, seen = 0;
    if (before >= digitsOf(out).length) pos = out.length;
    else {
      while (pos < out.length && seen < before) { if (/\d/.test(out.charAt(pos))) seen++; pos++; }
      if (pos === 0 && out.charAt(0) === '+') pos = 1;
    }
    try { phoneEl.setSelectionRange(pos, pos); } catch (e) {}
  }
  // Backspace over a bracket, space or dash removes the digit before it instead of doing nothing.
  phoneEl.addEventListener('keydown', function (e) {
    if (e.key !== 'Backspace' || this.selectionStart !== this.selectionEnd) return;
    var i = this.selectionStart;
    if (i === 0 || /\d/.test(this.value.charAt(i - 1))) return;
    var j = i - 1;
    while (j >= 0 && !/\d/.test(this.value.charAt(j))) j--;
    if (j < 0) return;
    e.preventDefault();
    this.value = this.value.slice(0, j) + this.value.slice(j + 1);
    formatPhone(j);
    if ($('coPhoneError').textContent) setPhoneError(phoneProblem());
  });

  function phoneE164() {
    if (!LPN || !digitsOf(phoneEl.value)) return '';
    try { var p = LPN.parsePhoneNumber(phoneEl.value, cc); return p && p.isValid() ? p.number : ''; } catch (e) { return ''; }
  }
  function phoneProblem() {
    if (!digitsOf(phoneEl.value)) return '';
    if (!LPN) return '';   // the library failed to load: the server checks the shape
    if (phoneE164()) return '';
    return isNanp(cc) ? 'Enter a 10-digit mobile number, area code first.' : 'Enter a mobile number for ' + regionName(cc) + ', or change the country.';
  }
  function setPhoneError(msg) {
    $('coPhoneError').textContent = msg || '';
    phoneEl.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }
  // Formatted on every keystroke; checked when the trader leaves the field, and once it shows an error, re-checked on
  // every keystroke so the error clears the moment the number is whole.
  phoneEl.addEventListener('input', function () {
    formatPhone(this.selectionStart == null ? this.value.length : this.selectionStart);
    if ($('coPhoneError').textContent) setPhoneError(phoneProblem());
  });
  phoneEl.addEventListener('blur', function () { setPhoneError(phoneProblem()); });
  // A number already on the account comes back in its own country's format.
  function showSavedPhone(e164) {
    if (!e164) return;
    if (LPN) {
      try { var p = LPN.parsePhoneNumber(e164); if (p && p.country) { setCountry(p.country); phoneEl.value = p.formatNational(); return; } } catch (e) {}
    }
    phoneEl.value = e164;
  }

  // ── The email opt-in: ticked by default (Ed, 2026-12-02) ────
  // Legal in the US (CAN-SPAM is opt-out). In the EU, EEA, UK and Switzerland a pre-ticked box is not valid consent,
  // so it starts unticked when the billing country is one of them. Once the trader touches the box, it is theirs.
  var NEEDS_ASK = { AT: 1, BE: 1, BG: 1, HR: 1, CY: 1, CZ: 1, DK: 1, EE: 1, FI: 1, FR: 1, DE: 1, GR: 1, HU: 1, IE: 1, IT: 1,
    LV: 1, LT: 1, LU: 1, MT: 1, NL: 1, PL: 1, PT: 1, RO: 1, SK: 1, SI: 1, ES: 1, SE: 1, IS: 1, LI: 1, NO: 1, GB: 1, CH: 1 };
  var optTouched = false;
  $('coOptIn').addEventListener('change', function () { optTouched = true; });
  function optInFor(country) {
    if (optTouched || !country || (page && page.optedIn)) return;
    $('coOptIn').checked = !NEEDS_ASK[country];
  }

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
    $('coLock').hidden = on;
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
    var pErr = phoneProblem();
    if (pErr) { setPhoneError(pErr); phoneEl.focus(); track('mkt_checkout_fail', Object.assign({ reason: 'phone' }, planProps())); return; }
    // The number as +16465550123; if the library never loaded, what was typed (the server checks it).
    var phone = phoneE164() || (LPN ? '' : phoneEl.value);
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
        showSavedPhone(page.phone);
        $('coOptIn').checked = true;   // ticked by default (Ed, 2026-12-02); optInFor() unticks it for the EU and UK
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
