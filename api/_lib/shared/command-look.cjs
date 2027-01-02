/* What the assistant can look up (Arnob, 2027-01-01: "handle long requests, as good as possible"). The workspace text
 * the model reads holds the near past and the coming months; for anything else it asks the page, and the page works the
 * answer out here from its own data. The same tables are shown to the owner by the show_list step.
 *
 *   KINDS                  everything that can be looked up
 *   LISTS                  the ones show_list can put on the screen
 *   FILTERS                narrow a list down
 *   normalize(raw)         the model's query -> a clean one, or null
 *   run(q, w)              -> {title, cols, rows, ids, total, note, problem}; every sum is worked out here, over all matching
 *                          rows, also when only the first MAX_ROWS are listed
 *   text(table)            the table as plain lines for the model, with the id of each row
 *
 * w: the workspace as in command.cjs / command-more.cjs, plus reviews and siteName(booking), dayOf(typeId, iso)?
 * A guest's phone and email can be searched but are never in an answer.
 * Shared by the page (inlined by scripts/build.mjs as O.command_look, before command-more.cjs) and the server.
 */
'use strict';

const LISTS = ['bookings', 'free_units', 'expenses', 'tasks', 'reviews'];
const KINDS = LISTS.concat(['prices', 'numbers']);
const FILTERS = ['unpaid', 'paid', 'cancelled', 'no_unit', 'open', 'done', 'overdue', 'not_replied'];
const BY = ['total', 'month', 'unit', 'room_type', 'site', 'expense_type'];
const MAX_ROWS = 200;
const MAX_DAYS = 800;

const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const utc = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const addDays = (d, n) => new Date(utc(d) + n * 864e5).toISOString().slice(0, 10);
const diff = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
const day = (v) => { const d = str(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(utc(d)) && new Date(utc(d)).toISOString().slice(0, 10) === d ? d : ''; };
const money = (n) => 'RM' + (Math.round(n * 100) / 100).toLocaleString('en-US');
const low = (v) => String(v === undefined || v === null ? '' : v).toLowerCase();

function normalize(raw) {
  if (!raw || typeof raw !== 'object' || KINDS.indexOf(raw.what) < 0) return null;
  const q = { what: raw.what };
  ['from', 'to'].forEach((k) => { const v = day(raw[k]); if (v) q[k] = v; });
  [['unit', 80], ['unit_type', 80], ['text', 120], ['source', 20], ['expense_type', 60]].forEach((x) => { const v = str(raw[x[0]], x[1]); if (v) q[x[0]] = v; });
  if (FILTERS.indexOf(raw.filter) >= 0) q.filter = raw.filter;
  if (BY.indexOf(raw.by) >= 0) q.by = raw.by;
  return q;
}

function unitOf(w, key) { const k = low(key).replace(/^unit\s+/, ''); return w.units.find((u) => u.id === key) || w.units.find((u) => low(u.unitNo) === k && k) || null; }
function typeOf(w, key) { const k = low(key); return w.types.find((t) => t.id === key) || w.types.find((t) => low(t.name) === k) || w.types.find((t) => low(t.name).indexOf(k) === 0) || null; }
const gone = (b) => b.status === 'cancelled' || b.status === 'no_show';

/* the nights a unit has nobody and no block, as [first, last] runs */
function freeRuns(w, unitId, from, to) {
  const busy = {}, runs = [], end = addDays(to, 1); let cur = null;
  const mark = (a, z) => { for (let x = a > from ? a : from; x < z && x < end; x = addDays(x, 1)) busy[x] = 1; };
  w.bookings.forEach((b) => { if (b.propertyId === unitId && !gone(b)) mark(b.checkIn, b.checkOut); });
  (w.blocks || []).forEach((b) => { if (b.propertyId === unitId) mark(b.start, b.end); });
  for (let x = from; x < end; x = addDays(x, 1)) { if (busy[x]) { cur = null; continue; } if (cur) cur[1] = x; else runs.push(cur = [x, x]); }
  return runs;
}
/* one guest over all these nights with the fewest changes of unit: always stay in the unit that is free the longest */
function fewestMoves(list, from, to) {
  const out = []; let x = from;
  while (x <= to) {
    let best = null;
    list.forEach((u) => u.runs.forEach((r) => { if (r[0] <= x && r[1] >= x && (!best || r[1] > best.to)) best = { unit: u.name, to: r[1] }; }));
    if (!best) return { parts: out, gap: x };
    out.push({ unit: best.unit, from: x, to: best.to }); x = addDays(best.to, 1);
  }
  return { parts: out, gap: '' };
}

function run(q, w) {
  const T = w.today, t = { title: q.what, cols: [], rows: [], ids: [], total: null, note: '', problem: '' };
  const fail = (m) => { t.problem = m; return t; };
  const unit = q.unit ? unitOf(w, q.unit) : null, type = q.unit_type ? typeOf(w, q.unit_type) : null;
  if (q.unit && !unit) return fail('Unit ' + q.unit + ' was not found.');
  if (q.unit_type && !type) return fail('Room type ' + q.unit_type + ' was not found.');
  if (q.from && q.to && q.to < q.from) return fail('The last day is before the first.');
  const uno = (id) => { const u = id && w.units.find((x) => x.id === id); return u ? u.unitNo || u.short || u.name : ''; };
  const words = low(q.text).split(' ').filter(Boolean), has = (s) => { const h = low(s); return words.every((x) => h.indexOf(x) >= 0); };
  const inType = (pid) => !type || ((w.units.find((u) => u.id === pid) || {}).unitTypeId === type.id);
  const put = (list, row, total) => {
    if (list.length > MAX_ROWS) t.note = 'Only the first ' + MAX_ROWS + ' of ' + list.length + ' are listed; the total counts them all. ' + t.note;
    list.slice(0, MAX_ROWS).forEach((x) => { t.rows.push(row(x)); t.ids.push(x.id || ''); });
    t.total = total || null; t.count = list.length; return t;
  };
  const between = ' ' + (q.from || '') + (q.from || q.to ? ' to ' : '') + (q.to || '');

  switch (q.what) {
    case 'bookings': {
      const from = q.from || (q.text ? '' : T), to = q.to || '', digits = String(q.text || '').replace(/\D/g, '').replace(/^0+/, '');
      let l = w.bookings.filter((b) => (!from || b.checkOut >= from) && (!to || b.checkIn <= to));
      l = l.filter((b) => (q.filter === 'cancelled' ? gone(b) : q.filter || !q.text ? !gone(b) : true));
      if (unit) l = l.filter((b) => b.propertyId === unit.id);
      if (type) l = l.filter((b) => b.unitTypeId === type.id || inType(b.propertyId));
      if (q.source) l = l.filter((b) => b.channel === q.source || low(w.siteName ? w.siteName(b) : b.channel) === low(q.source));
      if (q.filter === 'unpaid') l = l.filter((b) => (b.channel === 'direct' || !b.channel) && !b.paidAt && b.total > 0);
      if (q.filter === 'paid') l = l.filter((b) => !!b.paidAt);
      if (q.filter === 'no_unit') l = l.filter((b) => !b.propertyId);
      if (q.text) l = l.filter((b) => { const g = b.guest || {}; return has([g.name, g.email, b.id, b.reservationCode, b.notes, uno(b.propertyId)].join(' ')) || (digits.length >= 5 && String(g.phone || '').replace(/\D/g, '').indexOf(digits) >= 0); });
      l = l.slice().sort((a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : 0));
      t.title = 'Bookings' + between; t.cols = ['Guest', 'Unit', 'Check-in', 'Check-out', 'Nights', 'Site', 'Status', 'Total', 'You get'];
      t.note = l.length ? 'Each stay counts in full, also its nights outside these dates.' : '';
      const get = (b) => (b.channel && b.channel !== 'direct' && b.payout !== undefined ? +b.payout || 0 : +b.total || 0), sum = (f) => l.reduce((s, b) => s + f(b), 0);
      return put(l, (b) => [(b.guest && b.guest.name) || '?', uno(b.propertyId) || '-', b.checkIn, b.checkOut, String(diff(b.checkIn, b.checkOut)), w.siteName ? w.siteName(b) : b.channel || 'direct',
        b.status + ((b.channel === 'direct' || !b.channel) && !gone(b) ? (b.paidAt ? ', paid' : ', not paid') : ''), money(b.total || 0), money(get(b))],
      [l.length + (l.length === 1 ? ' booking' : ' bookings'), '', '', '', String(sum((b) => diff(b.checkIn, b.checkOut))), '', '', money(sum((b) => +b.total || 0)), money(sum(get))]);
    }
    case 'free_units': {
      const from = q.from || T, to = q.to || addDays(from, 29);
      if (diff(from, to) > 400) return fail('Look at a year at most.');
      const all = w.units.filter((u) => !u.archived && (!unit || u.id === unit.id) && (!type || u.unitTypeId === type.id)).map((u) => ({ id: u.id, name: u.unitNo || u.name, type: (w.types.find((x) => x.id === u.unitTypeId) || {}).name || '-', runs: freeRuns(w, u.id, from, to) }));
      const nights = diff(from, to) + 1, cnt = (u) => u.runs.reduce((s, r) => s + diff(r[0], r[1]) + 1, 0);
      all.sort((a, b) => cnt(b) - cnt(a));
      t.title = 'Free nights ' + from + ' to ' + to; t.cols = ['Unit', 'Room type', 'Free nights', 'When (first to last night)'];
      const m = all.length > 1 && nights > 1 ? fewestMoves(all, from, to) : null;
      if (m) t.note = m.gap ? 'No unit is free on the night of ' + m.gap + '.' : 'Fewest moves for one guest staying all these nights: ' + m.parts.map((p) => p.unit + ' ' + p.from + ' to ' + p.to).join(', then ') + '.';
      return put(all, (u) => [u.name, u.type, cnt(u) + ' of ' + nights, u.runs.map((r) => (r[0] === r[1] ? r[0] : r[0] + ' to ' + r[1])).join(', ') || 'none'],
        ['Total', '', all.reduce((s, u) => s + cnt(u), 0) + ' of ' + nights * all.length, '']);
    }
    case 'expenses': {
      const from = q.from || addDays(T, -90), to = q.to || T;
      const l = (w.expenses || []).filter((e) => e.date >= from && e.date <= to && (!unit || e.propertyId === unit.id) && (!type || inType(e.propertyId)) && (!q.expense_type || low(e.type) === low(q.expense_type) || low(e.otherType) === low(q.expense_type)) && (!q.text || has([e.type, e.otherType, e.note, uno(e.propertyId), e.amount].join(' '))))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      t.title = 'Expenses ' + from + ' to ' + to; t.cols = ['Date', 'Type', 'Unit', 'Amount', 'Note'];
      return put(l, (e) => [e.date, e.otherType || e.type, uno(e.propertyId) || 'company', money(e.amount), str(e.note, 80)], [l.length + (l.length === 1 ? ' expense' : ' expenses'), '', '', money(l.reduce((s, e) => s + (+e.amount || 0), 0)), '']);
    }
    case 'tasks': {
      const who = (x) => (x.assigneeIds || (x.assigneeId ? [x.assigneeId] : [])).map((id) => (((w.staff || []).find((s) => s.id === id) || {}).name || id)).join(', ') || 'nobody';
      let l = (w.tasks || []).filter((x) => { const due = String(x.due || '').slice(0, 10); return (!q.from || due >= q.from) && (!q.to || due <= q.to) && (!unit || x.propertyId === unit.id) && (!type || inType(x.propertyId)); });
      if (q.filter === 'done') l = l.filter((x) => x.status === 'done');
      else if (q.filter === 'overdue') l = l.filter((x) => x.status !== 'done' && x.due && x.due < (w.now || T));
      else if (q.filter === 'open' || !q.from) l = l.filter((x) => x.status !== 'done');
      if (q.text) l = l.filter((x) => has([x.title, x.type, x.note, who(x), uno(x.propertyId)].join(' ')));
      l = l.slice().sort((a, b) => (String(a.due) < String(b.due) ? -1 : 1));
      t.title = 'Tasks' + between; t.cols = ['Task', 'Unit', 'Due', 'Who', 'Status'];
      return put(l, (x) => [x.title, uno(x.propertyId) || '-', String(x.due || '-').replace('T', ' '), who(x), String(x.status).replace('_', ' ')], [l.length + (l.length === 1 ? ' task' : ' tasks'), '', '', '', '']);
    }
    case 'reviews': {
      const from = q.from || addDays(T, -180), to = q.to || T;
      let l = (w.reviews || []).filter((r) => r.date >= from && r.date <= to && r.stars > 0 && (!unit || r.propertyId === unit.id) && (!type || inType(r.propertyId)) && (!q.source || r.platform === q.source) && (!q.text || has([r.guest, r.text].join(' '))));
      if (q.filter === 'not_replied') l = l.filter((r) => !r.reply);
      l = l.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
      t.title = 'Reviews ' + from + ' to ' + to; t.cols = ['Date', 'Guest', 'Unit', 'Stars', 'Replied', 'Review'];
      return put(l, (r) => [r.date, r.guest || '?', uno(r.propertyId) || '-', String(r.stars), r.reply ? 'yes' : 'no', str(r.text, 240)], [l.length + (l.length === 1 ? ' review' : ' reviews'), '', '', l.length ? 'average ' + (l.reduce((s, r) => s + r.stars, 0) / l.length).toFixed(2) : '-', '', '']);
    }
    case 'prices': {
      const from = q.from && q.from > T ? q.from : T, to = q.to || addDays(from, 89);
      if (diff(from, to) > 500) return fail('Look at 500 nights at most.');
      const l = [];
      w.types.filter((x) => !x.archived && !x.listingOf && (!type || x.id === type.id) && (!unit || unit.unitTypeId === x.id)).forEach((x) => {
        let cur = null;
        for (let d = from; d <= to; d = addDays(d, 1)) {
          const r = w.rateOf ? w.rateOf(x.id, d) : null, o = (w.dayOf && w.dayOf(x.id, d)) || {}, v = (r > 0 ? money(Math.round(r)) : 'no price') + (o.stopSell ? ', closed' : '') + (o.minStay > 1 ? ', min ' + o.minStay + ' nights' : '');
          if (cur && cur.v === v) cur.to = d; else l.push(cur = { type: x.name, from: d, to: d, v: v });
        }
      });
      t.title = 'Prices ' + from + ' to ' + to; t.cols = ['Room type', 'First night', 'Last night', 'Price'];
      return put(l, (x) => [x.type, x.from, x.to, x.v]);
    }
    case 'numbers': {
      if (!q.from || !q.to) return fail('Say which dates.');
      if (diff(q.from, q.to) > MAX_DAYS) return fail('Ask for at most two years at a time.');
      if (!w.report) return fail('Numbers are not available here.');
      const r = w.report({ from: q.from, to: q.to, by: q.by || 'total' });
      return Object.assign(t, { title: 'Numbers ' + q.from + ' to ' + q.to + ' by ' + (q.by || 'total'), cols: r.cols, rows: r.rows, total: r.total, note: r.note || '' });
    }
  }
  return fail('That cannot be looked up.');
}

function text(t) {
  if (t.problem) return t.title + ': ' + t.problem;
  const ids = t.ids.some(Boolean);
  return [t.title + ':', (ids ? ['id'] : []).concat(t.cols).join(' | ')].concat(t.rows.map((r, i) => (ids ? [t.ids[i]] : []).concat(r).join(' | ')), t.rows.length ? [] : ['(nothing found)'], t.total ? ['Total: ' + t.total.filter(Boolean).join(' | ')] : [], t.note ? [t.note] : []).join('\n');
}

module.exports = { KINDS, LISTS, FILTERS, BY, MAX_ROWS, normalize, run, text, freeRuns, fewestMoves };
