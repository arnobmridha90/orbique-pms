# Bookings + Calendar (section agent note)

Owner of: pages/bookings.js, pages/calendar.js

## Status: done (tested desktop 1440/1280/1024, phone 390, Otto, viewer s2, interactions; shot.py exits 0)
- bookings.js: verified + fixed (table fits 1440/1280, nights/guests fold into stay cell <=1300px, 7 KPIs,
  same-day badge on guest sub-line, phone chip labels, New booking opens on first free 2-night window).
- calendar.js: timeline with sticky 120px property column (92px phone), day columns fit width (scroll below 22px/day),
  auto row density 52->22px + Auto/Comfortable/Compact, "Preview with more properties" 12/30/60 (demo units local
  to calendar.js, never in O.data), status-coloured bars with platform logos, hatched blocks, weekend shading,
  today column + now line, event dots, half-day offsets, booked-units footer row, legend, tooltip, click bar ->
  O.booking.open, click free night -> menu (New booking via O.newBooking / Block dates), block edit/remove.
- Exposes O.newBooking (bookings.js) and O.blockDates (calendar.js) for other sections.

## Left / ideas
- Drag to create or move bookings is not implemented.

## Price by the month, cleaning fee, extra charges (2027-01)
- Direct and website bookings only. `booking.monthlyPrice` (set = priced by the month), `booking.cleaningFee` (chosen; 0 = none) and
  `booking.charges` [{id, label, qty, price}]. Arithmetic: `api/_lib/shared/stayprice.cjs` (`O.stayprice`). A month runs from the
  check-in day to the same day of the next month; days left over cost a thirtieth of the month.
- `total` = accommodation + cleaning + extra bed + charges + tourism tax; `revenue` is the same without the tax. Anything that
  adds up income from parts must include `O.stayprice.extras(b)` (Financials, health reports, payouts, accountant pack do).
- The invoice draws its rows from `O.invoice.lines(b)`, which always add up to `total`; the app's own screens use `O.invoice.payLines(b)`.
- Limits: 60 nights at a nightly price, 12 months by the month. Charge names and last prices are remembered from earlier bookings.
- Tests: `tests/stayprice.test.mjs`, `tests/booking_monthly_e2e.mjs` (browser).
