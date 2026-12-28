# The assistant (the sparkle button next to the bell, account owner only)

The owner types a request; Claude turns it into steps; the app checks every step on a copy of the workspace, shows the
plan, carries it out and keeps what it needs for Undo. One impossible step means nothing is changed.

| Part | File |
| --- | --- |
| Instructions, tool schema, model call | `api/_lib/command.js` (`/api/messages` action `command`) |
| Step checks: bookings, prices, blocks | `api/_lib/shared/command.cjs` (`O.command`) |
| Step checks: tasks, requests, money, stock, numbers, pages | `api/_lib/shared/command-more.cjs` (`O.command_more`) |
| What the model reads, doing the steps, Undo, the window | `app/server/command.js` |

What it can do:
- Bookings: move, swap, edit, cancel (direct), create (direct, website, or copied by hand from a site), record a payment,
  change the price of a direct or hand-copied booking, mark a cancelled booking as still charged.
- Prices: set, reset, raise or lower by a percentage or an amount, cut the open nights; minimum and maximum stay, days
  without check-in or check-out, stop selling; block and open dates.
- Tasks and unit requests: create, change, assign, finish, delete / cancel.
- Expenses: add, change, delete. Stock: in, used, counted, written off.
- Answers: from the workspace text, or `show_numbers` (revenue, profit, nights, occupancy, fees, costs for any dates by month,
  unit, room type, site or expense type). `open_page` opens a page or a booking.

Rules to keep:
- It never messages guests or the team, and never sends invoices, receipts or review replies.
- Every figure is worked out by the app. `show_numbers` uses the functions of the Financials page (`O.finance`).
- Waits for Confirm: anything deleted or cancelled, date and price changes of a booking, percentage price changes, long or large
  price changes, stopping sales, expenses above RM5,000 or that look like a repeat, changed expenses.
- Expenses, payments and booking prices are left out of the bell (the whole team reads it); they are in the audit log.
- Undo puts back only what nobody changed since. A new step that changes records calls `log.touch(collection, id)` first.
- The text sent to the model stays under `MAX_CTX` characters; bookings come last and are cut to what fits.

Tests: `tests/command.test.mjs`; in a browser `tests/assistant_e2e.mjs`, `tests/assistant_more_e2e.mjs`, `tests/assistant_booking_e2e.mjs`.
