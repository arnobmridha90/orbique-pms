# The assistant (the sparkle button next to the bell, account owner only)

The owner types a request; Claude turns it into steps; the app checks every step on a copy of the workspace, shows the
plan, carries it out and keeps what it needs for Undo. One impossible step means nothing is changed, unless the owner taps
"Go on with the steps that can be done".

| Part | File |
| --- | --- |
| Instructions, tool schema, model call | `api/_lib/command.js`; `POST /api/assistant` (`api/assistant.js`) |
| Step checks: bookings, prices, blocks | `api/_lib/shared/command.cjs` (`O.command`) |
| Step checks: tasks, requests, money, stock, numbers, pages | `api/_lib/shared/command-more.cjs` (`O.command_more`) |
| Look-ups and lists | `api/_lib/shared/command-look.cjs` (`O.command_look`) |
| What the model reads, doing the steps, Undo, the window | `app/server/command.js` |

What it can do:
- Bookings: move, swap (two guests, or one with everyone in another unit on those nights), edit, cancel (direct), create (direct, website, or copied by hand from a site), record a payment,
  change the price of a direct or hand-copied booking, mark a cancelled booking as still charged.
- Prices: set, reset, raise or lower by a percentage or an amount, cut the open nights; minimum and maximum stay, days
  without check-in or check-out, stop selling; block and open dates.
- Tasks and unit requests: create, change, assign, finish, delete / cancel.
- Expenses: add, change, delete. Stock: in, used, counted, written off.
- Answers: from the workspace text, or `show_numbers` (revenue, profit, nights, occupancy, fees, costs for any dates by month,
  unit, room type, site or expense type), or `show_list` (bookings, free nights, expenses, tasks, reviews, with totals). `open_page` opens a page or a booking.

Long requests (Arnob, 2027-01-01; on 31 Dec a request had run into the old 17-second limit):
- Limits: 20,000 characters, 4 pictures, 100 steps, 12 earlier turns, five minutes per round (`vercel.json`). Nothing is cut in
  silence: text that is too long stays in the box, steps over the limit are named, an answer that was cut off is not used.
- One request goes in rounds, driven by the page (`solve` in `app/server/command.js`): up to 5 look-ups, answered from the page's
  own data, and up to 2 corrections, where the model gets back what the checker found wrong. Each round is one stateless call
  with everything so far in `rounds`, sent as text inside `<round>`; the model's thinking is not replayed.
- The answer is streamed as one JSON object per line, so the window can say how many steps are written. Busy or broken answers are
  asked again up to twice. Stop, or a closed page, ends the call to the model.
- How hard the model thinks follows the request (`effortFor`): low for a few words, high for a list or a long text.
- The workspace text is a cached block that comes first and has no clock in it, so later rounds and questions read it from the cache.
- Steps can use a booking made earlier in the same plan (`ref`).
- `/api/messages` action `command` is the old short call, for pages opened before this; it can go later.

Rules to keep:
- It never messages guests or the team, and never sends invoices, receipts or review replies.
- Every figure is worked out by the app. `show_numbers` uses the functions of the Financials page (`O.finance`).
- Waits for Confirm: anything deleted or cancelled, date and price changes of a booking, percentage price changes, long or large
  price changes, stopping sales, expenses above RM5,000 or that look like a repeat, changed expenses; also plans of more than 8
  steps, corrected plans, plans read from a picture and plans with an open question. Single steps can be unticked there.
- Expenses, payments and booking prices are left out of the bell (the whole team reads it); they are in the audit log.
- Undo puts back only what nobody changed since. A new step that changes records calls `log.touch(collection, id)` first.
- A look-up never returns a guest's phone or email.
- `assistantLog` keeps about 600,000 characters for Undo; older runs keep their lines but can no longer be undone.
- The text sent to the model stays under `MAX_CTX` characters; bookings come last and are cut to what fits.

Tests: `tests/command.test.mjs`; in a browser `tests/assistant_e2e.mjs`, `tests/assistant_more_e2e.mjs`, `tests/assistant_booking_e2e.mjs`,
`tests/assistant_long_e2e.mjs` (the whole way, with the real endpoint and a made-up model).
