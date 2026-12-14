/* ==========================================================================
   EKA Forest, monthly accounts (owner only)

   Period     : a month and year, picked in the Month box. The whole month is used.
   Sales      : two views. Paid = bookings ticked "Fully paid", at the agreed
                total (the advance is inside it), plus the advance already paid
                on bookings not fully paid. Promised = those other confirmed
                bookings, less any advance already paid.
   Net        : received minus running expenses.
   Expenses   : from the expenses data (/owner/expenses?month=YYYY-MM). Shows
                running expenses, assets, salaries and wages, and food
                and groceries. Sales in that data are ignored.
   Bank alerts: HDFC transaction alert emails, pasted by the owner per month.
                Each line is parsed for amount, direction, date and merchant,
                given a category by keyword, and grouped into a spending
                table. Read only: it never changes sales, expenses or net.
                Stored in this browser, per month, in localStorage.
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
    bankInput: $('#bank-input'), bankParse: $('#bank-parse'), bankClear: $('#bank-clear'),
    bankError: $('#bank-error'), bankSummary: $('#bank-summary'), bankCats: $('#bank-cats'),
    bankRows: $('#bank-rows'), bankCount: $('#bank-count'), bankSpend: $('#bank-spend'),
    bankNote: $('#bank-note'), dlBank: $('#dl-bank'),
    dlSales: $('#dl-sales'), dlExp: $('#dl-exp'), dlFull: $('#dl-full')
  };
  if (!el.dash) return;

  var state = {
    key: '', month: '', from: '', to: '', rows: [], sheet: null, sheetSeq: 0,
    view: 'monthly', salesView: 'paid',
    alerts: [], alertText: '', alertOver: {}, alertLearned: {}, bankSkipped: 0
  };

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
    var received = receivedTotal();
    var toCollect = promisedToCollect();
    var expenses = state.sheet ? state.sheet.total : null;
    var net = state.sheet ? received - state.sheet.netCosts : null;
    var cards = [
      { label: 'Confirmed bookings', value: String(paid.length + promised.length), note: 'checking in this month' },
      { label: 'Guests', value: String(countGuests(paid.concat(promised))), note: 'adults + children' },
      { label: 'Paid bookings', value: String(paid.length), note: 'ticked fully paid' },
      { label: 'Promised bookings', value: String(promised.length), note: 'not fully paid yet' },
      { label: 'Received', value: rupees(received), note: 'paid totals + advances', money: true },
      { label: 'Still to collect', value: rupees(toCollect), note: 'promised minus advances', money: true },
      { label: 'Expenses', value: expenses === null ? '—' : rupees(expenses), note: 'from expenses data', money: true },
      { label: 'Net', value: net === null ? '—' : rupees(net), note: 'received minus running costs', money: true }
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
      month: state.month, runningExpenses: 37156, netCosts: 126594, salaries: 53900, assets: 10797, food: 35538,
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
    bankLoad();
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
    if (!paid.length && state.sheet && typeof state.sheet.sales === 'number' && state.sheet.sales > 0) {
      notes.push('The expenses data lists ' + rupees(state.sheet.sales) +
        ' of sales for this month, but no booking is ticked fully paid.');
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
    var received = receivedTotal();
    var running = state.sheet ? state.sheet.netCosts : 0;
    el.kSales.textContent = rupees(received);
    el.kPromised.textContent = rupees(promisedToCollect());
    el.kExp.textContent = state.sheet ? rupees(state.sheet.total) : '—';
    el.kNet.textContent = state.sheet ? rupees(received - running) : '—';
    renderSummary();
  }

  /* ---------------- 3. bank alerts (HDFC) -------------------------------- */
  var BANK_STORE = 'eka-bank-';
  var BANK_LEARN = 'eka-bank-learned';
  var CATS = [
    { id: 'food', label: 'Food and groceries' },
    { id: 'salaries', label: 'Salaries and wages' },
    { id: 'utilities', label: 'Utilities' },
    { id: 'fuel', label: 'Fuel and transport' },
    { id: 'maintenance', label: 'Maintenance and repairs' },
    { id: 'supplies', label: 'Supplies and consumables' },
    { id: 'assets', label: 'Assets and equipment' },
    { id: 'rent', label: 'Rent and lease' },
    { id: 'travel', label: 'Travel' },
    { id: 'charges', label: 'Bank charges' },
    { id: 'transfer', label: 'Transfers between own accounts' },
    { id: 'other', label: 'Other' },
    { id: 'income', label: 'Income received' },
    { id: 'unclassified', label: 'Needs a category' }
  ];
  var CAT_LABEL = {};
  CATS.forEach(function (c) { CAT_LABEL[c.id] = c.label; });

  /* Keyword rules, checked in order, first match wins. The owner can correct
     any alert by picking a different category in the list. */
  var RULES = [
    { category: 'transfer', re: /\bSELF\b|\bOWN (?:A\/C|ACCOUNT)\b|TRANSFER (?:TO|FROM) (?:OWN|SELF)|\b(?:TO|FROM) ACCOUNT\b/ },
    { category: 'food', re: /SWIGGY|ZOMATO|BIGBASKET|BLINKIT|ZEPTO|D-?MART|GROCERY|GROCERIES|VEGETABLE|MILK|AMUL|BAKERY|SUPERMARKET|PROVISION|RESTAURANT|CAFE|TEA SHOP/ },
    { category: 'salaries', re: /SALARY|SALARIES|\bWAGES?\b|\bSTAFF\b|\bBONUS\b/ },
    { category: 'utilities', re: /\bKSEB\b|ELECTRIC(?:ITY| BOARD)?|WATER (?:AUTHORITY|BILL)|JIO|AIRTEL|BSNL|VODAFONE|BROADBAND|FIBRE|FIBER|INTERNET|RECHARGE|\bLPG\b|GAS BOOKING/ },
    { category: 'fuel', re: /PETROL|DIESEL|FUEL|INDIAN OIL|HPCL|BPCL|IOCL|BHARAT PETRO|SHELL|PETROLEUM/ },
    { category: 'travel', re: /UBER|OLA CABS|RAPIDO|IRCTC|RAILWAY|KSRTC|\bBUS\b|AIRLINES|INDIGO|FASTAG|TOLL|TRANSPORT|TRAVELS|TOURS|TAXI/ },
    { category: 'maintenance', re: /HARDWARE|PAINT|CEMENT|PLUMB|ELECTRICIAN|CARPENTER|REPAIR|MAINTENANCE|\bTILES?\b|TIMBER|PLYWOOD|WELD|MASON/ },
    { category: 'supplies', re: /STATIONERY|CLEANING|DETERGENT|SOAP|TISSUE|CANDLE|LINEN|TOWEL|GARDEN/ },
    { category: 'assets', re: /AMAZON|FLIPKART|DECATHLON|FURNITURE|BEDDING|MATTRESS|TENT|SOLAR|INVERTER|MACHINE|EQUIPMENT|APPLIANCE/ },
    { category: 'rent', re: /\bRENT\b|LEASE/ },
    { category: 'charges', re: /CHARGE|ANNUAL FEE|CARD FEE|SMS CHARGE|\bGST\b|PENAL|MIN(?:IMUM)? BAL/ }
  ];

  var MONTH_IX = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function isoDay(d, m, y) {
    if (y < 100) y += 2000;
    if (!(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return '';
    return y + '-' + pad(m) + '-' + pad(d);
  }

  /* dd-mm-yyyy, dd/mm/yy or "12 Dec 2026". HDFC writes day first. */
  function alertDate(line) {
    var m = line.match(/\b(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})\b/);
    if (m) {
      var a = +m[1], b = +m[2], d = a, mo = b;
      if (mo > 12 && d <= 12) { d = b; mo = a; }
      var iso = isoDay(d, mo, +m[3]);
      if (iso) return iso;
    }
    var t = line.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+(\d{4})\b/i);
    if (t) return isoDay(+t[1], MONTH_IX[t[2].slice(0, 3).toLowerCase()], +t[3]);
    return '';
  }

  /* The first Rs. amount that is not a balance or available limit. */
  function alertAmount(line) {
    var re = /(?:rs\.?|inr|₹)\s*([\d][\d,]*(?:\.\d{1,2})?)/gi, m;
    while ((m = re.exec(line))) {
      var before = line.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
      if (/(?:avl|avail|bal|limit|lmt)/.test(before)) continue;
      var v = parseFloat(m[1].replace(/,/g, ''));
      if (isFinite(v) && v > 0) return v;
    }
    return 0;
  }

  function alertDirection(line) {
    if (/\b(?:credited|received|refund|reversal|deposited|cash deposit)\b/i.test(line)) return 'credit';
    if (/\b(?:debited|spent|withdrawn|withdrawal|paid|sent|purchase|charged)\b/i.test(line)) return 'debit';
    return '';
  }

  function tidyName(s) {
    return String(s || '')
      .replace(/\s+on\s+\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}.*$/i, '')
      .replace(/\s+dated\b.*$/i, '')
      .replace(/\s+at\s+\d{1,2}:\d{2}.*$/i, '')
      .replace(/\s+upi transaction reference.*$/i, '')
      .replace(/[\s.,;:]+$/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  /* Names HDFC's own boilerplate must not become a merchant. */
  var NAME_STOP = /\b(?:DEAR|CUSTOMER|GREETINGS|HDFC|BANK|WRITING|INFORM|SUCCESSFULLY|CREDITED|DEBITED|TRANSACTION|DETAILS|ACCOUNT|ENDING|YOUR|THE|HAS|BEEN|FROM|TO|UPI|VPA|REFERENCE)\b/i;
  function looksLikeName(v) {
    if (!v || v.length > 48) return false;
    if (/[!?]/.test(v)) return false;
    if (/\bRS\.?\s?\d/i.test(v)) return false;
    if (/\d{4,}/.test(v)) return false;
    return !NAME_STOP.test(v);
  }

  /* Merchant or VPA name. HDFC puts the shop or payer in brackets, and writes
     "to VPA …", "towards VPA …", "at …" or "from VPA …". */
  function alertMerchant(line) {
    var m = line.match(/\(([^)]{2,48})\)/);
    if (m) return tidyName(m[1]);
    var pats = [
      /\s(?:towards|to)\s+vpa\s+([^.,;]{2,60})/i,
      /\svia\s+(?:vpa\s+|upi\s+)?([^.,;]{2,60})/i,
      /\sfrom\s+vpa\s+([^.,;]{2,60})/i,
      /\sat\s+([^.,;]{2,60})/i,
      /\s(?:towards|to)\s+(?:upi\s+)?([^.,;]{2,60})/i
    ];
    for (var i = 0; i < pats.length; i++) {
      var hit = line.match(pats[i]);
      if (!hit) continue;
      var v = tidyName(hit[1]);
      if (looksLikeName(v)) return v;
    }
    return '';
  }

  function alertCategory(t) {
    var s = (t.merchant + ' ' + t.raw).toUpperCase();
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i].re.test(s)) return RULES[i].category;
    }
    return t.direction === 'credit' ? 'income' : 'unclassified';
  }

  function alertKey(t) { return [t.date, t.direction, t.amount, t.merchant].join('|'); }

  /* One alert per line. Lines with an amount but no direction are balance
     lines ("Avl Lmt") and are skipped. Repeats of the same alert count once. */
  function parseAlerts(text) {
    var out = [], seen = {};
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var s = line.replace(/\s+/g, ' ').trim();
      if (!s || !/(?:rs\.?|inr|₹)\s*[\d]/i.test(s)) return;
      var amount = alertAmount(s);
      if (!amount) return;
      var direction = alertDirection(s);
      if (!direction) return;
      var t = {
        date: alertDate(s),
        merchant: alertMerchant(s),
        amount: amount,
        direction: direction,
        raw: s
      };
      if (!t.merchant) t.merchant = direction === 'credit' ? 'HDFC credit' : 'HDFC debit';
      t.category = alertCategory(t);
      var key = alertKey(t);
      if (seen[key]) return;
      seen[key] = true;
      out.push(t);
    });
    return out;
  }

  function bankStoreKey() { return BANK_STORE + state.month; }

  /* Categories the owner picked per name, remembered across months so the
     same person or shop is grouped the same way next time. */
  function learnLoad() {
    state.alertLearned = {};
    try {
      var raw = JSON.parse(localStorage.getItem(BANK_LEARN) || 'null');
      if (raw && typeof raw === 'object') state.alertLearned = raw;
    } catch (e) {}
  }

  function learnSave() {
    if (DEMO) return;
    try { localStorage.setItem(BANK_LEARN, JSON.stringify(state.alertLearned)); } catch (e) {}
  }

  function bankSave() {
    if (DEMO) return;
    try {
      localStorage.setItem(bankStoreKey(), JSON.stringify({ text: state.alertText, over: state.alertOver }));
    } catch (e) {}
  }

  function bankLoad() {
    state.alertText = '';
    state.alertOver = {};
    learnLoad();
    if (!DEMO) {
      try {
        var raw = JSON.parse(localStorage.getItem(bankStoreKey()) || 'null');
        if (raw) {
          state.alertText = typeof raw.text === 'string' ? raw.text : '';
          state.alertOver = raw.over && typeof raw.over === 'object' ? raw.over : {};
        }
      } catch (e) {}
    }
    if (!state.alertText && DEMO) state.alertText = demoAlerts(state.month);
    if (el.bankInput) el.bankInput.value = state.alertText;
    bankParseText();
  }

  function bankParseText() {
    var parsed = parseAlerts(state.alertText);
    /* Only alerts dated inside the chosen month, so a pasted list that runs
       over a month boundary does not inflate this month. */
    var list = parsed.filter(function (t) {
      return !t.date || (t.date >= state.from && t.date <= state.to);
    });
    state.bankSkipped = parsed.length - list.length;
    list.forEach(function (t) {
      var over = state.alertOver[alertKey(t)];
      if (over && CAT_LABEL[over]) { t.category = over; return; }
      var learned = state.alertLearned[t.merchant];
      if (learned && CAT_LABEL[learned]) t.category = learned;
    });
    list.sort(function (a, b) {
      if (!a.date && !b.date) return 0;
      if (!a.date) return 1;
      if (!b.date) return -1;
      return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
    });
    state.alerts = list;
    renderBank();
  }

  function bankTotals(rows) {
    var out = { debits: 0, debitTotal: 0, creditTotal: 0, review: 0, byCat: {} };
    rows.forEach(function (t) {
      if (t.direction === 'credit') { out.creditTotal += t.amount; return; }
      out.debits++;
      out.debitTotal += t.amount;
      var c = out.byCat[t.category] = out.byCat[t.category] || { n: 0, amount: 0 };
      c.n++;
      c.amount += t.amount;
      if (t.category === 'unclassified') out.review++;
    });
    return out;
  }

  function bankRenderSummary(t) {
    if (!el.bankSummary) return;
    var cards = [
      { label: 'Total debits', value: rupees(t.debitTotal), note: t.debits + (t.debits === 1 ? ' alert' : ' alerts'), money: true },
      { label: 'Credited', value: rupees(t.creditTotal), note: 'money in', money: true },
      { label: 'Alerts read', value: String(state.alerts.length), note: monthTitle(state.month) },
      { label: 'Need a category', value: String(t.review), note: t.review ? 'pick one in the list below' : 'all sorted', warn: t.review > 0 }
    ];
    el.bankSummary.innerHTML = cards.map(function (c) {
      return '<div class="acc__stat' + (c.money ? ' acc__stat--money' : '') + (c.warn ? ' acc__stat--warn' : '') + '">' +
        '<span>' + esc(c.label) + '</span>' +
        '<strong>' + esc(c.value) + '</strong>' +
        '<small>' + esc(c.note) + '</small></div>';
    }).join('');
  }

  function renderBank() {
    if (!el.bankRows) return;
    var t = bankTotals(state.alerts);
    bankRenderSummary(t);

    var order = Object.keys(t.byCat).sort(function (a, b) { return t.byCat[b].amount - t.byCat[a].amount; });
    el.bankCats.innerHTML = order.length ? order.map(function (id) {
      var c = t.byCat[id];
      return '<tr' + (id === 'unclassified' ? ' class="acc__out"' : '') + '>' +
        '<td data-label="Category">' + esc(CAT_LABEL[id] || id) + '</td>' +
        '<td data-label="Alerts" class="acc__num">' + c.n + '</td>' +
        '<td data-label="Amount" class="acc__num">' + rupees(c.amount) + '</td></tr>';
    }).join('') : '<tr><td colspan="3" class="acc__empty">No alerts pasted for ' +
      esc(monthTitle(state.month)) + ' yet.</td></tr>';
    el.bankCount.textContent = String(t.debits);
    el.bankSpend.textContent = rupees(t.debitTotal);

    el.bankRows.innerHTML = state.alerts.map(function (a, i) {
      var options = CATS.map(function (c) {
        return '<option value="' + c.id + '"' + (c.id === a.category ? ' selected' : '') + '>' + esc(c.label) + '</option>';
      }).join('');
      return '<tr data-i="' + i + '">' +
        '<td data-label="Date">' + (a.date ? esc(shortDate(a.date)) : '—') + '</td>' +
        '<td data-label="Description" class="acc__desc">' + esc(a.merchant) + '</td>' +
        '<td data-label="Type"><span class="acc__type acc__type--' + a.direction + '">' +
          (a.direction === 'credit' ? 'Credit' : 'Debit') + '</span></td>' +
        '<td data-label="Amount" class="acc__num">' + rupees(a.amount) + '</td>' +
        '<td data-label="Category"><select aria-label="Category for ' + esc(a.merchant) + '">' + options + '</select></td></tr>';
    }).join('');

    var notes = [];
    if (!state.alerts.length) {
      notes.push('Paste the HDFC alerts for ' + monthTitle(state.month) + ' above, then press Read alerts.');
    }
    if (state.bankSkipped) {
      notes.push(state.bankSkipped + (state.bankSkipped === 1 ? ' alert' : ' alerts') +
        ' dated outside ' + monthTitle(state.month) + ' ' + (state.bankSkipped === 1 ? 'was' : 'were') + ' ignored.');
    }
    if (t.review) {
      notes.push(t.review + (t.review === 1 ? ' debit has' : ' debits have') + ' no category yet. Pick one in the list; it is remembered for that name.');
    }
    if (Object.keys(state.alertLearned).length) {
      notes.push('Names you have categorised before are grouped the same way in every month.');
    }
    if (t.byCat.transfer) notes.push('Transfers between your own accounts are listed but are not a cost.');
    notes.push('Debits are card spends, UPI payments and withdrawals; credits are guest payments and refunds.');
    el.bankNote.textContent = notes.join(' ');
  }

  function demoAlerts(key) {
    function d(n) {
      var s = dayDate(key, Math.min(n, daysIn(key))).split('-');
      return s[2] + '-' + s[1] + '-' + s[0];
    }
    return [
      'Rs.1,480.00 has been credited to your account ending 5678 from VPA meera@okhdfcbank (MEERA NAIR) on ' + d(3) + '.',
      'Rs.640.00 has been debited from your account ending 5678 to VPA swiggy@axisbank (SWIGGY) on ' + d(5) + '.',
      'Rs.2,350.00 has been debited from your account ending 5678 to VPA kseb@hdfcbank (KSEB) on ' + d(7) + '.',
      'Rs.1,000.00 has been debited from your account ending 5678 to VPA fuel@hdfcbank (INDIAN OIL PETROL PUMP) on ' + d(9) + '.',
      'Rs.4,200.00 has been debited from your account ending 5678 to VPA hardware@hdfcbank (MUNNAR HARDWARE) on ' + d(11) + '.',
      'Rs.12,000.00 has been debited from your account ending 5678 to VPA staff@hdfcbank (MAHESH KUMAR) on ' + d(12) + '.',
      'Rs.3,330.00 has been credited to your account ending 5678 from VPA arjun@okhdfcbank (ARJUN AND FAMILY) on ' + d(12) + '.',
      'Rs.850.00 has been debited from your account ending 5678 to VPA shop@hdfcbank (JSB TRADERS) on ' + d(14) + '.'
    ].join('\n');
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
      '<h2>Received</h2><table><thead><tr><th>Item</th><th class="r">Amount</th></tr></thead><tbody>' +
      '<tr><td>Bookings fully paid</td><td class="r">' + paid.length + '</td></tr>' +
      '<tr><td>Guests</td><td class="r">' + countGuests(paid) + '</td></tr>' +
      '<tr><td>Advance received on unpaid bookings</td><td class="r">' + rupees(promisedAdvance()) + '</td></tr>' +
      '</tbody><tfoot><tr><td>Money received</td><td class="r">' + rupees(receivedTotal()) + '</td></tr></tfoot></table>' +
      '<h2>Promised</h2><table><thead><tr><th>Item</th><th class="r">Amount</th></tr></thead><tbody>' +
      '<tr><td>Bookings not fully paid yet</td><td class="r">' + promised.length + '</td></tr>' +
      '<tr><td>Agreed total</td><td class="r">' + rupees(promisedAgreed()) + '</td></tr>' +
      '<tr><td>Advance already received</td><td class="r">' + rupees(promisedAdvance()) + '</td></tr>' +
      '</tbody><tfoot><tr><td>Still to collect</td><td class="r">' + rupees(promisedToCollect()) + '</td></tr></tfoot></table>' +
      '<p class="foot">Received counts fully paid bookings at their agreed total, plus the advance already paid on bookings not yet fully paid. The advance inside a fully paid total is not added twice. Promised counts the rest of those bookings, less the advance.</p>';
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
    var received = receivedTotal();
    var s = state.sheet;
    var running = s ? s.netCosts : 0;
    var summary = '<div class="sum"><div><span>Received (paid totals + advances)</span><span>' + rupees(received) + '</span></div>' +
      '<div><span>Promised, still to collect</span><span>' + rupees(promisedToCollect()) + '</span></div>' +
      '<div><span>Running expenses</span><span>− ' + rupees(s ? s.runningExpenses : 0) + '</span></div>' +
      '<div><span>Salaries and wages</span><span>− ' + rupees(s ? s.salaries : 0) + '</span></div>' +
      '<div><span>Food and groceries (shown, not deducted in net)</span><span>' + rupees(s ? s.food || 0 : 0) + '</span></div>' +
      '<div><span>Assets (shown, not deducted in net)</span><span>' + rupees(s ? s.assets : 0) + '</span></div>' +
      '<div class="grand"><span>Net for the month</span><span>' + rupees(received - running) + '</span></div></div>';
    return header('Monthly statement', periodSub()) +
      '<h2>Summary</h2>' + summary +
      '<h2>Expenses</h2>' + expenseSummaryTable(s);
  }

  function bankDoc() {
    var t = bankTotals(state.alerts);
    var order = Object.keys(t.byCat).sort(function (a, b) { return t.byCat[b].amount - t.byCat[a].amount; });
    var catsTable = order.length
      ? '<table><thead><tr><th>Category</th><th class="r">Alerts</th><th class="r">Amount</th></tr></thead><tbody>' +
        order.map(function (id) {
          return '<tr><td>' + esc(CAT_LABEL[id] || id) + '</td><td class="r">' + t.byCat[id].n +
            '</td><td class="r">' + rupees(t.byCat[id].amount) + '</td></tr>';
        }).join('') +
        '</tbody><tfoot><tr><td>Total debits</td><td class="r">' + t.debits +
        '</td><td class="r">' + rupees(t.debitTotal) + '</td></tr></tfoot></table>'
      : '<p>No alerts pasted for this month.</p>';

    var alertsTable = state.alerts.length
      ? '<table><thead><tr><th>Date</th><th>Description</th><th>Type</th><th class="r">Amount</th><th>Category</th></tr></thead><tbody>' +
        state.alerts.map(function (a) {
          return '<tr><td>' + esc(a.date ? shortDate(a.date) : '—') + '</td><td>' + esc(a.merchant) + '</td><td>' +
            (a.direction === 'credit' ? 'Credit' : 'Debit') + '</td><td class="r">' + rupees(a.amount) + '</td><td>' +
            esc(CAT_LABEL[a.category] || a.category) + '</td></tr>';
        }).join('') +
        '</tbody></table>'
      : '';

    return header('Bank alerts', periodSub()) +
      '<h2>Spending by category</h2>' + catsTable +
      '<h2>Alerts</h2>' + alertsTable +
      '<p class="foot">Credited: ' + esc(rupees(t.creditTotal)) + '. Parsed from HDFC alert emails pasted by the owner. ' +
      'These category totals are for reference and do not change the expenses or net figures in the monthly accounts.</p>';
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
    var received = receivedTotal();
    var s = state.sheet;
    var lines = [
      'EKA Forest, ' + monthTitle(state.month),
      'Received: ' + rupees(received),
      'Promised to collect: ' + rupees(promisedToCollect()),
      'Expenses: ' + (s ? rupees(s.total) : 'not available'),
      'Net: ' + (s ? rupees(received - s.netCosts) : 'not available')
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

  /* ---------------- bank alerts ------------------------------------------ */
  function bankError(msg) {
    el.bankError.textContent = msg || '';
    el.bankError.hidden = !msg;
  }

  if (el.bankInput) el.bankInput.addEventListener('input', function () {
    state.alertText = el.bankInput.value;
    bankSave();
  });

  if (el.bankParse) el.bankParse.addEventListener('click', function () {
    state.alertText = el.bankInput.value;
    bankSave();
    bankParseText();
    var raw = state.alertText.trim();
    if (raw && !state.alerts.length) {
      bankError('No alerts found in that text. Each line should contain Rs. and say debited, credited, spent or withdrawn.');
    } else {
      bankError('');
    }
  });

  if (el.bankClear) el.bankClear.addEventListener('click', function () {
    state.alertText = '';
    state.alertOver = {};
    el.bankInput.value = '';
    bankError('');
    bankSave();
    bankParseText();
  });

  /* Correcting a category is remembered for this month in this browser. */
  if (el.bankRows) el.bankRows.addEventListener('change', function (e) {
    var sel = e.target;
    if (!sel || sel.tagName !== 'SELECT') return;
    var tr = sel.parentNode;
    while (tr && tr.tagName !== 'TR') tr = tr.parentNode;
    var i = tr ? +tr.getAttribute('data-i') : -1;
    var t = state.alerts[i];
    if (!t) return;
    state.alertOver[alertKey(t)] = sel.value;
    /* Unnamed HDFC lines are not a name worth learning from. */
    if (!/^HDFC (?:credit|debit)$/.test(t.merchant)) state.alertLearned[t.merchant] = sel.value;
    learnSave();
    bankSave();
    bankParseText();
  });

  if (el.dlBank) el.dlBank.addEventListener('click', function () { printDoc('Bank alerts ' + periodLabel(), bankDoc()); });

  /* ---------------- boot ------------------------------------------------- */
  (function boot() {
    el.month.value = currentMonth();
    setMonth(el.month.value);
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
