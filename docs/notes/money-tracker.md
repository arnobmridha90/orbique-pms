# Revenue & Expenses: the money tracker

Arnob, 2027-01-01: enter revenue and costs each day; see how much money should be left and what share of the coming costs it
covers; see what each booking site still has to send and when it reaches the bank; an alert for the owner only with the
payouts of the next 3 days; the Expenses page moved in here; a card per unit with the bank details for the rent.

Page id is still `expenses`, so links, permissions and Staff Access stay. People with the finance records
(`reports.finance`, account owners by default) get four tabs; everyone else sees only the old Expenses page, called Expenses.

| Tab | File | Data |
| --- | --- | --- |
| Money | `app/pages/moneytracker.js` | money in: finance records `income`, or `payout` for a booking site; money out: ordinary expenses |
| Payouts | same | bookings, `payout` records, `settings.payoutDays / payoutHold / paidUpto / payoutAlert` |
| Rent and bank details | same | `unit_files` only (owner and lease). Never copied anywhere else, never in code or notes |
| Expenses | `app/pages/expenses.js` | as before |

**Money left** (`moneytrack.cjs`): starting amount (0 unless set) + money in - money out since `settings.track.from`. Not a bank
balance, and the page never asks for one. The first entry fixes the starting day to the first of that month. Direct stays
marked as paid count by themselves. A claim counts as money out once it is paid back. Deposits, loans, guest deposits and the
owner's own money from Reports count too. A lost deposit's expense (`fin:` key) does not, since the money left earlier.

**Share covered** = money left / costs due in the chosen time. The costs are `E.dues(end)` in `finhealth.cjs`, the same list the
13-week forecast uses. Last month's fixed costs not recorded yet this month are marked as a guess (not in the forecast).

**When a payout arrives** (`payoutOn`): `[how, n, bank]`; how = `in` / `out` (n days after check-in / check-out), `week` (weekday n,
stays that checked out before it), `month` (day n, stays of the month before); bank = working days (public holidays are not
known). Starting values are estimates, marked so until the owner sets Payment dates. A site on hold promises no date.

**The alert** (`api/_lib/payout-alert.js`): the worker's tick, every 30 minutes from 9 AM to noon MYT until sent, one
notification per workspace per day, kind `payouts_soon`, with `staff` = the active owners. The database and the phone push let
nobody else read it. Nothing is sent when nothing is coming. `settings.payoutAlert`: days ahead, 0 = off, 3 when not set.

Tests: `tests/moneytrack.test.mjs`, `tests/money_tracker_e2e.mjs` (browser). Income entered here is not part of profit in the
reports, which count revenue from the bookings.
