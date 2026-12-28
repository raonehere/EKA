/* ==========================================================================
   EKA Forest, monthly accounts (owner only)

   Period     : a month and year, picked in the Month box. The whole month is used.
   Sales      : money totals and Net use the sales figure from the Eka Dashboard
                HTML (/owner/expenses?month=YYYY-MM), falling back to Notion
                received when the dashboard has no figure for the month.
                One line still shows the Notion view: received (fully paid
                totals plus advances) and promised (what other confirmed
                bookings still owe). Sales details keep the Paid/Promised tabs.
   Net        : HTML sales minus running expenses.
   Expenses   : from the Eka Dashboard HTML (/owner/expenses?month=YYYY-MM).
                Shows running expenses, assets, salaries and wages, and food
                and groceries.
   PDFs       : the browser print window, choose "Save as PDF".
   Live mode  : reads /owner/month and /owner/expenses from the Worker.
   Preview    : cfg.apiBase is empty, so sample numbers are shown.
   ========================================================================== */
(function () {
  'use strict';

  var cfg = window.EKA_BOOKING || {};
  var API = String(cfg.apiBase || '').replace(/\/+$/, '');
  var DEMO = !API;
  var KEY_STORE = 'eka-owner-key';
  var DOC_CSS = new URL('../../assets/accounts.css', location.href).href;
  var BIZ = {
    name: 'EKA Forest',
    address: 'Vattavada, Idukki, Kerala 685615',
    phone: '+91 70122 93538',
    email: 'ekaforestvattavada@gmail.com'
  };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = {
    gate: $('#gate'), gateForm: $('#gate-form'), gateKey: $('#gate-key'), gateError: $('#gate-error'),
    dash: $('#dash'), loading: $('#loading'), accLoading: $('#acc-loading'), accError: $('#acc-error'),
    accDemo: $('#acc-demo'), accRange: $('#acc-range'),
    month: $('#acc-month'), refresh: $('#acc-refresh'), share: $('#acc-share'),
    kSales: $('#k-sales'), kPromised: $('#k-promised'), kExp: $('#k-exp'), kNet: $('#k-net'),
    salesPaid: $('#sales-paid'), salesPromised: $('#sales-promised'), salesNote: $('#sales-note'),
    salesNotion: $('#sales-notion'),
    paidCount: $('#paid-count'), paidGuests: $('#paid-guests'), paidAdvance: $('#paid-advance'), paidTotal: $('#paid-total'),
    promisedCount: $('#promised-count'), promisedGuests: $('#promised-guests'),
    promisedAgreed: $('#promised-agreed'), promisedAdvance: $('#promised-advance'),
    promisedTotal: $('#promised-total'),
    summaryMonthly: $('#summary-monthly'), summaryWeekly: $('#summary-weekly'),
    monthlySummary: $('#monthly-summary'), monthlySummaryNote: $('#monthly-summary-note'),
    weeklyRows: $('#weekly-rows'), weekBookings: $('#week-bookings'), weekGuests: $('#week-guests'),
    weekReceived: $('#week-received'), weekPromised: $('#week-promised'),
    expNote: $('#exp-note'), expRunning: $('#exp-running'), expAssets: $('#exp-assets'),
    expSalaries: $('#exp-salaries'), expFood: $('#exp-food'), expTotal: $('#exp-total'),
    dlSales: $('#dl-sales'), dlExp: $('#dl-exp'), dlFull: $('#dl-full')
  };
  if (!el.dash) return;

  var state = { key: '', month: '', from: '', to: '', rows: [], sheet: null, sheetSeq: 0, view: 'monthly', salesView: 'paid' };

  /* ---------------- helpers ---------------------------------------------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rupees(n) {
    var v = Math.round(Number(n) || 0);
    return (v < 0 ? '−₹' : '₹') + Math.abs(v).toLocaleString('en-IN');
  }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function currentMonth() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function parts(key) {
    var p = key.split('-');
    return { y: +p[0], m: +p[1] };
  }
  /* Last day of a month: 28, 29, 30 or 31. new Date(y, m, 0) is the day before the 1st of the next month. */
  function daysIn(key) { var p = parts(key); return new Date(p.y, p.m, 0).getDate(); }
  function dayDate(key, d) { return key + '-' + pad(d); }
  function monthStart(key) { return key + '-01'; }
  function monthEnd(key) { return dayDate(key, daysIn(key)); }
  function monthTitle(key) {
    var p = parts(key);
    return new Date(p.y, p.m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }
  function dayLabel(date) {
    var p = date.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function shortDate(s) {
    if (!s) return '';
    var p = s.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function todayLabel() { return new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function periodLabel() { return shortDate(state.from) + ' to ' + shortDate(state.to); }

  function inRange(date) { return !!date && date >= state.from && date <= state.to; }
  function rangeRows() { return state.rows.filter(function (b) { return inRange(b.checkIn); }); }
  /* Every day from the From date to the To date. */
  function rangeDays() {
    var a = +state.from.slice(8), b = +state.to.slice(8), out = [];
    for (var d = a; d <= b; d++) out.push(dayDate(state.month, d));
    return out;
  }

  /* What a booking brings in: the total agreed for the stay. */
  function netOf(b) { return Math.max(0, num(b.total)); }
  function isSale(b) { return b.status === 'Confirmed'; }
  /* Money counts as received only when the owner ticked "Fully paid".
     The advance is already inside the total, so it is never added twice. */
  function isPaid(b) { return isSale(b) && !!b.fullyPaid; }
  function isPromised(b) { return isSale(b) && !b.fullyPaid; }
  function toCollectOf(b) { return Math.max(0, netOf(b) - num(b.advance)); }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function monthShort(key) {
    var p = parts(key);
    return new Date(p.y, p.m - 1, 1).toLocaleDateString('en-IN', { month: 'short' });
  }

  function weeksInMonth(key) {
    var total = daysIn(key), out = [];
    for (var start = 1; start <= total; start += 7) {
      var end = Math.min(start + 6, total);
      out.push({
        start: dayDate(key, start),
        end: dayDate(key, end),
        label: start + '–' + end + ' ' + monthShort(key)
      });
    }
    return out;
  }

  function confirmedRows() {
    return rangeRows().filter(isSale);
  }
  function paidRows() {
    return rangeRows().filter(isPaid);
  }
  function promisedRows() {
    return rangeRows().filter(isPromised);
  }
  function waitingRows() {
    return rangeRows().filter(function (b) { return !isSale(b) && b.status !== 'Cancelled'; });
  }

  function sumBy(rows, f) {
    return rows.reduce(function (n, b) { return n + f(b); }, 0);
  }
  function countGuests(rows) {
    return sumBy(rows, function (b) { return num(b.guests) + num(b.children); });
  }
  function agreedOf(rows) { return sumBy(rows, netOf); }
  function advanceOf(rows) { return sumBy(rows, function (b) { return num(b.advance); }); }
  /* Received: fully paid totals, plus advances banked on bookings not fully paid.
     The advance inside a fully paid booking is already in its total. */
  function receivedTotal() { return agreedOf(paidRows()) + promisedAdvance(); }
  function promisedAgreed() { return agreedOf(promisedRows()); }
  function promisedAdvance() { return advanceOf(promisedRows()); }
  function promisedToCollect() { return sumBy(promisedRows(), toCollectOf); }
  /* Sales for the accounts totals and Net come from the Eka Dashboard HTML.
     Notion is used only when the dashboard has no sales figure for the month. */
  function htmlSales() {
    return state.sheet && typeof state.sheet.sales === 'number' ? state.sheet.sales : null;
  }
  function salesTotal() {
    var fromHtml = htmlSales();
    return fromHtml === null ? receivedTotal() : fromHtml;
  }

  function statsFor(rows) {
    return {
      bookings: rows.length,
      guests: countGuests(rows),
      received: agreedOf(rows.filter(isPaid)) + advanceOf(rows.filter(isPromised)),
      promised: sumBy(rows.filter(isPromised), toCollectOf)
    };
  }

  function renderMonthlySummary() {
    if (!el.monthlySummary) return;
    var paid = paidRows();
    var promised = promisedRows();
    var sales = salesTotal();
    var toCollect = promisedToCollect();
    var expenses = state.sheet ? state.sheet.total : null;
    var net = state.sheet ? sales - state.sheet.netCosts : null;
    var cards = [
      { label: 'Confirmed bookings', value: String(paid.length + promised.length), note: 'checking in this month' },
      { label: 'Guests', value: String(countGuests(paid.concat(promised))), note: 'adults + children' },
      { label: 'Paid bookings', value: String(paid.length), note: 'ticked fully paid' },
      { label: 'Promised bookings', value: String(promised.length), note: 'not fully paid yet' },
      { label: 'Sales', value: rupees(sales), note: 'from the Eka Dashboard (HTML)', money: true },
      { label: 'Still to collect', value: rupees(toCollect), note: 'from Notion, promised minus advances', money: true },
      { label: 'Expenses', value: expenses === null ? '—' : rupees(expenses), note: 'from the Eka Dashboard', money: true },
      { label: 'Net', value: net === null ? '—' : rupees(net), note: 'sales minus running costs', money: true }
    ];
    el.monthlySummary.innerHTML = cards.map(function (c) {
      return '<div class="acc__stat' + (c.money ? ' acc__stat--money' : '') + '">' +
        '<span>' + esc(c.label) + '</span>' +
        '<strong>' + esc(c.value) + '</strong>' +
        '<small>' + esc(c.note) + '</small></div>';
    }).join('');
    el.monthlySummaryNote.textContent = 'Monthly summary for ' + monthTitle(state.month) + '.';
  }

  function renderWeeklySummary() {
    if (!el.weeklyRows) return;
    var rows = confirmedRows();
    var today = todayISO();
    el.weeklyRows.innerHTML = weeksInMonth(state.month).map(function (w) {
      var inWeek = rows.filter(function (b) { return b.checkIn >= w.start && b.checkIn <= w.end; });
      var s = statsFor(inWeek);
      var current = today >= w.start && today <= w.end;
      return '<tr' + (current ? ' class="acc__week-current"' : '') + '>' +
        '<td data-label="Week">' + esc(w.label) + '</td>' +
        '<td data-label="Bookings">' + s.bookings + '</td>' +
        '<td data-label="Guests">' + s.guests + '</td>' +
        '<td data-label="Received" class="acc__num">' + rupees(s.received) + '</td>' +
        '<td data-label="Promised" class="acc__num">' + rupees(s.promised) + '</td>' +
        '</tr>';
    }).join('');

    var total = statsFor(rows);
    el.weekBookings.textContent = String(total.bookings);
    el.weekGuests.textContent = String(total.guests);
    el.weekReceived.textContent = rupees(total.received);
    el.weekPromised.textContent = rupees(total.promised);
  }

  function renderSummary() {
    if (!el.summaryMonthly) return;
    el.summaryMonthly.hidden = state.view !== 'monthly';
    el.summaryWeekly.hidden = state.view !== 'weekly';
    renderMonthlySummary();
    renderWeeklySummary();
  }

  function setView(view) {
    state.view = view === 'weekly' ? 'weekly' : 'monthly';
    var tabs = document.querySelectorAll('#summary-panel .acc__tab');
    for (var i = 0; i < tabs.length; i++) {
      var active = tabs[i].getAttribute('data-view') === state.view;
      tabs[i].classList.toggle('is-active', active);
      tabs[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
    renderSummary();
  }

  function setSalesView(view) {
    state.salesView = view === 'promised' ? 'promised' : 'paid';
    var tabs = document.querySelectorAll('#sales-panel .acc__tab');
    for (var i = 0; i < tabs.length; i++) {
      var active = tabs[i].getAttribute('data-sales') === state.salesView;
      tabs[i].classList.toggle('is-active', active);
      tabs[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
    el.salesPaid.hidden = state.salesView !== 'paid';
    el.salesPromised.hidden = state.salesView !== 'promised';
  }

  /* ---------------- sample numbers (preview only) ------------------------ */
  function demoRows(key) {
    var samples = [
      { day: 3, nights: 2, name: 'Meera Nair', guests: 2, children: 0, tents: 1, status: 'Confirmed', total: 7400, advance: 1480, fullyPaid: true },
      { day: 12, nights: 3, name: 'Arjun & family', guests: 4, children: 2, tents: 2, status: 'Confirmed', total: 16650, advance: 3330, fullyPaid: false },
      { day: 20, nights: 3, name: 'Lena Fischer', guests: 1, children: 0, tents: 1, status: 'Payment review', total: 5550, advance: 1110, fullyPaid: false }
    ];
    return samples.map(function (s, i) {
      var inDate = dayDate(key, Math.min(s.day, daysIn(key)));
      var p = inDate.split('-').map(Number);
      var out = new Date(p[0], p[1] - 1, p[2] + s.nights);
      return {
        reference: 'EKA-DEMO-' + (i + 1), name: s.name, phone: '', email: '',
        checkIn: inDate, checkOut: out.getFullYear() + '-' + pad(out.getMonth() + 1) + '-' + pad(out.getDate()),
        nights: s.nights, guests: s.guests, children: s.children, tents: s.tents,
        status: s.status, total: s.total, advance: s.advance, fullyPaid: s.fullyPaid
      };
    });
  }

  function demoSheet() {
    return {
      month: state.month, sales: 24000, runningExpenses: 37156, netCosts: 126594, salaries: 53900, assets: 10797, food: 35538,
      total: 172929, upToDate: true, note: ''
    };
  }

  /* ---------------- period ----------------------------------------------- */
  /* Shows the chosen month in the header line. */
  function syncPeriod() {
    el.accRange.innerHTML = 'Showing <strong>' + esc(periodLabel()) + '</strong> · ' + rangeDays().length + ' days';
  }

  /* ---------------- loading ---------------------------------------------- */
  function setLoading(on) { el.loading.hidden = !on; el.accLoading.hidden = !on; }
  function showError(msg) {
    el.accError.textContent = msg || '';
    el.accError.hidden = !msg;
  }
  function showGate(msg) {
    el.dash.hidden = true;
    el.gate.hidden = false;
    el.gateError.textContent = msg || '';
    el.gateKey.focus();
  }

  function setMonth(key) {
    state.month = key;
    state.from = monthStart(key);
    state.to = monthEnd(key);
    el.month.value = key;
  }


  function apiGet(path) {
    return fetch(API + path + '&k=' + encodeURIComponent(state.key), {
      headers: { accept: 'application/json' }
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (res.status === 404) throw new Error('key');
        if (!res.ok) throw new Error(body.error || 'read');
        return body;
      });
    });
  }

  function loadMonth() {
    var key = el.month.value || currentMonth();
    if (key !== state.month) setMonth(key);
    syncPeriod();
    showError('');
    el.accDemo.hidden = !DEMO;

    if (DEMO) {
      state.rows = demoRows(state.month);
      render();
      loadExpenses();
      return;
    }

    setLoading(true);
    apiGet('/owner/month?month=' + encodeURIComponent(state.month))
      .then(function (data) {
        state.rows = data.rows || [];
        setLoading(false);
        render();
        loadExpenses();
      })
      .catch(function (err) {
        setLoading(false);
        state.rows = [];
        if (err.message === 'key') {
          try { localStorage.removeItem(KEY_STORE); } catch (e) {}
          showGate('That key was not accepted. Check OWNER_TOKEN in the Worker.');
          return;
        }
        showError('Could not read bookings from Notion. Press Refresh to try again.');
        render();
      });
  }

  /* Reads the expenses sheet for the current period. A sequence number stops
     an answer for an old period from overwriting a newer one. */
  function loadExpenses() {
    var seq = ++state.sheetSeq;
    if (DEMO) {
      state.sheet = demoSheet();
      renderExpenses();
      return;
    }
    el.expNote.hidden = true;
    apiGet('/owner/expenses?month=' + encodeURIComponent(state.month))
      .then(function (data) {
        if (seq !== state.sheetSeq) return;
        state.sheet = data;
        renderExpenses();
      })
      .catch(function (err) {
        if (seq !== state.sheetSeq) return;
        state.sheet = null;
        if (err.message === 'key') return;
        renderExpenses(err.message === 'read' ? 'Could not read the expenses sheet.' : err.message);
      });
  }

  /* ---------------- render ----------------------------------------------- */
  function render() {
    el.gate.hidden = true;
    el.dash.hidden = false;
    renderSales();
    renderTotals();
  }

  function renderSales() {
    var paid = paidRows();
    var promised = promisedRows();
    var waiting = waitingRows();
    var zeroAmount = confirmedRows().filter(function (b) { return netOf(b) === 0; }).length;

    if (el.salesNotion) {
      el.salesNotion.textContent = 'Sales from Notion: received ' + rupees(receivedTotal()) +
        ' · promised ' + rupees(promisedToCollect()) + '.';
    }

    el.paidCount.textContent = String(paid.length);
    el.paidGuests.textContent = String(countGuests(paid));
    el.paidAdvance.textContent = rupees(promisedAdvance());
    el.paidTotal.textContent = rupees(receivedTotal());

    el.promisedCount.textContent = String(promised.length);
    el.promisedGuests.textContent = String(countGuests(promised));
    el.promisedAgreed.textContent = rupees(promisedAgreed());
    el.promisedAdvance.textContent = rupees(promisedAdvance());
    el.promisedTotal.textContent = rupees(promisedToCollect());

    var notes = [];
    if (waiting.length) {
      notes.push(waiting.length + (waiting.length === 1 ? ' booking is' : ' bookings are') +
        ' not confirmed yet (' + rupees(agreedOf(waiting)) + '), so counted in neither paid nor promised.');
    }
    if (zeroAmount) {
      notes.push(zeroAmount + (zeroAmount === 1 ? ' confirmed booking has' : ' confirmed bookings have') +
        ' no amount entered yet, so it adds nothing to either total.');
    }
    el.salesNote.textContent = notes.join(' ');
    el.salesNote.hidden = !notes.length;
  }

  function renderExpenses(errorText) {
    var s = state.sheet;
    var cells = [el.expRunning, el.expAssets, el.expSalaries, el.expFood, el.expTotal];
    if (errorText) {
      el.expNote.className = 'acc__note';
      el.expNote.textContent = errorText;
      el.expNote.hidden = false;
      cells.forEach(function (c) { c.textContent = '—'; });
      renderTotals();
      return;
    }
    if (!s) return;
    renderSales();
    el.expRunning.textContent = rupees(s.runningExpenses);
    el.expAssets.textContent = rupees(s.assets);
    el.expSalaries.textContent = rupees(s.salaries);
    el.expFood.textContent = s.food === null ? '—' : rupees(s.food);
    el.expTotal.textContent = rupees(s.total);
    if (s.upToDate) {
      el.expNote.className = 'panel__note';
      el.expNote.textContent = 'Expenses for ' + monthTitle(state.month) + '.';
    } else {
      el.expNote.className = 'acc__note';
      el.expNote.textContent = s.note || 'These dates are not updated yet.';
    }
    el.expNote.hidden = false;
    renderTotals();
  }

  function renderTotals() {
    var sales = salesTotal();
    var running = state.sheet ? state.sheet.netCosts : 0;
    el.kSales.textContent = rupees(sales);
    el.kPromised.textContent = rupees(promisedToCollect());
    el.kExp.textContent = state.sheet ? rupees(state.sheet.total) : '—';
    el.kNet.textContent = state.sheet ? rupees(sales - running) : '—';
    renderSummary();
  }

  /* ---------------- printed documents ------------------------------------ */
  function printDoc(title, body) {
    var frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);
    var doc = frame.contentWindow.document;
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(title) +
      '</title><link rel="stylesheet" href="' + DOC_CSS + '"></head><body><div class="doc">' + body + '</div></body></html>');
    doc.close();
    setTimeout(function () {
      frame.contentWindow.focus();
      frame.contentWindow.print();
      setTimeout(function () { frame.remove(); }, 2000);
    }, 500);
  }

  function header(title, sub) {
    return '<div class="doc__head"><div><h1>' + esc(title) + '</h1><p>' + esc(BIZ.name) + '<br>' + esc(BIZ.address) +
      '<br>' + esc(BIZ.phone) + ' · ' + esc(BIZ.email) + '</p></div>' +
      '<div class="doc__meta">' + sub + '</div></div>';
  }

  function periodSub() {
    return 'Period: <strong>' + esc(periodLabel()) + '</strong><br>Prepared: ' + esc(todayLabel());
  }

  function salesDoc() {
    var paid = paidRows();
    var promised = promisedRows();
    return header('Sales report', periodSub()) +
      '<h2>Sales</h2><table><thead><tr><th>Item</th><th class="r">Amount</th></tr></thead><tbody>' +
      '<tr><td>Sales for the month</td><td class="r">' + rupees(salesTotal()) + '</td></tr>' +
      '</tbody></table>' +
      '<h2>Received (Notion)</h2><table><thead><tr><th>Item</th><th class="r">Amount</th></tr></thead><tbody>' +
      '<tr><td>Bookings fully paid</td><td class="r">' + paid.length + '</td></tr>' +
      '<tr><td>Guests</td><td class="r">' + countGuests(paid) + '</td></tr>' +
      '<tr><td>Advance received on unpaid bookings</td><td class="r">' + rupees(promisedAdvance()) + '</td></tr>' +
      '</tbody><tfoot><tr><td>Money received</td><td class="r">' + rupees(receivedTotal()) + '</td></tr></tfoot></table>' +
      '<h2>Promised (Notion)</h2><table><thead><tr><th>Item</th><th class="r">Amount</th></tr></thead><tbody>' +
      '<tr><td>Bookings not fully paid yet</td><td class="r">' + promised.length + '</td></tr>' +
      '<tr><td>Agreed total</td><td class="r">' + rupees(promisedAgreed()) + '</td></tr>' +
      '<tr><td>Advance already received</td><td class="r">' + rupees(promisedAdvance()) + '</td></tr>' +
      '</tbody><tfoot><tr><td>Still to collect</td><td class="r">' + rupees(promisedToCollect()) + '</td></tr></tfoot></table>' +
      '<p class="foot">Sales for the month comes from the Eka Dashboard HTML. The Notion line shows received (fully paid bookings at their agreed total, plus the advance already paid on bookings not yet fully paid) and promised (the rest of those bookings, less the advance). The advance inside a fully paid total is not added twice.</p>';
  }

  function expenseSummaryTable(s) {
    if (!s) return '<p>The expenses could not be read for this month.</p>';
    var note = '<p class="foot">Expenses for ' + esc(monthTitle(state.month)) + '.</p>' +
      (s.upToDate ? '' : '<p class="foot"><strong>' + esc(s.note || 'These dates are not updated yet.') + '</strong></p>');
    return '<table><thead><tr><th>Group</th><th class="r">Amount</th></tr></thead><tbody>' +
      '<tr><td>Running expenses</td><td class="r">' + rupees(s.runningExpenses) + '</td></tr>' +
      '<tr><td>Salaries and wages</td><td class="r">' + rupees(s.salaries) + '</td></tr>' +
      '<tr><td>Food and groceries</td><td class="r">' + rupees(s.food || 0) + '</td></tr>' +
      '<tr><td>Assets</td><td class="r">' + rupees(s.assets) + '</td></tr>' +
      '</tbody><tfoot><tr><td>Total expenses</td><td class="r">' + rupees(s.total) + '</td></tr></tfoot></table>' + note;
  }

  function expensesDoc() {
    return header('Expenses', periodSub()) + '<h2>Expenses</h2>' + expenseSummaryTable(state.sheet);
  }

  function fullDoc() {
    var sales = salesTotal();
    var s = state.sheet;
    var running = s ? s.netCosts : 0;
    var summary = '<div class="sum"><div><span>Sales (from the Eka Dashboard HTML)</span><span>' + rupees(sales) + '</span></div>' +
      '<div><span>Sales from Notion (received / promised)</span><span>' + rupees(receivedTotal()) + ' / ' + rupees(promisedToCollect()) + '</span></div>' +
      '<div><span>Running expenses</span><span>− ' + rupees(s ? s.runningExpenses : 0) + '</span></div>' +
      '<div><span>Salaries and wages</span><span>− ' + rupees(s ? s.salaries : 0) + '</span></div>' +
      '<div><span>Food and groceries (shown, not deducted in net)</span><span>' + rupees(s ? s.food || 0 : 0) + '</span></div>' +
      '<div><span>Assets (shown, not deducted in net)</span><span>' + rupees(s ? s.assets : 0) + '</span></div>' +
      '<div class="grand"><span>Net for the month</span><span>' + rupees(sales - running) + '</span></div></div>';
    return header('Monthly statement', periodSub()) +
      '<h2>Summary</h2>' + summary +
      '<h2>Expenses</h2>' + expenseSummaryTable(s);
  }

  /* ---------------- events ----------------------------------------------- */
  el.month.addEventListener('change', loadMonth);
  el.refresh.addEventListener('click', loadMonth);

  var summaryTabs = document.querySelectorAll('#summary-panel .acc__tab');
  for (var ti = 0; ti < summaryTabs.length; ti++) {
    summaryTabs[ti].addEventListener('click', function () {
      setView(this.getAttribute('data-view'));
    });
  }

  var salesTabs = document.querySelectorAll('#sales-panel .acc__tab');
  for (var si = 0; si < salesTabs.length; si++) {
    salesTabs[si].addEventListener('click', function () {
      setSalesView(this.getAttribute('data-sales'));
    });
  }

  /* Opens WhatsApp with a short summary. WhatsApp asks which chat or group to send it to. */
  el.share.addEventListener('click', function () {
    var sales = salesTotal();
    var s = state.sheet;
    var lines = [
      'EKA Forest, ' + monthTitle(state.month),
      'Sales: ' + rupees(sales),
      'Sales from Notion, received: ' + rupees(receivedTotal()) + ', promised: ' + rupees(promisedToCollect()),
      'Expenses: ' + (s ? rupees(s.total) : 'not available'),
      'Net: ' + (s ? rupees(sales - s.netCosts) : 'not available')
    ];
    window.open('https://wa.me/?text=' + encodeURIComponent(lines.join('\n')), '_blank', 'noopener');
  });

  el.gateForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var key = el.gateKey.value.trim();
    if (!key) { el.gateError.textContent = 'Paste your owner key first.'; return; }
    state.key = key;
    try { localStorage.setItem(KEY_STORE, key); } catch (err) {}
    loadMonth();
  });

  el.dlSales.addEventListener('click', function () { printDoc('Sales ' + periodLabel(), salesDoc()); });
  el.dlExp.addEventListener('click', function () { printDoc('Expenses ' + periodLabel(), expensesDoc()); });
  el.dlFull.addEventListener('click', function () { printDoc('Monthly statement ' + periodLabel(), fullDoc()); });

  /* ---------------- boot ------------------------------------------------- */
  (function boot() {
    el.month.value = currentMonth();
    var fromUrl = new URLSearchParams(location.search).get('k');
    if (fromUrl) {
      state.key = fromUrl;
      try { localStorage.setItem(KEY_STORE, fromUrl); } catch (e) {}
    }
    if (DEMO) { loadMonth(); return; }
    try { state.key = state.key || localStorage.getItem(KEY_STORE) || ''; } catch (e) {}
    if (state.key) loadMonth();
    else showGate('');
  })();
})();
