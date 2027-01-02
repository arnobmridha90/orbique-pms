/* The money tracker's sums (Revenue & Expenses, app/pages/moneytracker.js; docs/notes/money-tracker.md).
 *
 * Arnob: "I will enter the revenue and costs daily and it will show how much money I should have left and what % of future
 * expenses it will cover. It should also show the available payouts in the different platforms and when they are expected
 * to reach my account ... which payouts are coming up in the next 3days."
 *
 * Money that should be left = the starting amount (0 unless the owner sets one) + money in - money out, from the starting
 * day to today. It is worked out from what was entered, never from a bank balance.
 *   in:  income entered by hand, payouts that reached the bank, direct stays marked as paid
 *   out: expenses by the day they were paid (a claim counts once it is paid back; rejected ones never)
 *   also the finance records from Reports that move money: deposits, loans, guest deposits, the owner's own money
 * Pure functions, in the browser as O.moneytrack and on the server for the owner's alert. Dates are 'YYYY-MM-DD'. */
'use strict';

function utc(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
function add(s, n) { return new Date(utc(s) + n * 864e5).toISOString().slice(0, 10); }
function diff(a, b) { return Math.round((utc(b) - utc(a)) / 864e5); }
function num(v) { var n = +v; return isFinite(n) ? n : 0; }
function r2(n) { return Math.round(n * 100) / 100; }
function sum(a, f) { return r2(a.reduce(function (s, x) { return s + (f ? f(x) : x); }, 0)); }
function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s); }

/* every movement from `from` to `to`, newest first: {date, amount (+ in, - out), kind, ref, item, part} */
function moves(o) {
  var out = [];
  function put(date, amount, kind, x) { if (!isDate(date) || !amount) return; date = date.slice(0, 10); if (date < o.from || date > o.to) return; out.push(Object.assign({ date: date, amount: r2(amount), kind: kind }, x)); }
  (o.items || []).forEach(function (it) {
    var a = num(it.amount), parts = (it.parts || []).filter(function (p) { return num(p.amount) > 0; }), x = { id: it.id, item: it }, k = it.kind;
    /* a record closed without a part payment for the rest: the rest moved on its due day, or the day it was written down */
    function back(sign) {
      parts.forEach(function (p) { put(p.date, sign * num(p.amount), k, Object.assign({ part: true }, x)); });
      var rest = r2(a - sum(parts, function (p) { return num(p.amount); })); if (it.status === 'done' && rest > 0) put(isDate(it.due) && it.due <= o.to ? it.due : it.date, sign * rest, k, Object.assign({ part: true }, x));
    }
    if (k === 'income' || k === 'payout' || k === 'ownerin') put(it.date, a, k, x);
    else if (k === 'ownerout') put(it.date, -a, k, x);
    else if (k === 'deposit') { put(it.date, -a, k, x); back(1); }
    else if (k === 'receivable') back(1);
    else if (k === 'loan' || k === 'held') { put(it.date, a, k, x); back(-1); }
  });
  (o.bookings || []).forEach(function (b) { if (b.site === 'direct' && b.paidAt && (b.live || b.kept)) put(b.paidAt, num(b.total) * (b.live ? 1 : num(b.kept)), 'direct', { id: b.id, booking: b }); });
  /* a deposit written off is also saved as an expense (key 'fin:'): that money already left when the deposit was paid */
  (o.expenses || []).forEach(function (e) { if (!e.claim && !e.writeOff) put(e.paidOn || e.date, -num(e.amount), 'expense', { id: e.id, expense: e }); });
  return out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.amount - a.amount; });
}

/* o: {today, from, opening, until, items, expenses, bookings, dues (finhealth dues), arrivals (finhealth arrivals)} */
function track(o) {
  var t = { from: o.from, opening: num(o.opening), until: o.until };
  t.moves = moves({ items: o.items, expenses: o.expenses, bookings: o.bookings, from: o.from, to: o.today });
  t.in = sum(t.moves, function (m) { return m.amount > 0 ? m.amount : 0; }); t.out = sum(t.moves, function (m) { return m.amount < 0 ? -m.amount : 0; });
  t.left = r2(t.opening + t.in - t.out);
  t.days = []; var run = t.left, day = null;
  t.moves.forEach(function (m) { if (!day || day.date !== m.date) { day = { date: m.date, in: 0, out: 0, close: run, list: [] }; t.days.push(day); } day.list.push(m); day[m.amount > 0 ? 'in' : 'out'] = r2(day[m.amount > 0 ? 'in' : 'out'] + Math.abs(m.amount)); run = r2(run - m.amount); });
  /* what is still to pay, and how much of it the money covers */
  t.costs = (o.dues || []).filter(function (x) { return x.date <= o.until; }); t.need = sum(t.costs, function (x) { return x.amount; });
  t.soon = (o.arrivals || []).filter(function (x) { return x.state === 'coming' && x.due <= o.until; }); t.arriving = sum(t.soon, function (x) { return x.amount; });
  t.cover = t.need > 0 ? Math.max(0, t.left) / t.need : null; t.coverWith = t.need > 0 ? Math.max(0, t.left + t.arriving) / t.need : null;
  t.gap = r2(Math.max(0, t.need - t.left - t.arriving)); t.daysLeft = Math.max(1, diff(o.today, o.until) + 1); t.perDay = t.gap ? r2(t.gap / t.daysLeft) : 0;
  /* walk the days: money arriving counts before the payments of the same day; the first day it does not stretch */
  var bal = t.left, ev = t.costs.map(function (x) { return { d: x.date < o.today ? o.today : x.date, v: -x.amount, x: x }; }).concat(t.soon.map(function (x) { return { d: x.due, v: x.amount }; })).sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : b.v - a.v; });
  t.short = null; t.low = { date: o.today, v: bal };
  ev.forEach(function (e) { bal = r2(bal + e.v); if (e.x) e.x.ok = bal >= 0; if (bal < 0 && !t.short) t.short = { date: e.d, v: bal }; if (bal < t.low.v) t.low = { date: e.d, v: bal }; });
  t.end = bal;
  return t;
}

/* stays a site pays on the same day, as one line: [{site, date, amount, state, est, stays}] */
function groups(list) {
  var by = {}, out = [];
  list.forEach(function (x) { var k = x.state + '|' + x.site + '|' + (x.state === 'hold' ? '' : x.due), g = by[k]; if (!g) { g = by[k] = { key: k, site: x.site, date: x.due, amount: 0, state: x.state, est: x.est, stays: [] }; out.push(g); } g.amount = r2(g.amount + x.amount); g.stays.push(x); });
  return out;
}
/* the owner's alert: payouts expected from today to `days` days on. null when there is nothing to say or it is switched off */
var ALERT_DAYS = 3;
function alertDays(S) { var v = (S || {}).payoutAlert; return v == null ? ALERT_DAYS : Math.max(0, Math.min(14, Math.round(num(v)))); }
function payoutAlert(arrivals, S, today) {
  var n = alertDays(S), l; if (!n) return null;
  l = groups(arrivals.filter(function (x) { return x.state === 'coming' && x.due >= today && x.due <= add(today, n); })); if (!l.length) return null;
  return { days: n, total: sum(l, function (g) { return g.amount; }), list: l.map(function (g) { return { site: g.site, date: g.date, amount: g.amount, stays: g.stays.length }; }) };
}

module.exports = { moves: moves, track: track, groups: groups, payoutAlert: payoutAlert, alertDays: alertDays, ALERT_DAYS: ALERT_DAYS };
