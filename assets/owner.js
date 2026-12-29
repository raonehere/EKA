/* EKA Forest, owner dashboard.
   Reads the Worker (/owner/summary, /owner/digest) with the owner key.
   Preview mode shows generated numbers so the layout can be reviewed offline. */

(function () {
  'use strict';

  var cfg = window.EKA_BOOKING || {};
  var API = String(cfg.apiBase || '').replace(/\/$/, '');
  var DEMO = !API;
  var TOKEN_KEY = 'eka-owner-key';
  var REVIEWS_URL = String(cfg.reviewsUrl || 'https://search.google.com/local/writereview?placeid=ChIJSaOGMuV3BzsR10W-VdfjW3U');

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = {
    gate: $('#gate'), gateForm: $('#gate-form'), gateKey: $('#gate-key'),
    gateError: $('#gate-error'), gateSubmit: $('#gate-submit'),
    dash: $('#dash'), date: $('#dash-date'), refresh: $('#refresh'), signout: $('#signout'),
    demoflag: $('#demoflag'), loading: $('#loading'), loadingText: $('#loading-text'),
    kpiTents: $('#kpi-tents'), kpiTentsNote: $('#kpi-tents-note'),
    kpiGuests: $('#kpi-guests'), kpiGuestsNote: $('#kpi-guests-note'),
    kpiIn: $('#kpi-in'), kpiInNote: $('#kpi-in-note'),
    kpiOut: $('#kpi-out'), kpiOutNote: $('#kpi-out-note'),
    kpiConfirmed: $('#kpi-confirmed'), kpiReview: $('#kpi-review'), kpiReviewNote: $('#kpi-review-note'),
    insights: $('#insights'), insightsNote: $('#insights-note'),
    availDate: $('#avail-date'), availValue: $('#avail-value'), availSub: $('#avail-sub'), availPeople: $('#avail-people'),
    arrivals: $('#arrivals'), departures: $('#departures'),
    digest: $('#digest'), digestCopy: $('#digest-copy'), digestSend: $('#digest-send'), digestNote: $('#digest-note'),
    rows: $('#rows'), upcomingNote: $('#upcoming-note'), filter: $('#filter-status'), week: $('#filter-week'),
    sumBookings: $('#sum-bookings'), sumGuests: $('#sum-guests'), sumTents: $('#sum-tents'),
    sumAdvance: $('#sum-advance'), sumTotal: $('#sum-total'), sumBalance: $('#sum-balance'),
    sumPaid: $('#sum-paid'),
    pickAll: $('#pick-all'), bulkbar: $('#bulkbar'), bulkCount: $('#bulk-count'),
    bulkPaid: $('#bulk-paid'), bulkClear: $('#bulk-clear'),
    blockForm: $('#block-form'), blockIn: $('#block-in'), blockOut: $('#block-out'),
    blockTents: $('#block-tents'), blockPeople: $('#block-people'), blockPhone: $('#block-phone'),
    blockNote: $('#block-note'),
    blockSubmit: $('#block-submit'), blockMsg: $('#block-msg')
  };

  var state = { key: '', data: null, digest: null, busy: false, selected: {}, week: '' };

  /* ---------------- helpers ---------------------------------------------- */
  function rupees(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }

  function day(d) {
    return new Date(d + 'T00:00:00+05:30')
      .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  }

  function shortDay(d) {
    return new Date(d + 'T00:00:00+05:30')
      .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  }

  function nights(a, b) {
    return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  }

  function addDaysISO(date, n) {
    return new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  }

  function waLink(phone, text) {
    var digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10) digits = '91' + digits;
    return 'https://wa.me/' + digits + (text ? '?text=' + encodeURIComponent(text) : '');
  }

  function busy(on, text) {
    state.busy = on;
    el.loading.hidden = !on;
    el.loadingText.textContent = text || 'Reading Notion…';
  }

  function statusLabel(s) {
    return ({ 'Confirmed': 'Confirmed', 'Payment review': 'Check payment', 'Pending payment': 'Not paid' })[s] || s;
  }

  /* ---------------- gate -------------------------------------------------- */

  function showGate(message) {
    el.dash.hidden = true;
    el.gate.hidden = false;
    if (message) {
      el.gateError.textContent = message;
      el.gateError.hidden = false;
    }
    el.gateKey.focus();
  }

  el.gateForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var key = el.gateKey.value.trim();
    if (!key) { el.gateError.textContent = 'Paste your owner key first.'; return; }
    el.gateError.textContent = '';
    state.key = key;
    load();
  });

  /* ---------------- data -------------------------------------------------- */

  function get(path) {
    var sep = path.indexOf('?') >= 0 ? '&' : '?';
    return fetch(API + path + sep + 'k=' + encodeURIComponent(state.key), {
      headers: { accept: 'application/json' }
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (res.status === 404) throw new Error('key');
        if (!res.ok) throw new Error(body.error || 'Request failed (' + res.status + ')');
        return body;
      });
    });
  }

  function load() {
    if (DEMO) { render(demoData()); return; }
    busy(true, 'Reading Notion…');
    get('/owner/summary')
      .then(function (data) {
        try { localStorage.setItem(TOKEN_KEY, state.key); } catch (e) {}
        render(data);
      })
      .catch(function (err) {
        if (err.message === 'key') {
          try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
          showGate('That key was not accepted. Check OWNER_TOKEN in the Worker.');
        } else {
          showGate(err.message);
        }
      })
      .then(function () { busy(false); });
  }

  /* ---------------- render ------------------------------------------------ */

  function render(data) {
    state.data = data;
    state.selected = {};
    el.gate.hidden = true;
    el.dash.hidden = false;
    el.demoflag.hidden = !DEMO;

    el.date.textContent = day(data.today);

    el.kpiTents.textContent = data.tonight.tents + ' / ' + data.units;
    el.kpiTentsNote.textContent = data.tonight.free + ' free';
    el.kpiGuests.textContent = String(data.tonight.guests);
    el.kpiGuestsNote.textContent = 'in house tonight';
    el.kpiIn.textContent = String(data.todayArrivals.length);
    el.kpiInNote.textContent = data.next7.arrivals + ' over the next week';
    el.kpiOut.textContent = String(data.todayDepartures.length);
    el.kpiOutNote.textContent = data.next7.departures + ' over the next week';
    el.kpiConfirmed.textContent = rupees(data.money.confirmed);
    el.kpiReview.textContent = rupees(data.money.review);
    el.kpiReviewNote.textContent = data.money.pending ? rupees(data.money.pending) + ' not paid yet' : 'nothing unpaid';

    paintInsights(data.insights);
    paintPeople(el.arrivals, data.todayArrivals, 'Nobody arriving today.');
    paintPeople(el.departures, data.todayDepartures, 'Nobody leaving today.', 'leaving');
    paintRows(data.upcoming);

    el.upcomingNote.textContent = data.changes.today
      ? data.changes.today + ' date change' + (data.changes.today === 1 ? '' : 's') + ' made today'
      : 'No date changes today';

    if (!el.availDate.value) el.availDate.value = data.today;
    loadAvailability();

    loadDigest();
  }

  function paintInsights(insights) {
    if (!el.insights) return;
    el.insights.innerHTML = '';
    var months = (insights && insights.last3Months) || [];
    if (!months.length) {
      el.insightsNote.textContent = 'No arrival data yet.';
      return;
    }
    months.forEach(function (m) {
      var item = document.createElement('div');
      item.className = 'insight' + (m.current ? ' insight--current' : '');
      item.innerHTML =
        '<p class="insight__label">' + escapeHTML(m.label) + (m.current ? ' so far' : '') + '</p>' +
        '<p class="insight__value">' + m.guests + '</p>' +
        '<p class="insight__note">' + m.bookings + (m.bookings === 1 ? ' booking' : ' bookings') + '</p>';
      el.insights.appendChild(item);
    });
    var total = document.createElement('div');
    total.className = 'insight insight--total';
    total.innerHTML =
      '<p class="insight__label">Last 3 months</p>' +
      '<p class="insight__value">' + (insights.peopleLast3Months || 0) + '</p>' +
      '<p class="insight__note">people arrived</p>';
    el.insights.appendChild(total);
    el.insightsNote.textContent = 'People who arrived, by check-in month.';
  }

  function paintPeople(list, items, emptyText, kind) {
    list.innerHTML = '';
    if (!items.length) {
      var li = document.createElement('li');
      li.className = 'people__empty';
      li.textContent = emptyText;
      list.appendChild(li);
      return;
    }
    var leaving = kind === 'leaving';
    items.forEach(function (b) {
      var li = document.createElement('li');
      li.className = 'person';
      var link = waLink(b.phone, leaving ? reviewMessage(b) : guestMessage(b));
      li.innerHTML =
        '<span class="person__name">' + escapeHTML(b.name || '') + '</span>' +
        '<span class="person__meta">' + b.guests + (b.guests === 1 ? ' guest' : ' guests') +
        (b.children ? ' + ' + b.children + ' children' : '') +
        ' · ' + b.tents + ' A-frame tent' + (b.tents === 1 ? '' : 's') + ' · ' + escapeHTML(b.reference) + '</span>' +
        (link ? '<a class="person__wa" data-wa="' + escapeHTML(b.reference) + '" href="' + link + '" target="_blank" rel="noopener">' +
          (leaving ? 'WhatsApp: thank you + review' : 'WhatsApp') + '</a>' : '');
      list.appendChild(li);
    });
  }

  function escapeHTML(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  /* Thank-you note with a review link, sent when a guest checks out. */
  function reviewMessage(b) {
    return [
      'Hi ' + (b.name || 'there') + ',',
      '',
      'Thanks for staying at EKA Forest. Hope you had a good time and reached home safely.',
      '',
      'If you have a minute, please leave us a review on Google. It really helps us:',
      REVIEWS_URL,
      '',
      'Hope to see you again!',
      'EKA Forest'
    ].join('\n');
  }

  /* The WhatsApp message sent to a guest from the dashboard. Wording depends on
     where the booking stands. *bold* is WhatsApp's own formatting. */
  function guestMessage(b) {
    var total = Number(b.total) || 0;
    var balance = Math.max(0, total - (Number(b.advance) || 0));
    var event = b.visitType === 'event';
    var lines = ['Hi ' + (b.name || '') + ',', 'This is EKA Forest.', ''];

    if (b.status === 'Confirmed') {
      lines.push('*Your stay is confirmed.*');
    } else if (b.status === 'Payment review') {
      lines.push('We have your payment screenshot and are checking it. We will confirm on WhatsApp shortly.');
    } else {
      lines.push('Your dates are not held yet. Please pay the advance to confirm your stay.');
    }
    lines.push('');

    lines.push('*Booking details*');
    lines.push('• Reference: ' + b.reference);
    var n = nights(b.checkIn, b.checkOut);
    lines.push('• Check-in: ' + shortDay(b.checkIn) + ' (' + n + (n === 1 ? ' night)' : ' nights)'));
    lines.push('• Check-out: ' + shortDay(b.checkOut));
    lines.push('• Guests: ' + b.guests + (b.guests === 1 ? ' adult' : ' adults') +
      (b.children ? ' + ' + b.children + (b.children === 1 ? ' child' : ' children') : ''));
    lines.push('• A-frame tents: ' + b.tents);
    lines.push('• Stay type: ' + (event ? 'Event' : 'Regular'));

    if (total) {
      lines.push('');
      lines.push('*Bill*');
      lines.push('• Total: ' + rupees(total));
      lines.push('• Advance paid: ' + rupees(b.advance));
      if (b.fullyPaid) lines.push('• *Fully paid*');
      else lines.push('• *Balance, pay on arrival: ' + rupees(balance) + '*');
    } else if (event) {
      lines.push('');
      lines.push('*Event booking*');
      lines.push('We will calculate your total and balance and send them on WhatsApp. Your advance comes off the final bill.');
    }

    if (b.status !== 'Confirmed') {
      lines.push('');
      lines.push("We'll message you on WhatsApp within a few hours with confirmation and the map pin. The balance is paid when you arrive.");
    }

    lines.push('');
    lines.push('*Getting here*');
    lines.push('• Map pin: https://maps.app.goo.gl/JCedDdfNPkiZp1kc8');
    lines.push('• Contact: +91 70122 93538');
    lines.push('• Network that works here: Jio or BSNL');
    lines.push('• The checkpost closes at 6 PM. Please plan to reach before that.');
    lines.push('• Carry light luggage. We do not have staff to help with luggage.');
    lines.push('');
    lines.push('*Food*');
    lines.push('• We serve non-veg by default. If you prefer veg, please let us know.');
    lines.push('• There are no restaurants nearby, and groceries are about 20 minutes away.');
    lines.push('• If you would like lunch or an extra meal, please tell us at least 1 day before. We cannot arrange food without prior intimation.');
    lines.push('');
    lines.push('*Please bring*');
    lines.push('• Warm clothes');
    lines.push('• Personal medications');
    lines.push('');
    lines.push('*Strictly no illegal substances allowed.*');
    return lines.join('\n');
  }

  function typeTag(b) {
    if (b.type === 'Blocked') return '<span class="tag tag--blocked">Blocked</span>';
    var event = b.visitType === 'event';
    return '<span class="tag tag--' + (event ? 'event' : 'regular') + '">' + (event ? 'Event' : 'Regular') + '</span>';
  }

  function balanceOf(b) {
    return Math.max(0, (Number(b.total) || 0) - (Number(b.advance) || 0));
  }

  function visibleRows() {
    var v = el.filter ? el.filter.value : '';
    var w = state.week;
    return ((state.data && state.data.upcoming) || []).filter(function (b) {
      return b.status !== 'Cancelled' && (!v || b.status === v) && (!w || weekStartOf(b.checkIn) === w);
    });
  }

  function updateSums() {
    var rows = visibleRows();
    var guests = rows.reduce(function (n, b) { return n + (Number(b.guests) || 0) + (Number(b.children) || 0); }, 0);
    var tents = rows.reduce(function (n, b) { return n + (Number(b.tents) || 0); }, 0);
    var advance = rows.reduce(function (n, b) { return n + (Number(b.advance) || 0); }, 0);
    var total = rows.reduce(function (n, b) { return n + (Number(b.total) || 0); }, 0);
    var balance = rows.reduce(function (n, b) { return n + (Number(b.total) ? balanceOf(b) : 0); }, 0);
    var paid = rows.filter(function (b) { return b.fullyPaid; }).length;

    if (el.sumBookings) el.sumBookings.textContent = String(rows.length);
    if (el.sumGuests) el.sumGuests.textContent = String(guests);
    if (el.sumTents) el.sumTents.textContent = String(tents);
    if (el.sumAdvance) el.sumAdvance.textContent = rupees(advance);
    if (el.sumTotal) el.sumTotal.textContent = rupees(total);
    if (el.sumBalance) el.sumBalance.textContent = rupees(balance);
    if (el.sumPaid) el.sumPaid.textContent = String(paid);
  }

  /* Monday to Sunday, by check-in date. */
  function weekStartOf(date) {
    var d = new Date(date + 'T00:00:00Z');
    var dow = d.getUTCDay();
    return addDaysISO(date, dow === 0 ? -6 : 1 - dow);
  }

  function weekRange(start) {
    var end = addDaysISO(start, 6);
    var a = shortDay(start), b = shortDay(end);
    if (start.slice(0, 4) !== end.slice(0, 4)) {
      a += ' ' + start.slice(0, 4);
      b += ' ' + end.slice(0, 4);
    }
    return a + ' – ' + b;
  }

  function weekName(start, today) {
    if (!today) return '';
    var current = weekStartOf(today);
    if (start === current) return 'This week';
    if (start === addDaysISO(current, 7)) return 'Next week';
    if (start === addDaysISO(current, -7)) return 'Last week';
    return '';
  }

  function weekSummary(rows) {
    var guests = 0, tents = 0, total = 0, balance = 0;
    rows.forEach(function (b) {
      guests += (Number(b.guests) || 0) + (Number(b.children) || 0);
      tents += Number(b.tents) || 0;
      if (b.type !== 'Blocked' && Number(b.total)) {
        total += Number(b.total);
        balance += balanceOf(b);
      }
    });
    var parts = [
      rows.length + (rows.length === 1 ? ' booking' : ' bookings'),
      guests + (guests === 1 ? ' guest' : ' guests'),
      tents + (tents === 1 ? ' tent' : ' tents')
    ];
    if (total) parts.push('Total ' + rupees(total));
    if (balance) parts.push('Balance ' + rupees(balance));
    return parts.join(' · ');
  }

  function weekOptionLabel(start, today) {
    var name = weekName(start, today);
    return (name ? name + ' · ' : '') + weekRange(start);
  }

  function paintWeekOptions(rows, today) {
    if (!el.week) return;
    var current = today ? weekStartOf(today) : '';
    var first = current, last = current;
    (rows || []).forEach(function (b) {
      var start = weekStartOf(b.checkIn);
      if (!first || start < first) first = start;
      if (!last || start > last) last = start;
    });
    if (!first) { el.week.innerHTML = ''; return; }
    /* Every week in the range, even if it has no bookings yet. Always show
       at least the next four weeks after the current one. */
    if (current) {
      var minLast = addDaysISO(current, 28);
      if (last < minLast) last = minLast;
    }
    var keys = [];
    for (var d = first; d <= last; d = addDaysISO(d, 7)) keys.push(d);
    if (!state.week || keys.indexOf(state.week) < 0) state.week = current || keys[0];
    el.week.innerHTML = keys.map(function (key) {
      return '<option value="' + escapeHTML(key) + '">' + escapeHTML(weekOptionLabel(key, today)) + '</option>';
    }).join('');
    el.week.value = state.week;
  }

  function paintRows(all) {
    if (state.data) paintWeekOptions(all, state.data.today);
    var v = el.filter ? el.filter.value : '';
    var rows = all.filter(function (b) {
      return (!v || b.status === v) && (!state.week || weekStartOf(b.checkIn) === state.week);
    });
    el.rows.innerHTML = '';
    var visible = {};

    if (!rows.length) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="12" class="booktable__empty">No bookings in this week.</td>';
      el.rows.appendChild(tr);
      state.selected = {};
      updateBulk();
      updateSums();
      return;
    }

    var appendRow = function (b) {
      visible[b.reference] = true;
      var row = document.createElement('tr');
      row.setAttribute('data-ref', b.reference);
      var isBlock = b.type === 'Blocked';
      row.className = 'status-' + String(b.status).toLowerCase().replace(/\s+/g, '-') + (b.fullyPaid ? ' is-paid' : '') + (isBlock ? ' is-block' : '');
      var link = isBlock ? waLink(b.phone, 'Hi, this is EKA Forest.') : waLink(b.phone, guestMessage(b));
      var event = b.visitType === 'event';
      var total = Number(b.total) || 0;
      var balance = balanceOf(b);
      var price = isBlock ? 0 : (Number(b.pricePerGuest) || (event ? 0 : (cfg.pricing && cfg.pricing.perHeadPerNight) || 1850));
      var checked = state.selected[b.reference] ? ' checked' : '';
      var shot = DEMO
        ? (b.screenshotUrl || '')
        : (b.screenshot ? API + '/owner/screenshot?r=' + encodeURIComponent(b.reference) + '&k=' + encodeURIComponent(state.key) : '');

      row.innerHTML =
        '<td class="cell__pick" data-label="">' + (isBlock ? '' : '<input type="checkbox" class="pick" data-pick="' + escapeHTML(b.reference) + '"' + checked +
          ' aria-label="Select ' + escapeHTML(b.name || 'this booking') + '">') + '</td>' +
        '<td data-label="Dates"><span class="cell__dates">' +
          '<label class="cell__date"><span>In</span><input type="date" value="' + escapeHTML(b.checkIn) + '" data-checkin="' + escapeHTML(b.reference) + '" aria-label="Check-in for ' + escapeHTML(b.name || 'this booking') + '"></label>' +
          '<label class="cell__date"><span>Out</span><input type="date" value="' + escapeHTML(b.checkOut) + '" data-checkout="' + escapeHTML(b.reference) + '" aria-label="Check-out for ' + escapeHTML(b.name || 'this booking') + '"></label>' +
          '</span>' +
          '<span class="cell__edit cell__sub"><input type="number" min="1" max="60" step="1" inputmode="numeric" value="' + (b.nights || nights(b.checkIn, b.checkOut)) + '" data-nights="' + escapeHTML(b.reference) + '" aria-label="Nights for ' + escapeHTML(b.name || 'this booking') + '"><span>nights</span></span></td>' +
        '<td data-label="Guest"><span class="cell__strong">' + escapeHTML(b.name || '') + '</span>' +
          (isBlock && b.phone ? '<span class="cell__sub">' + escapeHTML(b.phone) + '</span>' : '') +
          (isBlock
            ? (b.guests ? '<span class="cell__sub">' + b.guests + (b.guests === 1 ? ' person' : ' people') + '</span>' : '')
            : '<span class="cell__edit cell__sub"><input type="number" min="1" max="999" step="1" inputmode="numeric" value="' + b.guests + '" data-guests="' + escapeHTML(b.reference) + '" aria-label="People for ' + escapeHTML(b.name || 'this booking') + '"><span data-guests-label="' + escapeHTML(b.reference) + '">people' + (b.children ? ' + ' + b.children + ' children' : '') + '</span></span>') +
          '<span class="cell__sub">' + typeTag(b) + '</span></td>' +
        '<td data-label="A-frame tents"><span class="cell__edit">' +
          '<input type="number" min="1" max="' + (state.data ? state.data.units : 11) + '" step="1" inputmode="numeric"' +
          ' value="' + b.tents + '" data-tents="' + escapeHTML(b.reference) + '"' +
          ' aria-label="A-frame tents for ' + escapeHTML(b.name || 'this booking') + '"></span></td>' +
        '<td data-label="Advance">' + (isBlock ? '<span class="cell__fixed">—</span>' : '<span class="cell__edit"><span class="cell__rupee">₹</span>' +
          '<input type="number" min="0" max="100000" step="1" inputmode="numeric" value="' + (Number(b.advance) || 0) + '"' +
          ' data-advance="' + escapeHTML(b.reference) + '" aria-label="Advance paid by ' + escapeHTML(b.name || 'this booking') + '"></span>') + '</td>' +
        '<td data-label="Price / guest">' + (isBlock ? '<span class="cell__fixed">—</span>' : '<span class="cell__edit"><span class="cell__rupee">₹</span>' +
          '<input type="number" min="0" max="100000" step="1" inputmode="numeric" placeholder="Set price"' +
          ' value="' + (price ? price : '') + '" data-price="' + escapeHTML(b.reference) + '"' +
          ' aria-label="Agreed price per guest for ' + escapeHTML(b.name || 'this booking') + '"></span>') + '</td>' +
        '<td data-label="Total">' + (isBlock ? '<span class="cell__fixed">—</span>' : '<span class="cell__edit cell__edit--total"><span class="cell__rupee">₹</span>' +
          '<input type="number" min="0" max="10000000" step="1" inputmode="numeric" placeholder="Set total"' +
          ' value="' + (total ? total : '') + '" data-total-edit="' + escapeHTML(b.reference) + '"' +
          ' aria-label="Total amount for ' + escapeHTML(b.name || 'this booking') + '"></span>') + '</td>' +
        '<td data-label="Balance" data-balance="' + escapeHTML(b.reference) + '">' + (total ? rupees(balance) : '—') + '</td>' +
        '<td data-label="Fully paid">' + (isBlock ? '<span class="cell__fixed">—</span>' : '<label class="paidbox"><input type="checkbox" data-paid="' + escapeHTML(b.reference) + '"' +
          (b.fullyPaid ? ' checked' : '') + ' aria-label="Fully paid for ' + escapeHTML(b.name || 'this booking') + '">' +
          '<span>' + (b.fullyPaid ? 'Paid' : 'No') + '</span></label>') + '</td>' +
        '<td data-label="Screenshot">' + (shot
          ? '<a class="chipbtn chipbtn--shot" href="' + escapeHTML(shot) + '" target="_blank" rel="noopener">View</a>'
          : '<span class="cell__sub">—</span>') + '</td>' +
        '<td data-label="Status"><span class="chip chip--' + (isBlock ? 'blocked' : String(b.status).toLowerCase().replace(/\s+/g, '-')) + '">' +
          (isBlock ? 'Off sale' : statusLabel(b.status)) + '</span></td>' +
        '<td class="cell__actions" data-label="Do">' +
          (link ? '<a class="chipbtn chipbtn--wa" data-wa="' + escapeHTML(b.reference) + '" href="' + link + '" target="_blank" rel="noopener">Send WhatsApp</a>' : '') +
          (b.status !== 'Confirmed' ? '<button class="chipbtn" data-act="Confirmed" data-ref="' + escapeHTML(b.reference) + '">Confirm</button>' : '') +
          '<button class="chipbtn chipbtn--quiet" data-act="Cancelled" data-ref="' + escapeHTML(b.reference) + '">Cancel</button>' +
        '</td>';
      el.rows.appendChild(row);
    };

    var groups = {};
    rows.forEach(function (b) {
      var key = weekStartOf(b.checkIn);
      (groups[key] = groups[key] || []).push(b);
    });

    var today = state.data && state.data.today;
    Object.keys(groups).sort().forEach(function (start) {
      var groupRows = groups[start];
      var name = weekName(start, today);
      var range = weekRange(start);
      var head = document.createElement('tr');
      head.className = 'week-row';
      head.innerHTML = '<td colspan="12"><div class="week-row__inner">' +
        '<span class="week-row__label">' + escapeHTML(name ? name + ' · ' : '') +
        '<em>' + escapeHTML(range) + '</em></span>' +
        '<span class="week-row__sum">' + escapeHTML(weekSummary(groupRows)) + '</span>' +
        '</div></td>';
      el.rows.appendChild(head);
      groupRows.forEach(appendRow);
    });

    Object.keys(state.selected).forEach(function (reference) {
      if (!visible[reference]) delete state.selected[reference];
    });
    updateBulk();
    updateSums();
  }

  function updateBulk() {
    var count = Object.keys(state.selected).length;
    if (el.bulkbar) el.bulkbar.hidden = count === 0;
    if (el.bulkCount) el.bulkCount.textContent = String(count);
    if (el.pickAll) {
      var boxes = el.rows.querySelectorAll('input[data-pick]');
      var checked = el.rows.querySelectorAll('input[data-pick]:checked');
      el.pickAll.checked = boxes.length > 0 && checked.length === boxes.length;
      el.pickAll.indeterminate = checked.length > 0 && checked.length < boxes.length;
    }
  }

  if (el.filter) el.filter.addEventListener('change', function () { if (state.data) paintRows(state.data.upcoming); });
  if (el.week) el.week.addEventListener('change', function () { state.week = el.week.value; if (state.data) paintRows(state.data.upcoming); });

  el.rows.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn || state.busy) return;
    var action = btn.getAttribute('data-act');
    var reference = btn.getAttribute('data-ref');
    var verb = action === 'Confirmed' ? 'confirm this booking' : 'cancel this booking';
    if (!window.confirm('Really ' + verb + '? (' + reference + ')')) return;

    if (DEMO) {
      var b = state.data.upcoming.find(function (x) { return x.reference === reference; });
      if (b) {
        b.status = action;
        if (action === 'Cancelled') {
          b.advance = 0;
          b.total = 0;
          b.balance = 0;
          b.pricePerGuest = 0;
          b.fullyPaid = false;
          delete state.selected[reference];
        }
      }
      paintRows(state.data.upcoming);
      return;
    }

    btn.disabled = true;
    busy(true, 'Writing to Notion…');
    fetch(API + '/owner/status?k=' + encodeURIComponent(state.key), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reference: reference, status: action })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw new Error(body.error || 'Could not update that booking.');
        return body;
      });
    }).then(function () {
      load();
    }).catch(function (err) {
      window.alert(err.message);
      btn.disabled = false;
    }).then(function () { busy(false); });
  });

  /* ---------------- inline booking edits ---------------------------------- */

  function findBooking(reference) {
    return (state.data && state.data.upcoming || []).find(function (x) { return x.reference === reference; });
  }

  /* Redraws the money and paid cells for one row after an edit. */
  function paintRowMoney(b) {
    var total = el.rows.querySelector('[data-total-edit="' + b.reference + '"]');
    if (total) total.value = b.total ? b.total : '';
    var bal = el.rows.querySelector('[data-balance="' + b.reference + '"]');
    if (bal) bal.textContent = b.total ? rupees(balanceOf(b)) : '—';

    var row = el.rows.querySelector('tr[data-ref="' + b.reference + '"]');
    if (row) row.classList.toggle('is-paid', !!b.fullyPaid);
    var paid = el.rows.querySelector('input[data-paid="' + b.reference + '"]');
    if (paid) {
      paid.checked = !!b.fullyPaid;
      var label = paid.parentElement && paid.parentElement.querySelector('span');
      if (label) label.textContent = b.fullyPaid ? 'Paid' : 'No';
    }

    refreshWa(b);
    updateSums();
  }

  /* Keeps the WhatsApp links on a row in step with the latest details. */
  function refreshWa(b) {
    var msg = waLink(b.phone, b.type === 'Blocked' ? 'Hi, this is EKA Forest.' : guestMessage(b));
    if (!msg) return;
    var links = document.querySelectorAll('[data-wa="' + b.reference + '"]');
    for (var i = 0; i < links.length; i++) links[i].setAttribute('href', msg);
  }

  /* Redraws the dates cell after a nights or date edit. */
  function paintRowDates(b) {
    var ci = el.rows.querySelector('input[data-checkin="' + b.reference + '"]');
    if (ci) ci.value = b.checkIn;
    var co = el.rows.querySelector('input[data-checkout="' + b.reference + '"]');
    if (co) co.value = b.checkOut;
    var n = el.rows.querySelector('input[data-nights="' + b.reference + '"]');
    if (n) n.value = b.nights || nights(b.checkIn, b.checkOut);
    refreshWa(b);
  }

  /* Applies a server-calculated total and balance to the local row. */
  function applyMoney(b, body) {
    if (!body) return;
    if ('total' in body) b.total = Number(body.total) || 0;
    if ('balance' in body) b.balance = body.balance == null ? 0 : (Number(body.balance) || 0);
    paintRowMoney(b);
  }

  /* Demo-mode price recalc, matching the Worker's per-guest formula. */
  function recalcDemo(b) {
    if (b.type === 'Blocked') return;
    var price = Number(b.pricePerGuest) || 0;
    if (!price) return;
    var n = Math.max(1, Number(b.nights) || nights(b.checkIn, b.checkOut));
    b.total = Math.round(b.guests * price * n);
    b.balance = Math.max(0, b.total - (Number(b.advance) || 0));
  }

  /* Keeps the "people + children" label next to the guest count current. */
  function paintRowGuests(b) {
    var label = el.rows.querySelector('[data-guests-label="' + b.reference + '"]');
    if (label) label.textContent = 'people' + (b.children ? ' + ' + b.children + ' children' : '');
  }

  function postBooking(path, payload) {
    return fetch(API + path + '?k=' + encodeURIComponent(state.key), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw new Error(body.error || 'Could not save that change.');
        return body;
      });
    });
  }

  function savePrice(input, b) {
    var raw = input.value.trim();
    var price = raw === '' ? 0 : Math.round(Number(raw));
    if (!isFinite(price) || price < 0 || price > 100000) {
      window.alert('Price per guest must be between 0 and ₹1,00,000.');
      input.value = b.pricePerGuest || '';
      return;
    }

    if (DEMO) {
      b.pricePerGuest = price;
      recalcDemo(b);
      paintRowMoney(b);
      return;
    }

    input.disabled = true;
    postBooking('/owner/price', { reference: b.reference, price: raw === '' ? '' : price })
      .then(function (body) {
        b.pricePerGuest = Number(body.price) || 0;
        b.total = Number(body.total) || 0;
        b.balance = Number(body.balance) || 0;
        paintRowMoney(b);
      })
      .catch(function (err) {
        window.alert(err.message);
        input.value = b.pricePerGuest || '';
      })
      .then(function () { input.disabled = false; });
  }

  function saveAdvance(input, b) {
    var advance = Math.round(Number(input.value) || 0);
    if (!isFinite(advance) || advance < 0 || advance > 100000) {
      window.alert('Advance must be between 0 and ₹1,00,000.');
      input.value = b.advance || 0;
      return;
    }
    input.value = advance;

    if (DEMO) {
      b.advance = advance;
      b.balance = Math.max(0, (Number(b.total) || 0) - advance);
      paintRowMoney(b);
      return;
    }

    input.disabled = true;
    postBooking('/owner/update', { reference: b.reference, advance: advance })
      .then(function (body) {
        b.advance = Number(body.advance) || 0;
        b.balance = Number(body.balance) || 0;
        paintRowMoney(b);
      })
      .catch(function (err) {
        window.alert(err.message);
        input.value = b.advance || 0;
      })
      .then(function () { input.disabled = false; });
  }

  function saveTotal(input, b) {
    var raw = input.value.trim();
    var total = raw === '' ? 0 : Math.round(Number(raw));
    if (!isFinite(total) || total < 0 || total > 10000000) {
      window.alert('Total amount must be between ₹0 and ₹1,00,00,000.');
      input.value = b.total || '';
      return;
    }

    if (DEMO) {
      b.total = total;
      b.balance = Math.max(0, total - (Number(b.advance) || 0));
      paintRowMoney(b);
      return;
    }

    input.disabled = true;
    postBooking('/owner/update', { reference: b.reference, total: raw === '' ? '' : total })
      .then(function (body) {
        b.total = Number(body.total) || 0;
        b.balance = body.balance == null ? 0 : (Number(body.balance) || 0);
        paintRowMoney(b);
      })
      .catch(function (err) {
        window.alert(err.message);
        input.value = b.total || '';
      })
      .then(function () { input.disabled = false; });
  }

  function saveTents(input, b) {
    var tents = Math.floor(Number(input.value) || 0);
    var max = state.data ? state.data.units : 11;
    if (!(tents >= 1 && tents <= max)) {
      window.alert('A-frame tents must be between 1 and ' + max + '.');
      input.value = b.tents;
      return;
    }

    if (DEMO) {
      b.tents = tents;
      updateSums();
      loadAvailability();
      return;
    }

    input.disabled = true;
    postBooking('/owner/update', { reference: b.reference, tents: tents })
      .then(function (body) { b.tents = Number(body.tents) || tents; updateSums(); loadAvailability(); })
      .catch(function (err) {
        window.alert(err.message);
        input.value = b.tents;
      })
      .then(function () { input.disabled = false; });
  }

  function saveGuests(input, b) {
    var guests = Math.round(Number(input.value));
    if (!(guests >= 1 && guests <= 999)) {
      window.alert('Number of people must be between 1 and 999.');
      input.value = b.guests;
      return;
    }
    input.value = guests;

    if (DEMO) {
      b.guests = guests;
      recalcDemo(b);
      paintRowGuests(b);
      paintRowMoney(b);
      loadAvailability();
      return;
    }

    input.disabled = true;
    postBooking('/owner/update', { reference: b.reference, guests: guests })
      .then(function (body) {
        b.guests = Number(body.guests) || guests;
        input.value = b.guests;
        paintRowGuests(b);
        applyMoney(b, body);
        loadAvailability();
      })
      .catch(function (err) {
        window.alert(err.message);
        input.value = b.guests;
      })
      .then(function () { input.disabled = false; });
  }

  function saveNights(input, b) {
    var n = Math.round(Number(input.value));
    if (!(n >= 1 && n <= 60)) {
      window.alert('Nights must be between 1 and 60.');
      input.value = b.nights || nights(b.checkIn, b.checkOut);
      return;
    }
    input.value = n;

    if (DEMO) {
      b.nights = n;
      b.checkOut = addDaysISO(b.checkIn, n);
      recalcDemo(b);
      paintRowDates(b);
      paintRowMoney(b);
      loadAvailability();
      return;
    }

    input.disabled = true;
    postBooking('/owner/update', { reference: b.reference, nights: n })
      .then(function (body) {
        b.nights = Number(body.nights) || n;
        b.checkOut = body.checkOut || addDaysISO(b.checkIn, b.nights);
        input.value = b.nights;
        applyMoney(b, body);
        paintRowDates(b);
        loadAvailability();
      })
      .catch(function (err) {
        window.alert(err.message);
        input.value = b.nights || nights(b.checkIn, b.checkOut);
      })
      .then(function () { input.disabled = false; });
  }

  function saveDates(input, b) {
    var ci = el.rows.querySelector('input[data-checkin="' + b.reference + '"]');
    var co = el.rows.querySelector('input[data-checkout="' + b.reference + '"]');
    if (!ci || !co) return;
    var checkIn = ci.value;
    var checkOut = co.value;
    if (!checkIn || !checkOut) {
      window.alert('Pick both a check-in and a check-out date.');
      ci.value = b.checkIn;
      co.value = b.checkOut;
      return;
    }
    if (checkOut <= checkIn && input.hasAttribute('data-checkin')) {
      // Moving check-in past check-out keeps the same length of stay.
      checkOut = addDaysISO(checkIn, Math.max(1, b.nights || nights(b.checkIn, b.checkOut)));
      co.value = checkOut;
    }
    if (checkOut <= checkIn) {
      window.alert('Check-out must be after check-in.');
      ci.value = b.checkIn;
      co.value = b.checkOut;
      return;
    }
    var n = nights(checkIn, checkOut);
    if (!(n >= 1 && n <= 60)) {
      window.alert('Stays must be between 1 and 60 nights.');
      ci.value = b.checkIn;
      co.value = b.checkOut;
      return;
    }

    if (DEMO) {
      b.checkIn = checkIn;
      b.checkOut = checkOut;
      b.nights = n;
      recalcDemo(b);
      paintRowDates(b);
      paintRowMoney(b);
      loadAvailability();
      return;
    }

    ci.disabled = true;
    co.disabled = true;
    postBooking('/owner/update', { reference: b.reference, checkIn: checkIn, checkOut: checkOut })
      .then(function (body) {
        b.checkIn = body.checkIn || checkIn;
        b.checkOut = body.checkOut || checkOut;
        b.nights = Number(body.nights) || n;
        applyMoney(b, body);
        paintRowDates(b);
        loadAvailability();
      })
      .catch(function (err) {
        window.alert(err.message);
        ci.value = b.checkIn;
        co.value = b.checkOut;
      })
      .then(function () {
        ci.disabled = false;
        co.disabled = false;
      });
  }

  function savePaid(input, b) {
    var paid = !!input.checked;
    if (DEMO) {
      b.fullyPaid = paid;
      paintRowMoney(b);
      return;
    }

    input.disabled = true;
    postBooking('/owner/update', { reference: b.reference, fullyPaid: paid })
      .then(function () {
        b.fullyPaid = paid;
        paintRowMoney(b);
      })
      .catch(function (err) {
        window.alert(err.message);
        input.checked = !!b.fullyPaid;
      })
      .then(function () { input.disabled = false; });
  }

  el.rows.addEventListener('change', function (e) {
    var input = e.target;
    if (!input || !state.data || state.busy) return;

    if (input.hasAttribute('data-pick')) {
      var pickRef = input.getAttribute('data-pick');
      if (input.checked) state.selected[pickRef] = true;
      else delete state.selected[pickRef];
      updateBulk();
      return;
    }

    var reference = input.getAttribute('data-price') || input.getAttribute('data-advance') ||
      input.getAttribute('data-tents') || input.getAttribute('data-paid') || input.getAttribute('data-total-edit') ||
      input.getAttribute('data-nights') || input.getAttribute('data-guests') ||
      input.getAttribute('data-checkin') || input.getAttribute('data-checkout');
    if (!reference) return;
    var b = findBooking(reference);
    if (!b) return;

    if (input.hasAttribute('data-price')) savePrice(input, b);
    else if (input.hasAttribute('data-advance')) saveAdvance(input, b);
    else if (input.hasAttribute('data-tents')) saveTents(input, b);
    else if (input.hasAttribute('data-paid')) savePaid(input, b);
    else if (input.hasAttribute('data-total-edit')) saveTotal(input, b);
    else if (input.hasAttribute('data-nights')) saveNights(input, b);
    else if (input.hasAttribute('data-guests')) saveGuests(input, b);
    else if (input.hasAttribute('data-checkin') || input.hasAttribute('data-checkout')) saveDates(input, b);
  });

  if (el.pickAll) {
    el.pickAll.addEventListener('change', function () {
      var boxes = el.rows.querySelectorAll('input[data-pick]');
      for (var i = 0; i < boxes.length; i++) {
        boxes[i].checked = el.pickAll.checked;
        var reference = boxes[i].getAttribute('data-pick');
        if (el.pickAll.checked) state.selected[reference] = true;
        else delete state.selected[reference];
      }
      updateBulk();
    });
  }

  if (el.bulkClear) {
    el.bulkClear.addEventListener('click', function () {
      state.selected = {};
      paintRows(state.data ? state.data.upcoming : []);
    });
  }

  if (el.bulkPaid) {
    el.bulkPaid.addEventListener('click', function () {
      var refs = Object.keys(state.selected);
      if (!refs.length || state.busy) return;
      if (DEMO) {
        refs.forEach(function (reference) {
          var b = findBooking(reference);
          if (b) b.fullyPaid = true;
        });
        state.selected = {};
        paintRows(state.data.upcoming);
        return;
      }

      el.bulkPaid.disabled = true;
      busy(true, 'Marking fully paid…');
      postBooking('/owner/fully-paid', { references: refs })
        .then(function (body) {
          (body.updated || refs).forEach(function (reference) {
            var b = findBooking(reference);
            if (b) b.fullyPaid = true;
          });
          state.selected = {};
          paintRows(state.data.upcoming);
        })
        .catch(function (err) { window.alert(err.message); })
        .then(function () {
          el.bulkPaid.disabled = false;
          busy(false);
        });
    });
  }

  /* ---------------- availability for a date ------------------------------- */

  function loadAvailability() {
    var date = el.availDate.value;
    if (!date) return;
    if (DEMO) { paintAvailability(demoAvailability(date)); return; }
    get('/owner/availability?date=' + encodeURIComponent(date))
      .then(paintAvailability)
      .catch(function () {
        el.availValue.textContent = '—';
        el.availSub.textContent = 'Could not read availability. Refresh to try again.';
        el.availPeople.innerHTML = '';
      });
  }

  function paintAvailability(a) {
    var blocks = a.blocks || [];
    var offSale = blocks.reduce(function (n, b) { return n + (Number(b.tents) || 0); }, 0);

    el.availDate.value = a.date;
    el.availValue.textContent = a.free + ' of ' + a.units + ' tents free';
    el.availSub.textContent = a.tents + (a.tents === 1 ? ' tent' : ' tents') + ' booked · ' +
      a.guests + (a.guests === 1 ? ' person' : ' people') +
      (offSale ? ' · ' + offSale + (offSale === 1 ? ' tent' : ' tents') + ' off sale' : '');

    var list = el.availPeople;
    list.innerHTML = '';
    if (!a.bookings || !a.bookings.length) {
      var empty = document.createElement('li');
      empty.className = 'people__empty';
      empty.textContent = 'Nobody staying that night.';
      list.appendChild(empty);
    }
    (a.bookings || []).forEach(function (b) {
      var item = document.createElement('li');
      item.className = 'person';
      var link = waLink(b.phone, 'Hi ' + (b.name || '') + ', this is EKA Forest.');
      item.innerHTML =
        '<span class="person__name">' + escapeHTML(b.name || '') + '</span>' +
        '<span class="person__meta">' + b.guests + (b.guests === 1 ? ' person' : ' people') +
        (b.children ? ' + ' + b.children + ' children' : '') +
        ' · ' + b.tents + ' tent' + (b.tents === 1 ? '' : 's') +
        ' · ' + escapeHTML(b.reference) + '</span>' +
        (link ? '<a class="person__wa" href="' + link + '" target="_blank" rel="noopener">WhatsApp</a>' : '');
      list.appendChild(item);
    });
    blocks.forEach(function (b) {
      var item = document.createElement('li');
      item.className = 'person person--block';
      var link = waLink(b.phone, 'Hi, this is EKA Forest.');
      item.innerHTML =
        '<span class="person__name">Off sale</span>' +
        '<span class="person__meta">' + b.tents + ' tent' + (b.tents === 1 ? '' : 's') + ' held' +
        (b.phone ? ' · ' + escapeHTML(b.phone) : '') +
        (b.notes ? ' · ' + escapeHTML(b.notes) : '') + '</span>' +
        (link ? '<a class="person__wa" href="' + link + '" target="_blank" rel="noopener">WhatsApp</a>' : '');
      list.appendChild(item);
    });
  }

  if (el.availDate) el.availDate.addEventListener('change', function () {
    if (el.availDate.value) loadAvailability();
  });

  function demoAvailability(date) {
    var data = state.data || { units: 11, upcoming: [] };
    var list = (data.upcoming || []).filter(function (b) {
      return b.status === 'Confirmed' || b.status === 'Payment review';
    }).filter(function (b) { return b.checkIn <= date && date < b.checkOut; });
    var tents = list.reduce(function (n, b) { return n + (Number(b.tents) || 0); }, 0);
    var people = list.reduce(function (n, b) { return n + (Number(b.guests) || 0) + (Number(b.children) || 0); }, 0);
    return {
      date: date, units: data.units, tents: tents,
      free: Math.max(0, data.units - tents), guests: people,
      bookings: list
    };
  }

  /* ---------------- reduce availability ----------------------------------- */

  el.blockForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (state.busy) return;
    var checkIn = el.blockIn.value;
    var checkOut = el.blockOut.value;
    var tents = Number(el.blockTents.value);
    var people = Math.round(Number(el.blockPeople.value) || 0);
    var phone = el.blockPhone.value.trim();
    var note = el.blockNote.value.trim();

    if (!checkIn || !checkOut || checkOut <= checkIn) {
      return paintBlockMsg('Pick a start date and an end date after it.', true);
    }
    if (!(tents >= 1 && tents <= (state.data ? state.data.units : 99))) {
      return paintBlockMsg('Enter how many A-frame tents to take off sale.', true);
    }
    if (!(people >= 0 && people <= 999)) {
      return paintBlockMsg('Enter the number of people, or 0 if none.', true);
    }
    if (phone && phone.replace(/\D/g, '').length < 10) {
      return paintBlockMsg('Enter a 10-digit phone number, or leave it empty.', true);
    }

    if (DEMO) {
      paintBlockMsg('Preview only, nothing was saved.', false);
      return;
    }

    el.blockSubmit.disabled = true;
    busy(true, 'Writing to Notion…');
    fetch(API + '/owner/block?k=' + encodeURIComponent(state.key), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ checkIn: checkIn, checkOut: checkOut, tents: tents, people: people, phone: phone, note: note })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw new Error(body.error || 'Could not save that block.');
        return body;
      });
    }).then(function () {
      el.blockForm.reset();
      el.blockTents.value = '1';
      el.blockPeople.value = '0';
      paintBlockMsg('Done. ' + tents + ' A-frame tent' + (tents === 1 ? '' : 's') +
        (people ? ' for ' + people + ' people' : '') + ' off sale for ' + shortDay(checkIn) + ' → ' + shortDay(checkOut) +
        (phone ? ' · ' + phone : '') + '.', false);
      load();
    }).catch(function (err) {
      paintBlockMsg(err.message, true);
    }).then(function () {
      el.blockSubmit.disabled = false;
      busy(false);
    });
  });

  function paintBlockMsg(text, isError) {
    el.blockMsg.hidden = false;
    el.blockMsg.textContent = text;
    el.blockMsg.style.color = isError ? '#9b2c2c' : '';
  }

  /* ---------------- digest ------------------------------------------------ */

  function loadDigest() {
    if (DEMO) { paintDigest(localDigest(state.data)); return; }
    get('/owner/digest').then(function (d) {
      paintDigest(d.text, d.waLink);
    }).catch(function () {
      paintDigest('Could not build the update. Refresh to try again.');
    });
  }

  function paintDigest(text, wa) {
    el.digest.textContent = text;
    if (wa) {
      el.digestSend.href = wa;
      el.digestSend.hidden = false;
      el.digestNote.hidden = true;
    } else {
      el.digestSend.hidden = true;
      el.digestNote.hidden = false;
      el.digestNote.textContent = 'The update could not be built, so there is nothing to send.';
    }
  }

  el.digestCopy.addEventListener('click', function () {
    var text = el.digest.textContent;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        el.digestCopy.textContent = 'Copied';
        setTimeout(function () { el.digestCopy.textContent = 'Copy'; }, 1600);
      }, function () { el.digestCopy.textContent = 'Select the text'; });
    } else {
      el.digestCopy.textContent = 'Select the text';
    }
  });

  el.refresh.addEventListener('click', function () { load(); });
  el.signout.addEventListener('click', function () {
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
    state.key = '';
    showGate();
  });

  /* ---------------- demo data --------------------------------------------- */

  function localDigest(s) {
    var out = ['EKA Forest, ' + day(s.today), ''];
    var tmr = s.tomorrow || { arrivals: 0, departures: 0 };
    out.push('Tonight: ' + s.tonight.guests + ' guests');
    out.push('Tents free: ' + s.tonight.free);
    out.push('Today: ' + s.todayArrivals.length + ' arriving, ' + s.todayDepartures.length + ' leaving');
    out.push('Tomorrow: ' + tmr.arrivals + ' arriving, ' + tmr.departures + ' leaving');
    if (s.todayArrivals.length) {
      out.push('');
      out.push('Arriving today:');
      s.todayArrivals.forEach(function (b) {
        var due = b.total ? Math.max(0, (Number(b.total) || 0) - (Number(b.advance) || 0)) : null;
        var pay = due === null ? '' : ', advance ' + rupees(b.advance) + ' paid, balance ' + rupees(due) + ' to take';
        out.push('• ' + b.name + ', ' + b.guests + ' guests, ' + b.tents + ' A-frame tent' + (b.tents === 1 ? '' : 's') + ' (' + b.reference + ')' + pay);
      });
    }
    return out.join('\n').trim();
  }

  function demoData() {
    var today = new Date();
    var iso = function (d) {
      return new Date(d.getTime() + (330 * 60000)).toISOString().slice(0, 10);
    };
    var t = iso(today);

    function plus(n) { return iso(new Date(today.getTime() + n * 86400000)); }

    var months = [];
    var guestCounts = [38, 45, 52, 31, 12, 0, 0];
    for (var i = -3; i <= 3; i++) {
      var d = new Date(today.getFullYear(), today.getMonth() + i, 1);
      var key = d.toISOString().slice(0, 7);
      var occ = [54, 41, 73, 62, 88, 79, 46][i + 3] || 50;
      months.push({
        key: key, label: d.toLocaleString('en-GB', { month: 'short' }) + ' ' + String(d.getFullYear()).slice(2),
        days: 30, sold: 0, capacity: 0, occupancy: occ,
        bookings: 4 + (i + 3), cancelled: i === 1 ? 1 : 0, guests: guestCounts[i + 3] || 0,
        confirmedAdvance: 0, reviewAdvance: 0, pendingAdvance: 0
      });
    }

    var currentKey = t.slice(0, 7);
    var recent = months.filter(function (m) { return m.key <= currentKey; }).slice(-3).map(function (m) {
      return { key: m.key, label: m.label, guests: m.guests, bookings: m.bookings, current: m.key === currentKey };
    });
    var demoShot = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="640"><rect width="360" height="640" fill="#f6f2ec"/>' +
      '<text x="180" y="300" text-anchor="middle" font-family="Arial" font-size="20" fill="#654330">Sample UPI screenshot</text>' +
      '<text x="180" y="330" text-anchor="middle" font-family="Arial" font-size="14" fill="#654330">₹1,480 paid</text></svg>'
    );

    var upcoming = [
      { reference: 'EKA-261118-Z9Y8', name: 'Kavya & Rohan', phone: '919000000006', checkIn: plus(-2), checkOut: t, nights: 2, guests: 2, children: 0, tents: 1, status: 'Confirmed', advance: 2000, total: 7400, balance: 5400, pricePerGuest: 1850, visitType: 'regular', fullyPaid: true, screenshot: true, screenshotUrl: demoShot, moves: 0, notes: '' },
      { reference: 'EKA-261119-A1B2', name: 'Meera Nair', phone: '919000000001', checkIn: t, checkOut: plus(2), nights: 2, guests: 2, children: 0, tents: 1, status: 'Confirmed', advance: 1480, total: 7400, balance: 5920, pricePerGuest: 1850, visitType: 'regular', fullyPaid: false, screenshot: true, screenshotUrl: demoShot, moves: 0, notes: '' },
      { reference: 'EKA-261120-C3D4', name: 'Arjun & family', phone: '919000000002', checkIn: t, checkOut: plus(3), nights: 3, guests: 4, children: 2, tents: 2, status: 'Payment review', advance: 3330, total: 16650, balance: 13320, pricePerGuest: 1850, visitType: 'regular', fullyPaid: false, screenshot: false, moves: 1, notes: '' },
      { reference: 'EKA-261122-E5F6', name: 'Lena Fischer', phone: '491700000003', checkIn: plus(4), checkOut: plus(7), nights: 3, guests: 1, children: 0, tents: 1, status: 'Confirmed', advance: 1000, total: 0, balance: 0, pricePerGuest: 0, visitType: 'event', fullyPaid: false, screenshot: false, moves: 0, notes: '' },
      { reference: 'EKA-261125-G7H8', name: 'Ravi Kumar', phone: '919000000004', checkIn: plus(7), checkOut: plus(9), nights: 2, guests: 3, children: 0, tents: 2, status: 'Pending payment', advance: 2220, total: 11100, balance: 8880, pricePerGuest: 1850, visitType: 'regular', fullyPaid: true, screenshot: true, screenshotUrl: demoShot, moves: 2, notes: '' },
      { reference: 'BLK-261230-A1B2', type: 'Blocked', name: 'Blocked: booked on Airbnb', phone: '919000000005', checkIn: plus(10), checkOut: plus(12), nights: 2, guests: 2, children: 0, tents: 2, status: 'Confirmed', advance: 0, total: 0, balance: 0, pricePerGuest: 0, visitType: 'regular', fullyPaid: false, screenshot: false, moves: 0, notes: 'booked on Airbnb' }
    ];

    var arrive = upcoming.filter(function (b) { return b.checkIn === t; });
    var leave = upcoming.filter(function (b) { return b.checkOut === t; });

    return {
      today: t, units: 11, capacity: 2,
      tonight: { tents: 7, free: 4, guests: 13 },
      todayArrivals: arrive, todayDepartures: leave,
      next7: { arrivals: 6, departures: 4 },
      tomorrow: {
        arrivals: upcoming.filter(function (b) { return b.checkIn === plus(1); }).length,
        departures: upcoming.filter(function (b) { return b.checkOut === plus(1); }).length
      },
      months: months,
      money: { confirmed: 48000, review: 4000, pending: 2220 },
      insights: {
        last3Months: recent,
        peopleLast3Months: recent.reduce(function (n, m) { return n + m.guests; }, 0)
      },
      changes: { today: 1, last7: 3 },
      cancellations: { upcoming: 1 },
      upcoming: upcoming
    };
  }

  /* ---------------- boot -------------------------------------------------- */

  (function boot() {
    if (DEMO) {
      state.key = 'preview';
      render(demoData());
      return;
    }

    var params = new URLSearchParams(location.search);
    var fromUrl = params.get('k');
    if (fromUrl) {
      state.key = fromUrl;
      try { localStorage.setItem(TOKEN_KEY, fromUrl); } catch (e) {}
      params.delete('k');
      var q = params.toString();
      history.replaceState(null, '', location.pathname + (q ? '?' + q : ''));
    } else {
      try { state.key = localStorage.getItem(TOKEN_KEY) || ''; } catch (e) {}
    }

    if (state.key) load();
    else showGate();
  })();

})();
