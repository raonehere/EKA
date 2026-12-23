/* ==========================================================================
   EKA Forest, availability calendar + booking flow
   No dependencies, no build step. Reads settings from booking-config.js.

   Live mode  : talks to the Cloudflare Worker in /worker (Notion + UPI advance)
   Preview    : cfg.demo === true, uses generated availability + a fake payment
   ========================================================================== */
(function () {
  'use strict';

  var cfg = window.EKA_BOOKING || {};
  var UNITS = cfg.units || [];
  var TOTAL = UNITS.length;
  var PER_TENT = UNITS.reduce(function (m, u) { return Math.min(m, u.capacity || 3); }, 9);
  var ADVANCE_SINGLE = cfg.advanceSingle || 1000;
  var ADVANCE_GROUP = cfg.advanceGroup || 2000;
  var API = (cfg.apiBase || '').replace(/\/+$/, '');
  var DEMO = !!cfg.demo || !API;
  var HORIZON = cfg.horizonMonths || 12;
  var MAX_NIGHTS = cfg.maxNights || 10;
  var MIN_NIGHTS = cfg.minNights || 1;
  var MAX_GUESTS = cfg.maxGuestsOnline || 20;
  var WA = String(cfg.whatsapp || '').replace(/\D/g, '');

  /* ---------------- tiny date helpers (all local, no UTC drift) ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) {
    var p = String(s).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return iso(d); }
  function diffDays(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
  function todayISO() {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(new Date());
    } catch (e) {
      var d = new Date(); return iso(d);
    }
  }
  var TODAY = todayISO();
  function fmtLong(s) {
    return parse(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }
  function fmtShort(s) {
    return parse(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function monthName(y, m) {
    return new Date(y, m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }

  /* ---------------- state ------------------------------------------------ */
  var state = {
    viewY: 0, viewM: 0,
    start: null, end: null, hover: null,
    nights: {},            // 'YYYY-MM-DD' -> free tents that night
    loaded: false,
    failed: false,
    focusDate: TODAY,
    order: null,
    booked: false,
    busy: false,
    visitType: ''
  };

  /* ---------------- elements -------------------------------------------- */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = {
    grid: $('#cal-grid'),
    month: $('#cal-month'),
    prev: $('#cal-prev'),
    next: $('#cal-next'),
    hint: $('#cal-hint'),
    status: $('#cal-status'),
    fallback: $('#book-fallback'),
    form: $('#booking-form'),
    formError: $('#form-error'),
    sumIn: $('#sum-in'),
    sumOut: $('#sum-out'),
    sumNights: $('#sum-nights'),
    sumGuests: $('#sum-guests'),
    sumTents: $('#sum-tents'),
    sumTotal: $('#sum-total'),
    sumBalance: $('#sum-balance'),
    advanceDue: $('#advance-due'),
    visitRadios: document.querySelectorAll('input[name="visitType"]'),
    visitNote: $('#visit-note'),
    finishTitle: $('#step-finish-title'),
    adults: $('#adults'),
    children: $('#children'),
    capacity: $('#capacity-note'),
    payBtn: $('#pay-btn'),
    reserveBlock: $('#reserve-block'),
    summaryPay: $('#summary-pay'),
    finishNav: $('#finish-nav'),
    name: $('#name'),
    phone: $('#phone'),
    idProof: $('#id-proof'),
    paying: $('#paying'),
    payingText: $('#paying-text'),

    paynow: $('#paynow'),
    paynowTag: $('#paynow-tag'),
    paynowTitle: $('#paynow-title'),
    paynowLead: $('#paynow-lead'),
    paynowGrid: $('#paynow-grid'),
    payAmount: $('#pay-amount'),
    payApp: $('#pay-app'),
    payAppNote: $('#pay-app-note'),
    payApps: $('#pay-appsheet'),
    payAppsClose: $('#pay-appsheet-close'),
    payRef: $('#pay-ref'),
    payNote: $('#pay-note'),
    payPreview: $('#pay-preview'),
    payUpload: $('#pay-upload'),
    payShot: $('#pay-shot'),
    payShotError: $('#pay-shot-error'),
    payShotSubmit: $('#pay-shot-submit'),
    payShotDone: $('#pay-shot-done'),
    payWa: $('#pay-wa'),
    payWaLabel: $('#pay-wa-label')
  };

  if (!el.grid) return;

  /* ---------------- WhatsApp links -------------------------------------- */
  (function wireWhatsApp() {
    if (!WA) return;
    var msg = encodeURIComponent(cfg.whatsappMessage || 'Hi EKA Forest, I have a question about booking a stay.');
    var href = 'https://wa.me/' + WA + '?text=' + msg;
    document.querySelectorAll('[data-wa-link]').forEach(function (a) { a.href = href; });
  })();

  /* ---------------- demo availability ----------------------------------- */
  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function demoNights(from, to) {
    var out = {}, d = from, guard = 0;
    // a couple of sell-out stretches so the "full" state is visible
    var busy = {};
    [38, 39, 40, 61, 62].forEach(function (n) { busy[addDays(TODAY, n)] = 1; });
    while (d < to && guard++ < 800) {
      var dow = parse(d).getDay();                 // 0 Sun … 6 Sat
      var n = hash(d) % 10;
      var free = TOTAL;
      if (busy[d]) free = 0;
      else {
        if (dow === 5 || dow === 6) free -= 3;     // weekends fill faster
        else if (dow === 0) free -= 1;
        if (n < 2) free -= 2;
        else if (n === 9) free -= 1;
      }
      out[d] = Math.max(0, Math.min(TOTAL, free));
      d = addDays(d, 1);
    }
    return out;
  }

  /* ---------------- availability fetch ---------------------------------- */
  function loadAvailability() {
    var from = iso(new Date(state.viewY, state.viewM, 1));
    if (from < TODAY) from = TODAY;      // the current month starts in the past
    var horizonEnd = (function () {
      var d = new Date(); d.setMonth(d.getMonth() + HORIZON + 1); d.setDate(1);
      return iso(d);
    })();
    var to = horizonEnd > from ? horizonEnd : addDays(from, 62);

    if (!DEMO) {
      fetch(API + '/availability?from=' + from + '&to=' + to, { headers: { accept: 'application/json' } })
        .then(function (r) {
          if (!r.ok) throw new Error('availability ' + r.status);
          return r.json();
        })
        .then(function (data) {
          state.nights = data.nights || {};
          state.loaded = true; state.failed = false;
          el.fallback.hidden = true;
          render();
          updateSummary();
        })
        .catch(function () {
          state.failed = true; state.loaded = false;
          el.fallback.hidden = false;
          el.grid.innerHTML = '<p class="cal__status">Availability is unavailable right now.</p>';
          el.month.textContent = monthName(state.viewY, state.viewM);
        });
      return;
    }

    // preview mode
    state.nights = demoNights(from, to < addDays(TODAY, 400) ? to : addDays(TODAY, 400));
    state.loaded = true;
    render();
    updateSummary();
  }

  function freeOn(date) {
    if (state.nights[date] === undefined) return null;   // outside window
    return state.nights[date];
  }

  /* ---------------- calendar rendering ---------------------------------- */
  function render() {
    var y = state.viewY, m = state.viewM;
    el.month.textContent = monthName(y, m);

    var first = new Date(y, m, 1);
    var offset = (first.getDay() + 6) % 7;             // Monday-first
    var days = new Date(y, m + 1, 0).getDate();
    var need = isLarge() ? 1 : tentsNeeded();
    var cells = [];

    for (var i = 0; i < offset; i++) {
      cells.push('<span class="day day--pad" aria-hidden="true"></span>');
    }

    for (var d = 1; d <= days; d++) {
      var date = iso(new Date(y, m, d));
      var free = freeOn(date);
      var past = date < TODAY;
      var full = free !== null && free <= 0;
      var short = free !== null && free > 0 && free < need;
      var unknown = free === null;
      var cls = 'day';
      var label = parse(date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      var stateText;

      if (past) { cls += ' day--past'; stateText = 'past date'; }
      else if (unknown) { cls += ' day--unknown'; stateText = 'availability unknown'; }
      else if (full) { cls += ' day--full'; stateText = 'fully booked'; }
      else if (short) {
        cls += ' day--few';
        stateText = free + (free === 1 ? ' A-frame tent free' : ' A-frame tents free') +
          ', your group needs ' + need;
      } else {
        cls += free <= 2 ? ' day--few' : ' day--open';
        stateText = free + (free === 1 ? ' A-frame tent free' : ' A-frame tents free');
      }
      if (date === TODAY) cls += ' day--today';

      var disabled = past || unknown;
      cells.push(
        '<button type="button" class="' + cls + '" data-date="' + date + '"' +
        ' tabindex="' + (date === state.focusDate ? '0' : '-1') + '"' +
        (disabled ? ' disabled' : '') +
        (full ? ' aria-disabled="true"' : '') +
        ' aria-label="' + label + ', ' + stateText + '">' +
        '<span class="day__n">' + d + '</span>' +
        '<span class="day__k">' + (past || unknown || full ? '' : '<span class="day__dot"></span>') + '</span>' +
        '</button>'
      );
    }

    el.grid.innerHTML = cells.join('');
    paintSelection();
    syncNav();
  }

  function syncNav() {
    var now = new Date();
    var curY = now.getFullYear(), curM = now.getMonth();
    el.prev.disabled = (state.viewY < curY) || (state.viewY === curY && state.viewM <= curM);
    var max = new Date(); max.setMonth(max.getMonth() + HORIZON);
    el.next.disabled = (state.viewY > max.getFullYear()) ||
      (state.viewY === max.getFullYear() && state.viewM >= (max.getMonth() + 1));
  }

  function paintSelection() {
    var cells = el.grid.querySelectorAll('.day[data-date]');
    var a = state.start, b = state.end || (state.start && state.hover && state.hover > state.start ? state.hover : null);
    Array.prototype.forEach.call(cells, function (c) {
      var date = c.dataset.date;
      c.classList.remove('day--start', 'day--end', 'day--in', 'day--preview');
      if (!a) return;
      var isEnd = b && date === b;
      if (date === a) c.classList.add('day--start');
      if (isEnd) c.classList.add('day--end');
      if (b && date > a && date < b) c.classList.add(state.end ? 'day--in' : 'day--preview');
      if (a === b && date === a) c.classList.add('day--end');
      c.setAttribute('aria-pressed', (date === a || isEnd) ? 'true' : 'false');
    });
  }

  function hint(text, tone) {
    el.hint.textContent = text;
    el.hint.style.color = tone === 'bad' ? '#8c2f1f' : (tone === 'warn' ? '#8c5a12' : '');
  }

  /* ---------------- guests ----------------------------------------------- */
  function paying() {
    return Math.max(0, parseInt(el.adults.value, 10) || 0);
  }
  function under10() { return +el.children.value || 0; }
  /* Price in rupees for the stay as currently chosen. Lunch is no longer offered. */
  function priceFor(nights) {
    var P = cfg.pricing || { perHeadPerNight: 1850, childHalfPerNight: 925, lunchPerHeadPerDay: 250 };
    var stay = nights * (paying() * P.perHeadPerNight + under10() * P.childHalfPerNight);
    var total = stay, due = advanceFor(total);
    return { stay: stay, lunch: 0, total: total, advance: due, balance: total - due };
  }
  /* One paying guest pays ₹1,000, two or more pay ₹2,000. Under-5s are free
     and do not count towards the advance. A regular stay's advance never
     exceeds its total; an event's total is confirmed later on WhatsApp. */
  function advanceFor(total) {
    var heads = paying() + under10();
    var due = heads > 1 ? ADVANCE_GROUP : ADVANCE_SINGLE;
    return total == null ? due : Math.min(total, due);
  }
  /* The advance due right now, worked out from the form so the page never shows a stale figure. */
  function advanceDue() {
    if (!state.start || !state.end || isLarge()) return 0;
    var total = state.visitType === 'regular' ? priceFor(diffDays(state.start, state.end)).total : null;
    return advanceFor(total);
  }
  function setVisitType(type) {
    if (type !== 'regular' && type !== 'event') return;
    state.visitType = type;
    if (!state.booked) {
      state.order = null;
      el.payBtn.disabled = false;
    }
    setError('visitType', '');
    if (el.visitNote) el.visitNote.hidden = type !== 'event';
    updateSummary();
  }
  function tentsNeeded() {
    if (!PER_TENT) return 1;
    // a solo guest still gets a whole tent
    return Math.max(1, Math.ceil(paying() / PER_TENT));
  }
  /* "3 guests, 1 aged 5 to 10" for summaries and confirmations. */
  function guestLine() {
    var p = paying(), out = plural(p, 'adult');
    if (under10()) out += ', ' + under10() + ' aged 5 to 10';
    return out;
  }
  function rupees(n) { return '₹' + Math.round(n).toLocaleString('en-IN'); }

  /* ---------------- range logic ----------------------------------------- */
  function nightsOf(a, b) {
    var out = [], d = a;
    while (d < b) { out.push(d); d = addDays(d, 1); }
    return out;
  }
  function rangeStatus(a, b) {
    // returns {ok, reason, minFree}
    var n = diffDays(a, b);
    if (n < MIN_NIGHTS) return { ok: false, reason: 'Pick at least ' + MIN_NIGHTS + ' night.' };
    if (n > MAX_NIGHTS) return { ok: false, reason: 'Stays are limited to ' + MAX_NIGHTS + ' nights. Message us for longer.' };
    var nights = nightsOf(a, b), minFree = 99, need = isLarge() ? 1 : tentsNeeded();
    for (var i = 0; i < nights.length; i++) {
      var f = freeOn(nights[i]);
      if (f === null) return { ok: false, reason: 'Those dates are outside the booking window.' };
      if (f <= 0) return { ok: false, reason: 'One of those nights is already full.' };
      if (f < need) return { ok: false, reason: 'Not enough A-frame tents free for your group on one of those nights.' };
      if (f < minFree) minFree = f;
    }
    return { ok: true, minFree: minFree };
  }

  function pick(date) {
    var free = freeOn(date);
    if (free === null || date < TODAY) return;
    var isFull = free <= 0;
    var short = !isLarge() && free > 0 && free < tentsNeeded();

    // Starting a stay on a sold-out night is impossible; but a sold-out night can
    // still be a check-out day, because check-out nights are not occupied.
    if (!state.start || (state.start && state.end)) {
      if (isFull) { hint('That night is full. Pick another check-in date.', 'bad'); return; }
      if (short) { hint('Not enough A-frame tents free for your group that night. Pick another check-in.', 'bad'); return; }
      state.start = date; state.end = null; state.hover = null;
      hint('Now pick your check-out date.');
    } else if (date <= state.start) {
      if (isFull) { hint('That night is full. Pick another check-in date.', 'bad'); return; }
      if (short) { hint('Not enough A-frame tents free for your group that night. Pick another check-in.', 'bad'); return; }
      state.start = date; state.end = null;
      hint('Now pick your check-out date.');
    } else {
      var st = rangeStatus(state.start, date);
      if (st.ok) {
        state.end = date;
        hint(diffDays(state.start, date) + ' night' + (diffDays(state.start, date) === 1 ? '' : 's') + ' selected.');
      } else {
        state.start = isFull ? state.start : date; state.end = null;
        hint(st.reason + ' Try a new check-in.', 'bad');
      }
    }
    state.focusDate = date;
    state.order = null;
    state.booked = false;
    el.payBtn.disabled = false;
    render();
    updateSummary();
    validateStay(false);
  }

  /* ---------------- summary --------------------------------------------- */
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  function updateSummary() {
    var hasRange = !!(state.start && state.end);
    var n = hasRange ? diffDays(state.start, state.end) : 0;

    setDate(el.sumIn, state.start);
    setDate(el.sumOut, state.end);

    el.sumNights.textContent = hasRange ? plural(n, 'night') : '';
    el.sumGuests.textContent = guestLine();
    el.sumTents.textContent = (hasRange || state.start)
      ? (isLarge() ? 'On WhatsApp' : plural(tentsNeeded(), 'A-frame tent'))
      : '';
    el.sumBalance.parentElement.hidden = false;

    var chosen = !!state.visitType;
    var regular = state.visitType === 'regular';

    if (!chosen) {
      el.sumTotal.textContent = hasRange ? 'Next step' : '';
      el.sumBalance.textContent = hasRange ? 'Next step' : '';
      el.advanceDue.textContent = hasRange ? rupees(advanceDue()) : '–';
    } else if (hasRange && n >= 1 && isLarge()) {
      el.sumTotal.textContent = 'On WhatsApp';
      el.sumBalance.textContent = 'On WhatsApp';
      el.advanceDue.textContent = '–';
    } else if (hasRange && n >= 1) {
      var p = priceFor(n);
      if (regular) {
        el.sumTotal.textContent = rupees(p.total);
        el.sumBalance.textContent = rupees(p.balance);
        el.advanceDue.textContent = rupees(p.advance);
      } else {
        el.sumTotal.textContent = 'On WhatsApp';
        el.sumBalance.textContent = 'On WhatsApp';
        el.advanceDue.textContent = rupees(advanceDue());
      }
    } else {
      el.sumTotal.textContent = '';
      el.sumBalance.textContent = '';
      el.advanceDue.textContent = '–';
    }

  }

  function setDate(node, value) {
    if (!value) {
      node.textContent = 'Select a date';
      node.classList.add('is-empty');
      return;
    }
    node.classList.remove('is-empty');
    node.textContent = fmtShort(value);
  }

  /* ---------------- validation ------------------------------------------ */
  function setError(name, msg) {
    var p = document.querySelector('[data-err-for="' + name + '"]');
    if (p) p.textContent = msg || '';
    var field = p && p.closest('.field');
    if (field) field.classList.toggle('is-invalid', !!msg);
    return !msg;
  }

  function isLarge() { return paying() > MAX_GUESTS; }

  function validateStay(showHint) {
    if (!state.start) {
      el.capacity.textContent = 'Pick how many are coming above, then choose your nights.';
      el.capacity.className = 'book__capacity';
      return false;
    }
    if (!state.end) {
      el.capacity.textContent = 'Now pick a check-out date.';
      el.capacity.className = 'book__capacity';
      return false;
    }
    if (isLarge()) {
      el.capacity.textContent = 'Large group: send your request and we will check availability for your dates and send the price on WhatsApp.';
      el.capacity.className = 'book__capacity';
      return true;
    }
    var need = isLarge() ? 1 : tentsNeeded();
    var st = rangeStatus(state.start, state.end);
    if (!st.ok) {
      el.capacity.textContent = st.reason;
      el.capacity.className = 'book__capacity is-bad';
      return false;
    }
    if (st.minFree < need) {
      el.capacity.textContent = 'Only ' + plural(st.minFree, 'A-frame tent') + ' free on one of those nights, and ' +
        plural(paying(), 'paying guest') + ' needs ' + need + '. Reduce the group or choose other dates.';
      el.capacity.className = 'book__capacity is-bad';
      return false;
    }
    el.capacity.textContent = guestLine() + ' · ' + plural(need, 'A-frame tent') + ' for ' + plural(diffDays(state.start, state.end), 'night') + '.';
    el.capacity.className = 'book__capacity';
    return true;
  }

  /* ---------------- steps ----------------------------------------------- */
  var ID_MAX = 8 * 1024 * 1024;
  var step = 1;

  /* Checks one step, shows its errors and returns the first field that failed (or null). */
  function checkStep(n) {
    var first = null;
    function fail(name, msg) {
      setError(name, msg);
      if (msg && !first) first = name;
    }

    if (n === 1) {
      fail('adults', paying() ? '' : 'At least one adult is needed.');
    }

    if (n === 2) {
      if (!validateStay(true)) first = 'calendar';
    }

    if (n === 3) {
      fail('name', el.name.value.trim().length < 2 ? 'Please tell us your name.' : '');
      fail('phone', el.phone.value.replace(/\D/g, '').length === 10 ? '' : 'Enter a 10-digit Indian mobile number.');
      fail('visitType', state.visitType ? '' : 'Choose whether this is a regular stay or an event.');
      var idFile = el.idProof.files && el.idProof.files[0];
      fail('idproof', !idFile ? 'Upload a photo or PDF of your ID to continue.'
        : idFile.size > ID_MAX ? 'That ID file is too large. Please pick one under 8 MB.' : '');
    }

    return first;
  }

  function focusField(name) {
    if (name === 'visitType') {
      var radio = document.querySelector('input[name="visitType"]');
      if (radio) {
        radio.scrollIntoView({ behavior: 'smooth', block: 'center' });
        try { radio.focus({ preventScroll: true }); } catch (e) {}
      }
      return;
    }
    if (name === 'calendar') {
      var day = el.grid.querySelector('.day[data-date]:not([disabled])');
      if (day) day.focus({ preventScroll: true });
      document.getElementById('calendar').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    var node = $('#' + (name === 'idproof' ? 'id-proof' : name));
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    try { node.focus({ preventScroll: true }); } catch (e) {}
  }

  function showStep(n) {
    step = n;
    el.form.setAttribute('data-step', String(n));
    updateSummary();
    if (n === 2) validateStay(false);
    Array.prototype.forEach.call(document.querySelectorAll('.wz-step'), function (s) {
      s.hidden = +s.getAttribute('data-step') !== n;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.wz-progress__item'), function (li) {
      var k = +li.getAttribute('data-step');
      li.classList.toggle('is-done', k < n);
      li.classList.toggle('is-current', k === n);
      if (k === n) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
  }

  function goNext() {
    var bad = checkStep(step);
    if (bad) { focusField(bad); return; }
    showStep(Math.min(4, step + 1));
    var top = el.form.getBoundingClientRect().top + window.pageYOffset - 24;
    window.scrollTo({ top: top, behavior: 'smooth' });
  }

  function goBack() {
    showStep(Math.max(1, step - 1));
    var top = el.form.getBoundingClientRect().top + window.pageYOffset - 24;
    window.scrollTo({ top: top, behavior: 'smooth' });
  }

  function validateForm() {
    var bad = null, badStep = 0;
    for (var s = 1; s <= 3 && !bad; s++) {
      bad = checkStep(s);
      if (bad) badStep = s;
    }
    if (!bad && !validateStay(true)) { bad = 'calendar'; badStep = 2; }

    el.formError.hidden = true;
    if (bad) {
      showStep(badStep);
      focusField(bad);
      return false;
    }
    return true;
  }

  /* ---------------- payload --------------------------------------------- */
  function payload() {
    return {
      checkIn: state.start,
      checkOut: state.end,
      adults: paying(),
      childrenUnder10: under10(),
      childrenUnder5: 0,
      childrenFiveToTen: under10(),
      visitType: state.visitType,
      lunches: 0,
      guests: paying(),
      tents: tentsNeeded(),
      name: el.name.value.trim(),
      phone: '+91' + el.phone.value.replace(/\D/g, ''),
      email: '',
      notes: ''
    };
  }

  /* ---------------- payment summary ---------------------------------------- */
  var NOT_HELD = 'Dates are not held until your screenshot reaches us. Upload within a couple of hours to keep them.';

  function busy(on, text) {
    state.busy = on;
    el.paying.hidden = !on;
    el.payingText.textContent = text || 'Saving your details…';
    el.payBtn.classList.toggle('is-busy', on);
    el.payBtn.disabled = on;
    document.body.classList.toggle('is-locked', on);
  }

  function fail(message) {
    busy(false);
    el.formError.hidden = false;
    el.formError.textContent = message;
    el.formError.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function demoReference() {
    return 'PREVIEW-' + state.start.slice(2, 4) + state.start.slice(5, 7) + state.start.slice(8, 10);
  }

  function demoOrder() {
    var ref = demoReference();
    return {
      reference: ref,
      token: 'demo',
      large: isLarge(),
      amount: advanceDue(),
      upi: { link: '' }
    };
  }

  function paymentLink() {
    var o = state.order && state.order.upi;
    return (o && o.link) || '';
  }

  /* Each UPI app on iOS has its own URL scheme; Android can pin a generic
     upi:// intent to one package. A plain upi:// link is unreliable on iOS,
     which picks one registered app arbitrarily (often WhatsApp Pay). */
  var UPI_APPS = {
    phonepe:   { ios: 'phonepe://pay',   android: 'com.phonepe.app' },
    googlepay: { ios: 'tez://upi/pay',   android: 'com.google.android.apps.nbu.paisa.user' },
    paytm:     { ios: 'paytmmp://pay',   android: 'net.one97.paytm' },
    bhim:      { ios: 'bhim://upi/pay',  android: 'in.org.npci.upiapp' },
    cred:      { ios: 'credpay://upi/pay', android: 'com.dreamplug.androidapp' },
    amazonpay: { ios: 'amazonpay://pay', android: 'in.amazon.mShop.android.shopping' }
  };

  function upiQuery(link) {
    if (!link) return '';
    if (link.indexOf('upi://pay?') === 0) return link.slice('upi://pay?'.length);
    var q = link.indexOf('?');
    return q >= 0 ? link.slice(q + 1) : '';
  }

  function appPayLink(appId) {
    var link = paymentLink();
    if (!link) return '';
    var q = upiQuery(link);
    if (!q) return link;
    if (appId === 'any') return link;
    var app = UPI_APPS[appId];
    if (!app) return link;
    var ua = navigator.userAgent || '';
    if (/iphone|ipad|ipod/i.test(ua)) return app.ios + '?' + q;
    if (/android/i.test(ua)) {
      var store = encodeURIComponent('https://play.google.com/store/apps/details?id=' + app.android);
      return 'intent://pay?' + q + '#Intent;scheme=upi;package=' + app.android +
        ';S.browser_fallback_url=' + store + ';end';
    }
    return link;
  }

  function closeAppSheet() {
    if (el.payApps) el.payApps.hidden = true;
  }

  function waHref(message) {
    return WA ? 'https://wa.me/' + WA + '?text=' + encodeURIComponent(message) : '#';
  }

  /* ---------------- last page: payment summary + upload ---------------- */
  function showBooked(opts) {
    opts = opts || {};
    var order = state.order;
    if (!order) return;
    var large = !!opts.large || !!order.large;

    state.booked = true;
    document.body.classList.add('is-booked');
    el.reserveBlock.hidden = true;
    if (el.summaryPay) el.summaryPay.hidden = true;
    if (el.finishNav) el.finishNav.hidden = true;
    if (el.payBtn) el.payBtn.disabled = true;
    el.payPreview.hidden = !opts.preview;
    el.paynow.hidden = false;
    el.paynow.classList.toggle('paynow--large', large);
    el.payRef.textContent = order.reference;
    el.finishTitle.textContent = large ? 'Request sent' : 'Booking received';

    if (el.payShotError) el.payShotError.textContent = '';
    if (el.payShot) el.payShot.value = '';
    if (el.payShotSubmit) {
      el.payShotSubmit.disabled = false;
      el.payShotSubmit.textContent = 'Upload screenshot';
    }
    if (el.payShotDone) {
      el.payShotDone.hidden = true;
      el.payShotDone.textContent = '';
    }

    if (large) {
      el.paynowTag.textContent = 'Request received';
      el.paynowTitle.textContent = 'We have your request';
      el.paynowLead.textContent = 'Thanks. Groups this size need a quick check first. We will look at availability for your dates and send you the price on WhatsApp. Nothing is charged yet.';
      if (el.paynowGrid) el.paynowGrid.hidden = true;
      if (el.payUpload) el.payUpload.hidden = true;
      el.payNote.hidden = true;
      el.payWaLabel.textContent = 'Message us on WhatsApp';
      el.payWa.href = waHref('Hi EKA Forest, my request reference is ' + order.reference + '.');
      el.payWa.hidden = !WA;
    } else {
      el.paynowTag.textContent = opts.preview ? 'Preview' : 'Booking received';
      el.paynowTitle.textContent = 'Pay the advance by UPI';
      el.paynowLead.textContent = state.visitType === 'event'
        ? "Your booking is saved. Pay the advance by UPI, then upload your payment screenshot here. We'll confirm your dates, the total for your group and the balance on WhatsApp."
        : 'Your booking is saved. Pay the advance by UPI, then upload your payment screenshot here. We check it and confirm your dates.';
      if (el.paynowGrid) el.paynowGrid.hidden = false;
      if (el.payUpload) el.payUpload.hidden = false;
      el.payAmount.textContent = rupees(advanceDue());
      var link = paymentLink();
      if (el.payApp) el.payApp.hidden = DEMO || !link;
      if (el.payAppNote) el.payAppNote.hidden = DEMO || !link;
      closeAppSheet();
      el.payNote.hidden = false;
      el.payNote.textContent = NOT_HELD;
      el.payWa.hidden = true;
    }

    var top = el.paynow.getBoundingClientRect().top + window.pageYOffset - 24;
    window.scrollTo({ top: top, behavior: 'smooth' });
    var focusTarget = large ? el.payWa : el.payShot;
    if (focusTarget && !focusTarget.hidden) {
      try { focusTarget.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function uploadScreenshot() {
    if (!state.order || state.busy) return;
    el.payShotError.textContent = '';
    var file = el.payShot.files && el.payShot.files[0];
    if (!file) { el.payShotError.textContent = 'Please choose your payment screenshot.'; return; }
    if (file.size > 8 * 1024 * 1024) {
      el.payShotError.textContent = 'That file is too large. Please pick one under 8 MB.';
      return;
    }
    var type = String(file.type || '').toLowerCase();
    if (type.indexOf('image/') !== 0 && type !== 'application/pdf') {
      el.payShotError.textContent = 'Please upload a photo, a screenshot or a PDF of the payment.';
      return;
    }

    var done = function (status) {
      state.order.status = status || 'Payment review';
      el.payUpload.hidden = true;
      el.payShot.value = '';
      el.payShotDone.hidden = false;
      el.payShotDone.textContent = 'Screenshot received. We are checking your payment and will confirm your stay on WhatsApp.';
      el.payNote.hidden = true;
      el.paynowTag.textContent = 'Screenshot received';
      el.paynowTitle.textContent = 'We are checking your payment';
      el.paynowLead.textContent = 'Your screenshot has reached us. We check the credit by hand and confirm your stay on WhatsApp, usually within a few hours.';
      el.payShotSubmit.disabled = false;
      el.payShotSubmit.textContent = 'Upload screenshot';
      el.payShotDone.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    if (DEMO) {
      el.payShotSubmit.disabled = true;
      el.payShotSubmit.textContent = 'Uploading…';
      setTimeout(function () { done('Payment review'); }, 700);
      return;
    }

    el.payShotSubmit.disabled = true;
    el.payShotSubmit.textContent = 'Uploading…';
    var fd = new FormData();
    fd.append('reference', state.order.reference);
    fd.append('token', state.order.token || '');
    fd.append('file', file, file.name || 'screenshot');
    fetch(API + '/bookings/screenshot', { method: 'POST', body: fd })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          return { ok: res.ok, body: body };
        });
      })
      .then(function (out) {
        if (!out.ok) {
          el.payShotSubmit.disabled = false;
          el.payShotSubmit.textContent = 'Upload screenshot';
          el.payShotError.textContent = out.body.error ||
            'We could not upload that screenshot. Please try again.';
          return;
        }
        done(out.body.status || 'Payment review');
      })
      .catch(function () {
        el.payShotSubmit.disabled = false;
        el.payShotSubmit.textContent = 'Upload screenshot';
        el.payShotError.textContent = 'We could not reach the booking service. Please try again.';
      });
  }

  async function uploadIdProof(file) {
    if (DEMO) return;
    var fd = new FormData();
    fd.append('reference', state.order.reference);
    fd.append('token', state.order.token || '');
    fd.append('file', file, file.name || 'id-proof');
    var res = await fetch(API + '/bookings/id', { method: 'POST', body: fd });
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(body.error || 'We could not store your ID proof. Please try again.');
  }

  async function submit() {
    if (state.busy) return;
    if (!validateForm()) return;

    var data = payload();

    if (DEMO) {
      busy(true, 'Preview: saving your details…');
      setTimeout(function () {
        busy(false);
        state.order = demoOrder();
        state.booked = false;
        showBooked({ preview: true, large: state.order.large });
      }, 800);
      return;
    }

    busy(true, 'Saving your details…');
    try {
      if (!state.order) {
        var res = await fetch(API + '/bookings', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(data)
        });
        var body = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error(body.error || 'We could not save that booking. Please try again.');
        state.order = body;
        state.booked = false;
      }
      busy(true, 'Sending your ID proof…');
      await uploadIdProof(el.idProof.files[0]);
    } catch (e) {
      fail(e.message || 'Something went wrong. Please try again or message us on WhatsApp.');
      return;
    }

    busy(false);
    showBooked({ preview: false, large: state.order.large });
  }

  /* ---------------- events ---------------------------------------------- */
  el.grid.addEventListener('click', function (e) {
    var b = e.target.closest('.day[data-date]');
    if (!b || b.disabled) return;
    var date = b.dataset.date;
    pick(date);
    var again = el.grid.querySelector('.day[data-date="' + date + '"]');
    if (again) { again.tabIndex = 0; again.focus({ preventScroll: true }); }
  });

  el.grid.addEventListener('mouseover', function (e) {
    var b = e.target.closest('.day[data-date]');
    if (!b || b.disabled || !state.start || state.end) return;
    if (state.hover === b.dataset.date) return;
    state.hover = b.dataset.date;
    paintSelection();
  });
  el.grid.addEventListener('mouseleave', function () {
    if (state.hover) { state.hover = null; paintSelection(); }
  });

  el.grid.addEventListener('keydown', function (e) {
    var b = e.target.closest('.day[data-date]');
    if (!b) return;
    var map = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (!(e.key in map)) return;
    e.preventDefault();
    var next = addDays(b.dataset.date, map[e.key]);
    var d = parse(next);
    if (d.getMonth() !== state.viewM || d.getFullYear() !== state.viewY) {
      state.viewY = d.getFullYear(); state.viewM = d.getMonth();
      render();
    }
    var target = el.grid.querySelector('.day[data-date="' + next + '"]');
    if (target) {
      Array.prototype.forEach.call(el.grid.querySelectorAll('.day'), function (c) { c.tabIndex = -1; });
      target.tabIndex = 0;
      target.focus();
    }
  });

  el.prev.addEventListener('click', function () {
    var d = new Date(state.viewY, state.viewM - 1, 1);
    state.viewY = d.getFullYear(); state.viewM = d.getMonth();
    render();
  });
  el.next.addEventListener('click', function () {
    var d = new Date(state.viewY, state.viewM + 1, 1);
    state.viewY = d.getFullYear(); state.viewM = d.getMonth();
    render();
  });

  el.adults.addEventListener('input', function () {
    updateSummary();
    setError('adults', '');
    render();
    if (state.start && state.end) validateStay(false);
  });
  el.adults.addEventListener('blur', function () {
    var v = parseInt(this.value, 10);
    if (!v || v < 1) this.value = '1';
    updateSummary();
    render();
    if (state.start && state.end) validateStay(false);
  });
  el.children.addEventListener('change', function () {
    updateSummary();
    if (state.start && state.end) validateStay(false);
  });

  Array.prototype.forEach.call(el.visitRadios, function (radio) {
    radio.addEventListener('change', function () {
      if (this.checked) setVisitType(this.value);
    });
  });

  el.phone.addEventListener('input', function () {
    this.value = this.value.replace(/\D/g, '').slice(0, 10);
  });

  el.form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (state.booked) return;
    if (step < 4) { goNext(); return; }
    submit();
  });

  if (el.payShotSubmit) el.payShotSubmit.addEventListener('click', uploadScreenshot);

  if (el.payApp && el.payApps) {
    if (!/android/i.test(navigator.userAgent || '')) {
      var anyOpt = el.payApps.querySelector('[data-upi-app="any"]');
      if (anyOpt) anyOpt.hidden = true;
    }
    el.payApp.addEventListener('click', function () {
      el.payApps.hidden = false;
      var first = el.payApps.querySelector('.paynow__appopt:not([hidden])');
      if (first) try { first.focus(); } catch (e) {}
    });
    el.payApps.addEventListener('click', function (e) {
      if (e.target === el.payApps || e.target.closest('#pay-appsheet-close')) {
        closeAppSheet();
        if (el.payApp) try { el.payApp.focus(); } catch (err) {}
        return;
      }
      var opt = e.target.closest('[data-upi-app]');
      if (!opt) return;
      var target = appPayLink(opt.dataset.upiApp);
      if (target) window.location.href = target;
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && el.payApps && !el.payApps.hidden) closeAppSheet();
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-next]'), function (b) {
    b.addEventListener('click', goNext);
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-back]'), function (b) {
    b.addEventListener('click', goBack);
  });

  el.form.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'name') setError('name', '');
    if (t.id === 'phone') setError('phone', '');
  });

  /* ---------------- boot ------------------------------------------------ */
  (function boot() {
    var now = new Date();
    state.viewY = now.getFullYear();
    state.viewM = now.getMonth();
    state.focusDate = TODAY;

    var yearEl = document.getElementById('y');
    if (yearEl) yearEl.textContent = new Date().getFullYear();
    if (DEMO) {
      var demoNote = document.getElementById('demo-note');
      if (demoNote) demoNote.hidden = false;
    }

    el.month.textContent = monthName(state.viewY, state.viewM);
    showStep(1);
    updateSummary();
    validateStay(false);
    loadAvailability();
  })();

})();
