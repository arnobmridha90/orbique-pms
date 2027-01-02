/* ===================================================================
   The assistant (app/server/command.js, production only; Arnob, 2026-11-27: "I can write inside the app what I want and it gets done").
   The account owner types a request ("swap Phyllis and dongdong", "Premier RM320 on 31 Dec", "block 47-7 5 to 8 Dec").
   Claude (api/_lib/command.js, POST /api/assistant) turns it into a plan of steps; this file checks every
   step against the workspace (api/_lib/shared/command.cjs, O.command), shows the plan, and carries it out with the same
   functions the pages use (O.pickUnit, O.channel.setDays, blocks, the booking form's repricing).
   - A long request goes in rounds (solve): Claude can look things up first (O.command_look answers from the page's own
     data), and a plan with steps that cannot be done goes back once or twice with what is wrong.
   - A plan with one impossible step changes nothing by itself; the owner can choose to do the steps that are fine.
   - Plans of more than FEW steps, corrected ones, ones read from a picture and ones with an open question wait for Confirm,
     where single steps can be unticked.
   - Risky plans (cancellations, date changes, prices over more than 7 nights or far from today's, stopping sales) wait
     for one tap on Confirm. A cut of the open nights ("20% off Deluxe until 8 Jan", app/pages/ratecut.js) also asks for the
     owner's fingerprint, as it does on the Calendar. The rest is done straight away.
   - Every run is saved in D.assistantLog with what it changed, so Undo puts it back (and is refused for a booking
     someone changed since). Each run adds a line to the bell's shared history.
   - Guest messages are never sent from here: the owner sends those by hand.
   =================================================================== */
/* Loads after app/server/auth.js (files load in name order), which defines O.auth. */
(function () {
  var O = window.O, U = O.ui, D = O.data, esc = O.esc, d = O.d;
  if (!O.auth || !O.auth.enabled || !O.auth.enabled() || !O.command) return;
  O.sync.blob('assistantLog', 'demo', 40);

  var LOG_MAX = 40, MAX_CTX = 290000; /* a little under MAX_CONTEXT in api/_lib/command.js */
  var LOG_CHARS = 600000;             /* what the saved runs may hold for Undo; older runs keep only their lines */
  var MAX_TEXT = 20000, MAX_IMAGES = 4, FEW = 8, LOOKS = 5, FIXES = 2;
  var st = { turns: [], busy: false, modal: null, draft: '', images: [], ctl: null };

  function canUse() { var r = O.auth.role && O.auth.role(); return r === 'owner' && !(O.auth.readOnly && O.auth.readOnly()) && !(O.auth.isPreviewing && O.auth.isPreviewing()); }
  function unitNo(id) { var p = id && D.propById[id]; return p ? p.unitNo || p.short || p.name : ''; }
  function typeName(id) { var t = O.unitType(id); return t ? t.name : ''; }
  function lockOf(b) { var p = D.propById[b.propertyId]; try { return O.assign.lockReason(b, D.NOW, (p && p.checkInTime) || null); } catch (e) { return null; } }
  function mainPlan(typeId) { return O.channel && O.channel.mainPlan ? O.channel.mainPlan(typeId) : null; }
  function errText(e) { var m = (e && e.message) || ''; return /failed to fetch|network/i.test(m) ? O.tr('Orbique could not be reached. Check your connection and try again.') : m || O.tr('Something went wrong. Please try again.'); }

  /* i18n:off (what the model reads, never shown on screen) */
  /* ---------------- what the assistant may read: the workspace as plain lines ---------------- */
  function world() {
    return {
      today: D.TODAY, lastDay: d.add(D.TODAY, ((O.channel && O.channel.DAYS) || 500) - 1),
      bookings: D.bookings.map(function (b) { var lk = b.propertyId ? lockOf(b) : null; return Object.assign({}, b, { revealed: lk === 'revealed' || lk === 'code_sent' || lk === 'in_house' }); }),
      units: D.properties, types: D.unitTypes, blocks: D.blocks || [],
      unitsOfType: function (id) { return O.unitsOfType(id); },
      now: D.NOW, viewer: O.state.viewer, channels: D.channels, requests: D.unitRequests || [], expenses: D.expenses,
      tasks: D.tasks.map(function (t) { return Object.assign({}, t, { openItems: O.taskHelpers.missingRequired(t).length }); }),
      staff: O.activeStaff().map(function (s) { return { id: s.id, name: s.name, assignable: canTask(s.id) }; }),
      expenseTypes: D.expenseTypes, expenseClass: function (t) { return O.exptypes.info(D.expenseSetup, t).cls; },
      payMethods: D.payMethods, claimMethod: CLAIM, bookingPayMethods: PAY,
      items: stockItems(), onHand: onHand, pages: pageNames(), report: report,
      cutPlan: O.ratecut && O.ratecut.canUse() ? O.ratecut.plan : null,
      reviews: D.reviews, siteName: function (b) { return U.bookingSite(b); },
      dayOf: function (typeId, iso) { var m = mainPlan(typeId); return m ? O.channel.day(m.id, iso) : null; },
      swapPlan: O.assign.swapPlan,
      hasPlan: function (id) { return !!mainPlan(id); },
      rateOf: function (typeId, iso) { var mp = mainPlan(typeId); var r = mp ? O.channel.planRate(mp.id, iso) : null; return r > 0 ? r : null; }
    };
  }
  function context() {
    var T = D.TODAY, from = d.add(T, -90), to = d.add(T, 365), L = [];
    L.push('Today: ' + T + ' (' + d.dowName(T) + '), Malaysia time. Prices in RM.');
    L.push('', 'Room types (id | name | max guests | units):');
    D.unitTypes.filter(function (t) { return !t.archived; }).forEach(function (t) {
      if (t.listingOf) { L.push(t.id + ' | ' + t.name + ' | the own listing of unit ' + unitNo(t.listingOf) + ', not a room type to pick for cut_open_nights'); return; }
      L.push(t.id + ' | ' + t.name + ' | ' + (t.maxGuests || '?') + ' | ' + O.unitsOfType(t.id).map(function (p) { return (p.unitNo || p.name) + ' (' + p.id + ')'; }).join(', '));
    });
    var loose = D.properties.filter(function (p) { return !p.archived && !p.unitTypeId; });
    if (loose.length) L.push('Units without a room type: ' + loose.map(function (p) { return (p.unitNo || p.name) + ' (' + p.id + ')'; }).join(', '));
    var bl = (D.blocks || []).filter(function (x) { return x.end > T; });
    if (bl.length) { L.push('', 'Blocked dates (id | unit | first night -> last night | why):'); bl.forEach(function (x) { L.push(x.id + ' | ' + unitNo(x.propertyId) + ' (' + x.propertyId + ') | ' + x.start + ' -> ' + d.add(x.end, -1) + ' | ' + (x.type || '') + (x.note ? ': ' + String(x.note).slice(0, 60) : '')); }); }
    L.push('', 'Price per night now (main rate, every booking site), next 90 nights; "closed" = not for sale:');
    D.unitTypes.filter(function (t) { return !t.archived; }).forEach(function (t) {
      var mp = mainPlan(t.id); if (!mp) { L.push(t.name + ': no rate plan'); return; }
      var runs = [], cur = null;
      d.range(T, d.add(T, 89)).forEach(function (iso) {
        var r = O.channel.planRate(mp.id, iso), day = O.channel.day(mp.id, iso) || {}, v = (r > 0 ? Math.round(r) : '?') + (day.stopSell ? ' closed' : '') + (day.minStay > 1 ? ' min ' + day.minStay : '');
        if (cur && cur.v === v) cur.to = iso; else { cur = { from: iso, to: iso, v: v }; runs.push(cur); }
      });
      L.push(t.name + ' (' + t.id + '): ' + runs.map(function (x) { return (x.from === x.to ? x.from : x.from + '..' + x.to) + ' ' + x.v; }).join('; '));
    });
    moreContext(L);
    /* bookings last, as many as fit: current and coming stays first, then the latest that ended */
    var room = MAX_CTX - L.join('\n').length - 600, left = 0;
    L.push('', 'Bookings from ' + from + ' to ' + to + ', not cancelled (id | guest | unit | booked type | check-in -> check-out | guests | site | status | money | notes):');
    var bks = D.bookings.filter(function (b) { return b.status !== 'cancelled' && b.checkOut >= from && b.checkIn <= to; });
    bks = bks.filter(function (b) { return b.checkOut >= T; }).concat(bks.filter(function (b) { return b.checkOut < T; }).reverse());
    bks.forEach(function (b) {
      var lk = b.propertyId ? lockOf(b) : null;
      var row = [b.id, (b.guest && b.guest.name) || '?', b.propertyId ? 'unit ' + unitNo(b.propertyId) + ' (' + b.propertyId + ')' : 'no unit yet',
        typeName(b.unitTypeId) || '-', b.checkIn + ' -> ' + b.checkOut + ' (' + b.nights + 'n)', (b.guests || '?') + ' guests',
        U.bookingSite(b) + (b.reservationCode ? ' ' + b.reservationCode : '') + (O.bookingTools && O.bookingTools.otaLocked && O.bookingTools.otaLocked(b) ? ' (dates/cancel only on the site)' : ''),
        b.status + (lk === 'revealed' || lk === 'code_sent' ? ', guest knows the unit number' : '') + (b.assignment && b.assignment.locked ? ', unit held' : ''),
        'RM' + b.total + (b.channel === 'direct' ? (b.paidAt ? ' paid ' + String(b.paidAt).slice(0, 10) : ' NOT PAID YET') : ', after fee RM' + b.payout),
        String(b.notes || '').replace(/\s+/g, ' ').slice(0, 80)].join(' | ');
      if (left || row.length + 1 > room) { left++; return; } room -= row.length + 1; L.push(row);
    });
    if (left) L.push('(' + left + ' more bookings did not fit in this list: look them up if the answer may depend on them)');
    return L.join('\n');
  }

  /* the rest of the workspace as short tables; every number here is worked out by the app, never by the model */
  function moreContext(L) {
    var T = D.TODAY;
    L.push('', 'Free nights per unit, next 60 nights (first night..last night):');
    D.properties.filter(function (p) { return !p.archived; }).forEach(function (p) {
      var busy = {}, runs = [], cur = null, end = d.add(T, 59);
      var mark = function (a, z) { for (var x = a > T ? a : T; x < z && x <= end; x = d.add(x, 1)) busy[x] = 1; };
      D.bookings.forEach(function (b) { if (b.propertyId === p.id && b.status !== 'cancelled' && b.status !== 'no_show') mark(b.checkIn, b.checkOut); });
      (D.blocks || []).forEach(function (x) { if (x.propertyId === p.id) mark(x.start, x.end); });
      d.range(T, end).forEach(function (iso) { if (busy[iso]) { cur = null; return; } if (cur) cur[1] = iso; else runs.push(cur = [iso, iso]); });
      L.push((p.unitNo || p.name) + ': ' + (runs.map(function (r) { return r[0] === r[1] ? r[0] : r[0] + '..' + r[1]; }).join(', ') || 'none'));
    });

    L.push('', 'Team (id | name | role | can be given tasks): ' + O.activeStaff().map(function (s) { return [s.id, s.name, s.roleLabel || s.role || '', canTask(s.id) ? 'yes' : 'no'].join(' | '); }).join('; '));
    var who = function (t) { return O.taskwho.ids(t).map(function (id) { var s = D.staffById(id); return s ? s.name : id; }).join(', ') || 'nobody'; };
    var open = D.tasks.filter(function (t) { return t.status !== 'done'; }).sort(function (a, b) { return a.due < b.due ? -1 : 1; });
    L.push('', 'Tasks not done (id | title | type | unit | due | priority | status | who):');
    open.slice(0, 80).forEach(function (t) { L.push([t.id, t.title, t.type, unitNo(t.propertyId) || '-', t.due, t.priority || 'medium', t.status, who(t)].join(' | ')); });
    if (open.length > 80) L.push('(' + (open.length - 80) + ' later tasks are not listed)');
    var doneT = D.tasks.filter(function (t) { return t.status === 'done' && String(t.doneAt || '').slice(0, 10) >= d.add(T, -3); });
    if (doneT.length) { L.push('Done in the last 3 days:'); doneT.slice(0, 25).forEach(function (t) { L.push([t.id, t.title, unitNo(t.propertyId) || '-', 'done ' + t.doneAt, who(t)].join(' | ')); }); }
    var rq = (D.unitRequests || []).filter(function (r) { return r.status === 'open' || r.status === 'in_progress'; });
    if (rq.length) { L.push('', 'Open unit requests (id | unit | kind | item | place | priority | status):'); rq.slice(0, 40).forEach(function (r) { L.push([r.id, unitNo(r.propertyId), r.kind, r.item || '-', r.location || '-', r.priority, r.status].join(' | ')); }); }

    L.push('', 'Expense types: ' + D.expenseTypes.join(', ') + '. Paid with: ' + D.payMethods.join(', ') + '.');
    L.push('Expenses of the last 45 days (id | date | type | unit | RM | note):');
    D.expenses.filter(function (e) { return e.date >= d.add(T, -45); }).sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 60).forEach(function (e) {
      L.push([e.id, e.date, e.otherType || e.type, unitNo(e.propertyId) || 'company', e.amount, String(e.note || '').replace(/\s+/g, ' ').slice(0, 50)].join(' | '));
    });

    L.push('', 'Money by month, as in Financials (month | revenue | booking site fees | running costs | profit | capital spending | nights sold | occupancy); nights already booked are counted in the months ahead:');
    for (var i = -6; i <= 3; i++) {
      var m = d.monthStart(d.addMonths(d.monthStart(T), i)), z = d.monthEnd(m), p = O.finance.pnl(m, z);
      L.push([m.slice(0, 7), whole(p.revenue), whole(p.feeTotal), whole(p.expTotal), whole(p.net), whole(p.capTotal), p.nights, pct(O.finance.occupancy(m, z))].join(' | '));
    }

    var can = D.bookings.filter(function (b) { return b.status === 'cancelled' && b.checkIn >= d.add(T, -60); }).slice(-60);
    if (can.length) { L.push('', 'Cancelled bookings (id | guest | dates | site | total RM | still charged):'); can.forEach(function (b) { L.push([b.id, (b.guest && b.guest.name) || '?', b.checkIn + ' -> ' + b.checkOut, U.bookingSite(b), b.total, pct(b.keptPct || 0)].join(' | ')); }); }

    var rv = D.reviews.filter(function (r) { return r.date >= d.add(T, -90) && r.stars > 0; });
    if (rv.length) {
      var avg = function (list) { return (list.reduce(function (s, r) { return s + r.stars; }, 0) / list.length).toFixed(2) + ' (' + list.length + ')'; };
      var group = function (key) { var g = {}; rv.forEach(function (r) { (g[r[key]] = g[r[key]] || []).push(r); }); return g; };
      var bs = group('platform'), bu = group('propertyId');
      L.push('', 'Reviews of the last 90 days, average stars out of 5 (how many): all ' + avg(rv) + '; ' + Object.keys(bs).map(function (k) { return U.platName(k) + ' ' + avg(bs[k]); }).join('; ') + '; by unit ' + Object.keys(bu).map(function (k) { return (unitNo(k) || '?') + ' ' + avg(bu[k]); }).join(', '));
      rv.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
      L.push('Newest reviews (date | guest | unit | site | stars | replied | what they wrote):');
      rv.slice(0, 8).concat(rv.slice(8).filter(function (r) { return r.stars <= 3; }).slice(0, 8)).forEach(function (r) { L.push([r.date, r.guest, unitNo(r.propertyId) || '?', U.platName(r.platform), r.stars, r.reply ? 'yes' : 'no', String(r.text || '').replace(/\s+/g, ' ').slice(0, 160)].join(' | ')); });
    }

    if (O.inventory) {
      var st_ = O.inventory.stock(), names = {}; stockItems().forEach(function (x) { names[x.id] = x; });
      if (st_.length) {
        L.push('', 'Stock items (id | name | in stock | sizes); "low" = at or under its reorder level:');
        st_.slice(0, 200).forEach(function (s) { var x = names[s.itemId] || {}; L.push([s.itemId, s.name, s.tracked ? s.qty + ' ' + s.unit + (s.low ? ' low' : '') : 'not counted yet', x.sized ? (x.sizes || []).join(', ') || 'any size' : '-'].join(' | ')); });
      }
    }
    var pn = pageNames(); L.push('', 'Pages that open_page can open: ' + Object.keys(pn).map(function (k) { return k + ' (' + pn[k] + ')'; }).join(', '));
  }

  /* i18n:on */
  /* ---------------- helpers of the newer steps ---------------- */
  var CLAIM = 'Paid personally (claim)', PAY = ['FPX online banking', 'Card (Visa)', 'DuitNow QR', 'Bank transfer', 'Cash'];
  function canTask(id) { return O.can('tasks', 'edit', id); }
  function whole(n) { return String(Math.round(n || 0)); }
  function pct(x) { return Math.round((x || 0) * 100) + '%'; }
  function stockItems() {
    if (!O.inventory) return [];
    return (D.invItems || []).filter(function (it) { return it && it.active !== false; }).map(function (it) { return { id: it.id, name: it.name, unit: it.unit || '', sized: O.inventory.sized(it), sizes: O.inventory.sizes(it) }; });
  }
  function onHand(id, size) { var by = O.inventory.onHandBy(); return by[O.inventory.keyOf(id, size)] || 0; }
  function pageNames() { var m = {}; O.NAV.forEach(function (g) { g[1].forEach(function (id) { if (O.pages[id] && O.allowed(id)) m[id] = O.t(id); }); }); return m; }

  /* the numbers of any dates as a table; the same functions as the Financials page, so both always agree */
  function report(q) {
    var from = q.from, to = q.to, F = O.finance, all = F.pnl(from, to), rm = function (n) { return O.fmt.money(Math.round(n)); }, rows = [], total = null, cols;
    var line = function (name, p, occ) { return [name, rm(p.revenue), rm(p.net), String(p.nights), occ, rm(p.feeTotal), rm(p.expTotal)]; };
    var full = [O.tr('Revenue'), O.tr('Profit'), O.tr('Nights'), O.tr('Occupancy'), O.tr('Platform fees'), O.tr('Running costs')]; /* a phone shows the first ones without scrolling */
    var units = D.properties.filter(function (p) { return !p.archived || F.pnl(from, to, p.id).nights; });
    var occOf = function (list) { var a = 0, n = 0; list.forEach(function (p) { a += O.metrics.availableNights(from, to, p.id); n += O.metrics.nightsSold(from, to, { propertyId: p.id }); }); return a ? pct(n / a) : '–'; };
    var add = function (list) { return list.reduce(function (s, p) { ['revenue', 'feeTotal', 'expTotal', 'net', 'nights'].forEach(function (k) { s[k] += p[k]; }); return s; }, { revenue: 0, feeTotal: 0, expTotal: 0, net: 0, nights: 0 }); };
    if (q.by === 'site') {
      var pd = F.platData(from, to), t = { r: 0, f: 0, n: 0, s: 0 };
      cols = [O.tr('Booking site'), O.tr('Stays'), O.tr('Nights'), O.tr('Revenue'), O.tr('Platform fees'), O.tr('After fees')];
      Object.keys(pd).sort(function (a, b) { return (pd[b].revenue - pd[b].fees) - (pd[a].revenue - pd[a].fees); }).forEach(function (k) {
        var x = pd[k]; t.r += x.revenue; t.f += x.fees; t.n += x.nights; t.s += x.stays;
        rows.push([F.platLabel(k), String(x.stays), String(x.nights), rm(x.revenue), rm(x.fees), rm(x.revenue - x.fees)]);
      });
      total = [O.tr('Total'), String(t.s), String(t.n), rm(t.r), rm(t.f), rm(t.r - t.f)];
    } else if (q.by === 'expense_type') {
      cols = [O.tr('Expense type'), O.tr('Running costs'), O.tr('Capital spending')];
      Object.keys(Object.assign({}, all.byType, all.capByType)).sort(function (a, b) { return ((all.byType[b] || 0) + (all.capByType[b] || 0)) - ((all.byType[a] || 0) + (all.capByType[a] || 0)); }).forEach(function (k) { rows.push([O.tr(k), rm(all.byType[k] || 0), rm(all.capByType[k] || 0)]); });
      total = [O.tr('Total'), rm(all.expTotal), rm(all.capTotal)];
    } else {
      if (q.by === 'month') {
        cols = [O.tr('Month')].concat(full);
        for (var m = d.monthStart(from); m <= to; m = d.addMonths(m, 1)) { var a = m < from ? from : m, z = d.monthEnd(m) > to ? to : d.monthEnd(m); rows.push(line(d.monthName(m) + ' ' + m.slice(0, 4), F.pnl(a, z), pct(F.occupancy(a, z)))); }
      } else if (q.by === 'unit' || q.by === 'room_type') {
        var groups = q.by === 'unit' ? units.map(function (p) { return { name: p.unitNo || p.short || p.name, list: [p] }; })
          : D.unitTypes.filter(function (t2) { return !t2.listingOf; }).map(function (t2) { return { name: t2.name, list: units.filter(function (p) { return p.unitTypeId === t2.id; }) }; })
            .concat([{ name: O.tr('No room type'), list: units.filter(function (p) { var t3 = p.unitTypeId && O.unitType(p.unitTypeId); return !t3 || t3.listingOf; }) }]).filter(function (g) { return g.list.length; });
        cols = [q.by === 'unit' ? O.tr('Unit') : O.tr('Room type')].concat(full);
        groups.forEach(function (g) { g.p = add(g.list.map(function (p) { return F.pnl(from, to, p.id); })); });
        groups.sort(function (x, y) { return y.p.net - x.p.net; }).forEach(function (g) { rows.push(line(g.name, g.p, occOf(g.list))); });
        /* company costs and bookings with no unit yet, so the rows add up to the total */
        var got = add(groups.map(function (g) { return g.p; })), rest = {}; ['revenue', 'feeTotal', 'expTotal', 'net', 'nights'].forEach(function (k) { rest[k] = all[k] - got[k]; });
        if (Object.keys(rest).some(function (k) { return Math.abs(rest[k]) >= 0.5; })) rows.push(line(O.tr('Not tied to a unit'), rest, '–'));
      } else cols = [''].concat(full);
      total = line(O.tr('Total'), all, pct(F.occupancy(from, to)));
    }
    return { cols: cols, rows: rows, total: total,
      note: (all.capTotal && q.by !== 'site' && q.by !== 'expense_type' ? O.tpl('Capital spending of {x} is not part of profit.', { x: rm(all.capTotal) }) + ' ' : '') + (to > D.TODAY ? O.tr('Nights already booked ahead are included.') : '') };
  }
  function tableHTML(t) {
    var tr = function (r, tag) { return '<tr>' + r.map(function (c, i) { return '<' + tag + (i ? ' class="num"' : '') + '>' + esc(c) + '</' + tag + '>'; }).join('') + '</tr>'; };
    return '<div class="table-wrap as-table"><table class="table"><thead>' + tr(t.cols, 'th') + '</thead><tbody>' + t.rows.map(function (r) { return tr(r, 'td'); }).join('') + '</tbody>' + (t.total ? '<tfoot>' + tr(t.total, 'td') + '</tfoot>' : '') + '</table></div>' + (t.note ? '<div class="xs muted">' + esc(t.note) + '</div>' : '');
  }

  /* ---------------- doing a plan ---------------- */
  function snapBookings() { var m = {}; D.bookings.forEach(function (b) { m[b.id] = JSON.stringify(b); }); return m; }
  function touch(b) { b.updatedAt = D.NOW; b.updatedBy = O.state.viewer; }
  function audit(text) { if (!Array.isArray(D.auditLog)) D.auditLog = []; D.auditLog.unshift({ at: D.NOW, by: O.state.viewer, cat: 'assistant', text: text }); }

  /* Undo for tasks, requests, expenses and stock: a copy of each record the first time a step touches it */
  function tracker() {
    var seen = {}, order = [];
    var find = function (coll, id) { return (O.raw(coll) || []).filter(function (x) { return x && x.id === id; })[0] || null; };
    return {
      touch: function (coll, id) { var k = coll + '|' + id; if (k in seen) return; var x = find(coll, id); seen[k] = x ? JSON.stringify(x) : null; order.push([coll, id]); },
      rows: function () {
        return order.map(function (o) { var was = seen[o[0] + '|' + o[1]], x = find(o[0], o[1]), now = x ? JSON.stringify(x) : null; return { coll: o[0], id: o[1], was: was ? JSON.parse(was) : null, now: now, same: was === now }; })
          .filter(function (r) { if (r.same) return false; delete r.same; return true; });
      }
    };
  }
  function drop(coll, id) { var l = D[coll] || [], i = l.findIndex(function (x) { return x.id === id; }); if (i >= 0) l.splice(i, 1); }

  function doMore(s, res, log) {
    var by = O.state.viewer, find = function (coll, id) { return (D[coll] || []).filter(function (x) { return x.id === id; })[0]; };
    switch (s.action) {
      case 'create_task': {
        var t = { id: O.uid('T'), title: s.title, type: s.task_type, propertyId: res.unitId, due: s.due, priority: s.priority || 'medium', status: 'todo', createdAt: D.NOW, createdBy: by };
        var sg = !res.assigneeIds && res.unitId ? O.taskHelpers.suggestFor(t.type, res.unitId) : null;
        O.taskwho.set(t, res.assigneeIds || (sg ? [sg[0]] : []));
        if (s.note) t.note = s.note;
        log.touch('tasks', t.id); D.tasks.push(t); return;
      }
      case 'edit_task': {
        var e = find('tasks', s.task); log.touch('tasks', e.id); if (e.requestId) log.touch('unitRequests', e.requestId);
        if (s.title) e.title = s.title;
        if (s.task_type) e.type = s.task_type;
        if (res.unitId) e.propertyId = res.unitId;
        if (s.due) e.due = s.due;
        if (s.priority) e.priority = s.priority;
        if (res.assigneeIds) O.taskwho.set(e, res.assigneeIds);
        if (s.note !== undefined) { if (s.note) e.note = s.note; else delete e.note; }
        if (s.status && s.status !== e.status) {
          e.status = s.status; delete e.doneAt; delete e.doneBy; delete e.doneReason;
          if (s.status === 'done') { e.doneAt = D.NOW; e.doneBy = by; if (O.taskHelpers.missingRequired(e).length) e.doneReason = O.tr('Marked done with the assistant'); }
        }
        if (e.requestId && O.unitReq) O.unitReq.sync();
        return;
      }
      case 'delete_task': { var x = find('tasks', s.task); log.touch('tasks', x.id); O.taskHelpers.dismiss(x); drop('tasks', x.id); return; }
      case 'create_request': {
        var r = O.unitreq.make({ propertyId: res.unitId, kind: res.kind, item: res.item, location: s.location, priority: s.priority, notes: s.note }, { id: O.uid('RQ'), by: by, now: D.NOW });
        log.touch('unitRequests', r.id); log.touch('tasks', O.unitreq.taskFor(r, { now: D.NOW }).id);
        var rt = O.unitReq.addTask(r); if (res.assigneeIds) O.taskwho.set(rt, res.assigneeIds);
        if (!Array.isArray(D.unitRequests)) D.unitRequests = []; D.unitRequests.push(r); return;
      }
      case 'cancel_request': {
        var q = find('unitRequests', s.request); log.touch('unitRequests', q.id); if (q.taskId) log.touch('tasks', q.taskId);
        q.status = 'cancelled'; q.cancelledAt = D.NOW; q.cancelledBy = by; delete q.keptTask; O.unitReq.sync(); return;
      }
      case 'add_expense': {
        var payer = D.staffById(res.paidBy || by) || { id: by };
        var ex = { id: O.uid('EX'), date: res.date, propertyId: res.unitId, type: res.type, costClass: res.cls, amount: s.amount, paidBy: payer.id, method: res.method, receipt: false, receiptImg: null, receiptName: '', note: s.note || '', recordedBy: by, createdAt: D.NOW };
        if (res.type === 'Others') ex.otherType = s.other_type;
        if (res.method === CLAIM) { if (payer.role === 'owner') { ex.claimStatus = 'approved'; ex.approvedAt = D.TODAY; ex.approvedBy = payer.id; } else ex.claimStatus = 'pending'; }
        log.touch('expenses', ex.id); D.expenses.unshift(ex); return;
      }
      case 'edit_expense': {
        var o = find('expenses', s.expense); log.touch('expenses', o.id);
        if (s.amount !== undefined) o.amount = s.amount;
        o.type = res.type; o.costClass = res.cls; o.date = res.date; o.method = res.method;
        if (o.type !== 'Others') delete o.otherType; else if (s.other_type) o.otherType = s.other_type;
        if (res.unitId) o.propertyId = res.unitId;
        if (res.paidBy) o.paidBy = res.paidBy;
        if (s.note !== undefined) o.note = s.note;
        return;
      }
      case 'delete_expense': log.touch('expenses', s.expense); drop('expenses', s.expense); return;
      case 'move_stock': {
        var ln = { itemId: res.itemId, qty: s.move === 'in' || s.move === 'used' ? s.quantity : res.change }; if (res.size) ln.size = res.size; if (s.move === 'count') ln.counted = s.quantity;
        var mv = { id: O.uid('MV'), date: res.date, at: res.date === D.TODAY ? D.NOW : res.date + 'T12:00', dir: s.move === 'in' ? 'in' : s.move === 'used' ? 'out' : 'adjust', kind: { 'in': 'purchase', used: 'other', count: 'count', write_off: 'writeoff' }[s.move], lines: [ln], note: s.note || '', by: by };
        if (s.move === 'used') { mv.propertyId = res.unitId; mv.usedBy = by; }
        if (s.move === 'in') { mv.supplier = s.supplier || ''; if (s.cost !== undefined) mv.cost = s.cost; }
        log.touch('invMoves', mv.id); D.invMoves.push(mv); return;
      }
    }
  }

  /* refs: the bookings this plan made, by the name its later steps use for them */
  function doStep(s, rates, blocksAdded, res, log, refs) {
    if (refs[s.booking] || refs[s.booking_b]) s = Object.assign({}, s, { booking: refs[s.booking] || s.booking, booking_b: refs[s.booking_b] || s.booking_b });
    var C = O.command, w = { units: D.properties, types: D.unitTypes, bookings: D.bookings };
    var b = s.booking ? C.findBooking(w, s.booking) : null;
    switch (s.action) {
      case 'move_booking': { var u = C.findUnit(w, s.unit); O.pickUnit(b, u.id); touch(b); return; }
      case 'swap_units': {
        var b2 = C.findBooking(w, s.booking_b), ua = b.propertyId, ub = b2.propertyId;
        O.pickUnit(b, ub); O.pickUnit(b2, ua); touch(b); touch(b2); return;
      }
      case 'swap_with_unit': {
        O.assign.swapPlan({ booking: b, unitId: C.findUnit(w, s.unit).id, bookings: D.bookings, blocks: D.blocks || [], today: D.TODAY }).moves
          .forEach(function (m) { O.pickUnit(m.booking, m.to); touch(m.booking); });
        return;
      }
      case 'edit_booking': {
        var ci = s.check_in || b.checkIn, co = s.check_out || b.checkOut, moved = ci !== b.checkIn || co !== b.checkOut;
        if (moved) {
          b.checkIn = ci; b.checkOut = co; b.nights = d.diff(ci, co);
          var p = D.propById[b.propertyId];
          if (b.channel === 'direct' && p && O.bookingTools && O.bookingTools.reprice) O.bookingTools.reprice(b, p);
          if (b.unitTypeId && !b.propertyId) O.assignBooking(b, { ignoreLock: true });
          if (O.bookingTools && O.bookingTools.placeSorted) O.bookingTools.placeSorted(b);
        }
        if (s.guests !== undefined) b.guests = s.guests;
        if (s.guest_name) b.guest.name = s.guest_name;
        if (s.phone !== undefined) b.guest.phone = s.phone;
        if (s.email !== undefined) b.guest.email = s.email;
        if (s.note !== undefined) b.notes = s.note;
        if (s.arrival_time) b.checkInTime = s.arrival_time;
        if (s.departure_time) b.checkOutTime = s.departure_time;
        touch(b);
        if (moved && O.automation && O.automation.run) O.automation.run('booking');
        return;
      }
      case 'create_booking': {
        var v = { src: s.source || 'direct', pid: res.unitId || 'type:' + res.typeId, ci: s.check_in, co: s.check_out, guests: res.guests,
          time: s.arrival_time || '15:00', price: s.price || 0, agreed: s.total || 0, total: s.total || 0, fee: res.fee || 0, name: res.name, country: res.country, phone: res.phone, email: res.email,
          notes: s.note !== undefined ? s.note : (s.part ? O.tpl('Long stay: booking {n} of {of}', { n: s.part.n, of: s.part.of }) : ''), part: s.part || null };
        if (!v.price && s.total) v.price = Math.round(s.total / d.diff(s.check_in, s.check_out));
        var nb = O.bookingTools.build(v); nb.createdVia = 'assistant'; touch(nb); if (s.ref) refs[s.ref] = nb.id;
        return;
      }
      case 'cancel_booking': {
        b.status = 'cancelled'; b.cancelledAt = D.TODAY; b.cancelledBy = O.state.viewer; if (b.codeStatus) b.codeStatus = 'cancelled'; touch(b);
        if (O.automation && O.automation.run) O.automation.run('booking');
        return;
      }
      case 'record_payment': O.invoice.markPaid(b, res.method); b.paidAt = res.date; touch(b); return;
      case 'set_booking_price': {
        if (b.channel !== 'direct') { /* copied from a site by hand: as in the Edit booking form */
          b.nightly = Math.round(s.total / b.nights); b.accommodation = s.total; b.cleaningFee = 0; b.tourismTax = 0;
          b.total = s.total; b.revenue = s.total; b.platformFee = res.fee; b.payout = Math.round((s.total - res.fee) * 100) / 100;
        } else if (s.total !== undefined) O.bookingTools.agree(b, s.total);
        else { delete b.agreedTotal; delete b.monthlyPrice; b.nightly = s.price; O.bookingTools.reprice(b, D.propById[b.propertyId] || { id: b.propertyId }); }
        touch(b); return;
      }
      case 'set_still_charged': if (s.charged_percent > 0) b.keptPct = s.charged_percent / 100; else delete b.keptPct; touch(b); return;
      case 'change_price': {
        O.channel.setDays(res.jobs.map(function (j) {
          var plan = mainPlan(j.typeId);
          j.dates.forEach(function (iso) { var was = (O.channel.day(plan.id, iso) || {}).rate; rates.push({ planId: plan.id, iso: iso, prev: { rate: was > 0 ? was : null } }); });
          return { planId: plan.id, dates: j.dates, set: { rate: j.rate } };
        }), { emit: false, audit: false, how: 'manual' });
        return;
      }
      case 'set_price': case 'reset_price': case 'set_restrictions': {
        var t = C.findType(w, s.unit_type), mp = mainPlan(t.id), dates = C.nightsIn(s.from, s.to || s.from, s.weekdays), set = {};
        if (s.action === 'set_price') set.rate = s.price;
        else if (s.action === 'reset_price') set.rate = null;
        else { if (s.min_stay !== undefined) set.minStay = s.min_stay; if (s.stop_sell !== undefined) set.stopSell = s.stop_sell; if (s.max_stay !== undefined) set.maxStay = s.max_stay || null; if (s.closed_to_arrival !== undefined) set.cta = s.closed_to_arrival; if (s.closed_to_departure !== undefined) set.ctd = s.closed_to_departure; }
        dates.forEach(function (iso) {
          var day = O.channel.day(mp.id, iso) || {}, prev = {};
          if ('rate' in set) prev.rate = day.rate > 0 ? day.rate : null;
          if ('minStay' in set) prev.minStay = day.minStay || null;
          if ('maxStay' in set) prev.maxStay = day.maxStay || null;
          ['stopSell', 'cta', 'ctd'].forEach(function (k) { if (k in set) prev[k] = !!day[k]; });
          rates.push({ planId: mp.id, iso: iso, prev: prev });
        });
        O.channel.setDays([{ planId: mp.id, dates: dates, set: set }], { emit: false, audit: false, how: 'manual' });
        return;
      }
      case 'block_dates': {
        var keys = s.units || [s.unit], group = keys.length > 1 ? O.uid('BG') : null;
        keys.forEach(function (k) {
          var un = C.findUnit(w, k), x = { id: O.uid('BL'), propertyId: un.id, start: s.from, end: d.add(s.to || s.from, 1), type: 'maintenance', note: s.note || O.tr('Blocked with the assistant'), createdBy: O.state.viewer, createdAt: D.NOW };
          if (group) x.groupId = group; D.blocks.push(x); blocksAdded.push(x.id);
        });
        return;
      }
      case 'cut_open_nights': return; /* last, in apply() */
      case 'unblock_dates': return; /* done in apply(), which keeps a copy for Undo */
      default: doMore(s, res, log);
    }
  }

  function isShow(r) { return O.command.READ_ONLY.indexOf(r.step.action) >= 0; }
  function isCut(r) { return r.step.action === 'cut_open_nights'; }
  /* how: the way the owner confirmed a price cut (O.ratecut.verify) */
  function apply(plan, text, how) {
    var before = snapBookings();
    var rates = [], added = [], removed = [], refs = {}, log = tracker();
    plan.steps.forEach(function (r) {
      var s = r.step; if (isShow(r)) return;
      if (s.action === 'unblock_dates') {
        s.block_ids.forEach(function (id) { var i = D.blocks.findIndex(function (x) { return x.id === id; }); if (i >= 0) { removed.push(JSON.parse(JSON.stringify(D.blocks[i]))); D.blocks.splice(i, 1); } });
      } else doStep(s, rates, added, r.resolved || {}, log, refs);
    });
    var unitChange = plan.steps.some(function (r) { return /^(block_dates|unblock_dates|cancel_booking|edit_booking|create_booking)$/.test(r.step.action); });
    if (unitChange && D.unitTypes.length) O.reassignUnits(); /* a freed unit may take a booking that had none */
    /* price cuts last: they look at which units are free after everything else */
    var cuts = [], done = [], told = []; /* told: the bell's lines, which the whole team reads (no expenses or payments) */
    plan.steps.forEach(function (r) {
      if (isShow(r)) return;
      if (!isCut(r)) { done.push(r.text); if (!r.private) told.push(r.text); return; }
      var c = O.ratecut.run(r.resolved, how, { quiet: true });
      if (c.ok) { cuts.push(c.run.id); done.push(r.text); told.push(r.text); } else done.push(O.tpl('Price cut not done: {why}', { why: c.message }));
    });
    /* what changed, for Undo: each booking as it was and as it is now */
    var changed = [];
    D.bookings.forEach(function (b) { var now = JSON.stringify(b); if (before[b.id] !== now) changed.push({ id: b.id, was: before[b.id] ? JSON.parse(before[b.id]) : null, now: now }); });
    var run = {
      id: O.uid('AS'), at: D.NOW, by: O.state.viewer, request: String(text).slice(0, 2000),
      lines: done, bookings: changed, blocksAdded: added, blocksRemoved: removed,
      rates: rates, cuts: cuts, rows: log.rows(), undone: false
    };
    if (told.length < done.length) run.told = told;
    if (!Array.isArray(D.assistantLog)) D.assistantLog = [];
    D.assistantLog.unshift(run); if (D.assistantLog.length > LOG_MAX) D.assistantLog.length = LOG_MAX;
    trimLog();
    run.lines.forEach(function (l) { audit(O.tpl('Assistant: {what}', { what: l })); });
    O.emit('data', { type: 'assistant' });
    if (told.length && O.notify && O.notify.add) O.notify.add('asst:' + run.id, 'assistant', { text: told.join('; ').slice(0, 280) }, { assistant: run.id, page: 'bookings' });
    return run;
  }

  /* a big run keeps a copy of every record it changed: the newest runs keep theirs, older ones can no longer be undone */
  function trimLog() {
    var n = 0;
    D.assistantLog.forEach(function (r, i) {
      n += JSON.stringify(r).length; if (!i || n <= LOG_CHARS || r.old) return;
      r.old = true; r.bookings = []; r.rates = []; r.rows = []; r.blocksAdded = []; r.blocksRemoved = []; r.cuts = [];
    });
  }

  /* a run that only cut prices can also be undone on the Calendar (Earlier cuts) */
  function cutLog(id) { return (D.rateCuts || []).filter(function (c) { return c.id === id; })[0]; }
  function isUndone(run) {
    if (run.undone) return true;
    if (!run.cuts || !run.cuts.length || (run.bookings || []).length || (run.rates || []).length || (run.blocksAdded || []).length || (run.blocksRemoved || []).length || (run.rows || []).length) return false;
    return run.cuts.every(function (id) { var c = cutLog(id); return c && c.undoneAt; });
  }

  /* -> {ok, message?, skipped: [guest names], cuts: Promise -> number of cut prices kept because they changed since} */
  function undo(id) {
    var run = (D.assistantLog || []).filter(function (r) { return r.id === id; })[0];
    if (!run || isUndone(run)) return { ok: false, message: O.tr('This change was already undone.') };
    if (run.old) return { ok: false, message: O.tr('This change is too old to undo here.') };
    var skipped = [];
    var gone = [];
    (run.bookings || []).forEach(function (c) {
      var b = D.booking(c.id); if (!b) return;
      if (JSON.stringify(b) !== c.now) { skipped.push((b.guest && b.guest.name) || b.id); return; }
      if (!c.was) { /* made by this run: take it away again, with the tasks made for it that nobody started */
        var i = D.bookings.indexOf(b); if (i >= 0) D.bookings.splice(i, 1); gone.push(b.id); return;
      }
      Object.keys(b).forEach(function (k) { if (!(k in c.was)) delete b[k]; });
      Object.keys(c.was).forEach(function (k) { b[k] = JSON.parse(JSON.stringify(c.was[k])); });
      if (O.bookingTools && O.bookingTools.placeSorted) O.bookingTools.placeSorted(b);
    });
    if (gone.length && Array.isArray(D.tasks)) for (var ti = D.tasks.length - 1; ti >= 0; ti--) { var tk = D.tasks[ti]; if (tk && gone.indexOf(tk.bookingId) >= 0 && (!tk.status || tk.status === 'todo' || tk.status === 'open' || tk.status === 'scheduled')) D.tasks.splice(ti, 1); }
    if (gone.length) { O.reindex(); if (D.unitTypes.length) O.reassignUnits(); }
    (run.blocksAdded || []).forEach(function (bid) { var i = D.blocks.findIndex(function (x) { return x.id === bid; }); if (i >= 0) D.blocks.splice(i, 1); });
    (run.blocksRemoved || []).forEach(function (x) { if (!D.blocks.some(function (y) { return y.id === x.id; })) D.blocks.push(x); });
    /* tasks, requests, expenses and stock: put back what nobody changed since */
    (run.rows || []).forEach(function (r) {
      var list = D[r.coll] || (D[r.coll] = []), x = list.filter(function (y) { return y.id === r.id; })[0];
      if ((x ? JSON.stringify(x) : null) !== r.now) { skipped.push((x || r.was || {}).title || (x || r.was || {}).type || r.id); return; }
      if (!r.was) { drop(r.coll, r.id); return; }
      if (!x) { list.push(JSON.parse(JSON.stringify(r.was))); return; }
      Object.keys(x).forEach(function (k) { if (!(k in r.was)) delete x[k]; });
      Object.keys(r.was).forEach(function (k) { x[k] = JSON.parse(JSON.stringify(r.was[k])); });
    });
    if (run.rates && run.rates.length) {
      O.channel.setDays(run.rates.map(function (r) {
        var set = {};
        if ('rate' in r.prev) set.rate = r.prev.rate;
        if ('minStay' in r.prev) set.minStay = r.prev.minStay;
        ['stopSell', 'maxStay', 'cta', 'ctd'].forEach(function (k) { if (k in r.prev) set[k] = r.prev[k]; });
        return { planId: r.planId, dates: [r.iso], set: set };
      }), { emit: false, audit: false, how: 'manual' });
    }
    var cuts = (run.cuts || []).reduce(function (p, cid) {
      return p.then(function (kept) { var c = cutLog(cid); return !c || c.undoneAt ? kept : O.ratecut.undo(cid, { quiet: true }).then(function (r) { return kept + (r.kept || 0); }); });
    }, Promise.resolve(0));
    run.undone = true; run.undoneAt = D.NOW; run.undoneBy = O.state.viewer;
    audit(O.tpl('Assistant: undid "{what}"', { what: run.lines.join('; ').slice(0, 200) }));
    O.emit('data', { type: 'assistant' });
    var told = run.told || run.lines;
    if (told.length && O.notify && O.notify.add) O.notify.add('asst-undo:' + run.id, 'assistant_undo', { text: told.join('; ').slice(0, 280) }, { assistant: run.id, page: 'bookings' });
    return { ok: true, skipped: skipped, cuts: cuts };
  }

  /* ---------------- the window ---------------- */
  function planHTML(t) {
    var h = '', many = t.check && t.check.steps.length > 1;
    if (t.reply) h += '<div class="as-reply">' + esc(t.reply) + '</div>';
    if (t.check && t.check.steps.length) {
      h += '<ol class="as-steps">' + t.check.steps.map(function (r, i) {
        var tick = t.state === 'confirm' && many && !isShow(r);
        return '<li class="' + (r.ok ? 'ok' : 'bad') + '">' + (tick ? '<label class="as-tick"><input type="checkbox" data-as-step="' + i + '"' + (t.off && t.off[i] ? '' : ' checked') + '><span>' + esc(r.text) + '</span></label>' : '<span>' + esc(r.text || r.step.action.replace(/_/g, ' ')) + '</span>') +
          r.problems.map(function (p) { return '<div class="as-prob">' + esc(p) + '</div>'; }).join('') +
          r.warn.map(function (p) { return '<div class="as-warn">' + esc(p) + '</div>'; }).join('') +
          (r.lines && r.ok ? '<div class="as-lines">' + r.lines.map(function (x) { return '<div>' + esc(x) + '</div>'; }).join('') + '</div>' : '') + (r.table && r.ok ? tableHTML(r.table) : '') +
          (r.cut && r.ok ? '<div class="as-cut">' + O.ratecut.previewHTML(r.cut, r.resolved.pct) + '</div>' : '') + '</li>';
      }).join('') + '</ol>';
    }
    if (t.cannot && t.cannot.length) h += '<div class="as-cannot"><b>' + esc(O.tr('Not done (Orbique cannot do this yet):')) + '</b><ul>' + t.cannot.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>';
    if (t.questions && t.questions.length) h += '<div class="as-cannot as-ask"><b>' + esc(O.tr('Your answer is needed for:')) + '</b><ul>' + t.questions.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>';
    if (t.state === 'blocked') {
      var fine = t.check.steps.filter(function (r) { return r.ok && !isShow(r); }).length;
      h += '<div class="as-state bad">' + esc(O.tr('Nothing was changed: fix the request and try again.')) + '</div>' + (t.check.over ? '<div class="as-prob">' + esc(t.check.problems[t.check.problems.length - 1]) + '</div>' : '') +
        (fine && t === st.turns[st.turns.length - 1] ? '<button type="button" class="btn btn-ghost btn-sm" data-as="good">' + esc(O.tpl('Go on with the steps that can be done ({n})', { n: fine })) + '</button>' : '');
    }
    if (t.state === 'failed') h += '<button type="button" class="btn btn-ghost btn-sm" style="margin-top:6px" data-as="again">' + O.icon('refresh') + esc(O.tr('Try again')) + '</button>';
    if (t.state === 'verify') h += '<div class="as-state warn">' + esc(O.tr('Waiting for the fingerprint…')) + '</div>';
    if (t.state === 'confirm') h += (t.note ? '<div class="as-state bad">' + esc(t.note) + '</div>' : '') + '<div class="as-state warn">' + esc(many ? O.tr('Check the plan, untick what you do not want, then confirm.') : O.tr('Check the plan, then confirm.')) + '</div><div class="row-flex wrap" style="gap:6px;margin-top:6px"><button type="button" class="btn btn-primary btn-sm" data-as="confirm">' + esc(O.tr('Confirm and do it')) + '</button><button type="button" class="btn btn-ghost btn-sm" data-as="drop">' + esc(O.tr('Don\'t do it')) + '</button></div>';
    if (t.state === 'dropped') h += '<div class="as-state">' + esc(O.tr('Not done.')) + '</div>';
    if (t.state === 'done') {
      var run = (D.assistantLog || []).filter(function (r) { return r.id === t.runId; })[0];
      h += '<div class="as-state ok">' + esc(run && isUndone(run) ? O.tr('Done, then undone.') : O.tr('Done.')) + '</div>' + (run && !isUndone(run) && !run.old ? '<button type="button" class="btn btn-ghost btn-sm" data-as-undo="' + esc(run.id) + '">' + O.icon('refresh') + esc(O.tr('Undo')) + '</button>' : '');
    }
    return h;
  }
  function historyHTML() {
    var runs = (D.assistantLog || []).slice(0, 8);
    if (!runs.length) return '';
    return '<details class="as-hist"><summary>' + esc(O.tr('Earlier changes')) + '</summary>' + runs.map(function (r) {
      var who = D.staffById(r.by);
      return '<div class="as-run"><div class="xs muted">' + esc(O.fmt.dateTime(r.at) + (who ? ' · ' + who.name : '')) + (isUndone(r) ? ' · ' + esc(O.tr('undone')) : '') + '</div><div class="small">' + esc(r.lines.slice(0, 6).join('; ') + (r.lines.length > 6 ? ' ' + O.tpl('and {n} more', { n: r.lines.length - 6 }) : '')) + '</div>' +
        (isUndone(r) || r.old ? '' : '<button type="button" class="btn btn-quiet btn-sm" data-as-undo="' + esc(r.id) + '">' + esc(O.tr('Undo')) + '</button>') + '</div>';
    }).join('') + '</details>';
  }
  /* what the assistant is doing right now */
  function busyHTML(t) {
    var p = t.now || {}, x = p.phase === 'looking' ? O.tr('Looking things up…') : p.phase === 'writing' ? (p.steps ? O.tpl('Writing the plan: {n} steps so far…', { n: p.steps }) : O.tr('Writing the plan…')) : p.phase === 'fixing' ? O.tr('Checking the plan and correcting it…') : p.phase === 'again' ? O.tr('Busy, trying again…') : O.tr('Working on it…');
    return '<span class="muted as-now">' + esc(x) + '</span>' + (t.long ? '<div class="xs muted">' + esc(O.tr('A long request can take a few minutes. You can close this window and keep working in Orbique.')) + '</div>' : '') +
      '<button type="button" class="btn btn-quiet btn-sm" data-as="stop">' + esc(O.tr('Stop')) + '</button>';
  }
  function thumbs(list, del) { return list.map(function (x, i) { return '<span class="as-pic"><img alt="" src="data:' + esc(x.type) + ';base64,' + esc(x.data) + '">' + (del ? '<button type="button" data-as-del="' + i + '" aria-label="' + esc(O.tr('Remove')) + '">×</button>' : '') + '</span>'; }).join(''); }
  function paint() {
    var el = st.modal && st.modal.el; if (!el || !document.body.contains(el)) return;
    var log = O.$('.as-log', el);
    log.innerHTML = st.turns.length ? st.turns.map(function (t) {
      return t.role === 'user' ? '<div class="as-me">' + esc(t.text) + (t.images && t.images.length ? '<div class="as-pics">' + thumbs(t.images) + '</div>' : '') + '</div>' : '<div class="as-bot">' + (t.busy ? busyHTML(t) : planHTML(t)) + '</div>';
    }).join('') : '<div class="as-hint small muted">' + esc(O.tr('Type what you want done, as you would ask a colleague. For example:')) + '<ul>' +
      ['Swap the guests in 48-1 and 26-3A tomorrow', 'Move the Trip.com guest arriving Saturday to 47-7', 'Premier RM350 on 24 and 31 Dec', '20% off all open nights until Sunday', 'Block 43-6 from 5 to 8 Dec for painting', 'Book 43-6 for Ali, 2 guests, 10 to 13 Jan, RM260 a night', 'Aircon in 47-7 is leaking, ask for a repair', 'Add an expense: RM240 electricity for 43-6', 'How much did each unit earn last month?', 'List the bookings that are not paid yet']
        .map(function (x) { return '<li><button type="button" class="as-ex" data-as-ex>' + esc(O.tr(x)) + '</button></li>'; }).join('') + '</ul>' +
      esc(O.tr('Long lists are fine too: paste everything in one message, or add a photo. It never messages guests. Changes can be undone.')) + '</div>';
    O.$('.as-histwrap', el).innerHTML = historyHTML();
    O.$('.as-new', el).innerHTML = thumbs(st.images, true);
    /* a new answer: its start stays in view when it is longer than the window */
    var lastEl = log.lastElementChild; log.scrollTop = lastEl && lastEl.classList.contains('as-bot') && lastEl.offsetHeight > log.clientHeight ? lastEl.offsetTop - log.offsetTop - 8 : log.scrollHeight;
    var go = O.$('[data-as=send]', el); if (go) go.disabled = st.busy;
  }
  /* "open the calendar": the page behind, or the booking on top; the assistant closes first */
  function openPage(plan) {
    var s = plan.steps.filter(function (r) { return r.step.action === 'open_page'; }).pop(); if (!s) return;
    if (st.modal && st.modal.close) st.modal.close();
    setTimeout(function () { if (s.resolved.bookingId) O.bookingTools.open(s.resolved.bookingId); else O.go(s.resolved.page); }, 0);
  }
  /* one request, in as many rounds as it takes: look things up, plan, and correct a plan that cannot be done as it is */
  function solve(req, bot, signal) {
    var rounds = [], looks = 0, fixes = 0, last = null;
    var now = function (phase, steps) { bot.now = { phase: phase, steps: steps || 0 }; paintBusy(bot); };
    var round = function () {
      return O.auth.assistant(Object.assign({ rounds: rounds }, req), function (e) { now(fixes && e.phase !== 'again' ? 'fixing' : e.phase, e.steps); }, signal).then(function (res) {
        if (res.look && res.look.length) {
          if (looks++ >= LOOKS) throw new Error(O.tr('The assistant could not finish this request. Try it in smaller parts.'));
          now('looking'); var w = world();
          rounds.push({ look: res.look, found: res.look.map(function (q) { return O.command_look.text(O.command_look.run(q, w)); }).join('\n\n') });
          return round();
        }
        var steps = (res.steps || []).map(O.command.normalize).filter(Boolean), check = O.command.checkPlan(steps, world());
        last = { res: res, check: check, fixed: fixes };
        if (!steps.length || check.ok || fixes >= FIXES) return last;
        fixes++; now('fixing');
        rounds.push({ plan: { reply: res.reply, steps: steps, cannot: res.cannot || [], questions: res.questions || [] }, problems: O.command.problemsText(check) });
        return round();
      }, function (e) { if (last && !(signal && signal.aborted)) return last; throw e; }); /* the correction did not arrive: show the plan as it was */
    };
    return round();
  }
  function paintBusy(bot) { var el = st.modal && st.modal.el, x = el && bot.busy && O.$('.as-bot:last-child .as-now', el); if (x) { var d2 = document.createElement('div'); d2.innerHTML = busyHTML(bot); x.textContent = d2.firstChild.textContent; } }
  function isOpen() { var el = st.modal && st.modal.el; return !!(el && document.body.contains(el)); }

  function send(text, images) {
    text = String(text || '').trim(); images = images || []; if (st.busy || (!text && !images.length)) return false;
    if (!text) text = O.tr('Look at the picture and do what it needs.');
    if (text.length > MAX_TEXT) { U.toast(O.tpl('That is {n} characters; one request can have {max}. Send it in two parts.', { n: text.length, max: MAX_TEXT }), 'bad'); return false; }
    /* i18n:off (what the model reads) */
    var hist = st.turns.filter(function (t) { return !t.busy && !t.failed; }).slice(-12).map(function (t) {
      if (t.role === 'user') return { role: 'user', text: t.text + (t.images && t.images.length ? ' [with ' + t.images.length + ' picture(s), no longer attached]' : '') };
      var off = t.off || {}, state = { done: ' (done)', blocked: ' (not done)', dropped: ' (not done)', confirm: ' (not done)' }[t.state] || '';
      return { role: 'assistant', text: (t.reply || '') + (t.check && t.check.steps.length ? ' [' + t.check.steps.map(function (r, i) { return r.text + (off[i] ? ' (left out by the owner)' : '') + (r.table ? ': ' + [r.table.cols].concat(r.table.rows.slice(0, 40), [r.table.total || []]).map(function (x) { return x.join(' | '); }).join(' / ') : ''); }).join('; ') + ']' + state : '') +
        (t.cannot && t.cannot.length ? ' Not possible: ' + t.cannot.join('; ') : '') + (t.questions && t.questions.length ? ' Asked: ' + t.questions.join('; ') : '') };
    });
    /* i18n:on */
    st.turns.forEach(function (t) { if (t.state === 'confirm') t.state = 'dropped'; else if (t.state === 'failed') t.state = ''; });
    var me = { role: 'user', text: text, images: images }, bot = { role: 'assistant', busy: true, long: text.length > 400 || images.length > 0 };
    st.turns.push(me, bot); st.busy = true; st.ctl = typeof AbortController === 'function' ? new AbortController() : null; paint();
    var signal = st.ctl ? st.ctl.signal : null, slow = setTimeout(function () { bot.long = true; if (bot.busy) paint(); }, 15000);
    var finish = function () { clearTimeout(slow); st.busy = false; st.ctl = null; bot.busy = false; };
    solve({ text: text, context: context(), clock: String(D.NOW || '').slice(11, 16), history: hist, images: images }, bot, signal).then(function (out) {
      finish();
      var res = out.res; bot.request = text;
      bot.reply = res.reply || ''; bot.cannot = res.cannot || []; bot.questions = res.questions || [];
      bot.check = O.command.checkPlan(out.check.steps.map(function (r) { return r.step; }), world()); if (out.check.over) bot.check = out.check;
      var n = bot.check.steps.length;
      if (!n) bot.state = '';
      else if (!bot.check.ok) bot.state = 'blocked';
      else if (bot.check.readOnly) { bot.state = ''; if (isOpen()) openPage(bot.check); }
      else if (bot.check.risky || n > FEW || out.fixed || images.length || bot.questions.length) bot.state = 'confirm';
      else { var run = apply(bot.check, text); bot.state = 'done'; bot.runId = run.id; if (isOpen()) openPage(bot.check); }
      if (!isOpen()) U.toast(bot.state === 'confirm' ? O.tr('The assistant has a plan ready. Open it to confirm.') : O.tr('The assistant has answered.'), 'ok');
      paint();
    }).catch(function (e) {
      finish(); me.failed = bot.failed = true; /* not part of the conversation */
      var stopped = e && (e.stopped || (signal && signal.aborted));
      bot.reply = stopped ? O.tr('Stopped. Nothing was changed.') : errText(e); bot.state = 'failed'; bot.request = text; bot.images = images;
      if (!isOpen() && !stopped) U.toast(bot.reply, 'bad');
      paint();
    });
    return true;
  }

  /* a picture made small enough to send: at most 1568 px, as JPEG */
  function addImages(files) {
    Array.prototype.slice.call(files || []).filter(function (f) { return f && /^image\//.test(f.type); }).forEach(function (f) {
      var rd = new FileReader();
      rd.onload = function () {
        var im = new Image();
        im.onload = function () {
          if (st.images.length >= MAX_IMAGES) { U.toast(O.tpl('At most {n} pictures.', { n: MAX_IMAGES }), 'bad'); return; }
          var k = Math.min(1, 1568 / Math.max(im.width, im.height)), cv = document.createElement('canvas'), q = 0.85, data;
          cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
          var c2 = cv.getContext('2d'); c2.fillStyle = '#fff'; c2.fillRect(0, 0, cv.width, cv.height); c2.drawImage(im, 0, 0, cv.width, cv.height);
          do { data = cv.toDataURL('image/jpeg', q).split(',')[1]; q -= 0.15; } while (data.length > 900000 && q > 0.2);
          st.images.push({ type: 'image/jpeg', data: data }); paint();
        };
        im.onerror = function () { U.toast(O.tr('This picture could not be read.'), 'bad'); };
        im.src = rd.result;
      };
      rd.readAsDataURL(f);
    });
  }
  function open() {
    if (!canUse()) { U.toast(O.tr('Only the account owner can use the assistant.'), 'bad'); return; }
    if (st.modal && st.modal.el && document.body.contains(st.modal.el)) return;
    var body = O.html('<div class="as-wrap"><div class="as-log" aria-live="polite"></div><div class="as-histwrap"></div>' +
      '<div class="as-pics as-new"></div><form class="as-form"><button type="button" class="icon-btn" data-as="photo" title="' + esc(O.tr('Add a photo')) + '" aria-label="' + esc(O.tr('Add a photo')) + '">' + O.icon('camera') + '</button><input type="file" accept="image/*" multiple hidden><textarea class="input" rows="2" placeholder="' + esc(O.tr('What should Orbique do?')) + '" aria-label="' + esc(O.tr('What should Orbique do?')) + '"></textarea>' +
      '<button type="submit" class="btn btn-primary" data-as="send">' + esc(O.tr('Go')) + '</button></form></div>');
    st.modal = U.modal({ title: O.tr('Assistant'), sub: O.tr('Type a change and Orbique does it'), body: body, cls: 'as-modal', autofocus: false,
      onOpen: function (el) { var ta = O.$('textarea', el); setTimeout(function () { try { ta.focus(); } catch (e) { /* ignore */ } }, 50); } });
    var el = st.modal.el, ta = O.$('textarea', el);
    /* what was typed stays when the window is closed; the box grows with a long request */
    var grow = function () { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, Math.round(window.innerHeight * 0.35)) + 'px'; };
    var file = O.$('input[type=file]', el), touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    ta.value = st.draft; setTimeout(grow, 0);
    ta.addEventListener('input', function () { st.draft = ta.value; grow(); });
    file.addEventListener('change', function () { addImages(file.files); file.value = ''; });
    ta.addEventListener('paste', function (e) { var f = e.clipboardData && e.clipboardData.files; if (f && f.length && !e.clipboardData.getData('text/plain')) { e.preventDefault(); addImages(f); } /* cells copied from a spreadsheet come as text and a picture: the text is what counts */ });
    O.$('.as-form', el).addEventListener('submit', function (e) { e.preventDefault(); var pics = st.images; if (!send(ta.value, pics)) return; st.images = []; ta.value = st.draft = ''; grow(); paint(); });
    /* on a phone Enter starts a new line, so a list can be typed; Go sends */
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touch) { e.preventDefault(); O.$('.as-form', el).requestSubmit ? O.$('.as-form', el).requestSubmit() : O.$('[data-as=send]', el).click(); } });
    el.addEventListener('click', function (e) {
      var ex = e.target.closest('[data-as-ex]'); if (ex) { ta.value = st.draft = ex.textContent; grow(); ta.focus(); return; }
      var del = e.target.closest('[data-as-del]'); if (del) { st.images.splice(+del.dataset.asDel, 1); paint(); return; }
      var u = e.target.closest('[data-as-undo]');
      if (u) {
        var r = undo(u.dataset.asUndo);
        if (r.ok && r.cuts) r.cuts.then(function (kept) { if (kept) U.toast(O.tpl('Cut undone. {n} nights were changed since and were kept.', { n: kept })); paint(); }, function (e2) { U.toast(errText(e2), 'bad'); });
        U.toast(r.ok ? (r.skipped.length ? O.tpl('Undone, except {names}: changed again since.', { names: r.skipped.join(', ') }) : O.tr('Undone.')) : r.message, r.ok && !r.skipped.length ? 'ok' : 'bad'); paint(); return; }
      var a = e.target.closest('[data-as]'); if (!a) return;
      if (a.dataset.as === 'photo') { file.click(); return; }
      if (a.dataset.as === 'stop') { if (st.ctl) st.ctl.abort(); return; }
      var end = st.turns[st.turns.length - 1];
      if (a.dataset.as === 'again' || a.dataset.as === 'good') {
        if (st.busy || !end) return;
        if (a.dataset.as === 'again' && end.state === 'failed') send(end.request, end.images);
        if (a.dataset.as === 'good' && end.state === 'blocked') { end.check = O.command.checkGood(end.check.steps.map(function (r) { return r.step; }), world()); end.state = end.check.steps.length ? 'confirm' : ''; paint(); }
        return;
      }
      var t = st.turns.filter(function (x) { return x.state === 'confirm'; }).pop(); if (!t) return;
      if (a.dataset.as === 'drop') { t.state = 'dropped'; paint(); return; }
      if (a.dataset.as === 'confirm') {
        if (st.busy) return;
        var doIt = function (how) {
          var off = t.off || {}; t.check = O.command.checkPlan(t.check.steps.filter(function (r, i) { return !off[i]; }).map(function (r) { return r.step; }), world()); t.off = null; /* the data may have moved on */
          if (!t.check.steps.length) { t.state = 'dropped'; paint(); return; }
          if (!t.check.ok) { t.state = 'blocked'; paint(); return; }
          var run = apply(t.check, t.request, how); t.state = 'done'; t.runId = run.id; paint(); openPage(t.check);
        };
        if (!t.check.steps.some(function (r, i) { return isCut(r) && !(t.off && t.off[i]); })) { doIt(); return; }
        st.busy = true; t.state = 'verify'; t.note = ''; paint();
        O.ratecut.verify().then(function (v) {
          st.busy = false;
          if (v.ok) { doIt(v.how); return; }
          t.state = 'confirm'; t.note = v.message || O.tr('Not confirmed. Nothing was changed.'); paint();
        }, function (e2) { st.busy = false; t.state = 'confirm'; t.note = errText(e2); paint(); });
      }
    });
    el.addEventListener('change', function (e) {
      var i = e.target.dataset && e.target.dataset.asStep; if (i === undefined) return;
      var t = st.turns.filter(function (x) { return x.state === 'confirm'; }).pop(); if (t) { t.off = t.off || {}; if (e.target.checked) delete t.off[i]; else t.off[i] = true; }
    });
    paint();
  }

  /* the button next to the bell, for the account owner */
  function button() {
    var have = O.$('#ask-btn');
    if (!canUse()) { if (have) have.remove(); return; }
    if (have) return;
    var bell = O.$('#bell-btn'); if (!bell) return;
    var b = O.html('<button class="icon-btn" id="ask-btn" type="button" title="' + esc(O.tr('Assistant')) + '" aria-label="' + esc(O.tr('Assistant')) + '">' + O.icon('sparkle') + '</button>');
    bell.parentNode.parentNode.insertBefore(b, bell.parentNode);
    b.onclick = open;
  }
  O.assistant = { open: open, undo: undo, context: context, world: world, report: report };
  (function wait(tries) {
    if (O._started && O.auth.orgId()) { button(); return; }
    if (tries > 0) setTimeout(function () { wait(tries - 1); }, 500);
  })(600);
  O.on('workspace', function () { setTimeout(button, 0); });
  O.on('lang', function () { var b = O.$('#ask-btn'); if (b) { b.remove(); button(); } });
})();
