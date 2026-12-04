/* EKA Forest, staff & wages (owner only).
   Reads and writes the Worker's staff ledger. Preview mode uses sample data. */

(function () {
  'use strict';

  var cfg = window.EKA_BOOKING || {};
  var API = String(cfg.apiBase || '').replace(/\/$/, '');
  var DEMO = !API;
  var KEY_STORE = 'eka-owner-key';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = {
    gate: $('#gate'), gateForm: $('#gate-form'), gateKey: $('#gate-key'), gateError: $('#gate-error'),
    dash: $('#dash'), month: $('#staff-month'), refresh: $('#staff-refresh'),
    exportBtn: $('#staff-export'), importInput: $('#staff-import'), signout: $('#staff-signout'),
    range: $('#staff-range'), demo: $('#staff-demo'), loading: $('#staff-loading'),
    error: $('#staff-error'),
    insightsRows: $('#staff-insights-rows'),
    insPaid: $('#ins-paid'), insLeave: $('#ins-leave'), insBalance: $('#ins-balance'),
    workers: $('#staff-workers'), addWorker: $('#staff-add-worker'),
    entryTitle: $('#entry-title'), entryForm: $('#staff-entry-form'),
    entryId: $('#entry-id'), entryWorker: $('#entry-worker'), entryDate: $('#entry-date'),
    entryEnd: $('#entry-end'),
    entryType: $('#entry-type'), entryDays: $('#entry-days'),
    entryAmount: $('#entry-amount'),
    entrySave: $('#entry-save'), entryCancel: $('#entry-cancel'), entryHint: $('#entry-hint'),
    workerPanel: $('#worker-panel'), workerTitle: $('#worker-title'), workerForm: $('#worker-form'),
    workerId: $('#worker-id'), workerName: $('#worker-name'), workerRole: $('#worker-role'),
    workerPayType: $('#worker-pay-type'), workerRate: $('#worker-rate'), workerPhone: $('#worker-phone'),
    workerStart: $('#worker-start'), workerActive: $('#worker-active'),
    workerSave: $('#worker-save'), workerCancel: $('#worker-cancel'), workerHint: $('#worker-hint'),
    entries: $('#staff-entries'), entriesMore: $('#entries-more'),
    entriesNote: $('#entries-note'), entriesEmpty: $('#entries-empty'),
    pageLoading: $('#loading')
  };
  if (!el.dash) return;

  var state = { key: '', month: '', data: null, busy: false, showAllEntries: false, amountTouched: false };

  /* ---------------- helpers ---------------------------------------------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rupees(n) {
    n = Math.round(Number(n) || 0);
    return (n < 0 ? '−' : '') + '₹' + new Intl.NumberFormat('en-IN').format(Math.abs(n));
  }
  function todayISO() {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
  }
  function currentMonth() { return todayISO().slice(0, 7); }
  function daysInMonth(key) {
    var p = key.split('-').map(Number);
    return new Date(p[0], p[1], 0).getDate();
  }
  function rangeDays(start, end) {
    if (!start || !end) return 0;
    var a = Date.parse(start + 'T00:00:00Z');
    var b = Date.parse(end + 'T00:00:00Z');
    if (!isFinite(a) || !isFinite(b) || b < a) return 0;
    return Math.floor((b - a) / 86400000) + 1;
  }
  function shiftMonth(key, delta) {
    var p = key.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1 + delta, 1));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
  }
  function shortDate(iso) {
    var p = String(iso || '').split('-').map(Number);
    if (p.length !== 3 || !p[1] || !p[2]) return iso || '';
    return new Date(Date.UTC(p[0], p[1] - 1, p[2])).toLocaleDateString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
    });
  }
  function dateText(e) {
    if (!e.endDate || e.endDate === e.date) return shortDate(e.date);
    return shortDate(e.date) + ' – ' + shortDate(e.endDate);
  }
  function monthTitle(key) {
    var p = key.split('-').map(Number);
    return new Date(p[0], p[1] - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  }
  function typeLabel(type) {
    return { work: 'Worked', salary: 'Worked', extra: 'Worked', leave: 'Leave', advance: 'Payment', payment: 'Payment' }[type] || 'Worked';
  }
  function uiType(type) {
    if (type === 'leave' || type === 'payment') return type;
    if (type === 'advance') return 'payment';
    return 'work';
  }
  function payLabel(type) {
    return type === 'daily' ? 'Daily wage' : 'Monthly wage';
  }
  function rateLabel(w) {
    return rupees(w.rate) + (w.payType === 'daily' ? ' / day' : ' / month');
  }
  function findWorker(id) {
    return (state.data && state.data.workers || []).filter(function (w) { return String(w.id) === String(id); })[0] || null;
  }
  function findEntry(id) {
    return (state.data && state.data.entries || []).filter(function (e) { return String(e.id) === String(id); })[0] || null;
  }

  /* ---------------- API --------------------------------------------------- */
  function readJson(res) {
    return res.json().catch(function () { return {}; }).then(function (body) {
      if (res.status === 404) throw new Error('key');
      if (!res.ok) throw new Error(body.error || 'Request failed.');
      return body;
    });
  }
  function apiGet(path) {
    var sep = path.indexOf('?') >= 0 ? '&' : '?';
    return fetch(API + path + sep + 'k=' + encodeURIComponent(state.key), {
      headers: { accept: 'application/json' }
    }).then(readJson);
  }
  function apiPost(path, body) {
    return fetch(API + path + '?k=' + encodeURIComponent(state.key), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(readJson);
  }

  function setLoading(on) {
    el.loading.hidden = !on;
    if (el.pageLoading) el.pageLoading.hidden = !on;
  }
  function showError(msg) {
    el.error.textContent = msg || '';
    el.error.hidden = !msg;
  }
  function showGate(msg) {
    el.dash.hidden = true;
    el.gate.hidden = false;
    el.gateError.textContent = msg || '';
    el.gateKey.focus();
  }

  /* ---------------- loading ---------------------------------------------- */
  function load() {
    var key = el.month.value || currentMonth();
    state.month = key;
    showError('');
    el.range.textContent = 'Showing ' + monthTitle(key) + '.';
    el.demo.hidden = !DEMO;

    if (DEMO) {
      state.data = demoData(key);
      render();
      return;
    }

    setLoading(true);
    apiGet('/owner/staff?month=' + encodeURIComponent(key))
      .then(function (data) { state.data = data; render(); })
      .catch(function (err) {
        if (err.message === 'key') { showGate('That owner key was not accepted.'); return; }
        showError(err.message);
      })
      .then(function () { setLoading(false); });
  }

  /* ---------------- render ----------------------------------------------- */
  function render() {
    var data = state.data || { workers: [], entries: [], totals: {} };
    el.dash.hidden = false;
    el.gate.hidden = true;
    el.range.textContent = 'Showing ' + monthTitle(state.month) + ' · ' + data.workers.length + (data.workers.length === 1 ? ' worker' : ' workers');

    var t = data.totals || {};
    renderInsights(data.workers, t);
    renderWorkers(data.workers);
    fillWorkerSelect(data.workers);
    renderEntries(data.entries);
    el.entriesNote.textContent = data.entries.length
      ? data.entries.length + (data.entries.length === 1 ? ' entry' : ' entries') + ' in ' + monthTitle(state.month)
      : '';
    el.entriesEmpty.hidden = data.entries.length > 0;
  }

  function renderInsights(workers, totals) {
    el.insightsRows.innerHTML = '';
    if (!workers.length) {
      el.insightsRows.innerHTML = '<tr><td colspan="4" class="booktable__empty">No workers yet.</td></tr>';
    }
    var totalPaid = 0;
    var totalBalance = 0;
    workers.forEach(function (w) {
      var paid = typeof w.lifetimePaid === 'number' ? w.lifetimePaid : w.paid;
      var balance = typeof w.lifetimeBalance === 'number' ? w.lifetimeBalance : w.balance;
      totalPaid += paid;
      totalBalance += balance;
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td data-label="Name"><span class="cell__strong">' + esc(w.name) + '</span></td>' +
        '<td data-label="Paid" class="acc__num">' + rupees(paid) + '</td>' +
        '<td data-label="Leaves" class="acc__num">' + (w.leave || 0) + '</td>' +
        '<td data-label="Balance payment" class="acc__num' + (balance < 0 ? ' is-negative' : '') + '">' + rupees(balance) + '</td>';
      el.insightsRows.appendChild(tr);
    });
    el.insPaid.textContent = rupees(totalPaid);
    el.insLeave.textContent = String(totals.leave || 0);
    el.insBalance.textContent = rupees(totalBalance);
    el.insBalance.className = 'acc__num' + (totalBalance < 0 ? ' is-negative' : '');
  }

  function renderWorkers(workers) {
    el.workers.innerHTML = '';
    if (!workers.length) {
      el.workers.innerHTML = '<p class="panel__note">No workers yet. Add the first worker to start the ledger.</p>';
      return;
    }
    workers.forEach(function (w) {
      var allEarned = typeof w.lifetimeEarned === 'number' ? w.lifetimeEarned : w.earned;
      var allPaid = typeof w.lifetimePaid === 'number' ? w.lifetimePaid : w.paid;
      var allBalance = typeof w.lifetimeBalance === 'number' ? w.lifetimeBalance : w.balance;
      var earlierPaid = Math.round(allPaid - (w.paid || 0));
      var bits = [];
      if (w.earned) bits.push(rupees(w.earned) + ' earned');
      if (w.paid) bits.push(rupees(w.paid) + ' paid');
      if (w.entries) bits.push(rupees(w.balance) + ' month balance');
      if (w.days) bits.push(w.days + ' day' + (w.days === 1 ? '' : 's'));
      if (w.leave) bits.push(w.leave + ' leave');
      if (w.extra) bits.push(rupees(w.extra) + ' extra');
      var monthMeta = bits.length
        ? 'This month: ' + bits.join(' · ')
        : (w.entries ? 'Salary or payment only this month' : 'No entries this month');
      var card = document.createElement('article');
      card.className = 'staff-worker' + (w.active ? '' : ' staff-worker--inactive');
      card.innerHTML =
        '<div class="staff-worker__head">' +
          '<div><h3>' + esc(w.name) + '</h3><p class="staff-worker__role">' + esc(w.role || 'Worker') + '</p></div>' +
          '<span class="staff-worker__pay">' + payLabel(w.payType) + '</span>' +
        '</div>' +
        '<p class="staff-worker__rate">' + rateLabel(w) + '</p>' +
        '<div class="staff-worker__money">' +
          '<div><span>Earned</span><strong>' + rupees(allEarned) + '</strong></div>' +
          '<div><span>Paid</span><strong>' + rupees(allPaid) + '</strong></div>' +
          '<div><span>Balance</span><strong' + (allBalance < 0 ? ' class="is-negative"' : '') + '>' + rupees(allBalance) + '</strong></div>' +
        '</div>' +
        '<p class="staff-worker__meta">' + monthMeta + '</p>' +
        (earlierPaid > 0
          ? '<p class="staff-worker__meta">Earlier payments: ' + rupees(earlierPaid) + '</p>' : '') +
        '<div class="staff-worker__actions">' +
          '<button class="chipbtn" type="button" data-edit-worker="' + w.id + '">Edit</button>' +
          '<button class="chipbtn chipbtn--quiet" type="button" data-delete-worker="' + w.id + '">Delete</button>' +
        '</div>';
      el.workers.appendChild(card);
    });
  }

  function fillWorkerSelect(workers) {
    var current = el.entryWorker.value;
    var options = '<option value="">Choose a worker</option>';
    workers.forEach(function (w) {
      options += '<option value="' + w.id + '">' + esc(w.name) + (w.active ? '' : ' (inactive)') + '</option>';
    });
    el.entryWorker.innerHTML = options;
    if (current) el.entryWorker.value = current;
  }

  function renderEntries(entries) {
    el.entries.innerHTML = '';
    var shown = state.showAllEntries ? entries : entries.slice(0, 5);
    shown.forEach(function (e) {
      var whenText = e.days ? e.days + ' day' + (e.days === 1 ? '' : 's') : '—';
      var tr = document.createElement('tr');
      var actions = e.auto
        ? '<td class="cell__actions"><span class="panel__note">Auto</span></td>'
        : '<td class="cell__actions"><button class="chipbtn" type="button" data-edit-entry="' + e.id + '">Edit</button>' +
          '<button class="chipbtn chipbtn--quiet" type="button" data-delete-entry="' + e.id + '">Delete</button></td>';
      tr.innerHTML =
        '<td data-label="Date">' + esc(dateText(e)) + '</td>' +
        '<td data-label="Worker"><span class="cell__strong">' + esc(e.worker) + '</span></td>' +
        '<td data-label="Type"><span class="chip chip--staff-' + esc(uiType(e.type)) + '">' + typeLabel(e.type) + '</span></td>' +
        '<td data-label="Days">' + whenText + '</td>' +
        '<td data-label="Amount" class="acc__num">' + rupees(e.amount) + '</td>' +
        actions;
      el.entries.appendChild(tr);
    });
    el.entriesMore.hidden = entries.length <= 5;
    el.entriesMore.textContent = state.showAllEntries ? 'Show fewer' : 'Show all ' + entries.length + ' entries';
  }

  /* ---------------- entry form -------------------------------------------- */
  function dateRangeText() {
    var start = el.entryDate.value;
    var end = el.entryEnd.value;
    if (!start || !end || end < start) return '';
    return shortDate(start) + ' – ' + shortDate(end);
  }

  function syncDateRange() {
    var type = el.entryType.value;
    var start = el.entryDate.value;
    var end = el.entryEnd.value;
    if ((type === 'work' || type === 'leave') && start && end && end >= start) {
      var span = rangeDays(start, end);
      if (span) el.entryDays.value = String(span);
    }
  }

  function suggestAmount() {
    var w = findWorker(el.entryWorker.value);
    if (!w) {
      el.entryHint.textContent = 'Choose a worker to see the suggested amount.';
      return;
    }
    var type = el.entryType.value;
    var days = num(el.entryDays.value);
    var range = dateRangeText();
    var month = String(el.entryDate.value || todayISO()).slice(0, 7);
    var already = false;
    if (type === 'work' && w.payType !== 'daily' && state.data && state.data.entries) {
      already = state.data.entries.some(function (e) {
        return !e.auto && String(e.workerId) === String(w.id) &&
          String(e.date).slice(0, 7) === month &&
          (e.type === 'salary' || (e.type === 'work' && Number(e.amount) > 0)) &&
          String(e.id) !== String(el.entryId.value);
      });
    }
    var amount = 0;
    if (type === 'work') amount = Math.round(w.payType === 'daily' ? days * w.rate : (already ? 0 : w.rate));
    if (!state.amountTouched) el.entryAmount.value = amount ? amount : '';
    if (state.amountTouched && type !== 'payment') {
      el.entryHint.textContent = 'Using the amount you entered.';
    } else if (type === 'work' && w.payType === 'daily') {
      el.entryHint.textContent = 'Daily rate ' + rupees(w.rate) + ' × ' + days + ' day' + (days === 1 ? '' : 's') +
        (range ? ' (' + range + ')' : '') + '.';
    } else if (type === 'work') {
      el.entryHint.textContent = already
        ? 'Monthly wage already added for this month; this row only records days.'
        : 'Monthly wage ' + rupees(w.rate) + ' for the month' + (range ? ' (' + range + ')' : '') + '.';
    } else if (type === 'leave') {
      el.entryHint.textContent = 'Leave is counted in days' + (range ? ' (' + range + ')' : '') +
        '; amount stays empty unless it is paid leave.';
    } else {
      el.entryHint.textContent = 'Enter the amount paid.';
    }
  }

  function resetEntryForm() {
    state.amountTouched = false;
    el.entryId.value = '';
    el.entryDate.value = todayISO();
    el.entryEnd.value = '';
    el.entryType.value = 'work';
    el.entryDays.value = '1';
    el.entryAmount.value = '';
    el.entryTitle.textContent = 'Add entry';
    el.entrySave.textContent = 'Save entry';
    el.entryCancel.hidden = true;
    suggestAmount();
  }

  function editEntry(id) {
    var e = findEntry(id);
    if (!e) return;
    el.entryId.value = e.id;
    el.entryWorker.value = e.workerId;
    el.entryDate.value = e.date;
    el.entryEnd.value = e.endDate || '';
    el.entryType.value = uiType(e.type);
    el.entryDays.value = e.days || 0;
    el.entryAmount.value = e.amount || '';
    state.amountTouched = true;
    el.entryTitle.textContent = 'Edit entry';
    el.entrySave.textContent = 'Update entry';
    el.entryCancel.hidden = false;
    el.entryHint.textContent = 'Editing an existing entry.';
    el.entryForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function saveEntry(e) {
    e.preventDefault();
    syncDateRange();
    var payload = {
      id: el.entryId.value || '',
      workerId: el.entryWorker.value || '',
      date: el.entryDate.value || todayISO(),
      endDate: el.entryEnd.value || '',
      type: el.entryType.value,
      days: num(el.entryDays.value),
      hours: 0,
      amount: el.entryAmount.value === '' ? 0 : Math.round(num(el.entryAmount.value))
    };
    if (!payload.workerId) { window.alert('Choose a worker first.'); return; }
    var worker = findWorker(payload.workerId);
    if ((payload.type === 'work' || payload.type === 'leave') && payload.endDate && payload.endDate < payload.date) {
      window.alert('The To date cannot be before the From date.'); return;
    }
    if (payload.type === 'work' && !payload.days && worker && worker.payType === 'daily') {
      window.alert('Enter the number of days worked.'); return;
    }
    if (payload.type === 'payment' && !payload.amount) {
      window.alert('Enter the amount paid.'); return;
    }

    if (DEMO) {
      applyDemoEntry(payload);
      resetEntryForm();
      render();
      return;
    }

    el.entrySave.disabled = true;
    apiPost('/owner/staff/entry', payload)
      .then(function () { resetEntryForm(); return load(); })
      .catch(function (err) { window.alert(err.message); })
      .then(function () { el.entrySave.disabled = false; });
  }

  /* ---------------- worker form ------------------------------------------- */
  function openWorker(w) {
    el.workerPanel.hidden = false;
    el.workerId.value = w ? w.id : '';
    el.workerName.value = w ? w.name : '';
    el.workerRole.value = w ? w.role : '';
    el.workerPayType.value = w && w.payType === 'daily' ? 'daily' : (w ? 'monthly' : 'daily');
    el.workerRate.value = w ? w.rate : '';
    el.workerPhone.value = w ? w.phone : '';
    el.workerStart.value = w ? w.startDate : '';
    el.workerActive.checked = w ? !!w.active : true;
    el.workerTitle.textContent = w ? 'Edit worker' : 'Add worker';
    el.workerCancel.hidden = false;
    el.workerHint.textContent = w ? 'Editing ' + w.name + '.' : 'Daily wage workers use a daily rate; salaried and monthly workers use a monthly rate.';
    el.workerPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function resetWorkerForm() {
    el.workerPanel.hidden = true;
    el.workerId.value = '';
    el.workerName.value = '';
    el.workerRole.value = '';
    el.workerPayType.value = 'daily';
    el.workerRate.value = '';
    el.workerPhone.value = '';
    el.workerStart.value = '';
    el.workerActive.checked = true;
    el.workerTitle.textContent = 'Add worker';
    el.workerCancel.hidden = true;
    el.workerHint.textContent = '';
  }

  function saveWorker(e) {
    e.preventDefault();
    var payload = {
      id: el.workerId.value || '',
      name: el.workerName.value.trim(),
      role: el.workerRole.value.trim(),
      payType: el.workerPayType.value,
      rate: Math.round(num(el.workerRate.value)),
      phone: el.workerPhone.value.trim(),
      active: el.workerActive.checked,
      startDate: el.workerStart.value
    };
    if (!payload.name) { window.alert('Enter the worker name.'); return; }

    if (DEMO) {
      applyDemoWorker(payload);
      resetWorkerForm();
      render();
      return;
    }

    el.workerSave.disabled = true;
    apiPost('/owner/staff/worker', payload)
      .then(function () { resetWorkerForm(); return load(); })
      .catch(function (err) { window.alert(err.message); })
      .then(function () { el.workerSave.disabled = false; });
  }

  /* ---------------- delete ------------------------------------------------ */
  function deleteWorker(id) {
    var w = findWorker(id);
    if (!w) return;
    if (!window.confirm('Delete ' + w.name + ' and all their entries? This cannot be undone.')) return;

    if (DEMO) {
      state.data.workers = state.data.workers.filter(function (x) { return String(x.id) !== String(id); });
      state.data.entries = state.data.entries.filter(function (x) { return String(x.workerId) !== String(id); });
      recalcDemo(state.data);
      render();
      return;
    }

    apiPost('/owner/staff/delete', { kind: 'worker', id: id })
      .then(load)
      .catch(function (err) { window.alert(err.message); });
  }

  function deleteEntry(id) {
    if (!window.confirm('Delete this entry?')) return;

    if (DEMO) {
      state.data.entries = state.data.entries.filter(function (x) { return String(x.id) !== String(id); });
      recalcDemo(state.data);
      render();
      return;
    }

    apiPost('/owner/staff/delete', { kind: 'entry', id: id })
      .then(load)
      .catch(function (err) { window.alert(err.message); });
  }

  /* ---------------- CSV --------------------------------------------------- */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function downloadCsv(name, rows) {
    var csv = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  }

  function exportCsv() {
    var data = state.data || { workers: [], entries: [] };
    var rows = [['worker', 'pay_type', 'role', 'rate', 'date', 'end_date', 'type', 'days', 'hours', 'amount', 'note']];
    data.workers.forEach(function (w) {
      var entries = data.entries.filter(function (e) {
        return !e.auto && String(e.workerId) === String(w.id);
      });
      if (!entries.length) {
        rows.push([w.name, w.payType, w.role, w.rate, '', '', '', '', '', '', w.notes]);
        return;
      }
      entries.forEach(function (e) {
        rows.push([w.name, w.payType, w.role, w.rate, e.date, e.endDate || '', e.type, e.days, e.hours, e.amount, e.note]);
      });
    });
    downloadCsv('eka-staff-' + state.month + '.csv', rows);
  }

  function parseCsvRows(text) {
    var rows = [], row = [], field = '', quoted = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"') {
        quoted = true;
      } else if (c === ',') {
        row.push(field); field = '';
      } else if (c === '\n') {
        row.push(field); rows.push(row); row = []; field = '';
      } else if (c !== '\r') {
        field += c;
      }
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function normHeader(h) {
    return String(h || '').replace(/^\ufeff/, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function pick(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v != null && String(v).trim() !== '') return String(v).trim();
    }
    return '';
  }

  function payTypeOf(v) {
    var s = String(v || '').toLowerCase();
    if (s.indexOf('daily') >= 0 || s === 'day') return 'daily';
    if (s.indexOf('salar') >= 0) return 'salaried';
    if (s.indexOf('month') >= 0) return 'monthly';
    return 'daily';
  }

  function entryTypeOf(v) {
    var s = String(v || '').toLowerCase();
    if (s.indexOf('advance') >= 0 || s === 'adv') return 'advance';
    if (s.indexOf('payment') >= 0 || s === 'paid' || s.indexOf('payout') >= 0) return 'payment';
    if (s.indexOf('leave') >= 0 || s.indexOf('holiday') >= 0 || s.indexOf('absent') >= 0) return 'leave';
    if (s.indexOf('extra') >= 0 || s.indexOf('overtime') >= 0 || s.indexOf('bonus') >= 0) return 'extra';
    if (s.indexOf('salary') >= 0 || s.indexOf('payroll') >= 0) return 'salary';
    return 'work';
  }

  function activeOf(v) {
    var s = String(v || '').toLowerCase();
    return !(s === 'no' || s === 'false' || s === '0' || s === 'inactive');
  }

  function parseCsv(text) {
    var rows = parseCsvRows(text);
    if (rows.length < 2) return { workers: [], entries: [] };
    var headers = rows[0].map(normHeader);
    var out = { workers: [], entries: [] };
    var byName = {};

    for (var i = 1; i < rows.length; i++) {
      var cells = rows[i];
      if (!cells.join('').trim()) continue;
      var obj = {};
      headers.forEach(function (h, j) {
        if (h) obj[h] = String(cells[j] == null ? '' : cells[j]).trim();
      });

      var name = pick(obj, ['worker', 'name', 'employee', 'employee name', 'staff']);
      if (!name) continue;

      var hasDate = !!(obj['date'] || obj['work date'] || obj['day']);
      var rawEntryType = pick(obj, ['entry type', 'entrytype', 'type', 'transaction', 'transaction type']);
      var rawPayType = pick(obj, ['pay type', 'paytype', 'wage type', 'type of pay', 'salary type']);
      if (!rawPayType && !hasDate) rawPayType = rawEntryType;

      var rate = num(pick(obj, ['rate', 'salary', 'wage', 'daily rate', 'monthly salary']));
      var key = name.toLowerCase();
      var w = byName[key];
      if (!w) {
        w = {
          name: name,
          payType: payTypeOf(rawPayType || 'daily'),
          role: pick(obj, ['role', 'designation', 'job']),
          rate: rate,
          phone: pick(obj, ['phone', 'mobile']),
          active: activeOf(pick(obj, ['active', 'status'])),
          startDate: pick(obj, ['start date', 'joining date', 'date of joining']),
          notes: pick(obj, ['worker notes'])
        };
        byName[key] = w;
        out.workers.push(w);
      } else {
        if (rate) w.rate = rate;
        if (rawPayType) w.payType = payTypeOf(rawPayType);
        if (!w.role) w.role = pick(obj, ['role', 'designation', 'job']);
        if (!w.phone) w.phone = pick(obj, ['phone', 'mobile']);
      }

      if (hasDate || rawEntryType) {
        out.entries.push({
          worker: name,
          date: pick(obj, ['date', 'work date', 'day']),
          endDate: pick(obj, ['end date', 'end', 'to date', 'to']),
          type: entryTypeOf(rawEntryType || 'work'),
          days: num(pick(obj, ['days', 'day count', 'qty', 'quantity'])),
          hours: num(pick(obj, ['hours', 'hrs'])),
          amount: num(pick(obj, ['amount', 'total', 'paid', 'payment', 'value'])),
          note: pick(obj, ['note', 'notes', 'description', 'remark', 'remarks'])
        });
      }
    }

    return out;
  }

  function importCsv(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var parsed = parseCsv(String(reader.result || ''));
      if (!parsed.workers.length && !parsed.entries.length) {
        window.alert('No rows found. Use the column names shown in the export file.');
        return;
      }
      if (!window.confirm('Import ' + parsed.workers.length + ' workers and ' + parsed.entries.length + ' entries?')) return;

      if (DEMO) {
        mergeDemo(parsed);
        return;
      }

      apiPost('/owner/staff/import', parsed)
        .then(function (res) {
          window.alert('Imported ' + res.workers + ' workers and ' + res.entries + ' entries.' +
            (res.skipped ? ' Skipped ' + res.skipped + ' rows.' : ''));
          load();
        })
        .catch(function (err) { window.alert(err.message); });
    };
    reader.readAsText(file);
  }

  /* ---------------- demo -------------------------------------------------- */
  function recalcDemo(data) {
    var month = data.month || currentMonth();
    var through = month;
    data.entries = data.entries.filter(function (e) { return !e.auto; });

    var salaryMonths = {};
    data.entries.forEach(function (e) {
      var paidMonth = e.type === 'salary' || (e.type === 'work' && Number(e.amount) > 0);
      if (paidMonth) salaryMonths[e.workerId + '|' + String(e.date).slice(0, 7)] = true;
    });
    data.workers.forEach(function (w) {
      if (w.payType === 'daily' || !w.rate) return;
      var start = w.startDate ? String(w.startDate).slice(0, 7) : '';
      if (!start) {
        data.entries.forEach(function (e) {
          if (String(e.workerId) !== String(w.id)) return;
          var m = String(e.date).slice(0, 7);
          if (m && (!start || m < start)) start = m;
        });
      }
      if (!start) start = month;
      var m = start;
      for (var guard = 0; m <= through && guard < 240; guard++) {
        if (!salaryMonths[w.id + '|' + m]) {
          data.entries.push({
            id: 'auto-salary-' + w.id + '-' + m, workerId: w.id, date: m + '-01',
            endDate: '', type: 'salary', days: 0, hours: 0, amount: w.rate, note: '', auto: true
          });
        }
        m = shiftMonth(m, 1);
      }
    });

    var byId = {};
    data.workers.forEach(function (w) {
      w.earned = 0; w.paid = 0; w.balance = 0;
      w.lifetimeEarned = 0; w.lifetimePaid = 0; w.lifetimeBalance = 0;
      w.days = 0; w.leave = 0; w.extra = 0; w.entries = 0;
      byId[w.id] = w;
    });
    data.entries.forEach(function (e) {
      var w = byId[e.workerId];
      if (!w) return;
      e.worker = w.name;
      w.entries++;
      if (e.type === 'advance' || e.type === 'payment') {
        w.paid += e.amount;
      } else {
        w.earned += e.amount;
        if (e.type === 'work') w.days += e.days;
        if (e.type === 'leave') w.leave += e.days;
        if (e.type === 'extra') w.extra += e.amount;
      }
    });
    var running = {};
    data.entries.slice().sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id));
    }).forEach(function (e) {
      if (!byId[e.workerId]) return;
      var paid = e.type === 'advance' || e.type === 'payment';
      running[e.workerId] = (running[e.workerId] || 0) + (paid ? -e.amount : e.amount);
      e.balance = running[e.workerId];
    });
    data.workers.forEach(function (w) {
      w.balance = w.earned - w.paid;
      w.lifetimeEarned = w.earned;
      w.lifetimePaid = w.paid;
      w.lifetimeBalance = w.balance;
    });
    data.entries.sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id));
    });
    data.totals = data.workers.reduce(function (t, w) {
      t.workers++;
      if (w.active) t.active++;
      t.earned += w.earned; t.paid += w.paid; t.lifetimePaid += w.lifetimePaid; t.balance += w.balance;
      t.lifetimeBalance += w.lifetimeBalance;
      t.days += w.days; t.leave += w.leave; t.extra += w.extra;
      return t;
    }, { workers: 0, active: 0, earned: 0, paid: 0, lifetimePaid: 0, balance: 0, lifetimeBalance: 0, days: 0, leave: 0, extra: 0 });
    return data;
  }

  function demoData(key) {
    var month = key || currentMonth();
    var max = daysInMonth(month);
    var day = function (n) { return month + '-' + pad(Math.min(n, max)); };
    var workers = [
      { id: 1, name: 'Ramesh', role: 'Cook', payType: 'daily', rate: 800, phone: '', active: true, startDate: '', notes: '' },
      { id: 2, name: 'Meena', role: 'Manager', payType: 'monthly', rate: 18000, phone: '', active: true, startDate: '', notes: '' },
      { id: 3, name: 'Suresh', role: 'Gardener', payType: 'daily', rate: 700, phone: '', active: true, startDate: '', notes: '' },
      { id: 4, name: 'Lakshmi', role: 'Cleaning', payType: 'monthly', rate: 12000, phone: '', active: true, startDate: '', notes: '' }
    ];
    var entries = [
      { id: 1, workerId: 1, date: day(1), type: 'work', days: 1, amount: 800, note: 'Morning shift' },
      { id: 2, workerId: 1, date: day(2), type: 'work', days: 1, amount: 800, note: '' },
      { id: 3, workerId: 1, date: day(3), type: 'work', days: 1, amount: 800, note: '' },
      { id: 5, workerId: 1, date: day(4), type: 'payment', days: 0, amount: 500, note: 'Paid weekly' },
      { id: 7, workerId: 2, date: day(5), type: 'payment', days: 0, amount: 10000, note: 'Bank transfer' },
      { id: 8, workerId: 3, date: day(1), endDate: day(4), type: 'work', days: 4, amount: 2800, note: 'Four days, not paid yet' },
      { id: 12, workerId: 3, date: day(6), type: 'leave', days: 1, amount: 0, note: 'Family function' },
      { id: 14, workerId: 4, date: day(5), type: 'payment', days: 0, amount: 12000, note: 'Paid in full' }
    ];
    return recalcDemo({ month: month, label: monthTitle(month), workers: workers, entries: entries });
  }

  function applyDemoWorker(payload) {
    var existing = payload.id ? findWorker(payload.id) : null;
    if (!existing) {
      existing = state.data.workers.filter(function (w) { return w.name.toLowerCase() === payload.name.toLowerCase(); })[0];
    }
    if (existing) {
      Object.keys(payload).forEach(function (k) { if (k !== 'id') existing[k] = payload[k]; });
    } else {
      var id = state.data.workers.reduce(function (n, w) { return Math.max(n, w.id); }, 0) + 1;
      state.data.workers.push({
        id: id, name: payload.name, role: payload.role, payType: payload.payType, rate: payload.rate,
        phone: payload.phone, active: payload.active, startDate: payload.startDate, notes: payload.notes
      });
    }
    recalcDemo(state.data);
  }

  function applyDemoEntry(payload) {
    var worker = findWorker(payload.workerId);
    if (worker && !payload.amount) {
      if (payload.type === 'work') {
        payload.amount = Math.round(worker.payType === 'daily' ? payload.days * worker.rate : worker.rate);
      }
    }
    if (payload.id) {
      var e = findEntry(payload.id);
      if (e) Object.keys(payload).forEach(function (k) { if (k !== 'id') e[k] = payload[k]; });
    } else {
      var id = state.data.entries.reduce(function (n, x) { return Math.max(n, x.id); }, 0) + 1;
      state.data.entries.push({
        id: id, workerId: payload.workerId, date: payload.date, endDate: payload.endDate || '',
        type: payload.type, days: payload.days, hours: payload.hours, amount: payload.amount, note: payload.note
      });
    }
    recalcDemo(state.data);
  }

  function mergeDemo(parsed) {
    var byName = {};
    state.data.workers.forEach(function (w) { byName[w.name.toLowerCase()] = w; });
    parsed.workers.forEach(function (w) {
      var existing = byName[w.name.toLowerCase()];
      if (existing) {
        existing.role = w.role || existing.role;
        existing.payType = w.payType || existing.payType;
        existing.rate = w.rate || existing.rate;
        existing.phone = w.phone || existing.phone;
        existing.active = w.active;
        existing.startDate = w.startDate || existing.startDate;
        existing.notes = w.notes || existing.notes;
      } else {
        var id = state.data.workers.reduce(function (n, x) { return Math.max(n, x.id); }, 0) + 1;
        var created = {
          id: id, name: w.name, role: w.role, payType: w.payType, rate: w.rate,
          phone: w.phone, active: w.active, startDate: w.startDate, notes: w.notes
        };
        state.data.workers.push(created);
        byName[w.name.toLowerCase()] = created;
      }
    });
    parsed.entries.forEach(function (e) {
      var w = byName[String(e.worker || '').toLowerCase()];
      if (!w) return;
      var id = state.data.entries.reduce(function (n, x) { return Math.max(n, x.id); }, 0) + 1;
      state.data.entries.push({
        id: id, workerId: w.id, date: e.date || todayISO(), endDate: e.endDate || '',
        type: e.type || 'work', days: e.days || 0, hours: e.hours || 0, amount: e.amount || 0, note: e.note || ''
      });
    });
    recalcDemo(state.data);
    render();
  }

  /* ---------------- events ------------------------------------------------ */
  el.month.addEventListener('change', load);
  el.refresh.addEventListener('click', load);
  el.exportBtn.addEventListener('click', exportCsv);
  el.importInput.addEventListener('change', function () {
    var file = this.files && this.files[0];
    if (file) importCsv(file);
    this.value = '';
  });
  el.signout.addEventListener('click', function () {
    try { localStorage.removeItem(KEY_STORE); } catch (err) {}
    state.key = '';
    showGate('');
  });

  el.gateForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var key = el.gateKey.value.trim();
    if (!key) { el.gateError.textContent = 'Paste your owner key first.'; return; }
    state.key = key;
    try { localStorage.setItem(KEY_STORE, key); } catch (err) {}
    load();
  });

  el.addWorker.addEventListener('click', function () { openWorker(null); });
  el.workerCancel.addEventListener('click', resetWorkerForm);
  el.workerForm.addEventListener('submit', saveWorker);
  el.entryForm.addEventListener('submit', saveEntry);
  el.entryCancel.addEventListener('click', resetEntryForm);
  el.entriesMore.addEventListener('click', function () {
    state.showAllEntries = !state.showAllEntries;
    renderEntries(state.data ? state.data.entries : []);
  });

  el.entryWorker.addEventListener('change', suggestAmount);
  el.entryType.addEventListener('change', function () { syncDateRange(); suggestAmount(); });
  el.entryDate.addEventListener('input', function () { syncDateRange(); suggestAmount(); });
  el.entryEnd.addEventListener('input', function () { syncDateRange(); suggestAmount(); });
  el.entryDays.addEventListener('input', suggestAmount);
  el.entryAmount.addEventListener('input', function () { state.amountTouched = true; suggestAmount(); });

  el.workers.addEventListener('click', function (e) {
    var edit = e.target.closest('button[data-edit-worker]');
    if (edit) { openWorker(findWorker(edit.getAttribute('data-edit-worker'))); return; }
    var del = e.target.closest('button[data-delete-worker]');
    if (del) deleteWorker(del.getAttribute('data-delete-worker'));
  });

  el.entries.addEventListener('click', function (e) {
    var edit = e.target.closest('button[data-edit-entry]');
    if (edit) { editEntry(edit.getAttribute('data-edit-entry')); return; }
    var del = e.target.closest('button[data-delete-entry]');
    if (del) deleteEntry(del.getAttribute('data-delete-entry'));
  });

  /* ---------------- boot -------------------------------------------------- */
  (function boot() {
    el.month.value = currentMonth();
    resetEntryForm();
    var fromUrl = new URLSearchParams(location.search).get('k');
    if (fromUrl) {
      state.key = fromUrl;
      try { localStorage.setItem(KEY_STORE, fromUrl); } catch (e) {}
    }
    if (DEMO) { load(); return; }
    state.key = state.key || localStorage.getItem(KEY_STORE) || '';
    if (!state.key) { showGate(''); return; }
    load();
  })();
})();
