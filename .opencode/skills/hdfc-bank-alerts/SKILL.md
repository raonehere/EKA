---
name: HDFC bank alerts to owner accounts
description: Read HDFC transaction alert emails from the Gmail label in the in-app browser and write them into the EKA owner Accounts page (panel 3, Bank alerts) for a chosen month, with spending categories.
---

# HDFC bank alerts → owner Accounts

Use this when the owner says "read the bank alerts", "fill in November", "update
the accounts from Gmail", or asks how much was spent by category.

The panel is **read only** with respect to the business: it never changes sales,
expenses, receipts or net. It only adds a view of bank transactions.

## Where things are

| Thing | Value |
|---|---|
| Panel | `https://ekaforest.com/owner/accounts/` → section `#bank-panel`, "3. Bank alerts — from HDFC emails" |
| Gmail | already signed in as `ekaforestvattavada@gmail.com` in the in-app browser |
| Gmail label | `bank/hdfc bank alerts` |
| Page source | `owner/accounts/index.html`, `assets/accounts.js`, `assets/accounts.css` |
| Staff payments (for cross-checking wages) | `https://ekaforest.com/owner/staff/` |

Data is stored **in the browser**, not on the server:

- `eka-bank-<YYYY-MM>` → `{ text, over }` — the pasted alert lines and this month's corrections
- `eka-bank-learned` → `{ "NAME": "category-id" }` — remembered for every month

So "writing to accounts" means writing into the owner's browser on that origin.
State this in the report; it does not sync to their phone.

## Rules

1. **Never guess a category for a person's name.** Present the unclassified names
   with totals and ask the owner. A wrong guess is worse than "Needs a category".
2. **Cross-check wages.** If a name's payments match entries on `/owner/staff/`
   (date and amount), it is `salaries`; say so when you file it.
3. **One category per name is enough.** The first pick is remembered in
   `eka-bank-learned` and applied to every month. Set it via one row's dropdown.
4. Do not edit site code for a routine import. No commits, no deploys.
5. If Gmail asks for a password or the panel shows the key gate, stop and ask the
   owner — do not attempt to sign in or guess an owner key.

## Step 1 — read the month from Gmail

Build a Gmail search URL for the label and the month (Gmail dates are exclusive
at the upper bound, so use the first of the next month):

```js
const q = encodeURIComponent('label:"bank/hdfc bank alerts" after:2026/12/01 before:2027/01/01');
await tools.browser.navigate({ tabID: gmailTab, url: "https://mail.google.com/mail/u/0/#search/" + q });
await tools.browser.wait({ tabID: gmailTab, delayMs: 3500 });
```

Use `references/gmail-extraction.js` for the loop. It opens **every visible
thread**, reads **all** `div.a3s` bodies, and keeps only sentences with an amount,
a `d-m-yy` date and `debited`/`credited`.

Why it is written that way:

- Gmail keeps a **hidden stale copy** of the result list (`tr.zA` with
  `offsetParent === null`). Always filter to visible rows — otherwise you read
  last month's list.
- The row **snippet** (`.y2`) can belong to a different message in the thread
  than the row claims. Never trust it; open the thread and read the body.
- One thread bundles several alerts (6+ is normal). Read all messages in it.
- The label also holds non-transaction mail: MPR tariff schedules, GST and tax
  reminders, "UPI SMS alerts are changing" notices. The date+direction filter
  removes them; do not try to parse them.
- A month is typically ~20-25 threads and ~50-100 alerts, not the 357 total in
  the label.

## Step 2 — sanity check before writing

- Visible thread count × alerts per thread should match what you collected.
- Spot-check one opened thread: its body should contain the sentence you saved.
- The total should be in the same order of magnitude as the bank's own monthly
  spending; a single ₹2,000 alert repeated 50 times means the loop re-read a page.

## Step 3 — write into the panel

Use `references/panel-write.js`. In short:

1. Open or reuse the tab on `https://ekaforest.com/owner/accounts/`.
2. Confirm the gate is closed (`#gate` hidden, `localStorage['eka-owner-key']` set).
3. Set `#acc-month` to `YYYY-MM` and dispatch `change`; wait for `#bank-input`.
4. Set `#bank-input`. Dispatch an `input` event (that is what saves the text),
   then click `#bank-parse`.
5. Read back `#bank-summary`, `#bank-cats`, and the row count. Check
   `browser.console` for errors.

The panel ignores alerts dated outside the selected month and says how many it
ignored, so a slightly wide paste is safe.

## Step 4 — categorise

Keyword rules already file obvious ones: fuel pumps, transport, Airtel/KSEB,
own-account transfers, credits → Income. Names from previous months apply
automatically from `eka-bank-learned`.

For what remains, report a table of **name · payments · total · date range** and
ask the owner what each one is. Offer the two or three plausible categories
(food/provisions, wages, supplies) rather than a flat list of fourteen.

Apply an answer by selecting the category on **one row** of that name:

```js
const row = [...document.querySelectorAll('#bank-rows tr')]
  .find(tr => tr.children[1].textContent.trim() === 'NAME');
const sel = row.querySelector('select');
sel.value = 'food';
sel.dispatchEvent(new Event('change', { bubbles: true }));
```

This writes both the per-alert override and the learned name, then re-renders.

## Step 5 — report

Give the owner:

- month, alerts read, total debits, total credited
- the category table (category · alerts · amount)
- what still says "Needs a category", grouped by name with totals
- anything that looked wrong in Gmail (non-transaction mail, threads with many
  alerts, alerts dated outside the month)
- reminder that the data is in that browser and that the PDF button exists

## Notes and pitfalls

- **Demo mode**: on a page whose `assets/booking-config.js` has an empty
  `apiBase`, the panel renders sample alerts and does not persist. Only the live
  site (or a local copy pointed at the live API) saves.
- **Month changes** call `bankLoad()`, so switching months replaces the textarea
  with that month's saved text. Write after selecting the month.
- **Deleting**: "Clear alerts" removes that month's text **and its per-alert
  corrections**, but the learned names stay.
- **Credits** default to Income and are excluded from "Total debits"; the credit
  card is separate.
- **Transfers between own accounts** are listed as debits but are not a cost; the
  panel prints a note saying so.
- Typed text is saved on every keystroke, so a reload restores the paste even if
  "Read alerts" was never pressed.
