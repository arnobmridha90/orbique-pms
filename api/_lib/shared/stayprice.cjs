/* What a direct booking costs beyond "nights × nightly price": a price by the month, and extra charges (laundry, parking and
 * so on). Pure functions. O.stayprice in the browser (app/pages/bookings.js, app/core.js); tests/stayprice.test.mjs.
 *
 *   booking.monthlyPrice   set when the stay is priced by the month: whole months from the check-in day (5 Jan to 5 Feb is
 *                          one month, whatever its length) at this price, and each day left over at a thirtieth of it
 *   booking.charges        [{id, label, qty, price}]: charged on top of the room, for the whole stay. Income, like the cleaning fee
 *   booking.extraBed       the extra-bed charge of a website booking (api/_lib/website.js), an amount for the whole stay */
'use strict';

var DAYS = 30, MAX_MONTHS = 12;
function num(v) { v = +v; return isFinite(v) ? v : 0; }
function r2(v) { return Math.round((num(v) + 1e-9) * 100) / 100; }
function utc(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
function addMonths(iso, n) { /* the 31st becomes the last day of a shorter month */
  var y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1 + n, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(+iso.slice(8, 10), last))).toISOString().slice(0, 10);
}
/* whole months and the days left over */
function split(ci, co) {
  if (!ci || !co || co <= ci) return { months: 0, days: 0 };
  var n = 0; while (n < 240 && addMonths(ci, n + 1) <= co) n++;
  return { months: n, days: Math.round((utc(co) - utc(addMonths(ci, n))) / 864e5) };
}
/* -> {months, days, monthsAmount, daysAmount, total} */
function monthly(ci, co, price) {
  var s = split(ci, co), a = r2(s.months * num(price)), z = r2(s.days * num(price) / DAYS);
  return { months: s.months, days: s.days, monthsAmount: a, daysAmount: z, total: r2(a + z) };
}
function amount(c) { return r2(num(c && c.qty) * num(c && c.price)); }
function charges(b) { return b && Array.isArray(b.charges) ? b.charges.filter(Boolean) : []; }
function chargesTotal(b) { return r2(charges(b).reduce(function (s, c) { return s + amount(c); }, 0)); }
/* everything on top of the room and the cleaning fee, tourism tax aside */
function extras(b) { return r2(num(b && b.extraBed) + chargesTotal(b)); }

module.exports = { DAYS: DAYS, MAX_MONTHS: MAX_MONTHS, r2: r2, addMonths: addMonths, split: split, monthly: monthly, amount: amount, charges: charges, chargesTotal: chargesTotal, extras: extras };
