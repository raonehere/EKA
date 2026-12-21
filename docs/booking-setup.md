# Booking system, setup

The site is static (GitHub Pages), so it cannot hold API keys. The booking page
talks to a small Cloudflare Worker, and the Worker is the only thing that knows
your Notion token.

There is **no payment gateway**. The guest pays a fixed advance (₹1,000 for one
guest, ₹2,000 for two or more) by UPI. The last step shows the advance amount,
the PhonePe UPI QR (`assets/phonepe-qr.jpg`), a **Pay advance now** button that
opens their UPI app with the amount filled in, and a WhatsApp button; the guest
pays and sends the screenshot on WhatsApp so you can check the credit and
confirm the row in Notion. See `docs/upi-payment-block.md` for the QR setup.

```
Guest
  → /book/form/  (GitHub Pages: calendar, form, UPI QR, WhatsApp button)
      → Cloudflare Worker  (API + Notion token)
          → Notion database   (bookings, blocking, ID proof)
```

Everything below is one-time setup. Budget about half an hour.

The guest sees four short steps: **who's coming**, **dates**, **details**
(name, WhatsApp number, stay type and an ID proof), then **review and reserve**.
The review shows the dates, nights, guests, tents, total, balance and the advance
due. There is no lunch option in the page.

---

## 1. The Notion database

You already have the table. The Worker is wired to **your column names**, not to
a fresh schema, so there is almost nothing to create.

These are the columns it reads and writes. Left is the exact title in Notion:

| Column in Notion | Type | What the Worker does with it |
|---|---|---|
| `Guest Name` | **Title** | the guest's name |
| `reference` | Text | the booking reference, e.g. `EKA-261214-A1B2` |
| `Phone` | Phone | |
| `Guest Email` | Email | |
| `Check-in` | Date | **time off** |
| `Check-Out` | Date | **time off** |
| `Number of people` | Number | paying guests, 10 and older |
| `Notes (special request)` | Text | arrival time, pets, dietary needs, date moves, payment notes |
| `Booking status` | **Select** | ← the one column you need to add |
| `Payment` | Files | the UPI screenshot the guest uploads |

### The one column to add

Add `Booking status` of type **Select**, with exactly these four options:

```
Pending payment
Payment review
Confirmed
Cancelled
```

It is a *Select*, deliberately, not Notion's newer *Status* type. Only a Select
lets the Worker use its own option names; your table already has two Status
properties (`Status`, `Payment Status`) whose options live in Notion's groups
and cannot be written from the API.

The Worker never touches `Status`, `Payment Status`, `Purpose of Visit`,
`Room Type`, `Aadhar Card copy` or `Sr. No.`. Use them however you like.

### Columns that add detail (optional)

Add these when you want them. The Worker fills them in if they exist and skips
them if they don't, `/health` never complains about a missing optional column,
and a booking still saves.

| Column | Type | What it buys you |
|---|---|---|
| `Tents` | Number | overrides the tent count. Without it: one tent per two guests, and a solo guest gets a whole tent |
| `Advance` | Number | the advance paid for each row (₹1,000 one guest, ₹2,000 two or more) |
| `Children under 10` | Number | declared children, kept out of `Number of people` |
| `Manage token` | Text | holds the private move/cancel key. Without it one is derived from `MANAGE_SECRET`, which works just as well |
| `Moves` | Number | how many times the guest changed dates |
| `Last change` | Date | **time off**, set when a guest moves their booking; this is what the dashboard counts |
| `Paid at` | Date | **time on**, stamped when you press Confirm |
| `Type` | Select | `Booking` / `Blocked` |
| `Source` | Select | `Website` / `WhatsApp` / `Manual` |
| `Terms accepted` | Date | **time on**, proof the guest accepted the advance terms |
| `Stay type` | Select | `Regular` or `Event`, chosen by the guest on the details step |
| `Price per guest` | Number | a helper rate. Regular stays start at `1850`; event stays stay blank until you agree a price |
| `Total amount` | Number | the full price for the stay. This is the billing figure the accounts use |
| `Balance` | Number | always `Total amount` minus `Advance`, never below zero |
| `Fully paid` | Checkbox | an owner-only note for when the balance has been settled. It is informational and does not change the price, advance or balance |
| `Lunches` | Number | legacy; the booking page no longer offers lunch and sends `0` |
| `Children under 5` | Number | free children, so the 5-to-10 half rate can be worked out |

`Total amount` and `Balance` are written by the Worker when the booking is made
for a regular stay. For an event stay the guest pays the advance and both stay
blank, with no default price: agree the price on WhatsApp, then either type the
`Total amount` directly or type `Price per guest` in the dashboard. The Worker
then calculates the rest:

```
stay  = (adults × price per guest + children 5–10 × half price) × nights
total = stay
balance = max(0, total − advance)
```

`Total amount` is the source of truth. Editing it in the dashboard recalculates
the balance straight away; `Price per guest` is only a helper that fills the
total from the published rate. A cancelled booking has its advance, total,
balance and price zeroed in Notion, and `Fully paid` is cleared.

On the first save the Worker tries to add the optional columns itself; if Notion
does not allow that, add them by hand with the types above.

There is no `Nights` column: the Worker works the nights out from the two dates.

If you rename a column later, change it **once** in `FIELDS` at the top of
`worker/index.js` and redeploy. Nothing else in the Worker mentions a column by
name.

Names are matched ignoring capitals and surrounding spaces, so `Reference`,
`reference` and `reference ` (with a trailing space, Notion allows it) are all
the same column. You never have to get the capitals exactly right.

**The four statuses mean:**

| `Booking status` | What it means | Dates blocked? |
|---|---|---|
| `Pending payment` | form submitted, no screenshot yet | **no** |
| `Payment review` | screenshot uploaded, waiting for you | yes, until you decide |
| `Confirmed` | you checked the UPI credit | yes |
| `Cancelled` | guest cancelled, or you did | no |

**Your daily job:** open Notion, look at rows in **Payment review**, open the
screenshot in `Payment`, check your bank or UPI app for the advance amount from that name or
reference, then set `Booking status = Confirmed`. If the money never arrived,
set `Cancelled` and the dates free themselves. The `/owner/` dashboard does the
same two clicks for you.

**Block dates** (maintenance, a private event, your own holiday): create a row
with `Booking status = Confirmed`, the check-in and check-out, and either
`Tents = 11` (if you added that column) or `Number of people = 22`, which works
out to all eleven tents.

---

## 2. Notion key

1. Go to **https://www.notion.so/profile/integrations** (older workspaces:
   `https://www.notion.so/my-integrations`).
2. **New integration** → name it `EKA Forest Website` → pick your workspace →
   type **Internal**.
3. Capabilities: tick **Read content**, **Insert content**, **Update content**.
4. Save, then copy the **Internal Integration Secret**. It starts with `ntn_`
   (older ones start with `secret_`).
5. Open the **Bookings** database as a full page → `•••` (top right) →
   **Connections** → **Connect to** → choose `EKA Forest Website`.
   Without this step the key can see nothing.
6. Copy the **database ID** from the browser URL. It is the 32-character code
   just before `?v=`:

   ```
   https://www.notion.so/EKA-Bookings-1a2b3c4d5e6f7890abcdef1234567890?v=...
                                      └────────── this part ──────────┘
   ```

You now have two values: `NOTION_TOKEN` and `NOTION_DB`.

> The key can read and write that one database. Treat it like a password.
> Never paste it into the website, GitHub, a screenshot, or this chat.

---

## 3. UPI

You need the UPI ID your PhonePe merchant QR pays into. The current QR is
`assets/phonepe-qr.jpg`. The ID is kept only in the Cloudflare Worker settings
(`UPI_ID` / `UPI_NAME`), not in the repo, and is **not shown** to guests.

The last page shows that QR image, the advance amount (₹1,000 or ₹2,000), and a
**Pay advance now** button that opens the guest's UPI app with the payee and
amount pre-filled. Nothing is charged automatically; you verify each payment by
hand. If the payment account changes, replace the QR image and update `UPI_ID` /
`UPI_NAME` in the Worker settings together.

---

## 4. Deploy the Worker

### Option A, Cloudflare dashboard (no terminal)

1. **https://dash.cloudflare.com/?to=/:account/workers-and-pages** →
   **Create application** → **Workers** tab → **Start with Hello World!**
2. Name it `eka-booking` → **Deploy**.
3. **Edit code** → select all → delete the sample → paste the whole of
   `worker/index.js` → **Deploy**.
4. **Settings → Variables and Secrets** → add:

   | Name | Type | Value |
   |---|---|---|
   | `NOTION_TOKEN` | Secret | your `ntn_…` key |
   | `NOTION_DB` | Secret | the 32-character database id |
   | `UPI_ID` | Secret | your PhonePe UPI ID, not committed to the repo |
   | `UPI_NAME` | Secret | `VIPIN E K` |
   | `SITE_URL` | Text | `https://ekaforest.com` |
   | `MANAGE_SECRET` | Secret | any long random string |
   | `OWNER_TOKEN` | Secret | your dashboard password, e.g. 40 random characters |
   | `WA_NOTIFY` | Text | optional, no longer needed for the daily update |
   | `ALLOWED_ORIGINS` | Text | `https://ekaforest.com,https://www.ekaforest.com` |
   | `UNITS` | Text | `11` |
   | `TENT_CAPACITY` | Text | `2` |
   | `PRICE_PER_NIGHT` | Text | `1850`, regular-stay price per adult per night |
   | `LUNCH_PRICE` | Text | `250`, optional lunch per person per day |
   | `ADVANCE_SINGLE` | Text | `1000`, advance for one guest |
   | `ADVANCE_GROUP` | Text | `2000`, advance for two or more guests |
   | `CHANGE_CUTOFF_HOURS` | Text | `48` (optional) |

5. **Deploy** again after adding the variables.
6. Copy the Worker URL from the top of the Worker's page, or from
   **Settings → Domains & Routes**. It looks like
   `https://eka-booking.YOUR-SUBDOMAIN.workers.dev`, where `YOUR-SUBDOMAIN`
   is the account name Cloudflare gave you (visible in the dashboard URL,
   e.g. `dash.cloudflare.com/abc123…/workers`).
   This URL **is** the API. Every endpoint hangs off it.

Your domain's DNS is at BigRock, not Cloudflare, so **use the `workers.dev`
URL**. A custom `api.ekaforest.com` would mean moving the whole domain's
nameservers to Cloudflare, not necessary.

### Option B, terminal

```bash
npm install -g wrangler
cd worker
wrangler login
wrangler secret put NOTION_TOKEN
wrangler secret put NOTION_DB
wrangler secret put MANAGE_SECRET
wrangler deploy
```

`worker/wrangler.toml` holds the non-secret settings. Set `UPI_ID` and
`UPI_NAME` in the Cloudflare dashboard under Worker → Settings → Variables and
Secrets (or with `wrangler secret put UPI_ID` and `wrangler secret put UPI_NAME`),
because the UPI ID is not committed to the repo.

---

## 5. Check it, what "/health" actually is

`/health` is not a page in the website. It is the **last line of the Worker
URL**, so if your Worker is at

```
https://eka-booking.raonehere.workers.dev
```

then type this into any browser tab:

```
https://eka-booking.raonehere.workers.dev/health
```

You get raw JSON back, no styling. That is the point: it is a diagnostic, not
a page. Guest-facing pages are `/book/` and `/book/manage/` on the website , 
the Worker only ever answers `/health`, `/availability`, `/bookings`,
`/bookings/screenshot`, `/booking`, `/booking/reschedule`, `/booking/cancel`.

(If you see `Hello World!` or a 404, the code was not pasted, or the URL is
missing `/health`.)

You want:

```json
{ "ok": true, "notion": true, "upi": true, "units": 11, "capacity": 2,
  "blocks": ["Payment review", "Confirmed"], "manage": true,
  "owner": true, "database": "EKA Bookings", "missing": [] }
```

- `missing: []` → every column the Worker needs is there, with the right type.
- Anything listed → that column is missing or the wrong type. The message is
  literal: `Booking status (missing)`, `Payment (is rich_text, should be files)`.
- Optional columns are never listed, so a short `missing` is normal.
- `notion: false` → the token is wrong, or the database was not connected to the
  integration (step 2.5).
- `upi: false` → `UPI_ID` is not set, and bookings will be refused with a
  "payments are not set up" message.
- `owner: false` → `OWNER_TOKEN` is not set, so `/owner/` cannot load.

**When `missing` is not empty**, two more fields tell you why. `database` is the
title of the database the Worker actually opened, and `properties` lists every
column it found there, and `columns` shows which real column each Worker field
resolved to. If `database` is not the table you meant, `NOTION_DB` is
the wrong id. If the title is right but a name differs, either rename the column
or change that one line in `FIELDS` (section 1). `columns` shows the whole map
the Worker is currently using.

Then check availability:

```
https://eka-booking.….workers.dev/availability?from=2026-12-01&to=2026-12-31
```

It should return a `nights` object with a number of free tents for each date.

---

## 6. The guest's private link (move / cancel)

Reserving returns a `manageUrl`, for example
`https://ekaforest.com/book/manage/?r=EKA-261201-7F3A&k=9c1f…`. It appears on the
confirmation screen as "open your booking". The guest can keep that message or
bookmark the page.

- `GET /booking?r=&k=` → the booking plus free tents, with its *own* nights left out
- `POST /booking/reschedule` → moves the dates, keeps the advance, appends to `Notes`
- `POST /booking/cancel` → sets `Booking status = Cancelled` and frees the nights

The `k` token is `HMAC-SHA256(MANAGE_SECRET, "manage:" + reference)` cut to 32 hex
characters, so it cannot be guessed from the reference.

Rules built in:

- The private link lets the guest upload a payment screenshot, move dates or
  cancel for any booking that is not cancelled, including while payment is
  still pending or under review.
- Moves are free and unlimited until `CHANGE_CUTOFF_HOURS` (default 48) before
  check-in. After that the page asks the guest to message you.
- Cancelling is always allowed until the booking is cancelled. Any advance
  already paid is not refunded; the copy says so before the guest taps the
  button.
- The booking's own nights are excluded when the new dates are checked, so
  shifting a stay by a night never fails with a false "full".
- The private link is shown on the booking confirmation page as **Manage your
  booking**.

---

## 7. Owner dashboard

Open:

```
https://ekaforest.com/owner/
```

Paste the `OWNER_TOKEN` you set in the Worker. It is remembered in that browser;
**Sign out** forgets it. The page is not linked from the site and carries
`noindex`, but the key is the only lock, treat it like a password.

What it shows:

| Block | What it means |
|---|---|
| Tents tonight | tents blocked tonight out of 11, and how many are free |
| Guests tonight | paying guests plus under-10s currently booked in |
| Arriving / Leaving today | today's movements, each with a one-tap WhatsApp link |
| Advance received | money you have marked `Confirmed` |
| Waiting for you | money sitting in `Payment review`, plus unpaid forms |
| Insights | people who arrived in the last three months, month by month |
| Availability | pick any date to see how many A-frame tents are free, the people staying and each booking on that night |
| Reduce availability | take A-frame tents off sale for a date range, with an optional people count, phone number and note (saved to the Notion `Phone` column and shown with a WhatsApp link on that night's availability) |
| Next 30 days | every booking and blocked row with editable check-in/check-out dates, nights, people, A-frame tents, advance, price per guest and total; changing dates, nights or people reprices the stay and updates Notion. Also **Confirm**, **Cancel**, a WhatsApp link and a screenshot link |
| Totals | bookings, guests, tents, advance, total, balance and fully-paid count for the rows shown |
| Send today's update | the message for the property manager (see section 9) |

The buttons write straight back to Notion: **Confirm** sets `Booking status = Confirmed`
and stamps `Paid at`; **Cancel** sets `Cancelled`, frees the nights and zeroes
the advance, total, balance and price. **Accounts** at the top opens the monthly
accounts page.

The screenshot column opens the guest's UPI payment screenshot through the
Worker, so the link is refreshed each time and does not expire with Notion's
signed file URLs.

Everything is read live from Notion, so a booking made in the dashboard or by a
guest appears in the other within a refresh.

### Monthly accounts

Open **Accounts** from the dashboard, or go to `/owner/accounts/`. Choose a
month to see money received, money promised, expenses and net. **Summary
insights** has two views:

- **Monthly** — confirmed bookings, guests, paid and promised bookings,
  received, still to collect, expenses and net for the selected month.
- **Weekly** — the same booking and money totals split into the weeks of the
  selected month, by check-in date. Expenses stay monthly because the expenses
  data is recorded monthly.

**1. Sales** has two tabs:

- **Paid** — bookings you ticked **Fully paid** in the dashboard, counted at
  their agreed total (the advance is inside that total), plus the advance
  already paid on bookings that are not fully paid yet.
- **Promised** — confirmed bookings that are not ticked yet. It shows the
  agreed total, the advance already paid, and the **still to collect** figure.

**Received** (sales) is the fully paid totals plus advances on unpaid bookings;
that is the money counted in **Net** (received minus running expenses).
Promised money is owed, not in hand. Unconfirmed bookings (`Payment review`,
`Pending payment`) are counted in neither.

### Staff & wages

Open **Staff** from the dashboard, or go to `/owner/staff/`. This is a separate
ledger for workers, wages, leave and payments. It is owner-only and does not
touch the bookings database.

The staff ledger lives in Notion, in two databases under the **EKA Staff** page:
**Workers** and **Staff log**. The Worker reads and writes them with the same
Notion integration as bookings.

1. Create the **EKA Staff** page (the Worker creates the two databases under it
   if they are missing).
2. Open the page as a full page → `•••` → **Connections** → connect the
   integration.
3. Put the page ID in `worker/wrangler.toml` (the 32-character code in the page
   URL):

   ```toml
   NOTION_STAFF_PARENT_PAGE_ID = "16ae9b0205ce8333ae0e818439c56d25"
   ```

4. Deploy:

   ```
   wrangler deploy
   ```

The Worker looks for databases named **Workers** and **Staff log** under that
page and creates them on the first staff request if they are missing. To pin
them instead, set `NOTION_STAFF_WORKERS_DB` and `NOTION_STAFF_LOG_DB` in
`wrangler.toml`; the parent page is then optional.

The token is the existing `NOTION_TOKEN` secret. If staff uses its own
integration, set `NOTION_STAFF_TOKEN` instead and share the page with that
integration.

**Workers database properties**

| Property | Type | Notes |
|---|---|---|
| Name | Title | the person’s name |
| Role | Text | Cook, gardener, manager… |
| Pay type | Select | Daily wage, Salaried, Monthly wage |
| Rate | Number | per day for Daily wage, per month otherwise |
| Phone | Phone | |
| Active | Checkbox | |
| Start date | Date | |
| Notes | Text | optional; kept for imported data, not shown in the page |

**Staff log database properties**

| Property | Type | Notes |
|---|---|---|
| Entry | Title | a short label such as `Ramesh · 2026-12-01 → 2026-12-02 · Worked` |
| Worker | Relation | points to one row in Workers |
| Date | Date | a single day, or a from–to range for Worked and Leave |
| Type | Select | Worked, Leave, Payment |
| Days | Number | |
| Hours | Number | kept for older imported data; not shown in the page |
| Amount | Number | rupees |
| Note | Text | optional; kept for imported data, not shown in the page |

The Worker fills `Entry` for you. Keep the property names exactly as above;
renaming a column in Notion breaks the page until the Worker is updated.

**Workers.** Add each person once with a pay type and rate:

| Pay type | Rate means |
|---|---|
| Daily wage | rupees per day |
| Monthly wage | rupees per month |

**Entries.** Each row is one event. There are only three types:

| Type | What it records |
|---|---|
| Worked | days worked. Pick **From** and **To** to record several days at once; the days fill automatically. Leave **To** empty for a single day. For a daily worker the amount is days × daily rate. For a monthly worker the amount is the monthly wage |
| Leave | leave days. Amount stays empty |
| Payment | money paid to the worker. Enter the amount |

The **Amount** box starts empty. Type the amount you want recorded, or leave it
empty and the Worker fills it from the rate: days × daily rate for a daily
worker, or the monthly wage for a monthly worker. A typed amount is saved exactly
as entered.

For a monthly worker, the monthly wage is also added automatically when no
Worked or Salary row exists for that month, so a missed entry does not hide the
wage. Adding a Worked row with the monthly amount replaces the automatic one, so
it is never counted twice.

A worker’s balance is **all-time wage minus all-time payments**, carried forward
from earlier months. For example, a ₹24,000 monthly wage with ₹13,500 paid this
month and ₹2,000 paid earlier leaves ₹8,500.

To record two days that have not been paid yet, choose the worker, set **From**
and **To** to those two dates, keep **Worked**, and save. The card shows the
amount as wage, with the full amount still in the balance. Add a **Payment** when
the money is actually paid. A weekly-paid daily worker uses the same two types:
Worked for days, Payment when the week is settled.

Each worker card shows all-time earned, paid and balance, plus that month’s
figures. **Month insights** shows all-time paid and balance, with leave days for
the selected month.

The **Workers** cards come first, then the **Entries** list shows the latest
five rows for the month; use **Show all** to see the rest. Entries show the
amount that was saved, not a recalculated value. **Month insights** is a simple
table with each worker’s all-time paid, leave days for the month and all-time
balance, plus a total row.

**Import from Odoo.** Export a CSV from Odoo and use **Import CSV**. The easiest
format is the same one **Export CSV** produces:

```
worker,pay_type,role,rate,date,end_date,type,days,hours,amount,note
Ramesh,daily,Cook,800,2026-12-01,,work,1,0,800,Morning shift
Suresh,daily,Gardener,700,2026-12-01,2026-12-02,work,2,0,1400,Two days not paid yet
Meera,monthly,Manager,18000,2026-12-01,,work,0,0,18000,December wage
Suresh,daily,Gardener,700,2026-12-03,,payment,0,0,500,Paid weekly
```

Older CSVs with `salary`, `advance` or `extra` still import: `salary` and
`extra` count as Worked, `advance` counts as Payment.

Column names are flexible: `employee` or `name` works for `worker`, `salary` or
`wage` for `rate`, `to` or `end date` for `end_date`, and `description` or
`remarks` for `note`. `end_date` is optional; leave it empty for a single day. A workers-only CSV
can leave the date and entry columns empty. A row with a date or entry type is
imported as an entry.

---

## 8. WhatsApp

**The property-manager update.** The dashboard builds one message with tonight's
guests, the A-frame tents still free, today's and tomorrow's arrivals and
departures, and each arriving guest's advance paid and balance to take.

- **Send on WhatsApp** opens WhatsApp's chat picker with the whole message typed
  in. Choose the team group and send. No number needs to be set.
- **Copy** puts the same text on the clipboard for pasting anywhere.

This is deliberately not an automated blast. WhatsApp only lets a business send
free-form messages inside a 24-hour reply window; outside it you need an
approved template and a Cloud API account (Meta or a reseller like Gupshup or
Interakt). If you set that up later, the same text is what you would template.

**Guest messages.** Every arrival and every row in the dashboard has a
"message" link that opens WhatsApp to that guest with a greeting already
written. Nothing is sent without you tapping.

---

## 9. Switch the website on

In `assets/booking-config.js`:

```js
apiBase: 'https://eka-booking.your-name.workers.dev',
demo: false,
```

Also fix the real WhatsApp number in the same file (`whatsapp`, digits only,
with country code). The UPI ID is not in this file; it comes from the Worker's
`UPI_ID` / `UPI_NAME` settings.

Then commit and push. GitHub Pages redeploys in a minute.

While `demo: true`, the calendar shows sample availability, the QR image still
shows the same account, and nothing is saved, useful for review.

---

## 10. Test before going live

1. Calendar shows the current month with today outlined, past dates disabled.
2. Pick a range, add your details, then continue to Review; the summary shows
   nights, guests, tents, total, balance and the advance.
3. Three paying guests → **two tents**. A solo guest → one whole tent.
4. Submit with an empty name / bad phone / no stay type / no ID → inline errors.
5. Submit properly → the last page shows the payment summary inline (reference,
   advance, PhonePe QR, **Pay advance now** button) with a **Send screenshot on
   WhatsApp** button.
6. Tap **Pay advance now** (or scan the QR), pay the advance, then tap the
   WhatsApp button → WhatsApp opens with the booking reference, dates and
   advance prefilled; attach the payment screenshot and send it.
7. In Notion: a row exists with `Booking status = Pending payment` and the
   uploaded ID in `ID proof`. When the screenshot arrives on WhatsApp, check the
   credit and set the row to `Confirmed`.
8. Open the **Manage your booking** link from the confirmation page while the
   booking is still `Pending payment` → upload a screenshot, move dates or
   cancel from the same private link. Uploading moves the row to `Payment
   review`; the owner dashboard and Notion show it.
9. Set it to `Confirmed` → the dates stay blocked and the manage page shows the
   two action buttons.
10. Block a date in Notion (`Type = Blocked`, `Tents = 11`) → it disappears from
    the calendar within 30 seconds.
11. Book without sending the screenshot → the calendar does **not** change.
    Confirming the row in Notion → the dates disappear from the calendar.
12. Open the manage link → move to free dates, then cancel. Both update Notion.
13. In Reduce availability, add a phone number → the Notion `Phone` column and
    that night's Availability list both show it with a WhatsApp link.
14. In Next 30 days, edit a booking's check-in/check-out dates (or nights or
    people) → Total and Balance recalculate in the table and in Notion. A
    blocked row also appears there, and its dates, tents or cancel action update
    Notion.

Do one real payment from your own account and confirm the round trip
before announcing it.

---

## 11. How the money works

- Advance: **₹1,000 for one paying guest, ₹2,000 for two or more**; a bigger
  group still pays ₹2,000. Children under 5 are free and do not count, so one
  adult with an infant still pays ₹1,000. Eleven tents, two guests each; a solo
  guest still takes a whole tent, so three people book two tents.
  Under-10s are free, share your tent, and are only declared.
- The guest ticks a box that accepts the advance terms, and the time is stored in
  Notion (`Terms accepted`).
- Transferable: moving the dates from the private link carries the advance over
  (as often as they like before the 48-hour cutoff).
- It is **adjusted against the final bill**; the balance is collected at the
  property. Nothing on the site charges more than the advance shown.
- Refunds are manual and entirely your call. The site promises none.

---

## 12. Security notes

- The Notion token lives only in Cloudflare Worker secrets. It is never sent to
  the browser. `worker/.dev.vars` is git-ignored.
- Screenshot uploads need the booking reference *and* the private token, so
  nobody can attach files to someone else's row.
- Uploads are limited to 8 MB and to images or PDFs; the browser shrinks phone
  photos before sending.
- The Worker validates every field again on the server: dates, nights, group
  size, capacity, availability, phone and email.
- Unpaid forms never block the calendar. A row blocks a night only once a
  screenshot arrives (`Payment review`) or you confirm it. That means two people
  can send forms for the same night; whoever's screenshot lands first is
  holding it. Check the `Payment review` column before you confirm, and if two
  screenshots land for one night, move one guest or refund by hand.
