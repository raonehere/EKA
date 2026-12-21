# UPI payment block

The last page of the booking form shows the advance amount with a PhonePe UPI
QR code. Under the QR it shows the payee name **VIPIN E K**, and a **Pay
advance now** button opens the guest's UPI app with the amount filled in. The
guest pays and taps **Send screenshot on WhatsApp** to send proof of payment.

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
- A **Pay advance now** button that opens the guest's UPI app with the payee and
  amount pre-filled.
- The **Send screenshot on WhatsApp** button.
- A **Manage your booking** link (the private `/book/manage/` link) to upload a
  screenshot later, change dates or cancel.

Large-group requests hide the QR and money block, because the price is checked
manually on WhatsApp first. The private manage link is still shown.

On the manage page itself, the guest can upload or replace the payment
screenshot, move to other dates, or cancel. This works while payment is pending
or under review, as well as after confirmation.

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
