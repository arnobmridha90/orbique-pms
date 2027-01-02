/* The accountant pack (Reports; app/pages/accountpack.js, docs/notes/business-health.md): the lists that go to an accountant for
 * one or more whole months, and the ZIP file they travel in. Pure functions, no network. O.accountpack in the browser;
 * tests/accountpack.test.mjs.
 *
 *   build({from, to, today, cur, bookings, expenses, items, unit(id), site(id), missing})
 *     from / to: first days of the first and last month. bookings: {id, unit, site, in, out, nights, acc, cln, ext (extra charges), fee, est, tax, live,
 *     kept, paidAt, receiptNo, invoiceNo}. expenses: {id, date, unit, type, details, cls, by, method, claim, note, amount, files: [{name, mime}]}
 *     -> {end, income, costs, owed, payouts, lines, totals, receipts, checks}   (income, costs, owed and payouts are rows for a CSV)
 *   zip([{name, data: string | Uint8Array}], date) -> Uint8Array   (stored, not compressed: photos and PDFs are already)
 *
 * Income counts by the nights stayed inside the months, like Financials. Guest names, phones and e-mails stay out on purpose. */
'use strict';

function num(v) { v = +v; return isFinite(v) ? v : 0; }
function sum(a, f) { return a.reduce(function (s, x) { return s + num(f ? f(x) : x); }, 0); }
function utc(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
function iso(t) { return new Date(t).toISOString().slice(0, 10); }
function endOf(ms) { return iso(Date.UTC(+ms.slice(0, 4), +ms.slice(5, 7), 0)); }
function days(a, b) { return Math.round((utc(b) - utc(a)) / 864e5); }
function m2(v) { return (Math.round(num(v) * 100) / 100 + 0).toFixed(2); }
function slug(s, n) { return String(s || '').replace(/[^\w\-. ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 40).replace(/[. ]+$/, ''); }
var EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' };
var KIND = { deposit: 'Deposit you paid', receivable: 'Owed to you', payable: 'You owe', loan: 'Loan', held: 'Deposit you hold for a guest', ownerin: 'Money the owner put in', ownerout: 'Money the owner took out' };

function build(X) {
  var from = X.from, end = endOf(X.to), C = ' (' + X.cur + ')', inside = function (x) { return x && x >= from && x <= end; };
  /* income: a stay that crosses the edge of the period counts for its nights inside */
  var stays = X.bookings.map(function (b) {
    var k = b.live ? 1 : num(b.kept); if (!k || !(b.nights > 0)) return null;
    var a = b.in > from ? b.in : from, z = b.out <= end ? b.out : iso(utc(end) + 864e5), n = days(a, z); if (n <= 0) return null;
    var s = n / b.nights * k; return { b: b, n: n, live: !!b.live, acc: num(b.acc) * s, cln: num(b.cln) * s, ext: num(b.ext) * s, fee: num(b.fee) * s, tax: b.live ? num(b.tax) * s : 0 };
  }).filter(Boolean).sort(function (x, y) { return x.b.in < y.b.in ? -1 : x.b.in > y.b.in ? 1 : x.b.id < y.b.id ? -1 : 1; });
  var t = { acc: sum(stays, function (x) { return x.acc; }), cln: sum(stays, function (x) { return x.cln; }), ext: sum(stays, function (x) { return x.ext; }), fees: sum(stays, function (x) { return x.fee; }), tax: sum(stays, function (x) { return x.tax; }), nights: sum(stays, function (x) { return x.live ? x.n : 0; }), stays: stays.length };
  t.income = t.acc + t.cln + t.ext; t.net = t.income - t.fees;
  var income = [['Booking', 'Site', 'Unit', 'Check-in', 'Check-out', 'Nights of the stay', 'Nights in this period', 'Room' + C, 'Cleaning' + C, 'Extra charges' + C, 'Income' + C, 'Site fee' + C, 'Fee is an estimate', 'After fees' + C, 'Tourism tax' + C, 'Status', 'Guest paid on', 'Invoice', 'Receipt']].concat(stays.map(function (x) {
    var b = x.b; return [b.id, X.site(b.site), X.unit(b.unit), b.in, b.out, b.nights, x.live ? x.n : 0, m2(x.acc), m2(x.cln), m2(x.ext), m2(x.acc + x.cln + x.ext), m2(x.fee), b.est && x.fee ? 'Yes' : '', m2(x.acc + x.cln + x.ext - x.fee), m2(x.tax), x.live ? '' : 'Cancelled, still charged', b.paidAt ? String(b.paidAt).slice(0, 10) : '', b.invoiceNo || '', b.receiptNo || ''];
  }), [['Total', '', '', '', '', '', t.nights, m2(t.acc), m2(t.cln), m2(t.ext), m2(t.income), m2(t.fees), '', m2(t.net), m2(t.tax), '', '', '', '']]);

  /* costs, oldest first; each receipt gets the number of its line */
  var ex = X.expenses.filter(function (e) { return inside(e.date) && e.claim !== 'rejected'; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1; }), receipts = [], wide = String(ex.length).length;
  var rows = ex.map(function (e, i) {
    var no = String(i + 1); while (no.length < Math.max(3, wide)) no = '0' + no;
    var names = (e.files || []).map(function (f, k) {
      var ext = EXT[f.mime] || (/\.([a-z0-9]{2,4})$/i.exec(f.name || '') || [0, 'bin'])[1].toLowerCase(), n = no + (e.files.length > 1 ? String.fromCharCode(97 + k) : '') + ' ' + e.date + ' ' + slug(e.type, 30) + ' ' + m2(e.amount) + '.' + ext;
      receipts.push({ name: 'Receipts/' + n, file: f, line: no }); return n;
    });
    return [no, e.date, e.type, e.details || '', e.cls === 'capex' ? 'Purchase' : 'Running cost', e.unit ? X.unit(e.unit) : 'Company', e.by || '', e.method || '', e.claim ? { pending: 'Claim, not approved yet', approved: 'Claim, still to pay back', reimbursed: 'Claim, paid back' }[e.claim] || '' : '', e.note || '', m2(e.amount), names.join('; ') || 'No receipt', e.id];
  });
  var opex = ex.filter(function (e) { return e.cls !== 'capex'; }), cap = ex.filter(function (e) { return e.cls === 'capex'; }); t.opex = sum(opex, function (e) { return e.amount; }); t.capex = sum(cap, function (e) { return e.amount; }); t.profit = t.net - t.opex;
  var costs = [['No.', 'Date', 'Type', 'Details', 'Running cost or purchase', 'Unit', 'Paid by', 'Method', 'Claim', 'Note', 'Amount' + C, 'Receipt', 'Reference']].concat(rows, [['', '', '', '', 'Running costs', '', '', '', '', 'Total', m2(t.opex), '', ''], ['', '', '', '', 'Purchases', '', '', '', '', 'Total', m2(t.capex), '', '']]);

  /* what was open on the last day; money the owner moved is listed for the period only */
  var owed = [['Kind', 'What', 'With', 'Unit', 'Date', 'Due', 'Amount' + C, 'Paid or received by the last day' + C, 'Still open' + C]];
  (X.items || []).forEach(function (x) {
    if (!KIND[x.kind]) return; if (/^owner/.test(x.kind)) { if (inside(x.date)) owed.push([KIND[x.kind], x.title || '', x.party || '', '', x.date, '', m2(x.amount), '', '']); return; }
    if (x.date && x.date > end) return; var parts = x.parts || [], paid = sum(parts, function (p) { return !p.date || p.date <= end ? p.amount : 0; }), later = parts.some(function (p) { return p.date > end; }), left = (x.status === 'done' || x.status === 'lost') && !later ? 0 : Math.max(0, num(x.amount) - paid); if (left < 0.005) return;
    owed.push([KIND[x.kind], x.title || '', x.party || '', x.unit ? X.unit(x.unit) : '', x.date || '', x.due || '', m2(x.amount), m2(paid), m2(left)]);
  });
  var pay = (X.items || []).filter(function (x) { return x.kind === 'payout' && inside(x.date); }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var payouts = [['Arrived on', 'Site', 'Amount' + C, 'Bookings it covers', 'Note']].concat(pay.map(function (x) { return [x.date, X.site(x.site), m2(x.amount), (x.stays || []).map(function (s) { return s.id; }).join('; '), x.desc || '']; })); t.payouts = sum(pay, function (x) { return x.amount; });

  /* the profit and loss, line by line: [label, amount, 'sum' for a total] */
  var by = {}; opex.forEach(function (e) { by[e.type] = (by[e.type] || 0) + num(e.amount); }); var cby = {}; cap.forEach(function (e) { cby[e.type] = (cby[e.type] || 0) + num(e.amount); });
  function typed(o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).map(function (k) { return [k, o[k]]; }); }
  var lines = [['Room income', t.acc], ['Cleaning income', t.cln]].concat(t.ext ? [['Extra charges', t.ext]] : [], [['Income', t.income, 'sum'], ['Booking site fees', -t.fees], ['Income after site fees', t.net, 'sum']], typed(by).map(function (x) { return [x[0], -x[1]]; }), [['Running costs', -t.opex, 'sum'], ['Profit', t.profit, 'sum']], typed(cby).map(function (x) { return ['Purchase: ' + x[0], -x[1]]; }), cap.length ? [['Purchases', -t.capex, 'sum']] : []);

  var bare = ex.filter(function (e) { return !(e.files || []).length; }), est = stays.filter(function (x) { return x.b.est && x.fee > 0; }), open = ex.filter(function (e) { return e.claim === 'pending'; });
  return { end: end, income: income, costs: costs, owed: owed, payouts: payouts, lines: lines, totals: t, receipts: receipts, checks: {
    notOver: X.today <= end, bare: { n: bare.length, sum: sum(bare, function (e) { return e.amount; }) }, est: { n: est.length, sum: sum(est, function (x) { return x.fee; }) }, claims: { n: open.length, sum: sum(open, function (e) { return e.amount; }) }, missing: num(X.missing), costs: ex.length } };
}

/* ---------------- the ZIP file ---------------- */
var TABLE = null;
function crc32(u) { if (!TABLE) { TABLE = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; } } var r = 0xFFFFFFFF; for (var i = 0; i < u.length; i++) r = TABLE[(r ^ u[i]) & 255] ^ (r >>> 8); return (r ^ 0xFFFFFFFF) >>> 0; }
function zip(files, date) {
  var enc = new TextEncoder(), when = date || '2026-01-01', dd = ((+when.slice(0, 4) - 1980) << 9) | (+when.slice(5, 7) << 5) | +when.slice(8, 10), used = {}, at = 0;
  var list = files.map(function (f) {
    var name = f.name, k = 2; while (used[name.toLowerCase()]) name = f.name.replace(/(\.[^.\/]*)?$/, ' (' + k++ + ')$1'); used[name.toLowerCase()] = 1;
    var u = typeof f.data === 'string' ? enc.encode(f.data) : f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data), x = { n: enc.encode(name), u: u, crc: crc32(u), at: at }; at += 30 + x.n.length + u.length; return x;
  });
  var dir = sum(list, function (x) { return 46 + x.n.length; }), out = new Uint8Array(at + dir + 22), v = new DataView(out.buffer), p = 0;
  function common(x) { v.setUint16(p, 0x0800, true); v.setUint16(p + 2, 0, true); v.setUint16(p + 4, 0, true); v.setUint16(p + 6, dd, true); v.setUint32(p + 8, x.crc, true); v.setUint32(p + 12, x.u.length, true); v.setUint32(p + 16, x.u.length, true); v.setUint16(p + 20, x.n.length, true); p += 22; }
  list.forEach(function (x) { v.setUint32(p, 0x04034b50, true); v.setUint16(p + 4, 20, true); p += 6; common(x); v.setUint16(p, 0, true); p += 2; out.set(x.n, p); p += x.n.length; out.set(x.u, p); p += x.u.length; });
  list.forEach(function (x) { v.setUint32(p, 0x02014b50, true); v.setUint16(p + 4, 20, true); v.setUint16(p + 6, 20, true); p += 8; common(x); p += 12; v.setUint32(p, x.at, true); p += 4; out.set(x.n, p); p += x.n.length; });
  v.setUint32(p, 0x06054b50, true); v.setUint16(p + 8, list.length, true); v.setUint16(p + 10, list.length, true); v.setUint32(p + 12, dir, true); v.setUint32(p + 16, at, true); return out;
}

module.exports = { build: build, zip: zip, crc32: crc32 };
