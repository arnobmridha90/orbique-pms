/* Payout matching (Reports; app/pages/payouts.js, docs/notes/business-health.md): reads a pasted bank statement or a booking
 * site's payout file and finds the stays each payment covers. Pure functions, no network: the text never leaves the browser.
 * In the browser O.payoutread; tests/payoutread.test.mjs.
 *
 *   read(text, {today, cur, refs, site, order, col})     refs: {NORMALISED BOOKING NUMBER: {id, site}}; site: when the text has no name
 *     -> {rows: [{date, site, amount, desc, stays: [{id, amount}]}], other, minus, nodate, wrongCur, order, unsureOrder, cols, col}
 *   suggest({site, date, amount}, stays)                 stays: [{id, site, in, out, due, amount}] still waiting for money
 *     -> {ids, how: 'fit' | 'check' | 'none', expected}
 *
 * The files of the sites differ and change, so nothing depends on fixed column names: booking numbers are recognised because
 * they are in Orbique, the site by its name in the line, the columns by common words. The person checks before saving. */
'use strict';

var SITES = [['airbnb', /air\s?bnb/i], ['booking', /booking\s?\.?\s?com|\bbookingcom/i], ['agoda', /agoda/i], ['trip', /\btrip\s?\.?\s?com|ctrip|\btrip\.com|trip\s?com travel/i], ['expedia', /expedia|travelscape|hotels\.com/i], ['vrbo', /vrbo|home\s?away/i]];
var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogos: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12 };
function siteOf(s) { for (var i = 0; i < SITES.length; i++) if (SITES[i][1].test(s)) return SITES[i][0]; return null; }
function norm(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function utc(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
function diff(a, b) { return Math.round((utc(b) - utc(a)) / 864e5); }
function r2(n) { return Math.round(n * 100) / 100; }
function sum(a, f) { return a.reduce(function (s, x) { return s + (f ? f(x) : x); }, 0); }
function make(y, m, d) { if (y < 100) y += 2000; if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate() || y < 2000 || y > 2100) return null; return y + '-' + pad(m) + '-' + pad(d); }

var D_ISO = /^\s*"?(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?!\d)/, D_NUM = /^\s*"?(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4}|\d{2})(?!\d)/, D_DM = /^\s*"?(\d{1,2})[-\s\/]?([A-Za-z]{3,9})\.?(?:[-\s,\/]+(\d{4}|\d{2})(?![\d.,])(?!\s+(?:jan|feb|mar|apr|ma[yi]|ju[nl]|aug|ogos|sep|o[ck]t|nov|de[cs]|dis)))?/i, D_MD = /^\s*"?([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?(?![\d.])/;
function monthNo(w) { w = w.toLowerCase(); return MON[w.slice(0, 4)] || MON[w.slice(0, 3)] || 0; }
/* the date a text starts with -> {iso, len}; a date without a year is the newest one that is not in the future */
function dateAt(s, order, today) {
  var m = D_ISO.exec(s), v; if (m) { v = make(+m[1], +m[2], +m[3]); return v && { iso: v, len: m[0].length }; }
  if ((m = D_NUM.exec(s))) { v = order === 'mdy' ? make(+m[3], +m[1], +m[2]) : make(+m[3], +m[2], +m[1]); return v && { iso: v, len: m[0].length }; }
  var dd, mm, yy; if ((m = D_DM.exec(s)) && monthNo(m[2])) { dd = +m[1]; mm = monthNo(m[2]); yy = m[3]; } else if ((m = D_MD.exec(s)) && monthNo(m[1])) { dd = +m[2]; mm = monthNo(m[1]); yy = m[3]; } else return null;
  if (yy) v = make(+yy, mm, dd); else { v = make(+today.slice(0, 4), mm, dd); if (v && v > today) v = make(+today.slice(0, 4) - 1, mm, dd); }
  return v && { iso: v, len: m[0].length };
}
var MONEY = /[-−(]?\s?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\)?(?:\s?(?:CR|DR|-|\+)(?![A-Za-z0-9]))?(?![\d.])/g;
function amountOf(s) {
  s = String(s == null ? '' : s).trim(); if (!s) return null;
  var neg = /^[-−(]|^(?:RM|[A-Z]{3}|S?\$|[€£฿])\s?-|DR\s*$|-\s*$/i.test(s) && !/CR\s*$/i.test(s), t = s.replace(/^[-−(]?\s*(?:RM|[A-Z]{3}(?=[\s\d-])|S?\$|[€£฿])?\s*[-−]?/i, '').replace(/[)\s]|CR$|DR$|[-+]$/gi, '');
  if (!/^\d{1,3}(,\d{3})+(\.\d+)?$|^\d+(\.\d+)?$/.test(t)) return null;
  var n = parseFloat(t.replace(/,/g, '')); return isFinite(n) ? (neg ? -n : n) : null;
}
/* a CSV or a table copied from a spreadsheet -> rows of cells; null when it is plain text */
function cells(text) {
  var first = text.split(/\r?\n/).filter(function (l) { return l.trim(); }).slice(0, 12), best = null;
  ['\t', ';', ','].forEach(function (c) { var n = first.filter(function (l) { return l.replace(/"[^"]*"/g, '').replace(/\d{1,3}(,\d{3})+\.\d{2}/g, '').split(c).length >= 3; }).length; if (n >= Math.max(1, first.length * 0.6) && (!best || n > best.n)) best = { c: c, n: n }; });
  if (!best) return null;
  var out = [], row = [], cur = '', q = false, t = text.replace(/^\uFEFF/, '');
  for (var i = 0; i < t.length; i++) {
    var ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"' && !cur.trim()) { q = true; cur = ''; } else if (ch === best.c) { row.push(cur.trim()); cur = ''; } else if (ch === '\n') { row.push(cur.trim()); out.push(row); row = []; cur = ''; } else if (ch !== '\r') cur += ch;
  }
  row.push(cur.trim()); out.push(row); return out.filter(function (r) { return r.some(function (c) { return c; }); });
}
function findRef(cell, refs) {
  var k = norm(cell); if (k.length >= 6 && refs[k]) return refs[k];
  var w = String(cell).match(/[A-Za-z0-9][A-Za-z0-9-]{5,}/g) || []; for (var i = 0; i < w.length; i++) if (refs[norm(w[i])]) return refs[norm(w[i])];
  return null;
}
/* what is kept of a line: its words, without long numbers (accounts, cards) */
function clean(s) { return String(s || '').replace(/[A-Z]*\d[\d -]{5,}\d/gi, '').replace(/\s+/g, ' ').trim().slice(0, 60); }

function read(text, o) {
  o = o || {}; var refs = o.refs || {}, today = o.today, out = { rows: [], other: 0, minus: 0, nodate: 0, wrongCur: 0, order: 'dmy', unsureOrder: false, cols: [], col: null };
  text = String(text || ''); if (!text.trim()) return out;
  var C = cells(text), a12 = false, b12 = false, any = false, probe = C ? [].concat.apply([], C) : text.split(/\r?\n/);
  probe.forEach(function (x) { var m = D_NUM.exec(x); if (m) { any = true; if (+m[1] > 12) a12 = true; if (+m[2] > 12) b12 = true; } });
  out.order = o.order || (b12 && !a12 ? 'mdy' : 'dmy'); out.unsureOrder = any && a12 === b12;
  var L = C ? fromTable(C) : fromText(text.split(/\r?\n/));
  /* one payment can cover several stays: lines with a booking number join the payout line above them, or one another by day */
  var groups = {}, open = null;
  L.forEach(function (x) {
    if (x.cur && o.cur && x.cur !== o.cur) { out.wrongCur++; return; }
    if (!x.date) { out.nodate++; return; }
    var site = (x.ref && x.ref.site) || siteOf(x.desc) || o.site || null;
    if (!x.ref) {
      open = null; if (!site) { out.other++; return; } if (!(x.amount > 0)) { if (x.amount < 0) out.minus++; return; }
      var p = { date: x.date, site: site, amount: r2(x.amount), desc: clean(x.desc), stays: [], own: true }; out.rows.push(p); if (x.payout) open = p; return;
    }
    if (x.amount == null) return;
    var g = open && open.site === site ? open : groups[site + x.date]; if (!g) { g = groups[site + x.date] = { date: x.date, site: site, amount: 0, desc: '', stays: [], own: false }; out.rows.push(g); }
    var s = g.stays.filter(function (y) { return y.id === x.ref.id; })[0]; if (s) s.amount = r2(s.amount + x.amount); else g.stays.push({ id: x.ref.id, amount: r2(x.amount) }); if (!g.own) g.amount = r2(g.amount + x.amount);
  });
  out.rows = out.rows.filter(function (g) { if (g.amount > 0) { delete g.own; return true; } out.minus++; return false; });
  out.rows.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return out;

  function fromTable(T) {
    var hi = -1, i, W = Math.max.apply(null, T.map(function (r) { return r.length; }));
    for (i = 0; i < Math.min(T.length, 15) && hi < 0; i++) if (T[i].filter(function (c) { return /[A-Za-z]{3}/.test(c) && amountOf(c) == null && !dateAt(c, out.order, today); }).length >= 3 && T[i].some(function (c) { return /date|tarikh/i.test(c); })) hi = i;
    var H = hi >= 0 ? T[hi] : [], B = T.slice(hi + 1), isRef = B.map(function (r) { for (var j = 0; j < r.length; j++) { var f = findRef(r[j], refs); if (f) return f; } return null; }), withRef = isRef.some(Boolean);
    function pick(list, not, ok) { for (var a = 0; a < list.length; a++) for (var j = 0; j < H.length; j++) if (list[a].test(H[j]) && !(not && not.test(H[j])) && ok(j)) return j; return -1; }
    function share(j, test) { var n = 0, all = 0; B.forEach(function (r) { if (r[j]) { all++; if (test(r[j])) n++; } }); return all ? n / all : 0; }
    var isDate = function (j) { return share(j, function (c) { return !!dateAt(c, out.order, today); }) > 0.6; }, isNum = function (j) { return share(j, function (c) { return amountOf(c) != null; }) > 0.6; };
    var dc = pick([/pay.?out date|paid.?out|payment date|settle\w* date|transfer|arriv\w+ by/i, /value date|post\w* date|trans\w* date/i, /^date|date|tarikh/i], /check|arrival|depart|book(ed|ing)|start|end|stay/i, isDate);
    if (dc < 0) for (i = 0; i < W && dc < 0; i++) if (isDate(i)) dc = i;
    var pc = pick([/^paid.?out$/i], null, isNum), AM = withRef ? [/pay.?out amount|net (amount|pay)|amount (payable|paid)|settle\w* amount|you (earn|receive)|\bnet\b/i, /^amount|amount|jumlah/i, /paid|pay.?out/i] : [/credit|deposit|money in|kredit|\bcr\b/i, /pay.?out|net|settle/i, /amount|jumlah/i];
    var not = /fee|commission|gross|tax|balance|baki|room|night|debit|withdraw|rate/i;
    for (i = 0; i < W; i++) if (i !== dc && isNum(i) && B.some(function (r) { return /\d/.test(r[i] || '') && String(r[i]).replace(/\D/g, '').length < 12; }) && !/id|number|no\.?$|ref|night|guest|account/i.test(H[i] || '')) out.cols.push({ i: i, name: H[i] || null });
    var ac = o.col != null && o.col !== '' ? +o.col : pick(AM, not, function (j) { return j !== pc && out.cols.some(function (c) { return c.i === j; }); }); if (ac < 0) ac = pc >= 0 ? pc : -1;
    if (ac < 0 && out.cols.length) ac = out.cols.filter(function (c) { return !not.test(c.name || ''); }).concat(out.cols)[0].i;
    out.col = ac; var cc = -1; for (i = 0; i < H.length; i++) if (/currency|mata wang/i.test(H[i])) { cc = i; break; }
    return B.map(function (r, n) {
      var d = dc >= 0 ? dateAt(r[dc] || '', out.order, today) : null, ref = isRef[n], pay = !ref && pc >= 0 && amountOf(r[pc]) > 0, am = amountOf(r[pay ? pc : ac]);
      return { date: d && d.iso, amount: am, ref: ref, payout: pay, cur: cc >= 0 && /^[A-Z]{3}$/.test(r[cc] || '') ? r[cc] : null, desc: r.filter(function (c, j) { return c && j !== dc && amountOf(c) == null && !(cc === j); }).join(' ') };
    }).filter(function (x) { return x.date || x.ref || x.amount != null; });
  }
  function fromText(lines) {
    var E = [], cur = null;
    lines.forEach(function (l) { var d = dateAt(l, out.order, today); if (d) { cur = { date: d.iso, t: l.slice(d.len) }; var d2 = dateAt(cur.t, out.order, today); if (d2) cur.t = cur.t.slice(d2.len); E.push(cur); } else if (cur && l.trim()) cur.t += ' ' + l.trim(); });
    var was = null;
    return E.map(function (e) {
      var m = e.t.match(MONEY) || [], v = m.map(amountOf), am = v.length ? v[0] : null, bal = v.length > 1 ? v[v.length - 1] : null;
      if (am > 0 && bal != null && was != null && Math.abs(was - am - bal) < 0.006 && Math.abs(was + am - bal) > 0.006) am = -am; /* the balance fell: money out */
      if (bal != null) was = bal;
      return { date: e.date, amount: am, ref: findRef(e.t, refs), desc: e.t.replace(MONEY, ' ') };
    }).filter(function (x) { return x.amount != null; });
  }
}

/* the stays a payment most likely covers: one stay, then stays that left one after another, then a few together */
function suggest(p, stays) {
  var c = stays.filter(function (s) { return s.site === p.site && s.in <= p.date && diff(s.out, p.date) <= 100 && s.amount > 0; }).sort(function (a, b) { return a.out < b.out ? 1 : a.out > b.out ? -1 : a.in < b.in ? 1 : -1; }).slice(0, 60);
  var t = p.amount, near = function (v, k) { return Math.abs(v - t) <= Math.max(1, t * k); }, late = function (s) { return Math.abs(diff(s.due || s.out, p.date)); };
  function res(list, how) { return { ids: list.map(function (s) { return s.id; }), how: how, expected: r2(sum(list, function (s) { return s.amount; })) }; }
  function best(l) { return l.sort(function (a, b) { return a.e - b.e || a.d - b.d || a.l.length - b.l.length; })[0]; }
  var one = c.filter(function (s) { return near(s.amount, 0.005); }).sort(function (a, b) { return late(a) - late(b); }); if (one.length) return res([one[0]], one.length === 1 ? 'fit' : 'check');
  var W = [], i, j, s; for (i = 0; i < c.length; i++) for (s = c[i].amount, j = i + 1; j < c.length; j++) { s += c[j].amount; if (s > t * 1.05 + 1) break; if (near(s, 0.04)) W.push({ l: c.slice(i, j + 1), e: Math.round(Math.abs(s - t) / t * 200), d: diff(c[i].out, p.date), x: Math.abs(s - t) }); }
  var ex = W.filter(function (w) { return w.x <= 1; }); if (ex.length) return res(best(ex).l, ex.length === 1 ? 'fit' : 'check');
  var few = c.slice(0, 26), F = []; for (i = 0; i < few.length; i++) for (j = i + 1; j < few.length; j++) { s = few[i].amount + few[j].amount; if (Math.abs(s - t) < 0.02) F.push({ l: [few[i], few[j]], e: 0, d: late(few[i]) }); else if (s < t) for (var k = j + 1; k < few.length; k++) if (Math.abs(s + few[k].amount - t) < 0.02) F.push({ l: [few[i], few[j], few[k]], e: 0, d: late(few[i]) }); }
  if (F.length) return res(best(F).l, 'check'); if (W.length) return res(best(W).l, 'check');
  var about = c.filter(function (s) { return near(s.amount, 0.06); }).sort(function (a, b) { return Math.abs(a.amount - t) - Math.abs(b.amount - t); }); if (about.length) return res([about[0]], 'check');
  return res([], 'none');
}
/* every payment in turn; a stay is used once */
function matchAll(rows, stays) {
  var used = {}; rows.forEach(function (r) { r.stays.forEach(function (s) { used[s.id] = 1; }); }); var amt = {}; stays.forEach(function (s) { amt[s.id] = s.amount; });
  rows.forEach(function (r) {
    if (r.stays.length) { r.how = 'number'; r.expected = r2(sum(r.stays, function (s) { return amt[s.id] || 0; })); return; }
    var g = suggest(r, stays.filter(function (s) { return !used[s.id]; })); r.how = g.how; r.expected = g.expected; r.stays = g.ids.map(function (id) { used[id] = 1; return { id: id, amount: null }; });
  });
  return rows;
}

module.exports = { read: read, suggest: suggest, matchAll: matchAll, norm: norm, siteOf: siteOf, dateAt: dateAt, amountOf: amountOf, clean: clean };
