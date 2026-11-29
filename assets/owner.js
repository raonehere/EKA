/* EKA Forest, owner dashboard.
   Reads the Worker (/owner/summary, /owner/digest) with the owner key.
   Preview mode shows generated numbers so the layout can be reviewed offline. */

(function () {
  'use strict';

  var cfg = window.EKA_BOOKING || {};
  var API = String(cfg.apiBase || '').replace(/\/$/, '');
  var DEMO = !API;
  var TOKEN_KEY = 'eka-owner-key';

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
    bars: $('#bars'), arrivals: $('#arrivals'), departures: $('#departures'),
    digest: $('#digest'), digestCopy: $('#digest-copy'), digestSend: $('#digest-send'), digestNote: $('#digest-note'),
    rows: $('#rows'), upcomingNote: $('#upcoming-note'), filter: $('#filter-status'),
    bulkbar: $('#bulkbar'), bulkCount: $('#bulk-count'), bulkPaid: $('#bulk-paid'), pickAll: $('#pick-all'),
    blockForm: $('#block-form'), blockIn: $('#block-in'), blockOut: $('#block-out'),
    blockTents: $('#block-tents'), blockNote: $('#block-note'),
    blockSubmit: $('#block-submit'), blockMsg: $('#block-msg')
  };

  var state = { key: '', data: null, digest: null, busy: false };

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
    return ({ 'Confirmed': 'Confirmed', 'Payment review': 'Check payment', 'Pending payment': 'Not paid', 'Fully Paid': 'Fully paid' })[s] || s;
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

    paintBars(data.months);
    paintPeople(el.arrivals, data.todayArrivals, 'Nobody arriving today.');
    paintPeople(el.departures, data.todayDepartures, 'Nobody leaving today.');
    paintRows(data.upcoming);

    el.upcomingNote.textContent = data.changes.today
      ? data.changes.today + ' date change' + (data.changes.today === 1 ? '' : 's') + ' made today'
      : 'No date changes today';

    loadDigest();
  }

  function paintBars(months) {
    el.bars.innerHTML = '';
    months.forEach(function (m) {
      var pct = Math.max(0, Math.min(100, m.occupancy));
      var item = document.createElement('div');
      item.className = 'bar';
      item.innerHTML =
        '<div class="bar__track"><span class="bar__fill" style="height:' + pct + '%"></span></div>' +
        '<p class="bar__pct">' + m.occupancy + '%</p>' +
        '<p class="bar__label">' + m.label + '</p>' +
        '<p class="bar__sub">' + m.bookings + ' booked' + (m.cancelled ? ' · ' + m.cancelled + ' cancelled' : '') + '</p>';
      el.bars.appendChild(item);
    });
  }

  function paintPeople(list, items, emptyText) {
    list.innerHTML = '';
    if (!items.length) {
      var li = document.createElement('li');
      li.className = 'people__empty';
      li.textContent = emptyText;
      list.appendChild(li);
      return;
    }
    items.forEach(function (b) {
      var li = document.createElement('li');
      li.className = 'person';
      var link = waLink(b.phone, guestMessage(b));
      li.innerHTML =
        '<span class="person__name">' + escapeHTML(b.name || '') + '</span>' +
        '<span class="person__meta">' + b.guests + (b.guests === 1 ? ' guest' : ' guests') +
        (b.children ? ' + ' + b.children + ' children' : '') +
        ' · ' + b.tents + ' A-frame tent' + (b.tents === 1 ? '' : 's') + ' · ' + escapeHTML(b.reference) + '</span>' +
        (link ? '<a class="person__wa" data-wa="' + escapeHTML(b.reference) + '" href="' + link + '" target="_blank" rel="noopener">WhatsApp</a>' : '');
      list.appendChild(li);
    });
  }

  function escapeHTML(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  /* The WhatsApp message sent to a guest from the dashboard. Wording depends on
     where the booking stands. *bold* is WhatsApp's own formatting. */
  function guestMessage(b) {
    var balance = balanceFor(b);
    var lines = ['Hi ' + (b.name || '') + ',', 'This is EKA Forest.', ''];

    if (b.status === 'Fully Paid') {
      lines.push('*Your stay is confirmed and fully paid.*');
    } else if (b.status === 'Confirmed') {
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

    if (b.total) {
      lines.push('');
      lines.push('*Bill*');
      lines.push('• Total: ' + rupees(b.total));
      if (b.discount) lines.push('• Discount: −' + rupees(b.discount));
      lines.push('• Advance paid: ' + rupees(b.advance));
      lines.push('• *' + (balance ? 'Balance, pay on arrival: ' + rupees(balance) : 'Fully paid') + '*');
    }

    if (b.status !== 'Confirmed' && b.status !== 'Fully Paid') {
      lines.push('');
      lines.push("We'll message you on WhatsApp within a few hours with confirmation and the map pin. The balance is paid when you arrive.");
    }

    lines.push('');
    lines.push('*Getting here*');
    lines.push('• Map pin: https://maps.app.goo.gl/JCedDdfNPkiZp1kc8');
    lines.push('• Contact: +91 70122 93538');
    lines.push('• Network that works here: Jio or BSNL');
    lines.push('');
    lines.push('*Please bring*');
    lines.push('• Warm clothes');
    lines.push('• Personal medications');
    lines.push('');
    lines.push('*Strictly no illegal substances allowed.*');
    return lines.join('\n');
  }

  function totalFor(b) {
    if (b.visitType === 'event') return Number(b.stayPrice) || 0;
    var price = Number(b.pricePerGuest) || 0;
    if (!price) return 0;
    var kids = Number(b.children) || 0;
    var under5 = Math.min(kids, Number(b.under5) || 0);
    var fiveToTen = Math.max(0, kids - under5);
    var n = Number(b.nights) || nights(b.checkIn, b.checkOut) || 1;
    var stay = Math.round((Number(b.guests) * price + fiveToTen * price / 2) * n);
    var lunch = (Number(b.lunches) || 0) * 250 * (Number(b.guests) + fiveToTen);
    return stay + lunch;
  }

  function balanceFor(b) {
    if (b.status === 'Fully Paid') return 0;
    return Math.max(0, (Number(b.total) || 0) - (Number(b.discount) || 0) - (Number(b.advance) || 0));
  }

  function paintRows(all) {
    var v = el.filter ? el.filter.value : '';
    var rows = all.filter(function (b) { return !v || b.status === v; });
    el.rows.innerHTML = '';
    if (!rows.length) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="11" class="booktable__empty">No bookings in the next month.</td>';
      el.rows.appendChild(tr);
      paintBulk();
      return;
    }
    rows.forEach(function (b) {
      var tr = document.createElement('tr');
      tr.className = 'status-' + String(b.status).toLowerCase().replace(/\s+/g, '-');
      var link = waLink(b.phone, guestMessage(b));
      tr.innerHTML =
        '<td class="cell__pick" data-label="Select"><input type="checkbox" data-pick="' + escapeHTML(b.reference) + '" aria-label="Select ' + escapeHTML(b.name || 'this booking') + '"></td>' +
        '<td data-label="Dates"><span class="cell__strong">' + shortDay(b.checkIn) + ' → ' + shortDay(b.checkOut) + '</span>' +
          '<span class="cell__sub">' + nights(b.checkIn, b.checkOut) + ' nights</span></td>' +
        '<td data-label="Guest"><span class="cell__strong">' + escapeHTML(b.name || '') + '</span>' +
          '<span class="cell__sub">' + b.guests + (b.guests === 1 ? ' guest' : ' guests') +
          (b.children ? ' + ' + b.children + ' children' : '') + '</span>' +
          (b.visitType !== 'event' ? '<span class="cell__price"><label>Price / guest / night ₹</label>' +
            '<input type="number" min="0" step="1" inputmode="numeric" placeholder="0"' +
            ' value="' + (b.pricePerGuest ? b.pricePerGuest : '') + '" data-price="' + escapeHTML(b.reference) + '"' +
            ' aria-label="Price per guest per night for ' + escapeHTML(b.name || 'this booking') + '"></span>' : '') + '</td>' +
        '<td data-label="A-frame tents">' + b.tents + '</td>' +
        '<td data-label="Price per stay">' + (b.visitType === 'event' ? '<span class="cell__price"><label>₹</label><input type="number" min="0" step="1" inputmode="numeric" placeholder="0" value="' + (b.stayPrice || '') + '" data-price="' + escapeHTML(b.reference) + '" aria-label="Price per stay for ' + escapeHTML(b.name || 'this booking') + '"></span>' : '—') + '</td>' +
        '<td data-label="Advance">' + rupees(b.advance) + '</td>' +
        '<td data-label="Total" data-total="' + escapeHTML(b.reference) + '">' + (b.total ? rupees(b.total) : '—') + '</td>' +
        '<td data-label="Discount"><span class="cell__price"><label>Discount %</label><input type="number" min="0" max="100" step="1" inputmode="numeric" placeholder="0" value="' + (b.discountPercent || '') + '" data-discount="' + escapeHTML(b.reference) + '" aria-label="Discount percent for ' + escapeHTML(b.name || 'this booking') + '"></span><span data-discount-amt="' + escapeHTML(b.reference) + '">' + (b.discount ? rupees(b.discount) : '—') + '</span></td>' +
        '<td data-label="Balance" data-balance="' + escapeHTML(b.reference) + '">' + (b.total ? rupees(balanceFor(b)) : '—') + '</td>' +
        '<td data-label="Status"><span class="chip chip--' + String(b.status).toLowerCase().replace(/\s+/g, '-') + '">' +
          statusLabel(b.status) + '</span></td>' +
        '<td class="cell__actions" data-label="Do">' +
          (link ? '<a class="chipbtn chipbtn--wa" data-wa="' + escapeHTML(b.reference) + '" href="' + link + '" target="_blank" rel="noopener">Send WhatsApp</a>' : '') +
          (b.status !== 'Confirmed' && b.status !== 'Fully Paid' ? '<button class="chipbtn" data-act="Confirmed" data-ref="' + escapeHTML(b.reference) + '">Confirm</button>' : '') +
          '<button class="chipbtn chipbtn--quiet" data-act="Cancelled" data-ref="' + escapeHTML(b.reference) + '">Cancel</button>' +
        '</td>';
      el.rows.appendChild(tr);
    });
    paintBulk();
  }

  function pickedRefs() {
    return [].slice.call(el.rows.querySelectorAll('input[data-pick]:checked'))
      .map(function (n) { return n.getAttribute('data-pick'); });
  }

  function paintBulk() {
    var picks = el.rows.querySelectorAll('input[data-pick]');
    var n = pickedRefs().length;
    if (el.bulkbar) el.bulkbar.hidden = !n;
    if (el.bulkCount) el.bulkCount.textContent = n + (n === 1 ? ' booking selected' : ' bookings selected');
    if (el.pickAll) el.pickAll.checked = n > 0 && n === picks.length;
  }

  if (el.pickAll) el.pickAll.addEventListener('change', function () {
    var on = el.pickAll.checked;
    [].forEach.call(el.rows.querySelectorAll('input[data-pick]'), function (n) { n.checked = on; });
    paintBulk();
  });

  if (el.bulkPaid) el.bulkPaid.addEventListener('click', function () {
    var refs = pickedRefs();
    if (!refs.length || state.busy) return;
    if (!window.confirm('Mark ' + refs.length + (refs.length === 1 ? ' booking' : ' bookings') + ' Fully Paid?')) return;

    if (DEMO) {
      refs.forEach(function (ref) {
        var b = state.data.upcoming.find(function (x) { return x.reference === ref; });
        if (b) { b.status = 'Fully Paid'; b.balance = 0; }
      });
      paintRows(state.data.upcoming);
      return;
    }

    busy(true, 'Marking fully paid…');
    fetch(API + '/owner/fully-paid?k=' + encodeURIComponent(state.key), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ references: refs })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw new Error(body.error || 'Could not update those bookings.');
        return body;
      });
    }).then(function () { load(); })
      .catch(function (err) { window.alert(err.message); })
      .then(function () { busy(false); });
  });

  if (el.filter) el.filter.addEventListener('change', function () { if (state.data) paintRows(state.data.upcoming); });

  el.rows.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn || state.busy) return;
    var action = btn.getAttribute('data-act');
    var reference = btn.getAttribute('data-ref');
    var verb = action === 'Confirmed' ? 'confirm this booking' : 'cancel this booking';
    if (!window.confirm('Really ' + verb + '? (' + reference + ')')) return;

    if (DEMO) {
      var b = state.data.upcoming.find(function (x) { return x.reference === reference; });
      if (b) b.status = action;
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

  /* ---------------- price per guest --------------------------------------- */

  /* Redraws the money cells for one row after a price change. */
  function paintRowMoney(b) {
    var totalCell = el.rows.querySelector('[data-total="' + b.reference + '"]');
    if (totalCell) totalCell.textContent = b.total ? rupees(b.total) : '—';
    var bal = el.rows.querySelector('[data-balance="' + b.reference + '"]');
    if (bal) bal.textContent = b.total ? rupees(balanceFor(b)) : '—';
    var disc = el.rows.querySelector('[data-discount-amt="' + b.reference + '"]');
    if (disc) disc.textContent = b.discount ? rupees(b.discount) : '—';
    /* The WhatsApp message carries the bill, so its link is rebuilt too. */
    var msg = waLink(b.phone, guestMessage(b));
    if (msg) {
      var links = document.querySelectorAll('[data-wa="' + b.reference + '"]');
      for (var i = 0; i < links.length; i++) links[i].setAttribute('href', msg);
    }
  }

  el.rows.addEventListener('change', function (e) {
    var pick = e.target.closest ? e.target.closest('input[data-pick]') : null;
    if (pick) { paintBulk(); return; }

    var input = e.target.closest ? e.target.closest('input[data-price]') : null;
    var discountInput = e.target.closest ? e.target.closest('input[data-discount]') : null;
    if (!state.data || state.busy) return;

    if (discountInput) {
      var discountRef = discountInput.getAttribute('data-discount');
      var discountBooking = state.data.upcoming.find(function (x) { return x.reference === discountRef; });
      if (!discountBooking) return;
      var percent = Math.max(0, Math.min(100, Math.round(Number(discountInput.value) || 0)));
      discountInput.value = percent || '';
      var applyDiscount = function (body) {
        discountBooking.discountPercent = body.discountPercent || 0;
        discountBooking.discount = body.discount || 0;
        discountBooking.balance = body.balance || 0;
        paintRowMoney(discountBooking);
      };
      if (DEMO) {
        discountBooking.discountPercent = percent;
        discountBooking.discount = Math.round((Number(discountBooking.total) || 0) * percent / 100);
        discountBooking.balance = balanceFor(discountBooking);
        paintRowMoney(discountBooking);
      } else {
        discountInput.disabled = true;
        fetch(API + '/owner/discount?k=' + encodeURIComponent(state.key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reference: discountRef, percent: percent }) })
          .then(function (res) { return res.json().catch(function () { return {}; }).then(function (body) { if (!res.ok) throw new Error(body.error || 'Could not save that discount.'); return body; }); })
          .then(applyDiscount).catch(function (err) { window.alert(err.message); discountInput.value = discountBooking.discountPercent || ''; })
          .then(function () { discountInput.disabled = false; });
      }
      return;
    }
    if (!input) return;

    var reference = input.getAttribute('data-price');
    var b = state.data.upcoming.find(function (x) { return x.reference === reference; });
    if (!b) return;

    var price = Math.round(Number(input.value));
    if (!isFinite(price) || price < 0) price = 0;
    input.value = price ? price : '';

    if (DEMO) {
      if (b.visitType === 'event') b.stayPrice = price; else b.pricePerGuest = price;
      b.total = totalFor(b);
      b.balance = b.total ? balanceFor(b) : 0;
      paintRowMoney(b);
      return;
    }

    input.disabled = true;
    fetch(API + '/owner/price?k=' + encodeURIComponent(state.key), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reference: reference, price: price })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw new Error(body.error || 'Could not save that price.');
        return body;
      });
    }).then(function (body) {
      if (b.visitType === 'event') b.stayPrice = body.price || 0; else b.pricePerGuest = body.price || 0;
      b.total = body.total || 0;
      b.discount = body.discount || 0;
      b.balance = body.balance || 0;
      paintRowMoney(b);
    }).catch(function (err) {
      window.alert(err.message);
      input.value = (b.visitType === 'event' ? b.stayPrice : b.pricePerGuest) || '';
    }).then(function () { input.disabled = false; });
  });

  /* ---------------- reduce availability ----------------------------------- */

  el.blockForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (state.busy) return;
    var checkIn = el.blockIn.value;
    var checkOut = el.blockOut.value;
    var tents = Number(el.blockTents.value);
    var note = el.blockNote.value.trim();

    if (!checkIn || !checkOut || checkOut <= checkIn) {
      return paintBlockMsg('Pick a start date and an end date after it.', true);
    }
    if (!(tents >= 1 && tents <= (state.data ? state.data.units : 99))) {
      return paintBlockMsg('Enter how many A-frame tents to take off sale.', true);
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
      body: JSON.stringify({ checkIn: checkIn, checkOut: checkOut, tents: tents, note: note })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw new Error(body.error || 'Could not save that block.');
        return body;
      });
    }).then(function () {
      el.blockForm.reset();
      el.blockTents.value = '1';
      paintBlockMsg('Done. ' + tents + ' A-frame tent' + (tents === 1 ? '' : 's') + ' off sale for ' + shortDay(checkIn) + ' → ' + shortDay(checkOut) + '.', false);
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
        var due = b.total ? balanceFor(b) : null;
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
    for (var i = -3; i <= 3; i++) {
      var d = new Date(today.getFullYear(), today.getMonth() + i, 1);
      var key = d.toISOString().slice(0, 7);
      var occ = [54, 41, 73, 62, 88, 79, 46][i + 3] || 50;
      months.push({
        key: key, label: d.toLocaleString('en-GB', { month: 'short' }) + ' ' + String(d.getFullYear()).slice(2),
        days: 30, sold: 0, capacity: 0, occupancy: occ,
        bookings: 4 + (i + 3), cancelled: i === 1 ? 1 : 0, guests: 0,
        confirmedAdvance: 0, reviewAdvance: 0, pendingAdvance: 0
      });
    }

    var upcoming = [
      { reference: 'EKA-261119-A1B2', name: 'Meera Nair', phone: '919000000001', checkIn: t, checkOut: plus(2), nights: 2, guests: 2, children: 0, under5: 0, lunches: 0, tents: 1, status: 'Confirmed', pricePerGuest: 1850, advance: 2000, total: 7400, balance: 5400, moves: 0, notes: '' },
      { reference: 'EKA-261120-C3D4', name: 'Arjun & family', phone: '919000000002', checkIn: t, checkOut: plus(3), nights: 3, guests: 4, children: 2, under5: 0, lunches: 0, tents: 2, status: 'Payment review', pricePerGuest: 1850, advance: 2000, total: 27750, balance: 25750, moves: 1, notes: '' },
      { reference: 'EKA-261122-E5F6', name: 'Lena Fischer', phone: '491700000003', checkIn: plus(4), checkOut: plus(7), nights: 3, guests: 1, children: 0, under5: 0, lunches: 1, tents: 1, status: 'Confirmed', pricePerGuest: 3700, advance: 1000, total: 11350, balance: 10350, moves: 0, notes: '' },
      { reference: 'EKA-261125-G7H8', name: 'Ravi Kumar', phone: '919000000004', checkIn: plus(7), checkOut: plus(9), nights: 2, guests: 3, children: 0, under5: 0, lunches: 0, tents: 2, status: 'Pending payment', pricePerGuest: 1850, advance: 2000, total: 11100, balance: 9100, moves: 2, notes: '' }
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
      money: { confirmed: 48000, review: 4000, pending: 2000 },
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
