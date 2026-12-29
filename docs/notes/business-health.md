# Business health reports

The seventeen reports at the top of **Reports**: business health (score), money invested and payback, profit, cash forecast,
owed to you and what you owe, payout matching, budget, unit profit, lease renewals, repeat guests, cost alerts, demand ahead, booking sites, market position, what-if model, and improve or add
units. The older reports sit below in the folded "Other reports".

| Part | File |
|---|---|
| Figures, advice and sentences (pure functions) | `api/_lib/shared/finhealth.cjs`, `O.finhealth` in the app |
| Screens, charts, CSV and PDF | `app/pages/healthreports.js` (one description per report feeds all three) |
| Deposits, money owed, loans, own money, bank balance, settings | `app/pages/finitems.js`, table `finance_items` (migration 0037) |
| Payout matching: form, statement reader, finding the stays | `app/pages/payouts.js`, `api/_lib/shared/payoutread.cjs` |
| Tests | `tests/finhealth.test.mjs`, `tests/payoutread.test.mjs`, `tests/sql/finance_items.sql`, `tests/health_reports_e2e.mjs` |

**Who sees them:** account owners, and staff with "See business health reports" (`reports.finance`, off by default). The
table checks the same permission. Downloads also need "Download reports".

## How money is counted
- Income after site fees = room + cleaning fee - platform fee, on the nights stayed; no tourism tax. Same as Financials.
- Profit = that less running costs. Purchases (capex) stay out of profit. Deposits, loans and the owner's money are neither.
- Rent and bills that are in a unit file but have no expense that month are added as an **estimate** and marked so. A rent
  expense without a unit, of exactly a unit's rent, counts as that unit's.
- What is missing is shown as missing (gaps, "Not known"), never as zero.
- `paidAt` on a booking-site stay means the guest paid the site. Payouts count as received only up to the check-out date the
  owner confirms per site (Owed report), with single stays marked as not paid.
- Two unit records with the same building and unit number ("12-3", "12-3 (no aircon)") are one physical unit.
- Cash forecast: 13 weeks, three cases. **Payment dates** sets when each site pays and, if wanted, one payment day a month.
- Targets (margin 25%, cushion 25%, 3 months of cash, largest site 40%, rent 50%, rating 4.8) are Orbique's rules of thumb.

## Payout matching
- A payout is a finance record of kind `payout`: site, date, amount, and the stays it covers. A stay's own amount is kept when
  the statement gave one; otherwise the payment is shared by what each stay was expected to bring (guest price less fee).
- A stay counts as paid once at least 90% has arrived, or when the owner ticks "Nothing more is coming". The rest of a part
  payment stays owed. Matched payouts win over the "paid for check-outs up to" date.
- The statement is read in the browser and never sent or saved; long numbers (accounts) are cut from the kept note.
- No fixed file layout is assumed: booking numbers are recognised against `reservationCode`, sites by name, columns by common
  words, and the person can pick the amount column and the date order. Excel and PDF files: copy and paste the lines.
- Found by booking number or by an exact amount: ticked. A guess ("Please check") is not ticked. The same site, date and
  amount is not saved twice. Lines in another currency are left out: the amount that reached the bank counts.
- The real fee per site = 1 - received / what guests paid, over matched stays only.

## Budget
- One finance record per month (kind `budget`, id `BUD-2027-01`): nights, income after site fees, running costs by type,
  purchases. Form: `app/pages/monthbudget.js`; it can fill the rest of the year at once.
- A new budget starts from the records: recent occupancy and take-home, fixed costs, and the average of the other costs.
- Rent and bills in the unit files that nobody recorded count as spent. A line is "Over" above 5% and at least 20.
- Month end (this month and later) = nights sold + open nights at the recent occupancy, less the larger of the costs so far and
  the usual costs.

## Repeat guests (`guests`)
- Same person = same phone (last nine digits) or own e-mail (sure), or same full name (likely, shown as "Name only"). The
  forwarding addresses of booking sites are ignored (`realMail`). Touching or overlapping stays are one visit.
- Invite list: left 14 to 365 days ago, nothing booked ahead. The message is only copied. Contact details follow
  `bookings.contacts`. The full business review carries no guest names.

## No bank balance needed
- The reports rest on income, profit and costs. A bank balance is optional (Payment dates) and never asked for or counted as a
  gap. Without one the score has six parts (profit 30, break-even 25, bookings 20, collections 10, sites 10, rating 5), and the
  13 weeks show money in less money out from today. With one, "Cash cover" (15) and the lowest bank balance come back.

## Lease renewals (`leases`)
- Per unit, the average of the last three finished months with costs. Can carry = income after site fees - the unit's other
  costs - its share of the company costs. Decide by = end of the lease less the notice (two months when none is filed).
- Renew: the rent is within the carry and the rent guide. Leave: the carry is more than 15% below the rent. Otherwise ask for
  the smaller of guide and carry, never more than 15% off. The landlord message is only copied, never sent.

## One more unit (`addUnit`)
- Cost per night v = cleaning per stay / average stay. Month = 365/12 x occupancy x (take-home - v) - rent - bills.
- Expected: median occupancy of the past months (at most 12) and the take-home of the newest month with 20 nights or more,
  next month included. Bad: 15 points and 12% lower. Good: 15 points and 19% higher.
- Loss = bad month x months until you can leave + deposit if lost + rent still owed + setup. Reward = 12 good months.
- Favourable = expected above zero, reward at least 2 x loss, short stays allowed in writing, and the start costs at
  most 3 months of the present profit (with a bank balance: 3 months of costs left after paying). "Do not add" = not allowed in writing, or the present units do not cover their costs. Otherwise "Not yet".
  Every figure and guide can be changed on the page and saved (`settings.addUnit`).
- Kept offers (kind `offer`, `in` = the asked figures only) are compared side by side with the same guides, best first:
  answer, then reward against risk, then the expected month. "If you add more of the same" repeats the unit; guests the new
  units take from each other are not counted.

## Competitors
Only totals per night are shown (median of three or more live competitors); no single listing, as the data terms require.
Prices older than 30 days are not used.

## Advice
Actions are ranked by money. Once a month the advice is saved (`settings.advice`, last six months) and the next month's
report says what was done, got better or is still open.

## Cost alerts (`alerts()` in the engine, report `alerts`)
Compares the month under review and this month with the average of up to three earlier months that have recorded costs (two at
least). Costs that follow the nights are scaled up when more nights were sold. Also: the same type, unit and amount within seven
days (a standing price used on more than three dates only counts on one and the same day), a single cost more than twice the
middle amount of its kind, a dearer sold night, rent above the lease, and rent or bills from the unit files that are not recorded
two days after the payment day (the 7th when none is set). Limits and the bell are in `settings.costAlerts` ({pct, min, bell});
alerts put away are in `settings.costSeen` and dropped after 400 days. The bell shows them only to people with `reports.finance`,
about twelve seconds after opening, because the finance records and unit files are read late on purpose.

## Accountant pack (`app/pages/accountpack.js`, `api/_lib/shared/accountpack.cjs`, report `pack`)
One ZIP for the chosen months: profit and loss (PDF), and CSV lists of income stay by stay, costs with the name of each receipt,
open deposits, loans and unpaid amounts on the last day, and payouts received, plus the receipts themselves. Only what is recorded
counts: estimates from the unit files are named as a note, not put into the profit. It is put together in the browser and
downloaded; nothing is sent. Guest names, phones and e-mails stay out. A receipt that cannot be read is named in the pack instead
of stopping it. Needs `reports.finance` and `reports.export`. It is not part of the full business review.
