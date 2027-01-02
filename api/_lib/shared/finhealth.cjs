/* The business health reports' engine (Reports; app/pages/healthreports.js, docs/notes/business-health.md).
 *
 * Pure functions: raw records in, figures and the analyst's sentences out. The screen, the CSV and the PDFs all read the
 * same result, so they cannot disagree. Used in the browser as O.finhealth and by tests/finhealth.test.mjs.
 *
 *   const E = engine(X)     X = {
 *     today, units: [{id, key, name, short, from, to, never}],          key: the physical unit (two records of one unit share it)
 *     bookings: [{id, unit, site, in, out, nights, gross, fee, feeEst, tax, total, created, live, kept, paid, guest}],
 *     blocks: [{unit, start, end}],                                     end is not included, as in the calendar
 *     expenses: [{id, date, unit, type, cls, kind, amount, claim, bill}],   rejected claims left out by the caller
 *     files: {unitId: {lease, bills}}, items: [finance_items], settings: {targets, payoutDays, paidUpto, unpaid, advice},
 *     reviews: [{date, stars}], market: {state, at, site, days: [...]}, filesRead: may the viewer see unit files }
 *
 * Money rules: revenue = what guests paid for the nights (room and cleaning, no tourism tax), counted on the nights, the
 * same as Financials; net = after the booking site's fees; profit = net less running costs; purchases (capex) stay out of
 * profit; deposits, loans and the owner's own money are never revenue or cost. Costs missing from the records are worked
 * out from the unit files and always marked as estimates.
 *
 * Every sentence is a template and its values, {t: 'Rent is {x} of ...', v: {x: {p: 0.4}}}, so the page can translate it.
 * Values: {m} money, {p} share, {n} number, {d} date, {mo} month, {s} booking site, {u} unit key, or plain text. */
'use strict';

function utc(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
function iso(ms) { return new Date(ms).toISOString().slice(0, 10); }
function add(s, n) { return iso(utc(s) + n * 864e5); }
function diff(a, b) { return Math.round((utc(b) - utc(a)) / 864e5); }
function monthStart(s) { return s.slice(0, 8) + '01'; }
function monthEnd(s) { return iso(Date.UTC(+s.slice(0, 4), +s.slice(5, 7), 0)); }
function addMonths(s, n) { return iso(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1 + n, 1)); } /* the first of the month n months on */
function onDay(ms, day) { var e = +monthEnd(ms).slice(8, 10); return ms.slice(0, 8) + ('0' + Math.max(1, Math.min(day || 1, e))).slice(-2); }
function num(v) { var n = +v; return isFinite(n) ? n : 0; }
function sum(a, f) { return a.reduce(function (s, x) { return s + (f ? f(x) : x); }, 0); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function median(a) { a = a.filter(function (x) { return x != null; }).sort(function (x, y) { return x - y; }); var h = a.length >> 1; return a.length ? (a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2) : null; }
function T(t, v) { return { t: t, v: v || {} }; }
function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s); }

/* Orbique's rules of thumb, changed by the owner in the reports. They are starting points, not industry facts. */
var TARGETS = { margin: 0.25, cushion: 0.25, cashMonths: 3, topSite: 0.4, rentShare: 0.5, rating: 4.8 };
/* when a booking site's money reaches the bank, changed per site by the owner. [how, n, bank]:
   'in' / 'out'   the site pays n days after check-in / check-out
   'week'         it pays every week on weekday n (0 is Sunday) for the stays that checked out before that day
   'month'        it pays on day n of a month for the stays that checked out in the month before
   bank           working days the bank needs after that (0 when left out).
   These starting values are estimates from the sites' own help pages; anything else counts as 14 days after check-out. */
var PAYOUT = { airbnb: ['in', 1, 5], agoda: ['out', 1, 5], vrbo: ['in', 1, 5], other: ['out', 14] };
function weekday(s) { return new Date(utc(s)).getUTCDay(); }
function workdays(s, n) { while (n > 0) { s = add(s, 1); if (weekday(s) % 6) n--; } return s; }
function payoutRule(S, site) { return ((S || {}).payoutDays || {})[site] || PAYOUT[site] || PAYOUT.other; }
function payoutOn(r, inn, out) {
  var n = num(r[1]), x;
  if (r[0] === 'week') { x = add(out, 1); while (weekday(x) !== ((n % 7) + 7) % 7) x = add(x, 1); }
  else if (r[0] === 'month') x = onDay(addMonths(monthStart(out), 1), n);
  else x = add(r[0] === 'in' ? inn : out, n);
  return workdays(x, Math.min(20, num(r[2])));
}
/* what a booking site should send for a stay, and what it has sent (finance records of kind 'payout', each with the stays
   it covers). A stay's own amount is used when the statement gave one; the rest is shared by what was expected. */
function expects(b) { return (num(b.gross) - num(b.fee)) * (b.live ? 1 : num(b.kept)); }
function payments(bookings, items) {
  var of = {}, by = {}; bookings.forEach(function (b) { of[b.id] = b; });
  (items || []).forEach(function (it) {
    if (it.kind !== 'payout' || !isDate(it.date)) return;
    var st = (it.stays || []).filter(function (s) { return of[s.id]; }), own = sum(st, function (s) { return s.amount == null ? 0 : num(s.amount); }), blank = st.filter(function (s) { return s.amount == null; }), expBlank = sum(blank, function (s) { return Math.max(0, expects(of[s.id])); }), rest = num(it.amount) - own;
    st.forEach(function (s) { var e = Math.max(0, expects(of[s.id])), v = s.amount != null ? num(s.amount) : expBlank ? rest * e / expBlank : rest / blank.length, p = by[s.id] || (by[s.id] = { paid: 0, last: null, ok: false }); p.paid += v; if (!p.last || it.date > p.last) p.last = it.date; if (it.ok) p.ok = true; });
  });
  /* a stay counts as paid once at least 90% has come (fees are often a little different), or when the owner accepts less */
  return { of: of, by: by, settled: function (b) { var p = by[b.id], e = expects(b); return !!p && (p.ok || e - p.paid <= Math.max(2, e * 0.1)); } };
}
/* the payouts still to reach the bank, stay by stay, up to `days` ahead. state: 'coming', 'check' (the date has passed: has
   it arrived?) or 'hold' (the owner marked the site as holding payouts back: no date is promised). Also used by the server
   for the owner's alert (api/_lib/payout-alert.js), so it takes plain records and needs no units. */
function arrivals(bookings, items, S, today, days) {
  var P = payments(bookings, items), out = [], until = add(today, days == null ? 90 : days); S = S || {};
  bookings.forEach(function (b) {
    if (b.site === 'direct' || (!b.live && !b.kept) || !isDate(b.in) || !isDate(b.out)) return;
    var e = expects(b), got = P.by[b.id], flagged = !!(S.unpaid || {})[b.id], upto = (S.paidUpto || {})[b.site]; if (!(e > 0) || P.settled(b)) return;
    if (!flagged && !got && upto && b.out <= upto) return;
    var hold = !!(S.payoutHold || {})[b.site], due = payoutOn(payoutRule(S, b.site), b.in, b.out);
    if (hold ? b.out > today : due > until) return; if (due < today && !flagged && !got && b.out < add(today, -60)) return;
    out.push({ id: b.id, site: b.site, guest: b.guest || '', unit: b.unit || null, in: b.in, out: b.out, due: due, amount: Math.round((e - (got ? got.paid : 0)) * 100) / 100, state: hold ? 'hold' : due < today ? 'check' : 'coming', est: !(S.payoutDays || {})[b.site] });
  });
  return out.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : a.in < b.in ? -1 : 1; });
}
var BILL_TYPES = /utilit|internet|electric|water|sewer|maintenance fee/i;
var FREQ = { monthly: 1, bimonthly: 2, quarterly: 3, halfyearly: 6, yearly: 12 };
var CASES = ['cautious', 'expected', 'strong'];

/* a monthly amount counted per day over from..to, inside a..z */
function spread(amount, from, to, a, z) {
  if (a && a > from) from = a; if (z && z < to) to = z;
  if (!(amount > 0) || from > to) return 0;
  var s = 0, m = monthStart(from);
  while (m <= to) { var e = monthEnd(m), x = from > m ? from : m, y = to < e ? to : e; if (x <= y) s += amount * (diff(x, y) + 1) / (diff(m, e) + 1); m = addMonths(m, 1); }
  return s;
}
/* what is still open on a finance record after its part payments */
function remaining(it) { return it.status === 'done' || it.status === 'lost' ? 0 : Math.max(0, num(it.amount) - sum(it.parts || [], function (p) { return num(p.amount); })); }

function engine(X) {
  var today = X.today, thisMonth = monthStart(today), S = X.settings || {}, targets = Object.assign({}, TARGETS, S.targets || {});
  var items = X.items || [], files = X.files || {};

  /* ---------------- units: one entry per physical unit ---------------- */
  var U = {}, keyOf = {};
  var buildings = {};
  X.units.forEach(function (u) {
    if (u.building && !u.to) buildings[u.building] = 1;
    keyOf[u.id] = u.key;
    var g = U[u.key] || (U[u.key] = { key: u.key, name: u.name, short: u.short, ids: [], active: false, recs: [], booked: {}, from: null });
    g.ids.push(u.id); g.recs.push({ id: u.id, from: u.from, to: u.to, blocked: {}, sold: false });
    if (!u.to) { if (!g.active) { g.name = u.name; g.short = u.short; } g.active = true; }
  });
  var recOf = {}; Object.keys(U).forEach(function (k) { U[k].recs.forEach(function (r) { recOf[r.id] = r; }); });
  X.bookings.forEach(function (b) {
    var k = keyOf[b.unit]; if (!k || !b.live) return;
    var r = recOf[b.unit]; r.sold = true; if (!r.from || b.in < r.from) r.from = b.in;
    for (var x = b.in; x < b.out; x = add(x, 1)) U[k].booked[x] = (U[k].booked[x] || 0) + 1;
  });
  (X.blocks || []).forEach(function (b) { var r = recOf[b.unit]; if (r) for (var x = b.start; x < b.end; x = add(x, 1)) r.blocked[x] = 1; });
  var keys = Object.keys(U).filter(function (k) { var g = U[k]; g.recs = g.recs.filter(function (r) { return !r.to || r.sold; }); g.from = g.recs.map(function (r) { return r.from; }).filter(Boolean).sort()[0] || null; return g.recs.length; });
  var active = keys.filter(function (k) { return U[k].active; });
  /* 'booked' | 'open' | 'blocked' | null (not on sale yet, or archived) */
  function nightOf(k, x) {
    var g = U[k]; if (g.booked[x]) return 'booked';
    var on = g.recs.filter(function (r) { return (!r.from || r.from <= x) && (!r.to || x <= r.to); });
    if (!on.length) return null;
    return on.every(function (r) { return r.blocked[x]; }) ? 'blocked' : 'open';
  }
  function avail(from, to, key) {
    var n = 0; (key ? [key] : keys).forEach(function (k) { for (var x = from; x <= to; x = add(x, 1)) { var s = nightOf(k, x); if (s === 'booked' || s === 'open') n++; } });
    return n;
  }
  function open(from, to, key) {
    var n = 0; (key ? [key] : active).forEach(function (k) { for (var x = from; x <= to; x = add(x, 1)) if (nightOf(k, x) === 'open') n++; });
    return n;
  }
  function nightsIn(b, from, to) { var a = b.in > from ? b.in : from, l = add(b.out, -1), z = l < to ? l : to; return a > z ? 0 : diff(a, z) + 1; }

  /* ---------------- what was earned and spent on nights / dates from..to ----------------
     key: one unit; null: costs that belong to no unit; undefined: everything */
  function pl(from, to, key) {
    var o = { gross: 0, fees: 0, net: 0, keptNet: 0, nights: 0, stays: 0, tax: 0, sites: {}, opex: 0, capex: 0, rent: 0, fixed: 0, variable: 0, other: 0, byType: {}, capByType: {}, costs: 0 };
    if (key !== null) X.bookings.forEach(function (b) {
      if (!b.live && !b.kept) return; if (key && keyOf[b.unit] !== key) return;
      var n = nightsIn(b, from, to); if (!n || !b.nights) return;
      var k = n / b.nights * (b.live ? 1 : b.kept), g = b.gross * k, f = b.fee * k;
      var s = o.sites[b.site] || (o.sites[b.site] = { site: b.site, gross: 0, fees: 0, net: 0, nights: 0, stays: 0 });
      o.gross += g; o.fees += f; s.gross += g; s.fees += f; s.net += g - f;
      if (b.live) { o.nights += n; s.nights += n; o.stays++; s.stays++; o.tax += num(b.tax) * k; } else o.keptNet += g - f;
    });
    o.net = o.gross - o.fees;
    X.expenses.forEach(function (e) {
      if (e.date < from || e.date > to) return;
      var u = (e.unit && keyOf[e.unit]) || null; if (key !== undefined && u !== key) return;
      if (e.cls === 'capex') { o.capex += e.amount; o.capByType[e.type] = (o.capByType[e.type] || 0) + e.amount; return; }
      o.opex += e.amount; o.costs++; o.byType[e.type] = (o.byType[e.type] || 0) + e.amount;
      if (e.type === 'Rent') o.rent += e.amount; else o.other += e.amount;
      o[e.kind === 'fixed' ? 'fixed' : 'variable'] += e.amount;
    });
    o.profit = o.net - o.opex; o.margin = o.net > 0 ? o.profit / o.net : null;
    o.perNight = o.nights ? (o.net - o.keptNet) / o.nights : null;
    return o;
  }

  /* ---------------- fixed costs the unit files say were due in a month but nobody recorded ---------------- */
  function leaseOf(k) { var L = null; U[k].ids.forEach(function (id) { var f = files[id]; if (f && f.lease && num(f.lease.rent) > 0 && (!L || num(f.lease.rent) > num(L.rent))) L = f.lease; }); return L; }
  function billsOf(k) { var out = []; U[k].ids.forEach(function (id) { ((files[id] || {}).bills || []).forEach(function (b) { if (b && (b.paidBy || 'us') === 'us' && num(b.amount) > 0) out.push(b); }); }); return out; }
  function perMonth(b) { return num(b.amount) / (FREQ[b.freq] || 1); }
  function recorded(ms, k, test) { var me = monthEnd(ms); return sum(X.expenses.filter(function (e) { return e.cls !== 'capex' && e.date >= ms && e.date <= me && ((e.unit && keyOf[e.unit]) || null) === k && test(e); }), function (e) { return e.amount; }); }
  function isRent(e) { return e.type === 'Rent'; }
  function isBill(e) { return !isRent(e) && (e.bill || BILL_TYPES.test(e.type || '')); }
  var missMemo = {};
  function missing(ms) {
    if (missMemo[ms]) return missMemo[ms];
    var me = monthEnd(ms), o = { rent: 0, bills: 0, total: 0, units: {}, matched: [] };
    if (ms <= thisMonth) {
      var pool = X.expenses.filter(function (e) { return e.cls !== 'capex' && isRent(e) && !(e.unit && keyOf[e.unit]) && e.date >= ms && e.date <= me; }).slice();
      keys.forEach(function (k) {
        var g = U[k], L = leaseOf(k), bills = billsOf(k); if (!L && !bills.length) return;
        var from = g.from && g.from > ms ? g.from : ms, end = g.active ? me : g.recs.map(function (r) { return r.to || me; }).sort().pop();
        if (end < ms || from > me) return;
        var need = L ? spread(num(L.rent), from, end < me ? end : me, L.start || null, L.end || null) : 0, rent = Math.max(0, need - recorded(ms, k, isRent));
        /* a rent payment saved without a unit, of exactly this rent, is taken to be this unit's */
        if (rent > 1) for (var i = 0; i < pool.length; i++) if (Math.abs(pool[i].amount - num(L.rent)) <= 1) { o.matched.push({ id: pool[i].id, unit: k, amount: pool[i].amount }); pool.splice(i, 1); rent = 0; break; }
        var bl = Math.max(0, sum(bills, function (b) { return spread(perMonth(b), from, end < me ? end : me); }) - recorded(ms, k, isBill));
        if (rent < 1) rent = 0; if (bl < 1) bl = 0;
        if (rent || bl) { o.units[k] = { rent: rent, bills: bl }; o.rent += rent; o.bills += bl; }
      });
      o.total = o.rent + o.bills;
    }
    return (missMemo[ms] = o);
  }

  /* one calendar month, with and without the estimate */
  var monthMemo = {};
  function month(ms) {
    if (monthMemo[ms]) return monthMemo[ms];
    var me = monthEnd(ms), p = pl(ms, me), x = missing(ms);
    p.ms = ms; p.me = me; p.avail = avail(ms, me); p.occ = p.avail ? p.nights / p.avail : null;
    p.recorded = p.costs > 0; p.missing = x; p.cost = p.opex + x.total; p.adj = p.net - p.cost; p.adjMargin = p.net > 0 ? p.adj / p.net : null;
    p.done = me < today; p.near = p.done || (ms === thisMonth && +today.slice(8, 10) >= 25); /* complete enough to judge */
    return (monthMemo[ms] = p);
  }
  var first = [today].concat(X.bookings.filter(function (b) { return b.live || b.kept; }).map(function (b) { return b.in; }), X.expenses.map(function (e) { return e.date; }), items.filter(function (i) { return isDate(i.date) && i.kind !== 'balance'; }).map(function (i) { return i.date; })).sort()[0];
  first = monthStart(first); if (first < addMonths(thisMonth, -59)) first = addMonths(thisMonth, -59);
  var months = []; for (var m0 = first; m0 <= thisMonth; m0 = addMonths(m0, 1)) months.push(m0);
  function range(from, to) { /* whole months from..to (first days), summed */
    var list = []; for (var m = from; m <= to; m = addMonths(m, 1)) list.push(month(m));
    var p = pl(from, monthEnd(to)); p.from = from; p.to = monthEnd(to); p.list = list;
    p.avail = sum(list, function (x) { return x.avail; }); p.occ = p.avail ? p.nights / p.avail : null;
    p.missing = sum(list, function (x) { return x.missing.total; }); p.cost = p.opex + p.missing; p.adj = p.net - p.cost; p.adjMargin = p.net > 0 ? p.adj / p.net : null;
    p.noCosts = list.filter(function (x) { return !x.recorded && x.nights && x.ms <= thisMonth; }).map(function (x) { return x.ms; });
    return p;
  }

  /* ---------------- the monthly run rate ---------------- */
  var costMonths = months.filter(function (m) { return month(m).recorded; });
  var good = costMonths.filter(function (m) { return month(m).near; });
  var baseMonth = good[good.length - 1] || costMonths[costMonths.length - 1] || null;
  var recur = (function () {
    var out = [];
    active.forEach(function (k) {
      var L = leaseOf(k); if (L && !(isDate(L.end) && L.end < today)) out.push({ kind: 'rent', unit: k, amount: num(L.rent), day: +L.dueDay || 1, src: 'file', paidUntil: L.paidUntil || null, start: L.start || null, end: L.end || null, type: 'Rent' });
      billsOf(k).forEach(function (b) { out.push({ kind: 'bill', unit: k, amount: perMonth(b), day: +b.dueDay || +String(b.nextDue || '').slice(8, 10) || 1, src: 'file', paidUntil: b.lastPaid || null, type: b.type || 'bill', real: num(b.amount), months: FREQ[b.freq] || 1, nextDue: b.nextDue || null }); });
    });
    if (baseMonth) {
      var matched = {}; missing(baseMonth).matched.forEach(function (x) { matched[x.id] = 1; });
      X.expenses.forEach(function (e) {
        if (e.cls === 'capex' || e.kind !== 'fixed' || e.date < baseMonth || e.date > monthEnd(baseMonth) || matched[e.id]) return;
        var k = (e.unit && keyOf[e.unit]) || null;
        if (k && !U[k].active) return;
        if (k && isRent(e) && leaseOf(k)) return;
        if (k && isBill(e) && billsOf(k).length) return;
        out.push({ kind: isRent(e) ? 'rent' : isBill(e) ? 'bill' : 'fixed', unit: k, amount: e.amount, day: +e.date.slice(8, 10), src: 'record', type: e.type });
      });
    }
    return out;
  })();
  /* one payment day a month (settings.payDay): the owner pays everything monthly by that date */
  var payDay = num(S.payDay) >= 1 ? Math.min(28, Math.round(num(S.payDay))) : 0;
  if (payDay) recur.forEach(function (r) { r.day = payDay; if (r.months > 1 && isDate(r.nextDue)) r.nextDue = onDay(monthStart(r.nextDue), payDay); });
  var last3 = (good.length ? good : costMonths).slice(-3);
  var varNights = sum(last3, function (m) { return pl(m, monthEnd(m) < today ? monthEnd(m) : today).nights; });
  var run = { fixed: sum(recur, function (r) { return r.amount; }), rent: sum(recur.filter(function (r) { return r.kind === 'rent'; }), function (r) { return r.amount; }), months: last3, base: baseMonth };
  run.other = run.fixed - run.rent;
  run.varPerNight = varNights ? sum(last3, function (m) { return month(m).variable; }) / varNights : 0;
  run.known = run.fixed > 0;

  /* the month the health check is read on: the newest one that is complete enough and has sold nights */
  var focus = (function () { for (var i = months.length - 1; i >= 0; i--) if (month(months[i]).near && month(months[i]).nights) return months[i]; return thisMonth; })();

  /* ---------------- break-even ---------------- */
  function breakEven(ms) {
    var m = month(ms), fixed = m.recorded && m.near ? m.fixed + m.missing.total : run.fixed, vpn = m.recorded && m.nights && m.near ? m.variable / m.nights : run.varPerNight;
    var o = { fixed: fixed, varPerNight: vpn, perNight: m.perNight, avail: m.avail, nights: m.nights, est: !(m.recorded && m.near) || m.missing.total > 0 };
    var each = m.perNight == null ? null : m.perNight - vpn;
    o.each = each; o.need = fixed > 0 && each > 0 ? fixed / each : null;
    o.occ = o.need != null && m.avail ? o.need / m.avail : null; o.cushion = o.need != null && m.nights ? 1 - o.need / m.nights : null;
    o.rate = m.nights ? fixed / m.nights + vpn : null; /* the take-home per night that just covers the costs at these nights */
    return o;
  }

  /* ---------------- owed to you / what you owe ---------------- */
  function bucket(due) { if (!due || due >= today) return 'notdue'; var n = diff(due, today); return n <= 30 ? 'd30' : n <= 60 ? 'd60' : 'd61'; }
  function payoutDue(b) { return payoutOn(payoutRule(S, b.site), b.in, b.out); }
  function paidFor(k, ms, kind) { return recorded(ms, k, kind === 'rent' ? isRent : isBill) > 0 || (kind === 'rent' && missing(ms).matched.some(function (x) { return x.unit === k; })); }
  var PM = payments(X.bookings, items), bookingOf = PM.of, paidBy = PM.by, settled = PM.settled, TOL = function (x) { return Math.max(2, x * 0.01); };
  var payouts = { list: [], sites: [], open: [], received: 0, recent: 0, diff: 0, spare: 0 };
  items.forEach(function (it) {
    if (it.kind !== 'payout' || !isDate(it.date)) return;
    var st = (it.stays || []).filter(function (s) { return bookingOf[s.id]; }), exp = sum(st, function (s) { return expects(bookingOf[s.id]); });
    var df = num(it.amount) - exp; payouts.list.push({ id: it.id, item: it, site: it.site, date: it.date, amount: num(it.amount), expected: st.length ? exp : null, diff: st.length ? df : null, stays: st.length, state: !st.length ? 'none' : Math.abs(df) <= TOL(exp) ? 'match' : df < 0 ? 'less' : 'more' });
    payouts.received += num(it.amount); if (it.date >= add(today, -90)) payouts.recent += num(it.amount); if (!st.length) payouts.spare += num(it.amount);
  });
  payouts.list.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.amount - a.amount; });
  var owed = (function () {
    var o = { stays: [], sites: {}, deposits: [], other: [], payables: [], loans: [], held: [], claims: [], bills: [], taxDue: 0 };
    X.bookings.forEach(function (b) {
      if (b.site === 'direct') { if (b.live && !b.paid && b.in <= today && num(b.total) > 0) o.stays.push({ id: b.id, guest: b.guest, unit: keyOf[b.unit] || null, amount: num(b.total), due: b.in, age: diff(b.in, today) }); return; }
      if (!b.live && !b.kept) return;
      if (b.in > today) return; /* stays that have not started are income still to come, not money owed */
      var s = o.sites[b.site] || (o.sites[b.site] = { site: b.site, upto: (S.paidUpto || {})[b.site] || null, late: 0, soon: 0, unconfirmed: 0, list: [] });
      var amt = (b.gross - b.fee) * (b.live ? 1 : b.kept), due = payoutDue(b), flagged = !!(S.unpaid || {})[b.id], got = paidBy[b.id]; if (!(amt > 0) || settled(b)) return; if (got) amt -= got.paid;
      var st = flagged ? 'late' : got ? (due > today ? 'soon' : 'late') : s.upto && b.out <= s.upto ? null : due > today ? 'soon' : s.upto ? 'late' : b.out >= add(today, -60) ? 'unconfirmed' : null;
      if (st) { s[st] += amt; s.list.push({ id: b.id, guest: b.guest, in: b.in, out: b.out, due: due, amount: amt, state: st }); }
    });
    keys.forEach(function (k) {
      var L = leaseOf(k); if (!L) return;
      [['deposit', 'Security deposit'], ['utilityDeposit', 'Utility deposit']].forEach(function (f) { if (num(L[f[0]]) > 0) o.deposits.push({ id: 'file:' + k + ':' + f[0], file: U[k].ids.filter(function (id) { return files[id] && files[id].lease === L; })[0], unit: k, title: f[1], party: '', amount: num(L[f[0]]), left: num(L[f[0]]), due: L.end || null, status: isDate(L.end) && L.end < today ? 'ended' : 'open' }); });
    });
    items.forEach(function (it) {
      var row = { id: it.id, item: it, unit: (it.unit && keyOf[it.unit]) || null, title: it.title, party: it.party || '', amount: num(it.amount), left: remaining(it), due: it.due || null, status: it.status || 'open' };
      if (!row.left) return;
      if (it.kind === 'deposit') o.deposits.push(row); else if (it.kind === 'receivable') o.other.push(row); else if (it.kind === 'payable') o.payables.push(row); else if (it.kind === 'loan') o.loans.push(row); else if (it.kind === 'held') o.held.push(row);
    });
    X.expenses.forEach(function (e) { if (e.claim) o.claims.push({ id: e.id, title: e.type, unit: (e.unit && keyOf[e.unit]) || null, amount: e.amount, left: e.amount, due: e.date }); });
    /* rent and bills in the unit files for this month, not marked paid and not recorded as an expense */
    recur.forEach(function (r) {
      if (r.src !== 'file') return;
      var due = r.kind === 'bill' && r.months > 1 ? r.nextDue : onDay(thisMonth, r.day);
      if (!isDate(due) || due >= today || due < thisMonth || (r.paidUntil && r.paidUntil >= due) || (r.start && due < r.start) || paidFor(r.unit, thisMonth, r.kind)) return;
      o.bills.push({ id: r.kind + ':' + r.unit + ':' + r.type, title: r.kind === 'rent' ? 'Rent' : r.type.charAt(0).toUpperCase() + r.type.slice(1), unit: r.unit, amount: r.real || r.amount, left: r.real || r.amount, due: due });
    });
    var S1 = Object.keys(o.sites).map(function (k) { return o.sites[k]; });
    o.siteList = S1.filter(function (s) { return s.late + s.soon + s.unconfirmed > 0 || s.upto; }).sort(function (a, b) { return (b.late + b.soon + b.unconfirmed) - (a.late + a.soon + a.unconfirmed); });
    o.staysTotal = sum(o.stays, function (x) { return x.amount; }); o.late = sum(S1, function (s) { return s.late; }); o.soon = sum(S1, function (s) { return s.soon; }); o.unconfirmed = sum(S1, function (s) { return s.unconfirmed; });
    function left(a) { return sum(a, function (x) { return x.left; }); }
    o.depositsTotal = left(o.deposits); o.otherTotal = left(o.other); o.payTotal = left(o.payables); o.loanTotal = left(o.loans); o.heldTotal = left(o.held); o.claimTotal = left(o.claims); o.billTotal = left(o.bills);
    /* collectable now and soon; deposits come back only when a lease ends, so they stand apart */
    o.receivable = o.staysTotal + o.late + o.soon + o.otherTotal; o.inTotal = o.receivable + o.depositsTotal;
    o.outTotal = o.payTotal + o.loanTotal + o.heldTotal + o.claimTotal + o.billTotal; o.netPosition = o.inTotal - o.outTotal;
    var pm = addMonths(thisMonth, -1); o.tax = month(pm).tax; o.taxMonth = pm;
    var age = { notdue: 0, d30: 0, d60: 0, d61: 0 }, ageOut = { notdue: 0, d30: 0, d60: 0, d61: 0 };
    o.stays.forEach(function (x) { age[bucket(x.due)] += x.amount; }); o.other.forEach(function (x) { age[bucket(x.due)] += x.left; });
    S1.forEach(function (s) { s.list.forEach(function (x) { if (x.state !== 'unconfirmed') age[bucket(x.due)] += x.amount; }); });
    [o.payables, o.loans, o.held, o.claims, o.bills].forEach(function (a) { a.forEach(function (x) { ageOut[a === o.loans || a === o.held ? 'notdue' : bucket(x.due)] += x.left; }); });
    o.age = age; o.ageOut = ageOut; o.overdue = age.d30 + age.d60 + age.d61;
    return o;
  })();

  /* per site, over the stays that were matched: expected against received, the fee it really kept, and the usual days */
  (function () {
    var by = {};
    X.bookings.forEach(function (b) {
      if (b.site === 'direct' || b.in > today || (!b.live && !b.kept)) return; var e = expects(b), p = paidBy[b.id]; if (!(e > 0)) return;
      if (!settled(b)) payouts.open.push({ id: b.id, site: b.site, guest: b.guest, unit: keyOf[b.unit] || null, in: b.in, out: b.out, due: payoutDue(b), amount: e - (p ? p.paid : 0) });
      if (!p) return;
      var r = by[b.site] || (by[b.site] = { site: b.site, stays: 0, gross: 0, expected: 0, paid: 0, days: [], plan: [], est: 0 }), rule = payoutRule(S, b.site);
      r.rule = rule; if (!settled(b)) return; r.stays++; r.gross += b.gross * (b.live ? 1 : num(b.kept)); r.expected += e; r.paid += p.paid; r.days.push(diff(rule[0] === 'in' ? b.in : b.out, p.last)); r.plan.push(diff(rule[0] === 'in' ? b.in : b.out, payoutDue(b))); if (b.feeEst) r.est++;
    });
    payouts.sites = Object.keys(by).map(function (k) { var r = by[k]; r.diff = r.paid - r.expected; r.fee = r.gross ? 1 - r.expected / r.gross : null; r.realFee = r.gross ? 1 - r.paid / r.gross : null; r.day = r.days.length ? Math.round(median(r.days)) : null; r.planDay = r.plan.length ? Math.round(median(r.plan)) : null; r.newDay = (r.rule[0] === 'in' || r.rule[0] === 'out') && r.days.length >= 3 && r.day >= 0 && r.day <= 90 && Math.abs(r.day - r.planDay) >= (num(r.rule[2]) ? 3 : 2) ? r.day : null; return r; }).filter(function (r) { return r.stays; }).sort(function (a, b) { return b.paid - a.paid; });
    payouts.open.sort(function (a, b) { return a.out < b.out ? 1 : a.out > b.out ? -1 : 0; }); payouts.diff = sum(payouts.sites, function (r) { return r.diff; }); payouts.matched = sum(payouts.sites, function (r) { return r.stays; });
  })();

  /* the newest bank balance written down */
  var balance = items.filter(function (i) { return i.kind === 'balance' && isDate(i.date) && i.date <= today; }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : String(b.createdAt || '').localeCompare(String(a.createdAt || '')); })[0] || null;

  /* recent take-home per night and occupancy: the last two complete months (or what there is) */
  var recent = (function () { var l = months.filter(function (m) { return month(m).near && month(m).nights; }).slice(-2); if (!l.length) l = [thisMonth]; var n = sum(l, function (m) { return month(m).nights; }), a = sum(l, function (m) { return month(m).avail; }), v = sum(l, function (m) { return month(m).net - month(m).keptNet; }); return { months: l, perNight: n ? v / n : null, occ: a ? n / a : 0 }; })();

  /* ---------------- nights ahead ---------------- */
  function ahead(from, to) { var p = pl(from, to), o = open(from, to), a = p.nights + o; return { from: from, to: to, nights: p.nights, open: o, avail: a, occ: a ? p.nights / a : null, net: p.net, perNight: p.perNight }; }
  var demand = (function () {
    var end = add(today, 89), o = { all: ahead(today, end), n30: ahead(today, add(today, 29)), n60: ahead(add(today, 30), add(today, 59)), n90: ahead(add(today, 60), end), weeks: [], months: [], grid: [], end: end };
    for (var w = 0; w < 13; w++) { var a = add(today, w * 7), z = add(a, 6); o.weeks.push(ahead(a, z < end ? z : end)); }
    for (var m = thisMonth, i = 0; i < 4; i++, m = addMonths(m, 1)) { var x = ahead(i ? m : today, monthEnd(m)); x.ms = m; x.full = month2(m); o.months.push(x); }
    active.forEach(function (k) { var row = { unit: k, cells: [] }; for (var x = today; x <= end; x = add(x, 1)) row.cells.push(nightOf(k, x)); o.grid.push(row); });
    /* nights for the next 90 days booked in the last 14 days, and in the 14 days before */
    function pace(a, z) { return sum(X.bookings.filter(function (b) { var c = String(b.created || '').slice(0, 10); return b.live && c >= a && c <= z; }), function (b) { return nightsIn(b, today, end); }); }
    o.pace = pace(add(today, -13), today); o.paceBefore = pace(add(today, -27), add(today, -14));
    /* how full the next 30 nights were 30 days ago, by the bookings that already existed then */
    var was = add(today, -30), wasTo = add(today, -1); o.wasNights = sum(X.bookings.filter(function (b) { return b.live && String(b.created || '').slice(0, 10) < was; }), function (b) { return nightsIn(b, was, wasTo); });
    var wa = avail(was, wasTo); o.wasOcc = wa ? o.wasNights / wa : null;
    o.potential = recent.perNight != null ? o.all.open * (recent.perNight - run.varPerNight) : null;
    return o;
  })();
  function month2(ms) { var p = pl(ms, monthEnd(ms)); p.avail = p.nights + sum(active, function (k) { var n = 0; for (var x = ms; x <= monthEnd(ms); x = add(x, 1)) if (nightOf(k, x) === 'open') n++; return n; }); p.occ = p.avail ? p.nights / p.avail : null; return p; }

  /* ---------------- what has to be paid, one by one, up to `end` ----------------
     [{date, f, kind, type, title, unit, amount, late, guess}]. late: its day has passed and nobody recorded it. guess: a
     fixed cost of last month (a salary, say) whose day has passed this month without a record; the forecast leaves it out. */
  function dues(end) {
    var L = [], thisM = X.expenses.filter(function (e) { return e.cls !== 'capex' && e.date >= thisMonth && e.date <= monthEnd(today); });
    /* a cost that repeats from the records is paid for this month once a like amount of that type is recorded */
    function paidNow(r) { for (var i = 0; i < thisM.length; i++) { var e = thisM[i]; if (e.type === r.type && ((e.unit && keyOf[e.unit]) || null) === r.unit && Math.abs(e.amount - r.amount) <= r.amount * 0.25) { thisM.splice(i, 1); return true; } } return false; }
    recur.forEach(function (r) {
      var f = r.kind === 'rent' ? 'rent' : r.kind === 'bill' ? 'bills' : 'other', x;
      function one(date, amount, guess) { L.push({ date: date, f: f, kind: r.kind, type: r.type, unit: r.unit, amount: amount, late: !!guess, guess: !!guess }); }
      if (r.months > 1) { if (isDate(r.nextDue)) { x = r.nextDue; for (var g = 0; x <= end && g < 60; g++) { if (x >= today && !(r.paidUntil && r.paidUntil >= x)) one(x, r.real); x = onDay(addMonths(monthStart(x), r.months), r.day); } } return; }
      var done = r.src === 'record' && baseMonth < thisMonth && paidNow(r);
      for (var m = thisMonth; m <= end; m = addMonths(m, 1)) {
        var due = onDay(m, r.day); if (due > end) continue;
        if (due < today) { if (r.src === 'record' && m > baseMonth && !done) one(due, r.amount, true); continue; }
        if (r.end && due > r.end) continue; if (r.start && due < r.start) continue;
        if (r.src === 'file' ? (r.paidUntil && r.paidUntil >= due) || (m === thisMonth && paidFor(r.unit, m, r.kind)) : m <= baseMonth || (done && m === thisMonth)) continue;
        one(due, r.real || r.amount);
      }
    });
    function debt(x, kind, date, amount, late) { L.push({ id: x.id, date: date, f: 'payable', kind: kind, title: x.title, party: x.party, unit: x.unit || null, amount: amount, late: !!late }); }
    owed.bills.forEach(function (x) { debt(x, /^rent:/.test(x.id) ? 'rent' : 'bill', x.due, x.left, true); });
    owed.claims.forEach(function (x) { debt(x, 'claim', today, x.left); });
    owed.payables.forEach(function (x) { debt(x, 'payable', x.due || today, x.left, x.due && x.due < today); });
    owed.loans.forEach(function (x) { var pay = num(x.item.monthly), left = x.left; if (!pay) { if (x.due) debt(x, 'loan', x.due, left, x.due < today); return; } for (var m = thisMonth; m <= end && left > 0; m = addMonths(m, 1)) { var due = onDay(m, +x.item.day || 1); if (due < today || due > end) continue; var a = Math.min(pay, left); debt(x, 'loan', due, a); left -= a; } });
    return L.filter(function (x) { return x.date <= end && x.amount > 0; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount; });
  }
  function payoutsAhead(days) { return arrivals(X.bookings, items, S, today, days); }

  /* ---------------- 13 weeks of cash ---------------- */
  var cash = (function () {
    var W = []; for (var i = 0; i < 13; i++) W.push({ from: add(today, i * 7), to: add(today, i * 7 + 6), booked: 0, owed: 0, rent: 0, bills: 0, other: 0, payable: 0, varBooked: 0, salesExp: 0, salesStr: 0, varExp: 0, varStr: 0 });
    var end = W[12].to; function at(x) { return x < today ? 0 : x > end ? -1 : Math.floor(diff(today, x) / 7); }
    function put(date, f, v) { var i = at(date); if (i >= 0 && v) W[i][f] += v; }
    X.bookings.forEach(function (b) {
      if (b.site === 'direct') { if (b.live && !b.paid && b.in > today) put(b.in, 'booked', num(b.total)); return; }
      if (!b.live && !b.kept) return;
      if (b.in > today && !(S.payoutHold || {})[b.site]) put(payoutDue(b), 'booked', (b.gross - b.fee) * (b.live ? 1 : b.kept));
    });
    owed.siteList.forEach(function (s) { s.list.forEach(function (x) { if (x.state === 'soon') put(x.due, 'booked', x.amount); else if (x.state === 'late') put(add(today, 7), 'booked', x.amount); }); });
    owed.other.forEach(function (x) { put(x.due && x.due > today ? x.due : add(today, 14), 'owed', x.left); });
    owed.stays.forEach(function (x) { put(add(today, 14), 'owed', x.amount); });
    /* nights not sold yet: what recent occupancy would add on top of the nights booked, paid about a week later */
    demand.weeks.forEach(function (w, i) {
      var t = Math.min(0.95, recent.occ), t2 = Math.min(0.95, recent.occ + 0.1), e = clamp(t * w.avail - w.nights, 0, w.open), s = clamp(t2 * w.avail - w.nights, 0, w.open);
      W[i].varBooked = w.nights * run.varPerNight; W[i].varExp = e * run.varPerNight; W[i].varStr = s * run.varPerNight;
      if (i < 12 && recent.perNight) { W[i + 1].salesExp += e * recent.perNight; W[i + 1].salesStr += s * recent.perNight; }
    });
    dues(end).forEach(function (x) { if (!x.guess) put(x.date < today ? today : x.date, x.f, x.amount); });
    var o = { weeks: W, start: balance ? num(balance.amount) : null, at: balance ? balance.date : null, stale: !!(balance && diff(balance.date, today) > 10), cases: {} };
    CASES.forEach(function (c) {
      var v = o.start || 0, line = [], low = null, worst = null, inn = 0, out = 0;
      W.forEach(function (w, i) {
        var a = w.booked + (c === 'cautious' ? 0 : w.owed) + (c === 'expected' ? w.salesExp : c === 'strong' ? w.salesStr : 0);
        var z = w.rent + w.bills + w.other + w.payable + w.varBooked + (c === 'expected' ? w.varExp : c === 'strong' ? w.varStr : 0);
        v += a - z; inn += a; out += z; line.push({ in: a, out: z, close: v }); if (!low || v < low.v) low = { v: v, i: i, date: w.to }; if (!worst || a - z < worst.v) worst = { v: a - z, i: i, date: w.from };
      });
      o.cases[c] = { line: line, low: low, worst: worst, end: v, in: inn, out: out };
    });
    return o;
  })();

  /* ---------------- all the money that went in, and what came back ---------------- */
  var invest = (function () {
    var o = { months: [], capex: 0, opex: 0, missing: 0, net: 0, ownerIn: 0, ownerOut: 0 }, cumIn = 0, cumBack = 0;
    months.forEach(function (ms) {
      var me = monthEnd(ms), p = pl(ms, me < today ? me : today), x = missing(ms).total;
      o.capex += p.capex; o.opex += p.opex; o.net += p.net; o.missing += x; cumIn += p.capex + p.opex + x; cumBack += p.net;
      o.months.push({ ms: ms, capex: p.capex, opex: p.opex, missing: x, net: p.net, cumIn: cumIn, cumBack: cumBack, recorded: month(ms).recorded });
    });
    var types = {}; X.expenses.forEach(function (e) { if (e.date <= today) { var k = (e.cls === 'capex' ? 'c:' : 'o:') + e.type; types[k] = (types[k] || 0) + e.amount; } });
    o.types = Object.keys(types).map(function (k) { return { type: k.slice(2), cls: k.charAt(0) === 'c' ? 'capex' : 'opex', amount: types[k] }; }).sort(function (a, b) { return b.amount - a.amount; });
    items.forEach(function (i) { if (i.kind === 'ownerin') o.ownerIn += num(i.amount); if (i.kind === 'ownerout') o.ownerOut += num(i.amount); });
    o.deposits = owed.depositsTotal; o.running = o.opex + o.missing; o.put = o.capex + o.running + o.deposits;
    o.left = o.put - o.net; o.ahead = o.left <= 0;
    var l = last3.map(month); o.pace = l.length ? sum(l, function (m) { return m.adj; }) / l.length : null; o.paceMonths = last3;
    o.payback = !o.ahead && o.pace > 0 ? o.left / o.pace : null;
    o.noCosts = months.filter(function (m) { return !month(m).recorded && month(m).nights; });
    o.position = o.net - o.capex - o.running + owed.receivable - owed.outTotal;
    return o;
  })();

  /* ---------------- each unit on its own ---------------- */
  var unitMemo = {}, siteMemo = {};
  function units(from, to) { var k = from + to; return unitMemo[k] || (unitMemo[k] = unitsNow(from, to)); }
  function sites(from, to) { var k = from + to; return siteMemo[k] || (siteMemo[k] = sitesNow(from, to)); }
  function unitsNow(from, to) {
    var list = []; for (var m = from; m <= to; m = addMonths(m, 1)) list.push(m);
    var end = monthEnd(to), rows = keys.map(function (k) {
      var p = pl(from, end, k), miss = { rent: 0, bills: 0 }, un = 0; list.forEach(function (x) { var q = missing(x); if (q.units[k]) { miss.rent += q.units[k].rent; miss.bills += q.units[k].bills; } q.matched.forEach(function (y) { if (y.unit === k) un += y.amount; }); });
      var r = { unit: k, active: U[k].active, gross: p.gross, fees: p.fees, net: p.net, nights: p.nights, avail: avail(from, end, k), rent: p.rent + miss.rent + un, other: p.other + miss.bills, est: miss.rent + miss.bills, moved: un, capex: p.capex, perNight: p.perNight, variable: p.variable };
      r.occ = r.avail ? r.nights / r.avail : null; r.cost = r.rent + r.other; r.left = r.net - r.cost; r.rentShare = r.net > 0 && r.rent ? r.rent / r.net : null;
      var fixed = r.cost - r.variable, each = r.perNight == null ? null : r.perNight - (r.nights ? r.variable / r.nights : 0);
      r.need = fixed > 0 && each > 0 ? fixed / each : null; r.needOcc = r.need != null && r.avail ? r.need / r.avail : null; r.cushion = r.need != null && r.nights ? 1 - r.need / r.nights : null;
      r.rate = r.nights ? r.cost / r.nights : null; r.costKnown = r.cost > 0; r.lease = leaseOf(k);
      return r;
    }).filter(function (r) { return r.nights || r.cost || r.active; });
    var g = pl(from, end, null), moved = sum(rows, function (r) { return r.moved; });
    var o = { rows: rows.sort(function (a, b) { return b.left - a.left; }), general: g.opex - moved, total: range(from, to) };
    o.sum = sum(rows, function (r) { return r.left; }) - o.general; /* equals the operating profit with estimates */
    return o;
  }

  /* ---------------- leases: renew, ask for less or leave ----------------
     A month = the last (at most three) finished months with costs, per night the unit was there. carry = the highest rent the
     unit can pay with its share of the company costs before it loses money. The ask is never more than 15% off. */
  function shift(s, n) { var m = addMonths(s, n), e = monthEnd(m), q = m.slice(0, 8) + s.slice(8, 10); return q > e ? e : q; }
  var leaseMemo = null;
  function leases() {
    if (leaseMemo) return leaseMemo; var mon = 365 / 12, live = active, u = last3.length ? units(last3[0], last3[last3.length - 1]) : null, share = u && live.length ? Math.max(0, u.general) / last3.length / live.length : 0;
    var rows = live.map(function (k) {
      var L = leaseOf(k), r = u && u.rows.filter(function (x) { return x.unit === k; })[0], o = { unit: k, file: U[k].ids.filter(function (id) { return L && files[id] && files[id].lease === L; })[0] || null, rent: L ? num(L.rent) : null, start: L && isDate(L.start) ? L.start : null, end: L && isDate(L.end) ? L.end : null, noticeKnown: !!(L && num(L.noticeMonths)), notice: L ? num(L.noticeMonths) || 2 : null, deposit: L ? num(L.deposit) + num(L.utilityDeposit) : 0, share: share, state: 'none', advice: 'unknown', income: null, other: null, left: null, carry: null, ask: null };
      if (L) { if (!o.end) o.state = 'open'; else { o.days = diff(today, o.end); o.decide = shift(o.end, -o.notice); o.state = o.end < today ? 'ended' : diff(today, o.decide) <= 30 ? 'now' : diff(today, o.decide) <= 120 ? 'soon' : 'later'; } }
      var n = r && r.avail ? r.avail / mon : 0; if (n < 0.9) return o;
      o.months = n; o.income = r.net / n; o.other = r.other / n; o.occ = r.occ; o.carry = o.income - o.other - share; o.bare = !(o.other > 0); if (!L) return o;
      o.left = o.carry - o.rent; o.rentShare = o.income > 0 ? o.rent / o.income : null; var guide = o.income * targets.rentShare;
      if (o.left >= 0 && o.rent <= guide) o.advice = 'keep';
      else if (o.carry < o.rent * 0.85) o.advice = 'leave';
      else { o.advice = 'lower'; o.ask = Math.floor(Math.max(Math.min(guide, o.carry), o.rent * 0.85) / 10) * 10; o.save = o.rent - o.ask; }
      return o;
    }).sort(function (a, b) { var x = a.end || '9999', y = b.end || '9999'; return x < y ? -1 : x > y ? 1 : 0; });
    var L2 = rows.filter(function (r) { return r.rent != null; }), next = L2.filter(function (r) { return r.decide && r.end >= today; }).sort(function (a, b) { return a.decide < b.decide ? -1 : 1; })[0] || null;
    return (leaseMemo = { rows: rows, months: last3, next: next, rent: sum(L2, function (r) { return r.rent; }), deposits: sum(L2, function (r) { return r.deposit; }), soon: L2.filter(function (r) { return r.end && r.end >= today && r.days <= 183; }), ended: L2.filter(function (r) { return r.state === 'ended'; }), save: sum(L2, function (r) { return r.save || 0; }) });
  }

  /* ---------------- cost alerts ----------------
     "Usual" = the average of up to three earlier months with costs (two at least); a cost that follows the nights is scaled up
     when more nights were sold. An alert needs both the share and the amount in settings.costAlerts {pct, min, bell}. An
     alert put away (settings.costSeen[id]) stays away; its id carries the month, so next month speaks again. */
  var alertMemo = null;
  function alerts() {
    if (alertMemo) return alertMemo; var A = S.costAlerts || {}, pct = num(A.pct) > 0 ? num(A.pct) : 0.25, min = A.min != null && num(A.min) >= 0 ? num(A.min) : 50, seen = S.costSeen || {}, out = [], types = [];
    function add2(id, level, t, tv, w, wv, rm, month0, type) { out.push({ id: id, level: level, title: T(t, tv), why: T(w, wv), rm: rm, month: month0, type: type || null, seen: !!seen[id] }); }
    function before(ms) { return months.filter(function (m) { return m < ms && month(m).recorded; }).slice(-3); }
    var kindOf = {}; X.expenses.forEach(function (e) { if (e.cls !== 'capex') kindOf[e.type] = e.kind; });
    var look = [focus, thisMonth].filter(function (m, i, l) { return m && l.indexOf(m) === i && month(m).recorded; });
    look.forEach(function (ms) {
      var m = month(ms), pr = before(ms), all = {}; if (pr.length < 2) return; Object.keys(m.byType).concat(pr.reduce(function (l, x) { return l.concat(Object.keys(month(x).byType)); }, [])).forEach(function (t) { all[t] = 1; });
      Object.keys(all).forEach(function (t) {
        var now = m.byType[t] || 0, u = sum(pr, function (x) { return month(x).byType[t] || 0; }) / pr.length, nn = sum(pr, function (x) { return month(x).nights; }) / pr.length, scaled = kindOf[t] === 'fixed' || !nn ? u : u * Math.max(1, m.nights / nn), over = now - scaled;
        types.push({ month: ms, type: t, now: now, usual: u, fair: scaled, diff: over });
        if (t === 'Rent' || over < min || over < scaled * pct) return;
        if (u > 0) add2('up:' + ms + ':' + t, over > scaled * pct * 2 ? 'high' : 'medium', '{type} is {x} above the usual in {month}', { type: { t: t }, x: { m: over }, month: { mo: ms } }, '{a} is recorded; {b} is usual for that many nights.', { a: { m: now }, b: { m: scaled } }, over, ms, t);
        else add2('new:' + ms + ':' + t, 'low', 'New cost in {month}: {type}', { type: { t: t }, month: { mo: ms } }, '{a} is recorded and nothing in the months before. Find out whether it comes back every month.', { a: { m: now } }, now, ms, t);
      });
    });
    /* one month: the cost of a night sold */
    var pf = before(focus); if (pf.length >= 2 && month(focus).near && month(focus).nights >= 10) { var c1 = month(focus).cost / month(focus).nights, pn = sum(pf, function (x) { return month(x).nights; }), c0 = pn ? sum(pf, function (x) { return month(x).cost; }) / pn : 0; if (c0 > 0 && c1 > c0 * 1.2) add2('night:' + focus, 'medium', 'A sold night cost {x} in {month}, up from {y}', { x: { m: c1 }, y: { m: c0 }, month: { mo: focus } }, '{n} nights carried {a} of running costs.', { n: { n: month(focus).nights }, a: { m: month(focus).cost } }, (c1 - c0) * month(focus).nights, focus); }
    var opx = X.expenses.filter(function (e) { return e.cls !== 'capex' && e.date <= today; }).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }), since = add(today, -60);
    opx.forEach(function (e, i) {
      if (e.date < since || e.amount < min) return; var u = (e.unit && keyOf[e.unit]) || null, ms = monthStart(e.date);
      /* a standing price (the same cleaning fee again and again) is not a double entry; on one and the same day it may still be */
      var dates = {}; opx.forEach(function (q) { if (q.type === e.type && Math.abs(q.amount - e.amount) < 0.01) dates[q.date] = 1; }); var standing = Object.keys(dates).length > 3;
      for (var j = i - 1; j >= 0 && diff(opx[j].date, e.date) <= 7; j--) { var q = opx[j]; if (q.type === e.type && ((q.unit && keyOf[q.unit]) || null) === u && Math.abs(q.amount - e.amount) < 0.01 && (!standing || q.date === e.date)) { add2('dup:' + [q.id, e.id].sort().join(':'), q.date === e.date ? 'high' : 'medium', u ? '{type} of {x} for {unit} may be entered twice' : '{type} of {x} may be entered twice', { type: { t: e.type }, x: { m: e.amount }, unit: { u: u } }, 'The same amount is saved on {a} and {b}. Delete one if it is the same payment.', { a: { d: q.date }, b: { d: e.date } }, e.amount, ms, e.type); break; } }
      if (isRent(e)) return; var old = opx.slice(0, i).filter(function (q) { return q.type === e.type && ((q.unit && keyOf[q.unit]) || null) === u; }).map(function (q) { return q.amount; }), md = old.length >= 3 ? median(old) : null;
      if (md && e.amount > md * 2 && e.amount - md >= min && !out.some(function (x) { return x.id === 'up:' + ms + ':' + e.type; })) add2('big:' + e.id, 'medium', u ? '{type} of {x} for {unit} is much more than usual' : '{type} of {x} is much more than usual', { type: { t: e.type }, x: { m: e.amount }, unit: { u: u } }, 'It is saved on {a}. The middle amount before was {b}.', { a: { d: e.date }, b: { m: md } }, e.amount - md, ms, e.type);
    });
    look.concat(look.indexOf(thisMonth) < 0 ? [thisMonth] : []).forEach(function (ms) {
      keys.forEach(function (k) { var L = leaseOf(k); if (!L || (isDate(L.start) && L.start > ms) || (isDate(L.end) && L.end < monthEnd(ms))) return; var paid = recorded(ms, k, isRent), more = paid - num(L.rent); if (more > 1 && !out.some(function (x) { return x.id.indexOf('dup:') === 0 && x.type === 'Rent' && x.month === ms && x.title.v.unit.u === k; })) add2('rent:' + ms + ':' + k, 'medium', 'Rent of {unit} in {month} is {x} above the lease', { unit: { u: k }, month: { mo: ms }, x: { m: more } }, '{a} is recorded and the unit file says {b}.', { a: { m: paid }, b: { m: num(L.rent) } }, more, ms, 'Rent'); });
      var x = missing(ms), late = ms < thisMonth || +today.slice(8, 10) > (payDay || 7) + 2, us = Object.keys(x.units); if (late && x.total >= 1) add2('miss:' + ms, 'medium', '{x} of rent and bills for {month} is not recorded yet', { x: { m: x.total }, month: { mo: ms } }, 'Unit files that expect a payment: {units}. If you paid, add the expense; if not, pay it.', { units: { us: us } }, x.total, ms);
    });
    var W = { high: 0, medium: 1, low: 2 }, open = out.filter(function (x) { return !x.seen; }).sort(function (a, b) { return W[a.level] - W[b.level] || b.rm - a.rm; });
    return (alertMemo = { open: open, away: out.filter(function (x) { return x.seen; }), sum: sum(open, function (x) { return x.rm; }), types: types, before: before(focus), pct: pct, min: min, bell: A.bell !== false });
  }

  /* ---------------- guests who came back ----------------
     The same person = the same phone number or the same real e-mail (sure), or the same full name (likely: two people can share
     a name). The booking sites' own forwarding addresses say nothing about the person, so the caller leaves them out. A stay
     that touches the last one (extended, or two units at once) is the same visit. */
  var guestMemo = null;
  function nameKey(n) { n = String(n || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim(); var cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(n), w = n.split(' ').filter(function (x) { return x.length > 1; }); return cjk ? (n.replace(/ /g, '').length >= 2 ? n.replace(/ /g, '') : '') : w.length >= 2 ? n.split(' ').sort().join(' ') : ''; }
  function guests() {
    if (guestMemo) return guestMemo; var up = {}, by = {}, L = X.bookings.filter(function (b) { return b.live && b.guest; }).slice().sort(function (a, b) { return a.in < b.in ? -1 : a.in > b.in ? 1 : 0; });
    function root(x) { while (up[x] !== x) x = up[x]; return x; }
    L.forEach(function (b) { up[b.id] = b.id; });
    var links = L.map(function (b) { var ph = String(b.phone || '').replace(/\D/g, ''); return { b: b, ks: [ph.length >= 8 ? 'p' + ph.slice(-9) : null, b.email ? 'e' + b.email.toLowerCase() : null], nk: nameKey(b.guest) }; });
    links.forEach(function (l) { l.ks.forEach(function (k) { if (!k) return; if (by[k]) up[root(l.b.id)] = root(by[k]); else by[k] = l.b.id; }); });
    var sure = {}; L.forEach(function (b) { sure[b.id] = root(b.id); }); by = {};
    links.forEach(function (l) { if (!l.nk) return; if (by[l.nk]) up[root(l.b.id)] = root(by[l.nk]); else by[l.nk] = l.b.id; });
    var P = {}; L.forEach(function (b) { var r = root(b.id); (P[r] || (P[r] = [])).push(b); });
    var all = Object.keys(P).map(function (r) {
      var l = P[r], o = { id: l[l.length - 1].id, name: l[l.length - 1].guest, stays: l, visits: [], nights: 0, net: 0, fees: 0, laterFees: 0, laterNet: 0, sites: [], sure: l.every(function (b) { return sure[b.id] === sure[l[0].id]; }) };
      l.forEach(function (b) {
        var v = o.visits[o.visits.length - 1]; if (!v || b.in > v.out) { v = { in: b.in, out: b.out, site: b.site, list: [] }; o.visits.push(v); } else if (b.out > v.out) v.out = b.out; v.list.push(b);
        o.nights += b.nights; o.net += b.gross - b.fee; o.fees += b.fee; if (o.visits.length > 1) { o.laterFees += b.fee; o.laterNet += b.gross - b.fee; } if (o.sites.indexOf(b.site) < 0) o.sites.push(b.site);
      });
      var past = o.visits.filter(function (v) { return v.in <= today; }); o.last = past[past.length - 1] || null; o.next = o.visits.filter(function (v) { return v.in > today; })[0] || null; return o;
    });
    var back = all.filter(function (g) { return g.visits.length > 1; }).sort(function (a, b) { return b.visits.length - a.visits.length || b.net - a.net; });
    var been = all.filter(function (g) { return g.last; });
    var invite = been.filter(function (g) { return !g.next && g.last.out <= add(today, -14) && g.last.out >= add(today, -365); }).sort(function (a, b) { return b.visits.length - a.visits.length || b.net - a.net; }).slice(0, 15);
    return (guestMemo = { all: all.length, been: been.length, back: back, share: all.length ? back.length / all.length : null, net: sum(back, function (g) { return g.laterNet; }), fees: sum(back, function (g) { return g.laterFees; }), invite: invite, likely: back.filter(function (g) { return !g.sure; }).length });
  }

  /* ---------------- booking sites ---------------- */
  function sitesNow(from, to) {
    var end = monthEnd(to), p = pl(from, end), out = {};
    Object.keys(p.sites).forEach(function (s) { out[s] = Object.assign({ made: 0, cancelled: 0, lead: [], len: [] }, p.sites[s]); });
    X.bookings.forEach(function (b) {
      if (b.in < from || b.in > end) return;
      var s = out[b.site] || (out[b.site] = { site: b.site, gross: 0, fees: 0, net: 0, nights: 0, stays: 0, made: 0, cancelled: 0, lead: [], len: [] });
      s.made++; if (!b.live) { s.cancelled++; return; } if (b.created) s.lead.push(Math.max(0, diff(String(b.created).slice(0, 10), b.in))); s.len.push(b.nights);
    });
    var rows = Object.keys(out).map(function (k) { var s = out[k]; s.share = p.net > 0 ? s.net / p.net : null; s.feePct = s.gross > 0 ? s.fees / s.gross : null; s.perNight = s.nights ? s.net / s.nights : null; s.cancel = s.made ? s.cancelled / s.made : null; s.leadMed = median(s.lead); s.lenAvg = s.len.length ? sum(s.len) / s.len.length : null; return s; }).sort(function (a, b) { return b.net - a.net; });
    return { rows: rows, total: p, top: rows[0] || null };
  }

  /* ---------------- our open nights against the competitors' middle price (totals only, never one listing) ---------------- */
  var market = (function () {
    var K = X.market || { state: 'none', days: [] }, d = (K.days || []).filter(function (x) { return x.med > 0; });
    var o = { state: K.state, at: K.at || null, site: K.site || null, days: d, open: 0, low: 0, high: 0, gapRM: 0, overRM: 0, ours: null, med: null, gap: null };
    var op = d.filter(function (x) { return x.open > 0 && x.ours > 0; }), a = 0, b = 0;
    op.forEach(function (x) { a += x.ours * x.open; b += x.med * x.open; o.open += x.open; if (x.ours < x.med * 0.9) { o.low += x.open; o.gapRM += (x.med * 0.95 - x.ours) * x.open; } else if (x.ours > x.med * 1.1) { o.high += x.open; o.overRM += (x.ours - x.med * 1.05) * x.open; } });
    if (o.open) { o.ours = a / o.open; o.med = b / o.open; o.gap = o.ours / o.med - 1; }
    o.week = [0, 1].map(function (w) { var l = op.filter(function (x) { var g = new Date(utc(x.date)).getUTCDay(); return (g === 5 || g === 6 ? 1 : 0) === w; }), n = sum(l, function (x) { return x.open; }); return { open: n, ours: n ? sum(l, function (x) { return x.ours * x.open; }) / n : null, med: n ? sum(l, function (x) { return x.med * x.open; }) / n : null }; });
    return o;
  })();

  /* ---------------- how much of the picture is there ---------------- */
  function gaps() {
    var out = [];
    function g(id, t, v, go, w) { out.push({ id: id, text: T(t, v), go: go, w: w }); }
    invest.noCosts.slice(-6).reverse().forEach(function (m) { g('costs:' + m, 'No running costs are recorded for {month}, so its profit is not known.', { month: { mo: m } }, 'expenses', 2); });
    if (!X.expenses.some(function (e) { return e.cls === 'capex'; })) g('capex', 'No purchases (furniture, appliances, renovation) are recorded, so the money invested reads too low.', {}, 'expenses', 2);
    var x = missing(focus); if (x.total && month(focus).recorded) g('missing', '{x} of rent and bills in the unit files has no matching expense in {month}. The reports add it as an estimate.', { x: { m: x.total }, month: { mo: focus } }, 'expenses', 1);
    if (X.filesRead === false) g('files', 'You cannot see the unit files, so rent, bills and deposits from them are left out.', {}, null, 2);
    var bare = active.filter(function (k) { return !leaseOf(k) && !(baseMonth && recorded(baseMonth, k, isRent) > 0); });
    if (bare.length && X.filesRead !== false) g('rent', 'No rent is known for {units}. Add it to the unit file, or ignore this if you own the unit.', { units: { us: bare } }, 'properties', 1);
    var loose = X.expenses.filter(function (e) { return isRent(e) && !(e.unit && keyOf[e.unit]) && e.date >= addMonths(thisMonth, -2); }); if (loose.length) g('loose', 'Rent of {x} is saved without a unit, so it cannot be counted against one.', { x: { m: sum(loose, function (e) { return e.amount; }) } }, 'expenses', 1);
    if (cash.stale) g('balance', 'The bank balance is from {date}. Add today’s for a better forecast.', { date: { d: balance.date } }, 'item:balance', 1);
    if (!owed.deposits.length) g('deposits', 'No deposits are recorded. Add the security and utility deposits you paid.', {}, 'item:deposit', 1);
    if (owed.unconfirmed > 0) g('payouts', '{x} of booking-site payouts from the last 60 days is not confirmed as received.', { x: { m: owed.unconfirmed } }, 'payouts', 1);
    if (market.state !== 'live') g('market', market.state === 'old' ? 'The competitor prices are more than 30 days old, so they are not used.' : 'No live competitor prices are connected, so your market position is not known.', {}, 'pricing', 1);
    return out;
  }
  var gapList = gaps(), complete = clamp(1 - sum(gapList, function (g) { return g.w; }) / 18, 0, 1);
  function sure(needs) { /* how sure an analyst's view can be, from the gaps that touch it */
    var hit = gapList.filter(function (g) { return needs.indexOf(g.id.split(':')[0]) >= 0; }), w = sum(hit, function (g) { return g.w; });
    return { level: w === 0 ? 'high' : w <= 2 ? 'medium' : 'low', gaps: hit };
  }

  /* ---------------- the score ---------------- */
  var ratings = (X.reviews || []).filter(function (r) { return r.date <= today && r.stars > 0; }), recentR = ratings.filter(function (r) { return r.date >= add(today, -90); }); if (recentR.length < 5) recentR = ratings;
  var rating = recentR.length ? sum(recentR, function (r) { return r.stars; }) / recentR.length : null;
  function score(ms) {
    var m = month(ms), be = breakEven(ms), st = sites(ms, ms), costs = m.recorded || run.known, cost30 = run.fixed > 0 && recent.perNight ? run.fixed / Math.max(1, recent.perNight - run.varPerNight) : null;
    var profit = m.recorded ? m.adj : m.net - run.fixed - run.varPerNight * m.nights, margin = m.net > 0 ? profit / m.net : null, late = m.net > 0 ? owed.overdue / m.net : null;
    var months3 = balance && run.fixed ? num(balance.amount) / run.fixed : null, top = st.top ? st.top.share : null, booked = cost30 ? demand.n30.nights / cost30 : null;
    function part(id, name, weight, v, lo, hi, text) { return { id: id, name: name, weight: weight, value: v, score: v == null ? null : Math.round(clamp((v - lo) / (hi - lo), 0, 1) * 100), text: text }; }
    var parts = [
      part('profit', 'Profitability', balance ? 25 : 30, costs ? margin : null, 0, targets.margin, margin == null || !costs ? T('Needs the running costs of the month.') : T('{x} of the income after site fees is left once running costs are paid. Target {t}.', { x: { p: margin }, t: { p: targets.margin } })),
      part('cushion', 'Break-even cushion', balance ? 20 : 25, be.cushion, 0, targets.cushion, be.cushion == null ? T('Needs the rent and other fixed costs.') : T('Costs are covered at {a} nights and {b} were sold. Target: {t} spare.', { a: { n: Math.ceil(be.need) }, b: { n: m.nights }, t: { p: targets.cushion } })),
      part('cash', 'Cash cover', 15, months3, 0, targets.cashMonths, months3 == null ? T('Needs the rent and other fixed costs.') : T('The bank balance covers {x} months of fixed costs. Target {t}.', { x: { n: months3, dp: 1 }, t: { n: targets.cashMonths, dp: 0 } })),
      part('collect', 'Collections', 10, late == null ? null : -late, -0.2, 0, late == null ? T('Needs a month with stays.') : T('{x} is past due, {p} of a month’s income after fees. Target: nothing past due.', { x: { m: owed.overdue }, p: { p: late } })),
      part('demand', 'Bookings ahead', balance ? 15 : 20, booked, 0, 1, booked == null ? T('Needs the fixed costs and recent stays.') : T('{a} nights are booked for the next 30 days and {b} cover the fixed costs.', { a: { n: demand.n30.nights }, b: { n: Math.ceil(cost30) } })),
      part('spread', 'Spread across sites', 10, top == null ? null : -top, -0.8, -targets.topSite, top == null ? T('Needs a month with stays.') : T('{site} brings {x} of the income. Target: no site above {t}.', { site: { s: st.top.site }, x: { p: top }, t: { p: targets.topSite } })),
      part('rating', 'Guest rating', 5, rating, 4, targets.rating, rating == null ? T('Needs guest reviews.') : T('Guests give {x} out of 5. Target {t}.', { x: { n: rating, dp: 2 }, t: { n: targets.rating, dp: 1 } }))
    ];
    if (!balance) parts = parts.filter(function (p) { return p.id !== 'cash'; }); /* its weight goes to profit, break-even and bookings */  /* the bank balance is optional: never asked for, never counted as missing */
    var have = parts.filter(function (p) { return p.score != null; }), w = sum(have, function (p) { return p.weight; }), total = w >= 40 ? Math.round(sum(have, function (p) { return p.score * p.weight; }) / w) : null;
    return { ms: ms, total: total, band: total == null ? null : total >= 75 ? 'strong' : total >= 50 ? 'steady' : total >= 25 ? 'watch' : 'risk', parts: parts, weight: w, margin: costs ? margin : null, profit: costs ? profit : null, be: be, month: m };
  }

  /* ---------------- budget: one record per month (kind 'budget': month, nights, income, costs by type, capex) ---------------- */
  var budgets = {}; items.forEach(function (it) { if (it.kind === 'budget' && isDate(it.month)) budgets[monthStart(it.month)] = it; });
  function daysOf(ms) { return diff(ms, monthEnd(ms)) + 1; }
  /* a first budget from the records: recent occupancy and take-home, the fixed costs, and other costs as in the last months */
  function budgetStart(ms) {
    var p = pl(ms, monthEnd(ms)), n = Math.max(p.nights, Math.round(active.length * daysOf(ms) * recent.occ)), c = {}, k = last3.length;
    recur.forEach(function (x) { if (x.kind === 'rent' && ((x.end && x.end < ms) || (x.start && x.start > monthEnd(ms)))) return; var t = x.kind === 'bill' && x.src === 'file' ? 'Utilities' : x.type; c[t] = (c[t] || 0) + x.amount; });
    last3.forEach(function (m) { X.expenses.forEach(function (e) { if (e.cls === 'capex' || e.kind === 'fixed' || e.date < m || e.date > monthEnd(m)) return; c[e.type] = (c[e.type] || 0) + e.amount / k; }); });
    Object.keys(c).forEach(function (t) { c[t] = Math.round(c[t]); });
    return { month: ms, nights: n, income: Math.round(n * (recent.perNight || 0)), costs: c, capex: 0 };
  }
  function budget(ms) {
    var b = budgets[ms] || null, me = monthEnd(ms), p = pl(ms, me), x = missing(ms), act = {}, t, o = { ms: ms, plan: b, state: ms === thisMonth ? 'now' : ms < thisMonth ? 'past' : 'future', nights: p.nights, income: p.net, capex: p.capex, recorded: p.costs > 0, lines: [] };
    for (t in p.byType) act[t] = p.byType[t]; if (x.rent) act.Rent = (act.Rent || 0) + x.rent; if (x.bills) act.Utilities = (act.Utilities || 0) + x.bills;
    o.cost = p.opex + x.total; o.profit = o.income - o.cost; o.passed = o.state === 'past' ? 1 : o.state === 'now' ? +today.slice(8, 10) / daysOf(ms) : 0;
    /* where the month should end: nights already sold, open nights at the recent occupancy, fixed costs still to come */
    var left = o.state === 'past' ? 0 : open(o.state === 'now' ? today : ms, me), sell = left * recent.occ; o.open = left;
    o.endIncome = o.income + sell * (recent.perNight || 0); o.endCost = o.state === 'past' ? o.cost : Math.max(o.cost, run.fixed + run.varPerNight * (o.nights + sell)); o.end = o.endIncome - o.endCost;
    if (!b) return o;
    var pc = b.costs || {}; o.planCost = sum(Object.keys(pc), function (k) { return num(pc[k]); }); o.planIncome = num(b.income); o.planNights = num(b.nights); o.planProfit = o.planIncome - o.planCost; o.planCapex = num(b.capex);
    Object.keys(pc).concat(Object.keys(act).filter(function (k) { return pc[k] == null; })).forEach(function (k) { var a = act[k] || 0, q = num(pc[k]); if (!a && !q) return; o.lines.push({ type: k, plan: q, actual: a, diff: a - q, over: a - q > Math.max(20, q * 0.05), planned: pc[k] != null }); });
    o.lines.sort(function (y, z) { return z.plan - y.plan || z.actual - y.actual; }); o.overs = o.lines.filter(function (l) { return l.over; }).sort(function (y, z) { return z.diff - y.diff; });
    o.short = o.planIncome - o.income; o.need = o.short > 0 && recent.perNight ? Math.ceil(o.short / recent.perNight) : 0;
    return o;
  }

  /* ---------------- what to do next, largest effect first ---------------- */
  var KV = { netNight: recent.perNight, occ: recent.occ, openNext30: demand.n30.open, unpaidStays: owed.staysTotal, siteLate: owed.late, marketLow: market.low, marketHigh: market.high };
  var actions = (function () {
    var out = [], each = recent.perNight != null ? recent.perNight - run.varPerNight : null;
    function a(id, title, tv, why, wv, rm, per, go, metric, better) { out.push({ id: id, title: T(title, tv), why: T(why, wv), rm: rm, per: per, go: go, metric: metric || null, value: metric ? KV[metric] : null, better: better || null }); }
    if (owed.staysTotal > 0) a('stays', 'Collect {x} from {n} direct stays that show as unpaid', { x: { m: owed.staysTotal }, n: { n: owed.stays.length } }, 'The guests have already checked in. If the money did arrive, mark the stays as paid so the reports are right.', {}, owed.staysTotal, 'once', 'owed', 'unpaidStays', 'down');
    if (owed.late > 0) a('late', 'Ask the booking sites for {x} of late payouts', { x: { m: owed.late } }, 'These stays are past their usual payout date and are not covered by the dates you confirmed.', {}, owed.late, 'once', 'payouts', 'siteLate', 'down');
    payouts.sites.forEach(function (r) { if (r.diff < -Math.max(20, r.expected * 0.02)) a('short:' + r.site, 'Find out why {site} paid {x} less than expected', { site: { s: r.site }, x: { m: -r.diff } }, r.est ? 'It kept {p} of what guests paid, against {q} in Orbique. For {n} of these stays Orbique only estimated the fee, so check the fee first.' : 'It kept {p} of what guests paid, against {q} in Orbique. Check the statement for extra charges.', { p: { p: r.realFee, dp: 1 }, q: { p: r.fee, dp: 1 }, n: { n: r.est } }, -r.diff, 'once', 'payouts'); });
    [thisMonth].concat(focus !== thisMonth ? [focus] : []).forEach(function (m) { if (!budgets[m]) return; budget(m).overs.slice(0, 2).forEach(function (l) { a('over:' + m + ':' + l.type, l.planned ? '{type}: {x} over the budget of {month}' : '{type}: {x} spent in {month} that was not in the budget', { type: { w: l.type }, x: { m: l.diff }, month: { mo: m } }, 'The budget was {a} and {b} is recorded. Find out whether it comes back every month.', { a: { m: l.plan }, b: { m: l.actual } }, l.diff, 'once', 'budget'); }); });
    if (demand.n30.open > 0 && each > 0) { var q = Math.max(1, Math.round(demand.n30.open / 4)); a('fill', 'Sell {n} more of the {m} open nights in the next 30 days', { n: { n: q }, m: { n: demand.n30.open } }, '{n} nights at {x} each after site fees and per-night costs. One night in four is an assumption, not a forecast.', { n: { n: q }, x: { m: each } }, q * each, 'month', 'demand', 'openNext30', 'down'); }
    if (market.state === 'live' && market.low >= 3) a('raise', 'Raise {n} open nights that sit well below the competitors', { n: { n: market.low } }, 'They are more than 10% under the competitors’ middle price. Going to 5% under it adds {x} if they all sell, {h} if half do.', { x: { m: market.gapRM }, h: { m: market.gapRM / 2 } }, market.gapRM / 2, 'once', 'market', 'marketLow', 'down');
    if (market.state === 'live' && market.high >= 3 && each > 0) a('lower', 'Check {n} open nights priced well above the competitors', { n: { n: market.high } }, 'They are more than 10% over the competitors’ middle price. Selling a quarter of them at {y} after fees brings {x}.', { y: { m: each * 0.9 }, x: { m: market.high / 4 * each * 0.9 } }, market.high / 4 * each * 0.9, 'once', 'market', 'marketHigh', 'down');
    var f3 = focus > addMonths(first, 1) ? addMonths(focus, -2) : first; if (f3 < first) f3 = first; if (f3 > focus) f3 = focus;
    units(focus, focus).rows.forEach(function (r) {
      if (!r.active || !r.costKnown || r.left >= 0) return;
      a('unit:' + r.unit, 'Fix or give up {unit}: it did not cover its own costs', { unit: { u: r.unit } }, 'In {month} it brought in {a} after fees and cost {b}. It needs {n} nights a month at this price, or lower rent.', { month: { mo: focus }, a: { m: r.net }, b: { m: r.cost }, n: { n: r.need == null ? 30 : Math.ceil(r.need) } }, -r.left, 'month', 'units');
    });
    var s = sites(f3, focus), top = s.top;
    if (top && top.share > targets.topSite && top.nights >= 10) { var tn = Math.round(top.nights / ((diff(f3, monthEnd(focus)) + 1) / 30.44) * 0.1), save = tn * (top.fees / Math.max(1, top.nights));
      a('site:' + top.site, 'Move one in ten {site} nights to direct bookings', { site: { s: top.site } }, '{site} brings {p} of the income and takes {f} a night in fees. {n} nights a month booked direct would keep that fee.', { site: { s: top.site }, p: { p: top.share }, f: { m: top.fees / top.nights }, n: { n: tn } }, save, 'month', 'sites'); if (!(save > 0)) out.pop(); }
    leases().rows.forEach(function (x) {
      if (!x.end || x.end < today || x.days > x.notice * 30 + 45) return; var amt = x.advice === 'lower' ? x.save : x.advice === 'leave' ? Math.max(0, -x.left) : x.rent * 0.05, t = 'Decide on the lease of {unit} before {date}', v = { unit: { u: x.unit }, date: { d: x.decide < today ? x.end : x.decide } };
      if (x.advice === 'lower') a('lease:' + x.unit, t, v, 'Ask for {a} instead of {b}: it can carry {c} at most.', { a: { m: x.ask }, b: { m: x.rent }, c: { m: x.carry } }, amt, 'month', 'leases');
      else if (x.advice === 'leave' && x.carry < x.rent / 2) a('lease:' + x.unit, t, v, 'It loses {y} a month at this rent, more than a lower rent is likely to fix.', { y: { m: -x.left } }, amt, 'month', 'leases');
      else if (x.advice === 'leave') a('lease:' + x.unit, t, v, 'It loses {y} a month at this rent. Leave, unless the rent drops to {c}.', { y: { m: -x.left }, c: { m: x.carry } }, amt, 'month', 'leases');
      else a('lease:' + x.unit, t, v, 'Rent was {x} of what it earned after fees. 5% off the rent saves {y} a month.', { x: x.rentShare != null ? { p: x.rentShare } : { w: 'an unknown share' }, y: { m: amt } }, amt, 'month', 'leases');
    });
    owed.deposits.forEach(function (x) { if (x.status === 'ended' || x.status === 'requested' || (x.due && x.due < today)) a('dep:' + x.id, 'Get back {x}: {what}', { x: { m: x.left }, what: x.title }, 'The date it should have come back has passed, or you already asked for it.', {}, x.left, 'once', 'owed'); });
    if (cash.start != null && cash.cases.cautious.low.v < 0) a('cash', 'Hold purchases until {date}: cash runs short in the cautious case', { date: { d: cash.cases.cautious.low.date } }, 'With only the nights already booked, the balance would reach {x} that week.', { x: { m: cash.cases.cautious.low.v } }, -cash.cases.cautious.low.v, 'once', 'cash');
    return out.sort(function (x, y) { return y.rm - x.rm; });
  })();

  /* last month's advice against today's figures (saved by the page once a month) */
  var review = (function () {
    var A = S.advice || {}, ks = Object.keys(A).filter(function (k) { return k < thisMonth.slice(0, 7); }).sort(), k = ks[ks.length - 1]; if (!k) return null;
    return { month: k + '-01', at: A[k].at, rows: (A[k].items || []).map(function (i) {
      var now = i.metric ? KV[i.metric] : null, still = actions.some(function (x) { return x.id === i.id; }), done = i.metric && now != null && i.value != null ? (i.better === 'down' ? now < i.value * 0.9 : now > i.value * 1.1) : !still;
      return { title: i.title, id: i.id, rm: i.rm, was: i.value, now: now, metric: i.metric, state: !still ? 'done' : done ? 'better' : 'open' };
    }) };
  })();
  function adviceSnapshot() { return { at: today, items: actions.slice(0, 5).map(function (a) { return { id: a.id, title: a.title, rm: Math.round(a.rm), metric: a.metric, value: a.value, better: a.better }; }) }; }

  /* ---------------- risks and questions ---------------- */
  var risks = (function () {
    var out = [], s = sites(focus, focus), n = demand.months[1];
    function r(level, t, v) { out.push({ level: level, text: T(t, v) }); }
    if (s.top && s.top.share > 0.6) r('high', '{site} brings {p} of the income. A lower ranking or a suspended listing there would cost about {x} a month.', { site: { s: s.top.site }, p: { p: s.top.share }, x: { m: s.top.net } });
    else if (s.top && s.top.share > targets.topSite) r('medium', '{site} brings {p} of the income. A lower ranking or a suspended listing there would cost about {x} a month.', { site: { s: s.top.site }, p: { p: s.top.share }, x: { m: s.top.net } });
    if (n && n.full.perNight && month(focus).perNight && n.full.nights >= 10) { var c = n.full.perNight / month(focus).perNight - 1; if (c < -0.1) r(c < -0.25 ? 'high' : 'medium', 'Nights booked for {month} bring {a} each after fees, {p} less than {b} in {last}.', { month: { mo: n.ms }, a: { m: n.full.perNight }, p: { p: -c }, b: { m: month(focus).perNight }, last: { mo: focus } }); }
    if (cash.start != null && cash.cases.cautious.low.v < run.fixed) r(cash.cases.cautious.low.v < 0 ? 'high' : 'medium', 'If nothing more is sold, cash falls to {x} in the week to {date}.', { x: { m: cash.cases.cautious.low.v }, date: { d: cash.cases.cautious.low.date } });
    var ends = active.filter(function (k) { var L = leaseOf(k); return L && isDate(L.end) && L.end >= today && diff(today, L.end) <= 120; }); if (ends.length) r('medium', 'Leases ending within 120 days: {units}.', { units: { us: ends } });
    var be = breakEven(focus); if (be.cushion != null && be.cushion < 0.1) r(be.cushion < 0 ? 'high' : 'medium', 'There is little room: {a} nights cover the costs and {b} were sold.', { a: { n: Math.ceil(be.need) }, b: { n: be.nights } });
    if (rating != null && rating < 4.5) r('medium', 'The guest rating is {x}. Booking sites show lower-rated places further down.', { x: { n: rating, dp: 2 } });
    if (!out.length) r('low', 'Nothing in the records stands out as a serious risk today.', {});
    return out;
  })();
  var questions = (function () {
    var q = [], u = units(focus, focus).rows.filter(function (r) { return r.active && r.costKnown; }), weak = u[u.length - 1];
    if (weak && u.length > 1) q.push(T('If the lease of {unit} came up today, would you sign it again at this rent?', { unit: { u: weak.unit } }));
    var s = sites(focus, focus); if (s.top) q.push(T('What would you do if {site} sent no bookings for a month?', { site: { s: s.top.site } }));
    if (run.fixed && balance) q.push(T('How many months could you pay {x} of fixed costs with no income?', { x: { m: run.fixed } }));
    if (invest.payback && invest.payback > 18) q.push(T('Is a payback of {n} months quick enough for another unit?', { n: { n: Math.ceil(invest.payback) } }));
    if (demand.n60.occ != null) q.push(T('Which open nights in {month} would you rather sell cheaper than leave empty?', { month: { mo: demand.months[1].ms } }));
    q.push(T('What is each hour of your own work worth, and is it in these costs?'));
    return q.slice(0, 5);
  })();

  /* ---------------- the analyst's view on each report: what happened, why, what it means, what to do ---------------- */
  function changeWhy(a, b) { /* month b against month a: nights, price, costs */
    var out = []; if (!a || !a.nights || !b.nights) return out;
    var vol = (b.nights - a.nights) * a.perNight, price = (b.perNight - a.perNight) * b.nights;
    out.push(T(vol >= 0 ? 'More nights added {x} ({a} to {b}).' : 'Fewer nights took away {x} ({a} to {b}).', { x: { m: Math.abs(vol) }, a: { n: a.nights }, b: { n: b.nights } }));
    out.push(T(price >= 0 ? 'A higher take-home per night added {x} ({a} to {b}).' : 'A lower take-home per night took away {x} ({a} to {b}).', { x: { m: Math.abs(price) }, a: { m: a.perNight }, b: { m: b.perNight } }));
    if (a.recorded && b.recorded) out.push(T(b.cost <= a.cost ? 'Running costs fell by {x}.' : 'Running costs rose by {x}.', { x: { m: Math.abs(b.cost - a.cost) } }));
    return out;
  }
  function view(id, from, to) {
    from = from || focus; to = to || focus;
    var v = { what: [], why: [], means: [], act: [], sure: null }, sc, p, s, u, prev, top = actions.slice(0, 3);
    function acts(test) { v.act = actions.filter(test).slice(0, 3); }
    if (id === 'health') {
      sc = score(to); p = month(to); prev = to > first ? month(addMonths(to, -1)) : null;
      v.what.push(sc.total == null ? T('There is not enough recorded yet to give a score.') : T('The business scores {x} out of 100 for {month}.', { x: { n: sc.total }, month: { mo: to } }));
      if (sc.profit != null) v.what.push(T(sc.profit >= 0 ? '{month} made {x} after running costs, {p} of the income after site fees.' : '{month} lost {x} after running costs.', { month: { mo: to }, x: { m: Math.abs(sc.profit) }, p: { p: sc.margin || 0 } }));
      else v.what.push(T('{month} brought in {x} after site fees. The profit needs the running costs.', { month: { mo: to }, x: { m: p.net } }));
      v.why = changeWhy(prev, p);
      var ok = sc.parts.filter(function (x) { return x.score != null; }).sort(function (a, b) { return (100 - b.score) * b.weight - (100 - a.score) * a.weight; });
      if (ok.length && ok[0].score < 100) v.means.push(T('What holds the score back most is {part}.', { part: { w: ok[0].name } }), ok[0].text);
      if (sc.be.occ != null) v.means.push(T('Costs are covered at {p} occupancy; the month ran at {q}.', { p: { p: sc.be.occ }, q: { p: p.occ || 0 } }));
      v.act = top; v.sure = sure(['costs', 'capex', 'missing', 'files', 'rent', 'balance']);
    } else if (id === 'invested') {
      v.what.push(T('{x} has gone into the business so far: {a} in purchases, {b} in running costs and {c} in deposits that come back.', { x: { m: invest.put }, a: { m: invest.capex }, b: { m: invest.running }, c: { m: invest.deposits } }));
      v.what.push(T('Stays have brought back {x} after site fees.', { x: { m: invest.net } }));
      if (invest.types.length) v.why.push(T('The largest cost so far is {type} at {x}.', { type: { w: invest.types[0].type }, x: { m: invest.types[0].amount } }));
      if (invest.missing) v.why.push(T('{x} of the running costs is estimated from the unit files.', { x: { m: invest.missing } }));
      v.means.push(invest.ahead ? T('By these records the business has earned back everything put in, with {x} over.', { x: { m: -invest.left } }) : invest.payback ? T('{x} is still to earn back. At {y} a month that takes about {n} months.', { x: { m: invest.left }, y: { m: invest.pace }, n: { n: Math.ceil(invest.payback) } }) : T('{x} is still to earn back, and the recent months do not show a profit to do it with.', { x: { m: invest.left } }));
      v.means.push(T('With what you are owed and what you owe, the business stands at {x}. Deposits are not in this.', { x: { m: invest.position } }));
      acts(function (a) { return /^(dep|stays|unit|lease)/.test(a.id); }); v.sure = sure(['costs', 'capex', 'missing', 'files', 'deposits']);
    } else if (id === 'profit') {
      p = range(from, to); prev = to > first ? month(addMonths(to, -1)) : null;
      v.what.push(T('Guests paid {a}. After site fees of {b} and running costs of {c}, {d} is left.', { a: { m: p.gross }, b: { m: p.fees }, c: { m: p.cost }, d: { m: p.adj } }));
      if (from === to) v.why = changeWhy(prev, month(to));
      if (p.rent + sum(p.list, function (x) { return x.missing.rent; }) > 0 && p.net > 0) { var rs = (p.rent + sum(p.list, function (x) { return x.missing.rent; })) / p.net; v.why.push(T('Rent takes {p} of the income after site fees. Your guide is {t} at most.', { p: { p: rs }, t: { p: targets.rentShare } })); }
      if (p.fees && p.gross) v.why.push(T('Booking sites keep {p} of what guests pay.', { p: { p: p.fees / p.gross } }));
      if (p.adjMargin != null) v.means.push(T(p.adjMargin >= targets.margin ? 'A margin of {p} is above your target of {t}.' : 'A margin of {p} is below your target of {t}.', { p: { p: p.adjMargin }, t: { p: targets.margin } }));
      if (p.noCosts.length) v.means.push(T('{n} of these months have no costs recorded, so the true profit is lower.', { n: { n: p.noCosts.length } }));
      acts(function (a) { return /^(fill|unit|site|raise|lower)/.test(a.id); }); v.sure = sure(['costs', 'missing', 'files', 'rent']);
    } else if (id === 'cash') {
      var c = cash.cases;
      if (cash.start == null) {
        v.what.push(T('In the expected case {a} comes in and {b} goes out over 13 weeks, which leaves {x}.', { a: { m: c.expected.in }, b: { m: c.expected.out }, x: { m: c.expected.end } }));
        v.what.push(T('The weakest week starts on {date}: {x}.', { date: { d: c.expected.worst.date }, x: { m: c.expected.worst.v } }));
      } else {
        v.what.push(T('From {a} in the bank, the expected case reaches {b} in 13 weeks.', { a: { m: cash.start }, b: { m: c.expected.end } }));
        v.what.push(T('The lowest point is {x} in the week to {date} if only the nights already booked are sold.', { x: { m: c.cautious.low.v }, date: { d: c.cautious.low.date } }));
      }
      v.why.push(T('{a} comes from nights already booked. {b} goes out on rent, bills and other fixed costs.', { a: { m: sum(cash.weeks, function (w) { return w.booked; }) }, b: { m: sum(cash.weeks, function (w) { return w.rent + w.bills + w.other; }) } }));
      if (cash.start != null) v.means.push(c.cautious.low.v < 0 ? T('In the cautious case the bank account runs out. Keep purchases on hold until more nights are sold.') : c.cautious.low.v < run.fixed ? T('Even the cautious case stays above zero, but below one month of fixed costs ({x}).', { x: { m: run.fixed } }) : T('Even if nothing more is sold, more than one month of fixed costs ({x}) stays in the bank.', { x: { m: run.fixed } }));
      else v.means.push(c.cautious.end < 0 ? T('The nights already booked do not pay for the next 13 weeks yet. {x} still has to come from new bookings.', { x: { m: -c.cautious.end } }) : T('The nights already booked pay for the next 13 weeks, with {x} to spare.', { x: { m: c.cautious.end } }));
      acts(function (a) { return /^(cash|stays|late|fill|dep)/.test(a.id); }); v.sure = sure(['balance', 'costs', 'missing', 'files', 'rent', 'payouts']);
    } else if (id === 'owed') {
      v.what.push(T('You are owed {a} from stays, booking sites and others, and hold {b} in deposits with owners and suppliers.', { a: { m: owed.receivable }, b: { m: owed.depositsTotal } }));
      v.what.push(T('You owe {x}.', { x: { m: owed.outTotal } }));
      if (owed.overdue) v.why.push(T('{x} is past its date.', { x: { m: owed.overdue } }));
      if (owed.unconfirmed) v.why.push(T('{x} of site payouts is not counted, because nobody has confirmed whether it arrived.', { x: { m: owed.unconfirmed } }));
      if (owed.tax > 0) v.why.push(T('{x} of tourism tax was charged to guests in {month}. If it is not paid to Customs yet, set it aside.', { x: { m: owed.tax }, month: { mo: owed.taxMonth } }));
      v.means.push(owed.receivable >= owed.outTotal ? T('What you can collect covers what you owe.') : T('What you owe is {x} more than you can collect.', { x: { m: owed.outTotal - owed.receivable } }));
      acts(function (a) { return /^(stays|late|dep)/.test(a.id); }); v.sure = sure(['payouts', 'deposits', 'files']);
    } else if (id === 'budget') {
      p = budget(to); var mv = { mo: to };
      if (!p.plan) { v.what.push(T('There is no budget for {month} yet.', { month: mv })); v.means.push(T('Start from your own records: Orbique fills in the usual nights, income and costs, and you change what you want.')); }
      else {
        if (p.state === 'past' && !p.recorded) { v.what.push(T(p.income >= p.planIncome ? 'Income was {x} above the plan.' : 'Income was {x} below the plan.', { x: { m: Math.abs(p.income - p.planIncome) } })); v.why.push(T('No running costs are recorded for {month}, so its profit is not known.', { month: mv })); }
        else if (p.state === 'past') v.what.push(T(p.profit >= p.planProfit ? '{month} made {x}, {y} more than planned.' : '{month} made {x}, {y} less than planned.', { month: mv, x: { m: p.profit }, y: { m: Math.abs(p.profit - p.planProfit) } }));
        else v.what.push(T('{x} of the {y} planned income for {month} is already booked.', { x: { m: p.income }, y: { m: p.planIncome }, month: mv }), T(p.end >= p.planProfit ? 'At the recent pace the month ends at a profit of about {x}, {y} above the plan.' : 'At the recent pace the month ends at a profit of about {x}, {y} below the plan.', { x: { m: p.end }, y: { m: Math.abs(p.end - p.planProfit) } }));
        if (p.state === 'past') { if (p.recorded) v.why.push(T(p.income >= p.planIncome ? 'Income was {x} above the plan.' : 'Income was {x} below the plan.', { x: { m: Math.abs(p.income - p.planIncome) } }), T(p.cost <= p.planCost ? 'Costs were {x} under the budget.' : 'Costs were {x} over the budget.', { x: { m: Math.abs(p.cost - p.planCost) } })); }
        else if (p.need) v.why.push(T(p.need <= p.open ? 'Reaching the planned income takes about {n} more nights; {m} are still open.' : 'Reaching the planned income takes about {n} more nights, but only {m} are still open.', { n: { n: p.need }, m: { n: p.open } })); else v.why.push(T('The nights already booked reach the planned income.'));
        if (p.overs.length) v.means.push(T('Most over budget: {type}, by {x}.', { type: { w: p.overs[0].type }, x: { m: p.overs[0].diff } })); else if (p.recorded) v.means.push(T('No cost is over its budget.')); if (!p.recorded && p.state !== 'past') v.means.push(T('No costs are recorded for {month} yet.', { month: mv }));
      }
      acts(function (a) { return /^(over:|fill)/.test(a.id); }); v.sure = sure(['costs', 'missing', 'rent']);
    } else if (id === 'payouts') {
      var wait = owed.late + owed.soon + owed.unconfirmed;
      if (payouts.list.length) v.what.push(T('{n} stays are matched with money that arrived, {x} in the last 90 days.', { n: { n: payouts.matched }, x: { m: payouts.recent } })); else v.what.push(T('No payouts are written down yet, so nobody can say which stays the sites have paid.'));
      if (wait) v.what.push(T('{x} from stays that have started is not matched yet.', { x: { m: wait } }));
      if (payouts.matched) v.why.push(Math.abs(payouts.diff) <= TOL(sum(payouts.sites, function (r) { return r.expected; })) ? T('The sites paid what the bookings showed.') : T(payouts.diff < 0 ? 'The sites paid {x} less than the bookings showed.' : 'The sites paid {x} more than the bookings showed.', { x: { m: Math.abs(payouts.diff) } }));
      payouts.sites.slice(0, 3).forEach(function (r) { if (Math.abs(r.realFee - r.fee) >= 0.005) v.why.push(T('{site} really kept {p} of what guests paid; Orbique has {q}.', { site: { s: r.site }, p: { p: r.realFee, dp: 1 }, q: { p: r.fee, dp: 1 } })); });
      if (owed.late) v.means.push(T('{x} is past the usual payout date. Ask the site before the stay gets old.', { x: { m: owed.late } }));
      payouts.sites.forEach(function (r) { if (r.newDay != null) v.means.push(T('{site} usually pays {n} days after {part}, not {m}. Set that in Payment dates for a better forecast.', { site: { s: r.site }, n: { n: r.newDay }, m: { n: r.planDay }, part: { w: r.rule[0] === 'in' ? 'check-in' : 'check-out' } })); });
      if (payouts.spare) v.means.push(T('{x} arrived without a stay beside it. Open those payouts and tick the stays.', { x: { m: payouts.spare } }));
      if (!v.means.length) v.means.push(payouts.list.length ? T('Nothing is late.') : T('Paste a bank statement or a site’s payout file, and Orbique looks for the stays.'));
      acts(function (a) { return /^(late|short)/.test(a.id); }); v.sure = sure(['payouts']);
    } else if (id === 'units') {
      u = units(from, to); var kn = u.rows.filter(function (r) { return r.costKnown; }), lose = kn.filter(function (r) { return r.left < 0; });
      if (kn[0]) v.what.push(T('{unit} leaves the most: {x} after its own costs.', { unit: { u: kn[0].unit }, x: { m: kn[0].left } }));
      if (kn.length > 1) v.what.push(T('{unit} leaves the least: {x}.', { unit: { u: kn[kn.length - 1].unit }, x: { m: kn[kn.length - 1].left } }));
      if (kn.length > 1) v.why.push(T('{a} sold {n} nights at {x}; {b} sold {m} at {y}.', { a: { u: kn[0].unit }, n: { n: kn[0].nights }, x: { m: kn[0].perNight }, b: { u: kn[kn.length - 1].unit }, m: { n: kn[kn.length - 1].nights }, y: { m: kn[kn.length - 1].perNight } }));
      var bare = u.rows.filter(function (r) { return !r.costKnown && r.nights; }); if (bare.length) v.why.push(T('No costs are known for {units}, so their result reads too high.', { units: { us: bare.map(function (r) { return r.unit; }) } }));
      v.means.push(lose.length ? T('{n} units did not cover their own costs.', { n: { n: lose.length } }) : T('Every unit with known costs covered them.'));
      if (u.general > 0) v.means.push(T('{x} of company costs still has to come out of what the units leave.', { x: { m: u.general } }));
      acts(function (a) { return /^(unit|lease|fill)/.test(a.id); }); v.sure = sure(['costs', 'missing', 'files', 'rent', 'loose']);
    } else if (id === 'leases') {
      var le = leases(), withL = le.rows.filter(function (r) { return r.rent != null; }), nx = le.next;
      if (!withL.length) v.what.push(T('No lease is written in the unit files yet.'));
      else {
        v.what.push(nx ? T(nx.decide < today ? 'The lease of {unit} ends on {end}, and the day to give notice was {date}.' : 'The next lease to decide on is {unit}: by {date}, because it ends on {end}.', { unit: { u: nx.unit }, date: { d: nx.decide }, end: { d: nx.end } }) : T('No end date is written down for a running lease.'));
        if (le.soon.length) v.what.push(T('Leases ending in the next six months: {n}.', { n: { n: le.soon.length } }));
      }
      var lv = withL.filter(function (r) { return r.advice === 'leave'; }), lw = withL.filter(function (r) { return r.advice === 'lower'; });
      if (lv.length) v.why.push(T('Cannot carry the present rent, even at 15% less: {units}.', { units: { us: lv.map(function (r) { return r.unit; }) } }));
      if (lw.length) v.why.push(T('Rent above your guide of {p} of the income, or above what the unit can carry: {units}.', { units: { us: lw.map(function (r) { return r.unit; }) }, p: { p: targets.rentShare } }));
      if (withL.length && !lv.length && !lw.length && withL.some(function (r) { return r.advice === 'keep'; })) v.why.push(T('Every unit with known figures can carry its rent.'));
      if (withL.some(function (r) { return r.bare && r.income != null; })) v.why.push(T('Only the rent is known, so the result looks too good: {units}.', { units: { us: withL.filter(function (r) { return r.bare && r.income != null; }).map(function (r) { return r.unit; }) } }));
      if (le.months.length && le.months.length < 3) v.why.push(T('Only {n} finished months with costs are behind this. A very busy or quiet month tilts the advice.', { n: { n: le.months.length } }));
      if (le.save > 0) v.means.push(T('Asking for the lower rents could save {x} a month, {y} a year.', { x: { m: le.save }, y: { m: le.save * 12 } }));
      if (le.ended.length) v.means.push(T('Lease ended according to the unit file: {units}. Sign a new one or write in the new dates.', { units: { us: le.ended.map(function (r) { return r.unit; }) } }));
      var noL = le.rows.filter(function (r) { return r.rent == null; }); if (noL.length) v.means.push(T('No lease is filed for {units}.', { units: { us: noL.map(function (r) { return r.unit; }) } }));
      if (!v.means.length) v.means.push(T('Before you renew, get it in writing that short stays are allowed.'));
      acts(function (a) { return /^lease/.test(a.id); }); v.sure = sure(['costs', 'missing', 'files', 'rent']);
    } else if (id === 'alerts') {
      var al = alerts(), hot = al.open.filter(function (x) { return x.level === 'high'; });
      v.what.push(al.open.length ? T('Cost alerts to look at: {n}, together {x}.', { n: { n: al.open.length }, x: { m: al.sum } }) : T('No cost stands out right now.'));
      if (hot[0]) v.what.push(hot[0].title); else if (al.open[0]) v.what.push(al.open[0].title);
      v.why.push(al.before.length < 2 ? T('There are not two earlier months with costs yet, so nothing can be called unusual. Double entries and missing rent are checked already.') : T('Compared with the average of {n} earlier months. A cost counts as high from {p} and {x} above that.', { n: { n: al.before.length }, p: { p: al.pct }, x: { m: al.min } }));
      v.means.push(al.open.length ? T('Look at the red ones first. Put an alert away when you know the reason.') : T('Record costs as they come in, and this report speaks up when one runs away.')); v.sure = sure(['costs', 'files', 'loose']);
    } else if (id === 'repeat') {
      var gu = guests(), fav = gu.back[0];
      v.what.push(gu.back.length ? T('Guests who came back or booked again: {n} of {m}, {p}.', { n: { n: gu.back.length }, m: { n: gu.all }, p: { p: gu.share } }) : T('No guest has come back yet, out of {m}.', { m: { n: gu.all } }));
      if (gu.net > 0) v.what.push(T('Their later visits brought {x} after site fees.', { x: { m: gu.net } }));
      if (fav) v.why.push(T('The most loyal guest came {n} times and stayed {x} nights.', { n: { n: fav.visits.length }, x: { n: fav.nights } }));
      if (gu.likely) v.why.push(T('{n} of them are matched by name only, so check before you greet them as an old guest.', { n: { n: gu.likely } }));
      if (months.length < 6) v.why.push(T('{n} months of stays are on record. Most guests need longer than that to come back.', { n: { n: months.length } }));
      if (gu.fees > 0) v.means.push(T('The sites kept {x} on those later visits.', { x: { m: gu.fees } }));
      if (gu.invite.length) v.means.push(T('Earlier guests with no new booking: {n}. They are listed below, the best first, and a short message costs nothing.', { n: { n: gu.invite.length } }));
      if (!v.means.length) v.means.push(T('Ask every happy guest for a WhatsApp number, so that you can write to them later.')); v.sure = { level: gu.likely * 2 > gu.back.length ? 'medium' : 'high', gaps: [] };
    } else if (id === 'demand') {
      var d = demand; v.what.push(T('{p} of the next 30 nights are sold, {q} of the 30 after that.', { p: { p: d.n30.occ || 0 }, q: { p: d.n60.occ || 0 } }));
      if (d.wasOcc != null && d.wasNights) v.what.push(T('30 days ago the next 30 nights stood at {p}.', { p: { p: d.wasOcc } }));
      v.why.push(T(d.pace >= d.paceBefore ? 'Booking is picking up: {a} nights in the last 14 days against {b} in the 14 before.' : 'Booking has slowed: {a} nights in the last 14 days against {b} in the 14 before.', { a: { n: d.pace }, b: { n: d.paceBefore } }));
      if (d.potential) v.means.push(T('{n} nights are open in the next 90 days. At {x} each after costs, one in four is worth {y}.', { n: { n: d.all.open }, x: { m: recent.perNight - run.varPerNight }, y: { m: d.potential / 4 } }));
      risks.forEach(function (r) { if (r.text.t.indexOf('Nights booked for') === 0) v.means.push(r.text); });
      acts(function (a) { return /^(fill|raise|lower)/.test(a.id); }); v.sure = sure(['market']);
    } else if (id === 'sites') {
      s = sites(from, to); var by = s.rows.filter(function (r) { return r.nights >= 5; }).sort(function (a, b) { return b.perNight - a.perNight; });
      if (s.top) v.what.push(T('{site} brings the most: {x}, {p} of the income after fees.', { site: { s: s.top.site }, x: { m: s.top.net }, p: { p: s.top.share } }));
      if (by.length > 1) v.why.push(T('A night on {a} leaves {x}; on {b} it leaves {y}.', { a: { s: by[0].site }, x: { m: by[0].perNight }, b: { s: by[by.length - 1].site }, y: { m: by[by.length - 1].perNight } }));
      var cx = s.rows.filter(function (r) { return r.made >= 5 && r.cancel > 0; }).sort(function (a, b) { return b.cancel - a.cancel; })[0]; if (cx) v.why.push(T('{site} has the most cancellations: {p} of its bookings.', { site: { s: cx.site }, p: { p: cx.cancel } }));
      if (s.top) v.means.push(T(s.top.share > targets.topSite ? 'That is more than your guide of {t} for one site, so a problem there would hurt.' : 'No site is above your guide of {t}.', { t: { p: targets.topSite } }));
      acts(function (a) { return /^(site|late)/.test(a.id); }); v.sure = sure(['payouts']);
    } else if (id === 'market') {
      var k = market;
      if (k.state !== 'live' || !k.open) v.what.push(T(k.state !== 'live' ? 'There are no live competitor prices to compare with.' : 'None of your open nights has both your price and a competitor price.'));
      else {
        v.what.push(T(k.gap < 0 ? 'Your open nights are {p} below the competitors’ middle price: {a} against {b}.' : 'Your open nights are {p} above the competitors’ middle price: {a} against {b}.', { p: { p: Math.abs(k.gap) }, a: { m: k.ours }, b: { m: k.med } }));
        if (k.week[1].open && k.week[0].open) v.why.push(T('Friday and Saturday: {a} against {b}. Other nights: {c} against {d}.', { a: { m: k.week[1].ours }, b: { m: k.week[1].med }, c: { m: k.week[0].ours }, d: { m: k.week[0].med } }));
        v.means.push(T('{a} open nights are more than 10% below the middle price and {b} are more than 10% above it.', { a: { n: k.low }, b: { n: k.high } }));
      }
      acts(function (a) { return /^(raise|lower|fill)/.test(a.id); }); v.sure = sure(['market']);
    }
    return v;
  }

  /* ---------------- the what-if model: start figures and the sum ---------------- */
  var whatifBase = (function () {
    var m = month(focus), g = m.nights ? (m.gross - 0) / m.nights : 0, days = 30.44, n = active.length;
    return { units: n, days: days, occ: m.occ || recent.occ || 0, gross: g, fee: m.gross ? m.fees / m.gross : 0, rent: run.rent, other: run.other, varPerNight: run.varPerNight, left: Math.max(0, invest.left), ms: focus };
  })();
  function whatif(c) {
    c = Object.assign({ price: 0, occ: 0, fee: 0, rent: 0, other: 0, units: 0 }, c || {}); var b = whatifBase, n0 = b.units || 1;
    var n = Math.max(0, b.units + c.units), av = n * b.days, occ = clamp(b.occ + c.occ, 0, 1), nights = av * occ, gross = b.gross * (1 + c.price), fee = clamp(b.fee + c.fee, 0, 0.9), each = gross * (1 - fee);
    var o = { units: n, avail: av, occ: occ, nights: nights, gross: nights * gross, fees: nights * gross * fee, net: nights * each, rent: b.rent / n0 * n * (1 + c.rent), other: b.other * (1 + c.other), variable: nights * b.varPerNight * (1 + c.other), each: each };
    o.profit = o.net - o.rent - o.other - o.variable; o.margin = o.net > 0 ? o.profit / o.net : null;
    var k = each - b.varPerNight * (1 + c.other); o.need = k > 0 ? (o.rent + o.other) / k : null; o.needOcc = o.need != null && av ? o.need / av : null; o.payback = o.profit > 0 && b.left > 0 ? b.left / o.profit : null;
    return o;
  }

  /* ---------------- one more unit: does it add profit, or only risk? ----------------
     Method: /docs/notes/business-health.md. Every start figure can be changed on the page; what is not known stays unknown
     and is never counted as a pass. The rules (ratio, reserve) are Orbique's rules of thumb. */
  var ADD = (function () {
    var near = months.filter(function (m) { return month(m).near && month(m).nights >= 5; }).slice(-12), n = active.length;
    var next = demand.months[1].full, price = next.nights >= 20 ? { v: next.perNight, ms: demand.months[1].ms } : { v: recent.perNight, ms: recent.months[recent.months.length - 1] };
    var live = X.bookings.filter(function (b) { return b.live && b.nights && b.out <= today; }), stay = live.length ? sum(live, function (b) { return b.nights; }) / live.length : null;
    var rents = recur.filter(function (r) { return r.kind === 'rent' && r.unit; }), bills = recur.filter(function (r) { return r.kind === 'bill' && r.unit; }), bu = {}; bills.forEach(function (r) { bu[r.unit] = 1; });
    /* nights when every unit on sale was sold: only then would another unit certainly have found a guest of its own */
    var from = near.length ? near[0] : first, full = 0, all = 0, take = 0;
    for (var x = from; x < today; x = add(x, 1)) { var sold = 0, on = 0; keys.forEach(function (k) { var t = nightOf(k, x); if (t === 'booked') { sold++; on++; } else if (t === 'open') on++; }); if (!on) continue; all++; if (sold === on) { full++; var p = pl(x, x); take += p.perNight || 0; } }
    var ru = {}; rents.forEach(function (r) { ru[r.unit] = (ru[r.unit] || 0) + r.amount; }); ru = Object.keys(ru).map(function (k) { return ru[k]; });
    var S2 = S.addUnit || {}, def = {
      units: 1, rent: ru.length ? Math.round(sum(ru) / ru.length) : null, bills: Object.keys(bu).length ? Math.round(sum(bills, function (r) { return r.amount; }) / Object.keys(bu).length) : null,
      clean: run.varPerNight > 0 && stay ? Math.round(run.varPerNight * stay) : null, setup: invest.capex > 0 && n ? Math.round(invest.capex / n) : null,
      occ: near.length ? Math.round(median(near.map(function (m) { return Math.min(1, month(m).occ || 0); })) * 100) / 100 : null, each: price.v == null ? null : Math.round(price.v),
      deposit: 2.5, advance: 1, exit: 3, lost: true, owed: 0, allowed: 'unknown', upOcc: 0.15, upPrice: 0.19, downOcc: 0.15, downPrice: 0.12, ratio: 2, reserve: targets.cashMonths, startMonths: 3 };
    return { base: def, start: Object.assign({}, def, S2), stay: stay, priceMonth: price.ms, months: near, full: full, nights: all, take: full ? take / full : null, buildings: Object.keys(buildings).length };
  })();
  /* flats on offer that were kept (kind 'offer'), the best first. Every one is judged by the same guides. */
  var ASK = ['units', 'rent', 'bills', 'clean', 'setup', 'occ', 'each', 'deposit', 'advance', 'exit', 'owed', 'lost', 'allowed'];
  function offers() {
    var R = { yes: 0, wait: 1, no: 2 };
    return items.filter(function (x) { return x.kind === 'offer'; }).map(function (x) { var g = {}; ASK.forEach(function (k) { if (x.in && k in x.in) g[k] = x.in[k]; }); var o = addUnit(g); return { id: x.id, name: x.name || '', in: g, o: o, known: !o.unknown.length }; }).sort(function (a, b) {
      return R[a.o.verdict] - R[b.o.verdict] || (b.known ? 1 : 0) - (a.known ? 1 : 0) || (!a.known ? 0 : ((b.o.ratio == null ? 1e9 : b.o.ratio) - (a.o.ratio == null ? 1e9 : a.o.ratio)) || b.o.cases.expected.month - a.o.cases.expected.month) || (a.name < b.name ? -1 : 1);
    });
  }
  function addUnit(c) {
    var a = Object.assign({}, ADD.start, c || {}), days = 365 / 12, k = Math.max(1, Math.round(num(a.units))), o = { in: a, units: k, unknown: [] };
    ['rent', 'bills', 'clean', 'setup', 'occ', 'each'].forEach(function (f) { if (a[f] == null || a[f] === '') o.unknown.push(f); });
    o.v = ADD.stay ? num(a.clean) / ADD.stay : 0; o.fixed = num(a.rent) + num(a.bills);
    function one(occ, each, bills) { occ = clamp(occ, 0, 1); var n = days * occ, m = n * (each - o.v) - num(a.rent) - (bills == null ? num(a.bills) : bills); return { occ: occ, each: each, nights: n * k, income: n * each * k, costs: (n * o.v + num(a.rent) + (bills == null ? num(a.bills) : bills)) * k, month: m * k, year: m * 12 * k }; }
    var occ = num(a.occ), each = num(a.each);
    o.cases = { bad: one(occ - num(a.downOcc), each * (1 - num(a.downPrice))), expected: one(occ, each), good: one(occ + num(a.upOcc), each * (1 + num(a.upPrice))) };
    o.depositSum = num(a.rent) * num(a.deposit) * k; o.cash = o.depositSum + (num(a.rent) * num(a.advance) + num(a.setup)) * k;
    o.loss = Math.max(0, -o.cases.bad.month) * num(a.exit) + (a.lost ? o.depositSum : 0) + (num(a.rent) * num(a.owed) + num(a.setup)) * k;
    o.reward = Math.max(0, o.cases.good.year); o.ratio = o.loss > 0 ? o.reward / o.loss : null;
    var m = each - o.v; o.need = m > 0 ? o.fixed / m : null; o.needOcc = o.need == null ? null : o.need / days; o.maxRent = Math.max(0, days * occ * m - num(a.bills));
    o.payback = o.cases.expected.month > 0 ? (o.cash - o.depositSum) / o.cases.expected.month : null;
    o.swing = [0.6, 1.5].map(function (q) { return one(occ, each, num(a.bills) * q).month; });
    o.floor = ADD.nights ? days * ADD.full / ADD.nights * (ADD.take || 0) : null;
    var be = breakEven(focus), st2 = sites(focus, focus).rows, two = st2.slice(0, 2).reduce(function (s, r) { return s + (r.share || 0); }, 0);
    o.reserve = balance && run.fixed + o.fixed * k ? (num(balance.amount) - o.cash) / (run.fixed + o.fixed * k) : null;
    var T2 = [], bareMin = Math.ceil(o.need || 0);
    function test(id, name, state, text) { T2.push({ id: id, name: name, state: state, text: text }); }
    var un = o.unknown.length > 0, ex = o.cases.expected.month;
    test('expected', 'It pays for itself', un ? 'unknown' : ex > 0 ? 'pass' : 'fail', o.need == null ? T('A night leaves nothing after its own costs.') : T('In the expected case it makes {x} a month. It needs {n} nights a month to cover its own costs.', { x: { m: ex }, n: { n: bareMin } }));
    test('ratio', 'Reward against risk', un ? 'unknown' : o.ratio == null || o.ratio >= num(a.ratio) ? 'pass' : 'fail', o.ratio == null ? T('A bad case would not lose money.') : T('A good year brings {a}; a bad case with leaving early costs {b}. That is {r} to 1, and the guide is {g} to 1.', { a: { m: o.reward }, b: { m: o.loss }, r: { n: o.ratio, dp: 1 }, g: { n: num(a.ratio), dp: 1 } }));
    test('allowed', 'Short stays allowed in writing', a.allowed === 'yes' ? 'pass' : a.allowed === 'no' ? 'fail' : 'unknown', T(a.allowed === 'yes' ? 'You marked that the agreement allows short stays.' : a.allowed === 'no' ? 'Without written permission the landlord or the building can stop the business.' : 'Not known yet. Read the agreement and the building’s rules before you sign.'));
    o.pace = invest.pace; o.startMonths = o.pace > 0 ? o.cash / o.pace : null;
    if (!balance) test('start', 'Your profit can pay the start', un || o.pace == null ? 'unknown' : o.pace <= 0 ? 'fail' : o.startMonths <= num(a.startMonths) ? 'pass' : 'fail', o.pace == null ? T('Needs a finished month with recorded costs.') : o.pace <= 0 ? T('Your units make no profit now, so nothing pays for the start.') : T('Starting costs {c}, which is {x} months of your present profit of {p} a month. The guide is {g} at most.', { c: { m: o.cash }, x: { n: o.startMonths, dp: 1 }, p: { m: o.pace }, g: { n: num(a.startMonths), dp: 1 } }));
    else test('reserve', 'Cash left in the bank', o.reserve == null ? 'unknown' : o.reserve >= num(a.reserve) ? 'pass' : 'fail', o.reserve == null ? T('Needs the rent and other fixed costs.') : T('After paying {c} to start, the bank balance covers {x} months of fixed costs. The guide is {g}.', { c: { m: o.cash }, x: { n: o.reserve, dp: 1 }, g: { n: num(a.reserve), dp: 1 } }));
    test('own', 'Your units cover their costs now', be.cushion == null ? 'unknown' : be.cushion >= 0 ? 'pass' : 'fail', be.cushion == null ? T('Needs the rent and other fixed costs.') : T('In {month} you sold {b} nights and needed {a}.', { month: { mo: focus }, a: { n: Math.ceil(be.need) }, b: { n: be.nights } }));
    test('guests', 'Enough guests for one more', o.floor == null || !ADD.nights ? 'unknown' : o.floor >= o.fixed ? 'pass' : 'watch', T('Every unit was sold on {a} of {b} nights. On the other nights a new unit may take guests from your own units.', { a: { n: ADD.full }, b: { n: ADD.nights } }));
    test('sites', 'Spread across sites', st2.length ? (st2[0].share > targets.topSite ? 'watch' : 'pass') : 'unknown', st2.length ? T('Your two largest booking sites bring {p} of the income. One more unit adds to that dependence.', { p: { p: Math.min(1, two) } }) : T('Needs a month with stays.'));
    if (ADD.buildings === 1 && active.length > 1) test('building', 'Spread across buildings', 'watch', T('All your units are in one building, so one new rule there would touch all of them.'));
    test('history', 'Enough history to judge', ADD.months.length >= 6 ? 'pass' : 'watch', T('{n} months of stays are on record. Six or more show the quiet months too.', { n: { n: ADD.months.length } }));
    if (num(a.bills) > 0) test('swing', 'If the bills are different', o.swing[1] > 0 ? 'pass' : 'watch', T('With bills 40% lower it makes {a} a month; with bills 50% higher, {b}.', { a: { m: o.swing[0] * k }, b: { m: o.swing[1] * k } }));
    o.tests = T2; var by = {}; T2.forEach(function (t) { by[t.id] = t.state; });
    o.verdict = by.allowed === 'fail' || by.own === 'fail' ? 'no' : by.expected === 'pass' && by.ratio === 'pass' && by.allowed === 'pass' && (by.reserve || by.start) === 'pass' ? 'yes' : 'wait';
    o.fill10 = recent.perNight == null ? null : 10 * (Math.min(recent.perNight, num(a.each) || recent.perNight) - run.varPerNight); o.empty = demand.n30.open;
    /* the highest rent that passes both money tests, to the nearest 10 */
    if (!c || !c._in) { var lo = 0, hi = Math.max(1000, num(a.rent) * 4), good2 = function (r) { var q = addUnit(Object.assign({}, a, { rent: r, _in: 1 })); return q.cases.expected.month > 0 && (q.ratio == null || q.ratio >= num(a.ratio)); }; if (!un && good2(1)) { for (var i = 0; i < 24; i++) { var mid = (lo + hi) / 2; if (good2(mid)) lo = mid; else hi = mid; } o.fairRent = Math.floor(lo / 10) * 10; } else o.fairRent = null; }
    return o;
  }
  function growthView(o) {
    var v = { what: [], why: [], means: [], act: actions.slice(0, 3), sure: sure(['costs', 'missing', 'rent', 'balance', 'capex']) }, ex = o.cases.expected, un = o.unknown.length;
    v.what.push(T(o.verdict === 'yes' ? 'Adding a unit on these terms looks favourable.' : o.verdict === 'no' ? 'Do not add a unit on these terms.' : 'Not yet: on these terms a new unit is not clearly worth the risk.'));
    if (un) v.why.push(T('Some figures for the new unit are not known yet, so the answer can still change.'));
    else { v.why.push(T(ex.month >= 0 ? 'In the expected case it adds {x} a month, {y} a year.' : 'In the expected case it loses {x} a month, {y} a year.', { x: { m: Math.abs(ex.month) }, y: { m: Math.abs(ex.year) } })); if (o.ratio != null) v.why.push(T('The good year is {r} times the loss in a bad case.', { r: { n: o.ratio, dp: 1 } })); }
    if (!un && o.fairRent) v.means.push(T('It passes both money tests at a rent of {x} or less.', { x: { m: o.fairRent } })); else if (!un) v.means.push(T('No rent makes this work at that price and occupancy.'));
    if (o.fill10 > 0 && o.empty) v.means.push(T('Your own units still have {n} open nights in the next 30. Every 10 of them you sell bring about {x}, with no new rent.', { n: { n: o.empty }, x: { m: o.fill10 } }));
    if (ADD.months.length < 6) v.sure = { level: 'low', gaps: v.sure.gaps };
    return v;
  }

  return { today: today, thisMonth: thisMonth, first: first, focus: focus, months: months, units: units, unit: U, active: active, keys: keys, targets: targets, run: run, recur: recur, recent: recent, pl: pl, month: month, range: range, missing: missing, breakEven: breakEven, avail: avail,
    raw: X, dues: dues, payoutsAhead: payoutsAhead, unitKeyOf: keyOf, rentPaid: function (k) { return paidFor(k, thisMonth, 'rent'); },
    owed: owed, payouts: payouts, budgets: budgets, budget: budget, budgetStart: budgetStart, cash: cash, invest: invest, demand: demand, sites: sites, market: market, balance: balance, score: score, rating: rating, gaps: gapList, complete: complete, actions: actions, review: review, risks: risks, questions: questions, view: view, whatifBase: whatifBase, whatif: whatif, add: ADD, addUnit: addUnit, leases: leases, guests: guests, alerts: alerts, offers: offers, askFields: ASK, growthView: growthView, payDay: payDay, adviceSnapshot: adviceSnapshot, payoutDue: payoutDue };
}

module.exports = { engine: engine, TARGETS: TARGETS, PAYOUT: PAYOUT, payoutRule: payoutRule, payoutOn: payoutOn, arrivals: arrivals, CASES: CASES, spread: spread, remaining: remaining, addMonths: addMonths, monthEnd: monthEnd, T: T };
