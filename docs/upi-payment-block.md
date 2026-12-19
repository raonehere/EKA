# UPI payment block (saved for later)

The last page of the booking form used to show the advance amount with a UPI QR
code and the UPI ID. That block is hidden for now. Everything needed to bring it
back is saved here.

The UPI ID itself is still stored in two places, no change needed:

- `assets/booking-config.js` → `upi: { id: 'eka.82200883@hdfcbank', name: 'EKA' }`
- Cloudflare Worker secret `UPI_ID` (and `UPI_NAME`), see `docs/booking-setup.md`

The QR library is still in the repo: `assets/vendor/qrcode.min.js`.

## What was removed

### 1. Script tag in `book/form/index.html`

Add back before `book.js`:

```html
<script src="../../assets/vendor/qrcode.min.js" defer></script>
```

### 2. Markup in `book/form/index.html`

Replace the `<div class="paynow__due" id="paynow-due">…</div>` block with:

```html
<div class="paynow__grid" id="paynow-grid">
  <div class="paynow__qrbox">
    <div class="paynow__qr" id="pay-qr" aria-label="UPI QR code for the advance"></div>
    <p class="paynow__qrnote">Scan with GPay, PhonePe, Paytm or any UPI app</p>
  </div>

  <div class="paynow__meta">
    <p class="paynow__label">Advance due now</p>
    <p class="paynow__amount" id="pay-amount"></p>
    <a class="btn paynow__app" id="pay-app" href="#" hidden>Open UPI app</a>

    <p class="paynow__label">UPI ID</p>
    <p class="paynow__upi">
      <code id="pay-upi-id"></code>
      <button class="linkbtn" type="button" id="pay-copy">Copy</button>
    </p>
  </div>
</div>
```

### 3. CSS in `assets/book.css`

Add back, and remove the `.paynow__due` rules:

```css
.paynow__grid{
  display:grid;grid-template-columns:190px minmax(0,1fr);gap:22px;align-items:start;
  padding:18px 0;border-top:1px solid rgba(101,67,48,.2);border-bottom:1px solid rgba(101,67,48,.2);
}
.paynow__grid[hidden]{display:none}
.paynow__qrbox{text-align:center}
.paynow__qr{
  width:190px;height:190px;margin:0 auto;padding:10px;
  background:#fff;border:1px solid rgba(101,67,48,.3);border-radius:14px;
  display:grid;place-items:center;
}
.paynow__qr svg{width:100%;height:100%;display:block}
.paynow__qrfallback{margin:0;font-size:11.5px;line-height:16px;color:var(--text)}
.paynow__qrnote{margin:8px 0 0;font-size:11px;line-height:16px;opacity:.7}

.paynow__meta{min-width:0}
.paynow__label{
  margin:0;font:400 10px/1.4 var(--f-head);letter-spacing:.16em;
  text-transform:uppercase;opacity:.6;
}
.paynow__amount{margin:2px 0 14px;font:400 30px/1.1 var(--f-head);letter-spacing:.04em;color:var(--brown)}
.paynow__upi{margin:4px 0 14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.paynow__upi code{
  font:400 15px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;
  background:rgba(101,67,48,.1);padding:4px 8px;border-radius:6px;word-break:break-all;
}
.paynow__upi .linkbtn{font-size:12px}
.paynow__app{
  display:block;width:100%;margin:0 0 16px;text-align:center;text-decoration:none;
  font-family:var(--f-head);font-weight:300;font-size:17px;line-height:42px;
  letter-spacing:.12em;text-transform:uppercase;padding:0 18px;
}
.paynow__app[hidden]{display:none}

@media (max-width:640px){
  .paynow__grid{grid-template-columns:1fr;gap:18px}
  .paynow__meta{order:1}
  .paynow__qrbox{order:2}
  .paynow__qr{width:170px;height:170px}
  .paynow__upi code{font-size:13px}
}
```

### 4. JS in `assets/book.js`

Add these helpers back near the payment section:

```js
function upiId() {
  var o = state.order && state.order.upi;
  return (o && o.id) || (cfg.upi && cfg.upi.id) || '';
}
function upiName() {
  var o = state.order && state.order.upi;
  return (o && o.name) || (cfg.upi && cfg.upi.name) || 'EKA';
}
function upiLinkFor(reference) {
  var id = upiId();
  if (!id) return '';
  return 'upi://pay?' + [
    'pa=' + encodeURIComponent(id),
    'pn=' + encodeURIComponent(upiName()),
    'am=' + advanceDue(),
    'cu=INR',
    'tn=' + encodeURIComponent('EKA Forest advance ' + reference)
  ].join('&');
}
function renderQr(link) {
  if (!el.payQr) return;
  if (!link || !window.qrcode) {
    el.payQr.innerHTML = '<p class="paynow__qrfallback">Scanning is not available, pay to the UPI ID instead.</p>';
    return;
  }
  try {
    var qr = window.qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    el.payQr.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch (e) {
    el.payQr.innerHTML = '<p class="paynow__qrfallback">Scanning is not available, pay to the UPI ID instead.</p>';
  }
}
```

Element refs to add back in `var el = { … }`:

```js
paynowGrid: $('#paynow-grid'),
payApp: $('#pay-app'),
payUpi: $('#pay-upi-id'),
payCopy: $('#pay-copy'),
payQr: $('#pay-qr'),
```

In `showBooked()`:

- Large group branch: `el.paynowGrid.hidden = true;`
- Normal branch: replace the `paynow__due` / lead copy with:

```js
el.paynowTitle.textContent = 'Pay the advance by UPI';
el.paynowLead.textContent = state.visitType === 'event'
  ? "Scan the QR or use the UPI ID, then send us the payment screenshot on WhatsApp. We'll confirm your dates, the total for your group and the balance after your advance on WhatsApp."
  : "Scan the QR or use the UPI ID, then send us the payment screenshot on WhatsApp. We check it by hand and confirm your dates.";
el.paynowGrid.hidden = false;
el.payAmount.textContent = rupees(advanceDue());
el.payApp.href = upiLinkFor(order.reference) || '#';
el.payApp.hidden = DEMO || !upiLinkFor(order.reference);
el.payUpi.textContent = upiId() || 'not set';
el.payCopy.hidden = !upiId();
renderQr(upiLinkFor(order.reference));
```

And add the copy handler back before `boot()`:

```js
if (el.payCopy) {
  el.payCopy.addEventListener('click', function () {
    var id = upiId();
    if (!id) return;
    var done = function () {
      el.payCopy.textContent = 'Copied';
      setTimeout(function () { el.payCopy.textContent = 'Copy'; }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(id).then(done, function () { el.payCopy.textContent = 'Select the ID'; });
    } else {
      el.payCopy.textContent = 'Select the ID';
    }
  });
}
```

`demoOrder()` should include `upi: { id: …, name: …, link: '' }` again if needed.

Bump the `book.css` / `book.js` query-string versions in `book/form/index.html`
after restoring.
