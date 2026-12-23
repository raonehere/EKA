# UPI payment block

The last page of the booking form shows the advance amount with a PhonePe UPI
QR code. Under the QR it shows the payee name **VIPIN E K**, and on mobile a
**Pay advance now** button opens a small app chooser: PhonePe, Google Pay, Paytm, BHIM, CRED or Amazon Pay. Android pins each choice to that app's package (plus "Any UPI app" for the system chooser); iOS uses each app's own URL scheme, because generic `upi://` links cannot pick an app there and may land in WhatsApp Pay.
The guest pays and uploads the payment screenshot (or PDF) right on that page.

There is no payment gateway. You verify each payment by hand and set the row to
`Confirmed` in Notion.

## Current payment account

- QR image: `assets/phonepe-qr.jpg`
- Payee name: `VIPIN E K`
- UPI ID: stored only in the Cloudflare Worker settings (`UPI_ID` / `UPI_NAME`), not committed to the repo
- The UPI ID is not shown on the booking page; the QR image and the payment link are both tied to the same PhonePe merchant account.

## What the page shows

- The advance due (₹1,000 for one guest, ₹2,000 for two or more).
- The PhonePe QR image (`assets/phonepe-qr.jpg`), with **VIPIN E K** under it.
- On mobile only, a **Pay advance now** button that opens an app chooser and
  launches the selected UPI app with the payee and amount pre-filled. On desktop
  the button is hidden because the guest scans the QR instead. The QR still
  works with any UPI app.
- On mobile, the confirmation is a single full-screen card with the QR, advance
  amount, **Pay advance now** button and upload form all visible together. Page
  scrolling is locked so everything fits on one screen.
- An inline upload form for the payment screenshot or PDF.

Large-group requests hide the QR and money block, because the price is checked
manually on WhatsApp first. Date changes and cancellations are handled on
WhatsApp or from the owner dashboard.

## Replacing the QR

If the payment account changes:

1. Put the new QR image at `assets/phonepe-qr.jpg` (square crop works best).
2. Update the payee name under the QR in `book/form/index.html`.
3. Update `UPI_ID` / `UPI_NAME` in the Cloudflare Worker settings (and in your
   local `.dev.vars` if you use it).
4. Update `docs/booking-setup.md` and bump the asset versions in
   `book/form/index.html` if needed.

The old QR library `assets/vendor/qrcode.min.js` is still in the repo but is no
longer used by the booking page.
