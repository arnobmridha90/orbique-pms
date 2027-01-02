/* The business health reports: the thirteen reports at the top of Reports, for people with "See business health reports"
   (reports.finance; account owners always). The figures and the analyst's sentences come from O.finhealth
   (api/_lib/shared/finhealth.cjs); this file collects the records for it, draws the screens and makes the downloads.
   Each report is built once as {kpis, blocks}; the screen, the CSV and the PDF all read that, so they show the same numbers.
   The PDFs are in English (the PDF fonts have no Bangla or Chinese letters), like the other reports.
   docs/notes/business-health.md. O.healthReports: can(), has(id), hub(), report(id), wire(root), use(ctx). */
(function () {
  var O = window.O, D = O.data, M = O.metrics, d = O.d, U = O.ui, esc = O.esc, fmt = O.fmt, FH = O.finhealth, FI = O.finItems;
  var HR = O.healthReports = {}, st = { id: null, period: 'focus', kase: 'expected', wi: {}, add: {}, sort: {}, bud: null }, api = null;
  /* categories (cost types, booking sites) in a fixed order: checked for colour-blind readers; lists carry names and values too */
  var CAT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

  var TOP = HR.TOP = [
    { id: 'health', name: 'Business health', icon: 'health', desc: 'One score, what is behind it, and what to do next', period: true },
    { id: 'invested', name: 'Money invested and payback', icon: 'financials', desc: 'Purchases, running costs and deposits against what came back' },
    { id: 'profit', name: 'Profit', icon: 'statistics', desc: 'From what guests paid to what is left', period: true },
    { id: 'cash', name: 'Cash forecast', icon: 'card', desc: 'The next 13 weeks in three cases' },
    { id: 'owed', name: 'Owed to you and what you owe', icon: 'invoices', desc: 'Receivables, payables, deposits, loans and site payouts' },
    { id: 'payouts', name: 'Payout matching', icon: 'check', desc: 'What each booking site really paid, matched with its stays' },
    { id: 'budget', name: 'Budget', icon: 'rules', desc: 'What you planned for a month against what happened' },
    { id: 'alerts', name: 'Cost alerts', icon: 'bell', desc: 'Costs that jumped, may be entered twice or are not recorded yet' },
    { id: 'units', name: 'Unit profit', icon: 'properties', desc: 'What each unit leaves after its own costs', period: true },
    { id: 'leases', name: 'Lease renewals', icon: 'key', desc: 'When to decide, the rent each unit can carry, and what to ask the landlord' },
    { id: 'repeat', name: 'Repeat guests', icon: 'user', desc: 'Who came back, what they are worth, and who to invite again' },
    { id: 'demand', name: 'Demand ahead', icon: 'calendar', desc: 'The next 90 nights: sold, open and how fast they sell' },
    { id: 'sites', name: 'Booking sites', icon: 'channels', desc: 'What a night leaves on each site, and how much you depend on it', period: true },
    { id: 'market', name: 'Market position', icon: 'pricing', desc: 'Your open nights against the competitors’ middle price' },
    { id: 'whatif', name: 'What-if model', icon: 'planner', desc: 'Move price, occupancy and costs and see the profit change' },
    { id: 'growth', name: 'Improve or add units', icon: 'website', desc: 'What would make the business run better, and whether one more unit raises profit or risk' },
    { id: 'pack', name: 'Accountant pack', icon: 'file', desc: 'Everything your accountant needs for a month, with the receipts, in one file', period: true }
  ], BY = {}; TOP.forEach(function (r) { BY[r.id] = r; });

  O.css('healthreports', `
.hr{display:flex;flex-direction:column;gap:14px;}
.hr .kpis{margin-bottom:0;}
.hr-hero{display:grid;grid-template-columns:auto minmax(0,1fr);gap:22px;align-items:center;padding:20px;}
.hr-ring{width:158px;position:relative;}
.hr-ring svg{display:block;width:100%;}
.hr-ring .mid{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;}
.hr-ring .n{font-family:var(--font-head);font-weight:800;font-size:40px;line-height:1;font-variant-numeric:tabular-nums;}
.hr-ring .o{font-size:11.5px;color:var(--muted);margin-top:3px;font-weight:600;}
.hr-ring .arc{transition:stroke-dashoffset .7s cubic-bezier(.2,.7,.2,1);}
@media (prefers-reduced-motion:reduce){.hr-ring .arc{transition:none;}}
.hr-hero h2{font-size:20px;font-weight:800;}
.hr-hero .top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;}
.hr-hero p{margin:0 0 6px;font-size:14px;line-height:1.55;color:var(--text-2);max-width:76ch;}
.hr-hero p:first-of-type{color:var(--text);font-weight:600;}
.hr-hero .foot{display:flex;gap:10px 16px;align-items:center;flex-wrap:wrap;margin-top:12px;}
.hr-meter{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted);font-weight:600;background:none;border:none;padding:4px 0;}
.hr-meter .progress{width:96px;}
.hr-sec{display:flex;align-items:baseline;gap:10px;margin:6px 0 -4px;}
.hr-sec h2{font-size:15px;font-weight:800;} .hr-sec span{font-size:12px;color:var(--muted);}
.hr-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;}
.hr-tile{display:flex;flex-direction:column;text-align:left;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);box-shadow:var(--shadow);padding:14px 16px;min-width:0;font:inherit;color:inherit;cursor:pointer;}
.hr-tile:hover{border-color:var(--brand-strong);}
.hr-tile:focus-visible{outline:2px solid var(--brand-strong);outline-offset:2px;}
.hr-tile .h{display:flex;align-items:center;gap:8px;font-weight:700;font-size:13px;}
.hr-tile .h svg{width:16px;height:16px;color:var(--brand-text);flex:none;} .hr-tile .h .go{margin-left:auto;color:var(--faint);}
.hr-tile .v{font-family:var(--font-head);font-size:23px;font-weight:800;margin-top:10px;font-variant-numeric:tabular-nums;line-height:1.15;}
.hr-tile .v.bad,.hr .neg{color:var(--bad);}
.hr-tile .s{font-size:12px;color:var(--muted);line-height:1.4;margin-top:2px;min-height:34px;}
.hr-tile .g{margin-top:10px;height:46px;} .hr-tile .g svg{display:block;width:100%;height:46px;}
.hr-view{padding:16px 18px;}
.hr-view .hd{display:flex;align-items:center;gap:9px;margin-bottom:10px;flex-wrap:wrap;}
.hr-view .hd svg{width:17px;height:17px;color:var(--brand-text);} .hr-view .hd h3{font-size:14px;font-weight:800;}
.hr-view .cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 24px;}
.hr-view .lb{font-size:11.5px;font-weight:700;color:var(--muted);margin-bottom:3px;}
.hr-view p{margin:0 0 6px;font-size:13.5px;line-height:1.5;}
.hr-acts{border-top:1px solid var(--border);margin-top:10px;padding-top:4px;}
.hr-act{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:10px;padding:10px 0;border-top:1px solid var(--border);align-items:start;}
.hr-act:first-of-type{border-top:none;}
.hr-act .i{width:22px;height:22px;border-radius:50%;background:var(--brand-soft);color:var(--brand-text);font-size:11.5px;font-weight:800;display:flex;align-items:center;justify-content:center;}
.hr-act b{font-size:13.5px;} .hr-act .w{font-size:12.5px;color:var(--text-2);line-height:1.45;margin-top:2px;}
.hr-act .r{text-align:right;font-weight:800;font-variant-numeric:tabular-nums;font-size:14px;white-space:nowrap;} .hr-act .r small{display:block;font-weight:600;font-size:11px;color:var(--muted);}
.hr-act .btn{margin-top:6px;}
.hr-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:start;} .hr-grid > .wide{grid-column:1/-1;}
.hr-parts{display:flex;flex-direction:column;gap:12px;}
.hr-part .t{display:flex;justify-content:space-between;gap:10px;font-weight:700;font-size:13px;} .hr-part .t span{font-variant-numeric:tabular-nums;}
.hr-part .bar,.hr-hb .tr{height:9px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border);overflow:hidden;margin:5px 0 4px;} .hr-part .bar i{display:block;height:100%;border-radius:4px;}
.hr-part .x{font-size:12px;color:var(--text-2);line-height:1.4;}
.hr-list{margin:0;padding:0;list-style:none;} .hr-list li{display:flex;gap:9px;padding:8px 0;border-top:1px solid var(--border);font-size:13px;line-height:1.45;align-items:flex-start;} .hr-list li:first-child{border-top:none;} .hr-list li > .grow{flex:1;} .hr-list .pill{margin-top:1px;flex:none;} @media (max-width:560px){.hr-list li.act{flex-wrap:wrap;} .hr-list li.act > .grow{flex:1 1 70%;}}
.hr-hb{display:grid;grid-template-columns:minmax(80px,150px) minmax(0,1fr) auto;gap:10px;align-items:center;font-size:12.5px;padding:5px 0;} .hr-hb .l{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;} .hr-hb .tr{position:relative;height:12px;margin:0;} .hr-hb .tr i{position:absolute;top:0;bottom:0;border-radius:3px;} .hr-hb .tr u{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--text);} .hr-hb .v{font-weight:700;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;}
.hr-heat{overflow-x:auto;} .hr-heat .rw{display:flex;align-items:center;gap:2px;margin-bottom:2px;min-width:max-content;} .hr-heat .u{width:84px;font-size:11.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;position:sticky;left:0;background:var(--surface);z-index:1;}
.hr-heat i{width:11px;height:18px;border-radius:2px;background:var(--surface-2);border:1px solid var(--border);flex:none;} .hr-heat i.booked{background:var(--brand-strong);border-color:var(--brand-strong);} .hr-heat i.blocked{background:var(--c-prev2);border-color:var(--c-prev2);} .hr-heat i.off{border-style:dotted;} .hr-heat i.we{box-shadow:0 3px 0 -1px var(--accent);} .hr-heat .mk{font-size:10.5px;color:var(--muted);width:11px;flex:none;overflow:visible;white-space:nowrap;}
.hr-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;} .hr-bar .select{width:auto;}
.hr-bar h2{font-size:19px;font-weight:800;} .hr-bar .ds{font-size:12.5px;color:var(--text-2);margin-top:2px;} .hr-bar .ttl{flex:1;min-width:220px;}
.hr .table td.num{white-space:nowrap;} .hr .table tfoot td{font-weight:800;} .hr .est{color:var(--muted);font-weight:600;font-size:11px;}
.hr-wi{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:14px;align-items:start;} .hr-sl{padding:9px 0;border-top:1px solid var(--border);} .hr-sl:first-child{border-top:none;} .hr-sl .t{display:flex;justify-content:space-between;font-size:13px;font-weight:700;gap:10px;} .hr-sl .t span{font-variant-numeric:tabular-nums;} .hr-sl input{width:100%;accent-color:var(--brand-strong);margin:8px 0 2px;height:22px;} .hr-sl .h{font-size:11.5px;color:var(--muted);}
.hr-cmp td:first-child{font-weight:600;}
.hr-other{display:flex;align-items:center;gap:10px;width:100%;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);padding:13px 16px;font:inherit;color:inherit;text-align:left;margin-top:14px;} .hr-other h2{font-size:15px;font-weight:800;} .hr-other .sub{font-size:12px;color:var(--muted);} .hr-other svg{width:18px;height:18px;transition:transform .15s;} .hr-other[aria-expanded=true] svg{transform:rotate(90deg);}
.hr-add{display:flex;gap:8px;flex-wrap:wrap;} .hr .chart text{font-family:var(--font-body);}
.pd-row{padding:10px 0;border-top:1px solid var(--border);} .pd-row:first-child{border-top:none;} .pd-h{display:flex;align-items:center;gap:8px;margin-bottom:7px;} .pd-h label{margin-left:auto;display:flex;align-items:center;gap:6px;cursor:pointer;}
.pd-f{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;} .pd-f .select{width:auto;} .pd-f .input{width:68px;} .pd-f [data-w],.pd-b{display:inline-flex;align-items:center;gap:6px;}
.hr-gr{grid-template-columns:minmax(280px,340px) minmax(0,1fr);} .hr-gr .lb,.hr-more summary{font-size:11.5px;font-weight:700;color:var(--muted);margin:14px 0 4px;} .hr-gr .lb:first-child{margin-top:0;} .hr-more summary{cursor:pointer;padding:6px 0;} .hr-gr .hr-grid{grid-template-columns:minmax(0,1fr);} .hr-gr .kpis{grid-auto-flow:row;grid-auto-columns:auto;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));}
.hr .table.hr-wrap th{white-space:normal;vertical-align:bottom;} .hr .table.hr-wrap td{white-space:nowrap;} .hr .table.hr-wrap td:first-child{white-space:normal;} .hr .table th,.hr .table td{padding-left:9px;padding-right:9px;} .hr-af label{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;padding:5px 0;} .hr-af small{display:block;color:var(--muted);font-size:11px;} .hr-af .input,.hr-af .select{width:104px;flex:none;text-align:right;} .hr-verd .pill{font-size:13px;padding:5px 12px;}
@media (max-width:1100px){.hr-tiles{grid-template-columns:repeat(2,minmax(0,1fr));}.hr-view .cols{grid-template-columns:minmax(0,1fr);}.hr-grid,.hr-wi{grid-template-columns:minmax(0,1fr);}}
@media (max-width:640px){.hr-tiles{grid-template-columns:minmax(0,1fr);}.hr-tile .s{min-height:0;}.hr-hero{grid-template-columns:minmax(0,1fr);justify-items:center;padding:16px;}.hr-hero .tx{width:100%;}.hr-act{grid-template-columns:24px minmax(0,1fr);}.hr-act .r{grid-column:2;text-align:left;}.hr-act .r small{display:inline;margin-left:5px;}.hr-hb{grid-template-columns:minmax(70px,96px) minmax(0,1fr) auto;}.hr .btn,.hr .select{min-height:40px;}.hr-bar .ttl{order:3;flex-basis:100%;}}
`);

  /* ------------------------------------------------------------------ the records, as the engine wants them */
  var memo = null, tick = 0;
  ['data', 'unitfiles', 'finitems', 'country', 'viewer', 'workspace'].forEach(function (e) { O.on(e, function () { tick++; }); });
  HR.can = function () { return !!(FI && FI.allowed()); };
  HR.has = function (id) { return !!BY[id]; };
  function unitKey(p) { var no = String(p.unitNo || '').replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase(); return no && p.buildingId ? p.buildingId + ':' + no : p.id; } /* "12-3" and "12-3 (no aircon)" in one building are one unit */
  function marketDays(units) {
    var out = { state: 'none', at: null, days: [], site: null }, day = {}, dates = d.range(D.TODAY, d.add(D.TODAY, 59)), had = false, fresh = false, sites = {};
    units.forEach(function (p) {
      var list = O.marketComps ? O.marketComps(p.id) : []; if (list.length < 3) return; had = true;
      list = list.filter(function (e) { return e.at && Date.now() - Date.parse(e.at) < 30 * 864e5; }); if (list.length < 3) return; fresh = true;
      list.forEach(function (e) { if (!out.at || e.at > out.at) out.at = e.at; });
      var g = O.guestPrices ? O.guestPrices(p.id, dates) : null; if (g) sites[g.site] = 1;
      var taken = {}; D.bookings.forEach(function (b) { if (b.propertyId === p.id && M.live(b) && b.checkOut > D.TODAY) for (var x = b.checkIn; x < b.checkOut; x = d.add(x, 1)) taken[x] = 1; });
      D.blocks.forEach(function (b) { if (b.propertyId === p.id && b.end > D.TODAY) for (var x = b.start; x < b.end; x = d.add(x, 1)) taken[x] = 1; });
      dates.forEach(function (x) {
        var ps = list.map(function (e) { return O.market.priceOn(e, x); }).filter(function (v) { return v != null; }).sort(function (a, b) { return a - b; }); if (ps.length < 3) return;
        var h = ps.length >> 1, med = ps.length % 2 ? ps[h] : (ps[h - 1] + ps[h]) / 2, r = day[x] || (day[x] = { date: x, open: 0, ours: 0, med: 0, all: 0, n: 0 });
        r.all += med; r.n++;
        var own = g ? g.price[x] : ((D.priceOverrides || {})[p.id] || {})[x]; if (!g && !(own > 0) && +p.base > 0 && typeof p.area === 'string') own = D.rateFor(p.id, x);
        if (!taken[x] && own > 0) { r.open++; r.ours += own; r.med += med; }
      });
    });
    if (!had) return out; if (!fresh) { out.state = 'old'; return out; }
    out.state = 'live'; out.site = Object.keys(sites).length === 1 ? Object.keys(sites)[0] : null;
    out.days = dates.filter(function (x) { return day[x]; }).map(function (x) { var r = day[x]; return { date: x, open: r.open, ours: r.open ? r.ours / r.open : null, med: r.open ? r.med / r.open : r.all / r.n }; });
    return out;
  }
  /* the forwarding addresses of the booking sites change per booking and do not belong to the guest */
  function realMail(m) { m = String(m || '').trim(); return /@/.test(m) && !/@([\w-]+\.)*(booking|agoda|agoda-messaging|airbnb|expediapartnercentral|expedia|expediagroup|trip|ctrip|vrbo|homeaway|traveloka|tiket)\.[a-z.]+$/i.test(m) ? m : ''; }
  function engine() {
    var key = tick + '|' + D.TODAY + '|' + O.viewCur() + '|' + D.bookings.length + '|' + D.expenses.length; if (memo && memo.key === key) return memo.E;
    var units = D.properties.filter(function (p) { return O.inCur(p); }), ids = {}; units.forEach(function (p) { ids[p.id] = 1; });
    var UF = O.unitFile, files = {}, read = !!(UF && UF.allowed()); if (read) units.forEach(function (p) { var f = UF.get(p.id); if (f) files[p.id] = f; });
    var X = { today: D.TODAY, filesRead: read, files: files, items: FI.list().filter(function (i) { return !O.multiCur() || !i.cur || i.cur === O.viewCur(); }), settings: FI.settings(),
      units: units.map(function (p) { return { id: p.id, key: unitKey(p), building: p.buildingId || null, name: p.name, short: p.unitNo || p.short || p.name, from: p.createdAt ? String(p.createdAt).slice(0, 10) : null, to: p.archived ? d.add(String(p.archivedAt || D.TODAY).slice(0, 10), -1) : null }; }),
      bookings: D.bookings.filter(function (b) { return ids[b.propertyId] || (!b.propertyId && O.inCur(b)); }).map(function (b) { return { id: b.id, unit: b.propertyId, site: b.channel, in: b.checkIn, out: b.checkOut, nights: +b.nights || d.diff(b.checkIn, b.checkOut), gross: (+b.accommodation || 0) + (+b.cleaningFee || 0) + O.stayprice.extras(b), fee: +b.platformFee || 0, feeEst: !!b.feeEstimated, tax: +b.tourismTax || 0, total: +b.total || 0, created: b.createdAt, live: M.live(b), kept: M.kept(b), paid: !!b.paidAt, paidAt: b.paidAt ? String(b.paidAt).slice(0, 10) : null, guest: (b.guest && b.guest.name) || '', phone: (b.guest && b.guest.phone) || '', email: realMail(b.guest && b.guest.email) }; }),
      blocks: D.blocks.map(function (b) { return { unit: b.propertyId, start: b.start, end: b.end }; }),
      expenses: D.expenses.filter(function (e) { return e.date && e.claimStatus !== 'rejected' && O.inCur(e); }).map(function (e) { return { id: e.id, date: e.date.slice(0, 10), unit: e.propertyId || null, type: e.type || 'Others', cls: e.costClass || 'opex', kind: M.costKind(e), amount: +e.amount || 0, paidOn: String(e.reimbursedAt || e.paidOn || e.date).slice(0, 10), writeOff: /^fin:/.test(e.sourceKey || ''), claim: e.claimStatus === 'pending' || e.claimStatus === 'approved', bill: e.source === 'unitfile' && e.type !== 'Rent' }; }),
      reviews: D.reviews.filter(function (r) { return ids[r.propertyId]; }).map(function (r) { return { date: r.date, stars: +r.stars }; }), market: marketDays(units.filter(function (p) { return !p.archived; })) };
    memo = { key: key, E: FH.engine(X) }; return memo.E;
  }
  HR.engine = engine;

  /* ------------------------------------------------------------------ words and figures */
  function monthLabel(ms) { return d.monthName(ms) + ' ' + ms.slice(0, 4); }
  function uname(k) { var g = engine().unit[k]; return g ? g.short : k ? 'Removed unit' : 'No unit'; }
  function pct(x, dp) { return x == null || !isFinite(x) ? '–' : (x < 0 ? '−' : '') + (Math.abs(x) * 100).toFixed(dp || 0) + '%'; }
  function val(v, tr) {
    if (v == null) return '–'; if (typeof v !== 'object') return String(v);
    if ('m' in v) return fmt.money(v.m); if ('p' in v) return pct(v.p, v.dp); if ('n' in v) return fmt.num(v.n, v.dp); if ('d' in v) return d.fmtY(v.d); if ('mo' in v) return monthLabel(v.mo);
    if ('s' in v) return U.platName(v.s); if ('t' in v) return tr ? O.tr(v.t) : v.t; if ('u' in v) return uname(v.u); if ('us' in v) return v.us.slice(0, 6).map(uname).join(', ') + (v.us.length > 6 ? ' +' + (v.us.length - 6) : ''); if ('w' in v) return tr ? O.tr(v.w) : v.w.toLowerCase(); return '';
  }
  function vals(x, tr) { var o = {}; Object.keys(x.v).forEach(function (k) { o[k] = val(x.v[k], tr); }); return o; }
  function say(x) { return typeof x === 'string' ? O.tr(x) : O.tpl(x.t, vals(x, true)); }                                      /* on screen, in the reader's language */
  function en(x) { if (typeof x === 'string') return x; var o = vals(x); return x.t.replace(/\{([a-z0-9_]+)\}/gi, function (m, k) { return k in o ? o[k] : m; }); } /* in files */
  function f(v, k) { /* one table or card figure: m money, p share, n number, n1 one decimal, d date, mo month, u unit, s site, t text */
    if (v == null || v === '') return k === 't' || k === 'x' ? '' : '–';
    return k === 'm' ? fmt.money(v) : k === 'p' ? pct(v) : k === 'n' ? fmt.num(v) : k === 'n1' ? fmt.num(v, 1) : k === 'd' ? d.fmtY(v) : k === 'mo' ? monthLabel(v) : k === 'u' ? uname(v) : k === 's' ? U.platName(v) : String(v);
  }
  function isNum(k) { return /^(m|p|n|n1)$/.test(k); }
  function axis(k) { return k === 'p' ? function (v) { return Math.round(v * 100) + '%'; } : k === 'n' ? function (v) { return fmt.num(v); } : function (v, ax) { return ax ? fmt.moneyShort(v) : fmt.money(v); }; }
  function T(t, v) { return FH.T(t, v); }
  function sumOf(a, g) { return a.reduce(function (s, x) { return s + (g ? g(x) : x); }, 0); }
  function period() {
    var E = engine(), t = E.thisMonth, p = st.period, f0 = E.first, r;
    if (p === 'this') r = [t, t]; else if (p === 'last') r = [FH.addMonths(t, -1), FH.addMonths(t, -1)]; else if (p === 'l3') r = [FH.addMonths(E.focus, -2), E.focus]; else if (p === 'ytd') r = [t.slice(0, 5) + '01-01', t]; else if (p === 'l12') r = [FH.addMonths(t, -11), t]; else if (p === 'all') r = [f0, t]; else if (/^\d{4}/.test(p)) r = [p, p]; else r = [E.focus, E.focus];
    if (r[0] < f0) r[0] = f0; if (r[1] < r[0]) r[1] = r[0]; return { from: r[0], to: r[1] };
  }
  function periodText(p) { return p.from === p.to ? monthLabel(p.from) : monthLabel(p.from) + ' – ' + monthLabel(p.to); }

  /* ------------------------------------------------------------------ the reports: figures, charts and tables */
  var B = {};
  function chart(title, sub, spec, wide) { return { kind: 'chart', title: title, sub: sub, spec: spec, wide: wide }; }
  function table(title, sub, cols, rows, foot, o) { return Object.assign({ kind: 'table', title: title, sub: sub, cols: cols, rows: rows, foot: foot, wide: true }, o || {}); }
  function last(E, n, to) { var i = E.months.indexOf(to || E.thisMonth); return E.months.slice(Math.max(0, i - n + 1), i + 1); }
  function trend(E, to, n) { var l = last(E, n || 6, to), ms = l.map(E.month); return { type: 'bars', yf: 'm', labels: l.map(function (m) { return d.monthName(m); }), titles: l.map(monthLabel), series: [{ name: 'Income after site fees', tone: 'brand', values: ms.map(function (m) { return m.net; }) }, { name: 'Running costs', tone: 'prev1', values: ms.map(function (m) { return m.cost || null; }) }, { name: 'Profit', tone: 'accent', values: ms.map(function (m) { return m.recorded ? m.adj : null; }) }] }; }
  B.health = function (E, p) {
    var s = E.score(p.to), m = s.month, b = s.be;
    return { kpis: [
      { l: 'Income after site fees', v: m.net, f: 'm', sub: T('{n} nights at {x}', { n: { n: m.nights }, x: { m: m.perNight } }) }, { l: 'Profit', v: s.profit, f: 'm', sub: s.margin == null ? 'Needs the running costs' : T('{p} margin', { p: { p: s.margin } }), hl: true }, { l: 'Occupancy', v: m.occ, f: 'p', sub: b.occ == null ? null : T('break-even at {p}', { p: { p: b.occ } }) },
      { l: 'Break-even nights', v: b.need == null ? null : Math.ceil(b.need), f: 'n', sub: T('{n} sold', { n: { n: m.nights } }) }, { l: 'Next 30 nights sold', v: E.demand.n30.occ, f: 'p', sub: T('{n} still open', { n: { n: E.demand.n30.open } }) } ],
      blocks: [ { kind: 'parts', title: 'What the score is made of', sub: 'Each part counts by its weight; a part with missing records is left out', parts: s.parts }, chart('The last six months', 'Profit shows only for months with recorded costs', trend(E, p.to)), { kind: 'actions', title: 'Do this next', sub: 'Ranked by what each one could bring or save', list: E.actions, wide: true } ]
        .concat(E.review ? [{ kind: 'review', title: T('Last advice, checked again ({month})', { month: { mo: E.review.month } }), sub: 'What was advised then and where it stands today', rows: E.review.rows }] : [])
        .concat([{ kind: 'list', title: 'Risks to watch', sub: 'From your own records', rows: E.risks.map(function (r) { return { pill: r.level, text: r.text }; }) }, { kind: 'list', title: 'Questions worth asking yourself', sub: 'The ones a finance analyst would put to you', rows: E.questions.map(function (q) { return { text: q }; }) }, { kind: 'gaps', wide: true, title: 'What is missing from the records', sub: 'Fill these in and the reports get more certain', list: E.gaps }]) };
  };
  B.invested = function (E) {
    var i = E.invest, o = E.owed, l = i.months, own = i.ownerIn || i.ownerOut;
    return { kpis: [ { l: 'Money put in', v: i.put, f: 'm', sub: 'purchases, running costs, deposits', hl: true }, { l: 'Earned back', v: i.net, f: 'm', sub: 'income after site fees, to today' }, i.ahead ? { l: 'Ahead by', v: -i.left, f: 'm', sub: 'everything has been earned back' } : { l: 'Still to earn back', v: i.left, f: 'm', sub: i.payback ? T('about {n} months at the recent pace', { n: { n: Math.ceil(i.payback) } }) : 'no recent profit to work it out' },
      { l: 'Owed to you', v: o.inTotal, f: 'm', sub: 'with deposits' }, { l: 'You owe', v: o.outTotal, f: 'm', sub: 'with loans' } ],
      blocks: [ chart('Money in against money back', 'Added up month by month', { type: 'line', yf: 'm', area: true, labels: l.map(function (x) { return d.monthName(x.ms); }), titles: l.map(function (x) { return monthLabel(x.ms); }), series: [{ name: 'Earned back', tone: 'brand', values: l.map(function (x) { return x.cumBack; }) }, { name: 'Put in (without deposits)', tone: 'prev1', dash: true, values: l.map(function (x) { return x.cumIn; }) }] }),
        chart('Where the money went', 'All purchases and running costs so far', { type: 'hbars', yf: 'm', rows: i.types.slice(0, 7).map(function (t, k) { return { label: t.type, value: t.amount, color: CAT[k], sub: t.cls === 'capex' ? 'purchase' : null }; }).concat(i.types.length > 7 ? [{ label: 'Other', value: sumOf(i.types.slice(7), function (t) { return t.amount; }), color: '#8C96A5' }] : []) }),
        table('Everything put in, and where it stands', 'All records up to today', [{ l: 'Line', f: 'x' }, { l: 'Amount', f: 'm' }, { l: 'What it means', f: 'x' }], [
          ['Purchases (furniture, appliances, renovation)', i.capex, 'Lasts for years; kept out of the monthly profit'], ['Running costs recorded', i.opex, 'Rent, bills, salaries, cleaning and the rest'], ['Running costs estimated', i.missing, 'In the unit files but not recorded as expenses'], ['Deposits paid', i.deposits, 'Should come back when a lease or contract ends'], ['Money put in', i.put, 'The four lines above'],
          ['Income after site fees', i.net, 'Nights stayed up to today'], [i.ahead ? 'Ahead by' : 'Still to earn back', Math.abs(i.left), 'Money put in less income'] ].concat(own ? [['Your own money put in', i.ownerIn, 'From you or partners; not income'], ['Money taken out', i.ownerOut, 'To you or partners; not a cost']] : []).concat([['Owed to you, without deposits', o.receivable, 'Stays, site payouts and others'], ['You owe', o.outTotal, 'Payables, loans, guest deposits, claims and overdue bills'], ['Where the business stands', i.position, 'Income less all costs, plus what you are owed, less what you owe']]), null, { bold: [4, 6] }),
        table('By month', 'Income is counted on the nights stayed', [{ l: 'Month', f: 'mo' }, { l: 'Purchases', f: 'm' }, { l: 'Running costs', f: 'm' }, { l: 'Estimated', f: 'm' }, { l: 'Income after fees', f: 'm' }, { l: 'Added up', f: 'm' }], l.slice().reverse().map(function (x) { return [x.ms, x.capex, x.recorded ? x.opex : null, x.missing, x.net, x.cumBack - x.cumIn]; })) ], add: ['ownerin', 'ownerout', 'deposit', 'loan'] };
  };
  B.profit = function (E, p) {
    var r = E.range(p.from, p.to), estRent = sumOf(r.list, function (m) { return m.missing.rent; }), estBills = sumOf(r.list, function (m) { return m.missing.bills; }), rent = r.rent + estRent, other = r.other + estBills, types = Object.keys(r.byType).map(function (k) { return [k, r.byType[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
    var l = p.from === p.to ? last(E, 6, p.to) : r.list.map(function (m) { return m.ms; }), ms = l.map(E.month);
    return { kpis: [ { l: 'Guests paid', v: r.gross, f: 'm', sub: T('{n} nights', { n: { n: r.nights } }) }, { l: 'Site fees', v: r.fees, f: 'm', sub: r.gross ? T('{p} of what guests paid', { p: { p: r.fees / r.gross } }) : null }, { l: 'Running costs', v: r.cost, f: 'm', sub: r.missing ? T('{x} of it estimated', { x: { m: r.missing } }) : 'as recorded' }, { l: 'Profit', v: r.adj, f: 'm', hl: true, sub: r.adjMargin == null ? null : T('{p} margin', { p: { p: r.adjMargin } }) }, { l: 'Purchases', v: r.capex, f: 'm', sub: 'not part of profit' } ],
      blocks: [ chart('From guest payments to profit', 'Each step takes its part', { type: 'waterfall', yf: 'm', steps: [{ label: 'Guests paid', value: r.gross, total: true }, { label: 'Site fees', value: -r.fees }, { label: 'Rent', value: -rent }, { label: 'Other costs', value: -other }, { label: 'Profit', value: r.adj, total: true }].concat(r.capex ? [{ label: 'Purchases', value: -r.capex }, { label: 'After purchases', value: r.adj - r.capex, total: true }] : []) }),
        chart('Running costs by type', r.missing ? 'Recorded and estimated' : 'As recorded', { type: 'hbars', yf: 'm', rows: types.slice(0, 7).map(function (t, i) { return { label: t[0], value: t[1], color: CAT[i] }; }).concat(types.length > 7 ? [{ label: 'Other', value: sumOf(types.slice(7), function (t) { return t[1]; }), color: '#8C96A5' }] : []).concat(r.missing ? [{ label: 'Estimated, not recorded', value: r.missing, color: '#C3C9D2' }] : []) }),
        chart('Month by month', 'Profit shows only for months with recorded costs', trend(E, p.to, l.length), true),
        table('Profit and loss by month', 'Estimates come from the unit files', [{ l: 'Month', f: 'mo' }, { l: 'Nights', f: 'n' }, { l: 'Guests paid', f: 'm' }, { l: 'Site fees', f: 'm' }, { l: 'Income after fees', f: 'm' }, { l: 'Costs recorded', f: 'm' }, { l: 'Costs estimated', f: 'm' }, { l: 'Profit', f: 'm' }, { l: 'Margin', f: 'p' }], ms.slice().reverse().map(function (m) { return [m.ms, m.nights, m.gross, m.fees, m.net, m.recorded ? m.opex : null, m.missing.total, m.recorded ? m.adj : null, m.recorded ? m.adjMargin : null]; })) ] };
  };
  var CASE = { cautious: ['Cautious', 'Only the nights already booked'], expected: ['Expected', 'Open nights sell as in the last two months'], strong: ['Strong', 'Ten points more occupancy than that'] };
  B.cash = function (E) {
    var c = E.cash, k = st.kase, cs = c.cases[k], w = c.weeks;
    return { kase: true, kpis: (c.start == null ? [] : [ { l: 'In the bank', v: c.start, f: 'm', sub: T('on {date}', { date: { d: c.at } }) } ]).concat([ { l: 'Comes in, 13 weeks', v: cs.in, f: 'm', sub: CASE[k][0] }, { l: 'Goes out, 13 weeks', v: cs.out, f: 'm', sub: CASE[k][0] }, c.start == null ? { l: 'Left over after 13 weeks', v: cs.end, f: 'm', hl: true, sub: CASE[k][0] } : { l: 'Lowest point', v: cs.low.v, f: 'm', hl: true, sub: T('week to {date}', { date: { d: cs.low.date } }) }, c.start == null ? { l: 'Weakest week', v: cs.worst.v, f: 'm', sub: T('from {date}', { date: { d: cs.worst.date } }) } : { l: 'After 13 weeks', v: cs.end, f: 'm', sub: CASE[k][0] } ]),
      blocks: [ chart(c.start == null ? 'What is left, added up over 13 weeks' : 'Cash in the bank over 13 weeks', c.start == null ? 'Money in less money out, counted from today' : 'At the end of each week', { type: 'line', yf: 'm', zero: true, labels: w.map(function (x) { return d.fmt(x.to); }), titles: w.map(function (x) { return d.fmtRange(x.from, x.to); }), series: [{ name: 'Expected', tone: 'brand', values: c.cases.expected.line.map(function (x) { return x.close; }) }, { name: 'Cautious', tone: 'bad', dash: true, values: c.cases.cautious.line.map(function (x) { return x.close; }) }, { name: 'Strong', tone: 'accent', dash: true, values: c.cases.strong.line.map(function (x) { return x.close; }) }] }, true),
        chart('In and out each week', CASE[k][1], { type: 'bars', yf: 'm', labels: w.map(function (x) { return d.fmt(x.from); }), titles: w.map(function (x) { return d.fmtRange(x.from, x.to); }), series: [{ name: 'Comes in', tone: 'brand', values: cs.line.map(function (x) { return x.in; }) }, { name: 'Goes out', tone: 'prev1', values: cs.line.map(function (x) { return x.out; }) }] }, true),
        table('Week by week', CASE[k][1], [{ l: 'Week from', f: 'd' }, { l: 'Booked stays', f: 'm' }, { l: 'Nights still to sell', f: 'm' }, { l: 'Owed to you', f: 'm' }, { l: 'Rent', f: 'm' }, { l: 'Bills', f: 'm' }, { l: 'Other fixed', f: 'm' }, { l: 'Per-night costs', f: 'm' }, { l: 'Debts and claims', f: 'm' }, { l: c.start == null ? 'Left so far' : 'Cash at the end', f: 'm' }], w.map(function (x, i) { return [x.from, x.booked, k === 'expected' ? x.salesExp : k === 'strong' ? x.salesStr : 0, k === 'cautious' ? 0 : x.owed, x.rent, x.bills, x.other, x.varBooked + (k === 'expected' ? x.varExp : k === 'strong' ? x.varStr : 0), x.payable, cs.line[i].close]; })) ],
      notes: ['Booking sites are taken to pay as set in “Payment dates”. Costs without a unit file repeat from the last month that has costs recorded. Tax, new purchases and money you take out are not in the forecast.'], add: c.start == null ? [] : ['balance'], sitePay: true };
  };
  function party(x) { return [x.title, x.party].filter(Boolean).join(' · '); }
  B.owed = function (E) {
    var o = E.owed, A = [['notdue', 'Not due yet', 'Not due'], ['d30', 'Up to 30 days late', '1–30 d'], ['d60', '31 to 60 days late', '31–60 d'], ['d61', 'More than 60 days late', '61+ d']], inn = [], out = [];
    o.stays.forEach(function (x) { inn.push({ go: 'stay:' + x.id, r: [T('Stay not paid: {guest}', { guest: x.guest }), 'Direct stay', x.unit, x.amount, x.due, x.age + 0 > 0 ? x.age : null] }); });
    o.siteList.forEach(function (s) { if (s.late) inn.push({ r: [T('{site}: payouts past their date', { site: { s: s.site } }), 'Booking site', '', s.late, null, null], go: 'site:' + s.site }); if (s.soon) inn.push({ r: [T('{site}: payouts on the way', { site: { s: s.site } }), 'Booking site', '', s.soon, null, null], go: 'site:' + s.site }); });
    function late(x) { return x.due && x.due < E.today ? d.diff(x.due, E.today) : null; }
    o.other.forEach(function (x) { inn.push({ go: 'item:' + x.id, r: [party(x), 'Money owed to you', x.unit, x.left, x.due, late(x)] }); });
    o.deposits.forEach(function (x) { inn.push({ go: x.file ? 'file:' + x.file : 'item:' + x.id, r: [x.party ? party(x) : x.title, 'Deposit', x.unit, x.left, x.due, x.due && x.due < E.today ? late(x) : null] }); });
    [[o.bills, 'Rent or bill'], [o.payables, 'Payable'], [o.claims, 'Staff claim'], [o.loans, 'Loan'], [o.held, 'Guest deposit']].forEach(function (g) { g[0].forEach(function (x) { out.push({ go: x.item ? 'item:' + x.id : g[1] === 'Staff claim' ? 'go:expenses' : 'file:' + (E.unit[x.unit] ? E.unit[x.unit].ids[0] : ''), r: [x.party ? party(x) : x.title, g[1], x.unit, x.left, x.due, g[1] === 'Loan' || g[1] === 'Staff claim' ? null : late(x)] }); }); });
    var cols = [{ l: 'What', f: 'x' }, { l: 'Kind', f: 'x' }, { l: 'Unit', f: 'uu' }, { l: 'Amount', f: 'm' }, { l: 'Due', f: 'd' }, { l: 'Days late', f: 'n' }];
    return { kpis: [ { l: 'Owed to you', v: o.receivable, f: 'm', hl: true, sub: 'without deposits' }, { l: 'Deposits out', v: o.depositsTotal, f: 'm', sub: T('{n} deposits', { n: { n: o.deposits.length } }) }, { l: 'Past due', v: o.overdue, f: 'm', sub: 'of what you are owed' }, { l: 'You owe', v: o.outTotal, f: 'm', sub: o.loanTotal ? T('{x} of it loans', { x: { m: o.loanTotal } }) : null }, { l: 'Difference', v: o.netPosition, f: 'm', sub: 'owed to you less what you owe' } ],
      blocks: [ chart('How late it is', 'Deposits are not in this chart', { type: 'bars', yf: 'm', labels: A.map(function (a) { return a[2]; }), titles: A.map(function (a) { return a[1]; }), series: [{ name: 'Owed to you', tone: 'brand', values: A.map(function (a) { return o.age[a[0]]; }) }, { name: 'You owe', tone: 'prev1', values: A.map(function (a) { return o.ageOut[a[0]]; }) }] }, true),
        { kind: 'payouts', wide: true, title: 'Booking-site payouts', sub: 'Matched payouts count by themselves. For the rest, say up to which check-out each site has paid you', list: o.siteList },
        table('Owed to you', 'Deposits come back when the lease or contract ends', cols, inn.map(function (x) { return x.r; }), ['Total', '', '', o.inTotal, '', ''], { gos: inn.map(function (x) { return x.go; }) }),
        table('What you owe', 'Loans show what is left to repay', cols, out.map(function (x) { return x.r; }), ['Total', '', '', o.outTotal, '', ''], { gos: out.map(function (x) { return x.go; }), empty: 'Nothing is recorded as owed.' }) ], add: ['deposit', 'receivable', 'payable', 'loan', 'held'], sitePay: true };
  };
  var PAY = { match: 'As expected', less: 'Less than expected', more: 'More than expected', none: 'No stay yet' };
  B.payouts = function (E) {
    var p = E.payouts, o = E.owed, s = p.sites;
    return { kpis: [ { l: 'Arrived, last 90 days', v: p.recent, f: 'm', hl: true, sub: 'payouts written down' }, { l: 'Stays matched', v: p.matched, f: 'n', sub: T('{n} still to match', { n: { n: p.open.length } }) }, { l: 'Against the bookings', v: p.matched ? p.diff : null, f: 'm', sub: 'received less expected' }, { l: 'Past the payout date', v: o.late, f: 'm', sub: 'not matched yet' }, { l: 'On the way', v: o.soon, f: 'm', sub: o.unconfirmed ? T('{x} not confirmed', { x: { m: o.unconfirmed } }) : null } ],
      blocks: (s.length ? [ chart('Expected against received', 'Only stays that are matched with a payout', { type: 'bars', yf: 'm', labels: s.map(function (r) { return U.platName(r.site); }), series: [{ name: 'Expected', tone: 'prev1', values: s.map(function (r) { return r.expected; }) }, { name: 'Received', tone: 'brand', values: s.map(function (r) { return r.paid; }) }] }, true),
        table('What each site really kept', 'The real fee comes from the money that arrived', [{ l: 'Site', f: 's' }, { l: 'Stays', f: 'n' }, { l: 'Guests paid', f: 'm' }, { l: 'Expected', f: 'm' }, { l: 'Received', f: 'm' }, { l: 'Difference', f: 'm' }, { l: 'Fee in Orbique', f: 'p' }, { l: 'Real fee', f: 'p' }, { l: 'Days to pay', f: 'n' }], s.map(function (r) { return [r.site, r.stays, r.gross, r.expected, r.paid, r.diff, r.fee, r.realFee, r.day]; }), ['Total', p.matched, sumOf(s, function (r) { return r.gross; }), sumOf(s, function (r) { return r.expected; }), sumOf(s, function (r) { return r.paid; }), p.diff, null, null, null]) ] : [])
        .concat([ table('Payouts that arrived', 'Newest first', [{ l: 'Date', f: 'd' }, { l: 'Site', f: 's' }, { l: 'Amount', f: 'm' }, { l: 'Stays', f: 'n' }, { l: 'Expected', f: 'm' }, { l: 'Difference', f: 'm' }, { l: 'Result', f: 'x' }], p.list.map(function (r) { return [r.date, r.site, r.amount, r.stays, r.expected, r.diff, PAY[r.state]]; }), null, { max: 10, gos: p.list.map(function (r) { return 'payout:' + r.id; }), empty: 'No payouts yet. Paste a bank statement or a site’s payout file, or add one by hand.' }),
          table('Stays without a payout', 'Stays that have started; the newest check-out first', [{ l: 'Guest', f: 't' }, { l: 'Site', f: 's' }, { l: 'Unit', f: 'uu' }, { l: 'Check-in', f: 'd' }, { l: 'Check-out', f: 'd' }, { l: 'Usual payout', f: 'd' }, { l: 'Expected', f: 'm' }], p.open.slice(0, 100).map(function (r) { return [r.guest || r.id, r.site, r.unit, r.in, r.out, r.due, r.amount]; }), ['Total', '', '', '', '', '', sumOf(p.open.slice(0, 100), function (r) { return r.amount; })], { max: 10, gos: p.open.slice(0, 100).map(function (r) { return 'stay:' + r.id; }), empty: 'Every stay that has started is matched.' }) ]),
      notes: p.open.length > 100 ? [T('The list shows the newest 100 of {n} stays.', { n: { n: p.open.length } })] : null, add: ['payout'], read: true, sitePay: true };
  };
  function budMonth(E) { return st.bud || E.thisMonth; }
  B.budget = function (E) {
    var ms = budMonth(E), b = E.budget(ms), has = !!b.plan, y = ms.slice(0, 4), year = [], i;
    for (i = 1; i <= 12; i++) year.push(E.budget(y + '-' + ('0' + i).slice(-2) + '-01')); var known = year.filter(function (x) { return x.plan || (x.ms >= E.first && x.ms <= E.thisMonth); }), past = function (x) { return x.state !== 'future'; };
    var money = has ? [['Income after site fees', b.planIncome, b.income, b.income - b.planIncome, b.planIncome ? b.income / b.planIncome : null, b.income >= b.planIncome ? 'Reached' : b.state === 'past' ? 'Below the plan' : 'Still to come']].concat(b.lines.map(function (l) { return [l.type, l.plan, l.actual, -l.diff, l.plan ? l.actual / l.plan : null, !l.planned ? 'Not in the budget' : l.over ? 'Over' : l.actual > l.plan * 0.9 ? 'At the budget' : 'Within']; }), [['All running costs', b.planCost, b.cost, b.planCost - b.cost, b.planCost ? b.cost / b.planCost : null, b.cost > b.planCost * 1.05 ? 'Over' : 'Within'], ['Profit', b.planProfit, b.profit, b.profit - b.planProfit, null, null]], b.planCapex || b.capex ? [['Purchases', b.planCapex, b.capex, b.planCapex - b.capex, b.planCapex ? b.capex / b.planCapex : null, b.capex > b.planCapex ? 'Over' : 'Within']] : []) : [];
    return { budget: has ? 'edit' : 'new', kpis: has ? [ { l: b.state === 'future' ? 'Income booked' : 'Income after site fees', v: b.income, f: 'm', sub: T('planned {x}', { x: { m: b.planIncome } }) }, { l: 'Nights sold', v: b.nights, f: 'n', sub: T('planned {n}', { n: { n: b.planNights } }) }, { l: 'Running costs', v: b.cost, f: 'm', sub: T('budget {x}', { x: { m: b.planCost } }) }, { l: b.state === 'past' ? 'Profit' : 'Profit at the month’s end', v: b.state === 'past' ? (b.recorded ? b.profit : null) : b.end, f: 'm', hl: true, sub: T('planned {x}', { x: { m: b.planProfit } }) }, { l: 'Against the plan', v: b.state === 'past' ? (b.recorded ? b.profit - b.planProfit : null) : b.end - b.planProfit, f: 'm', sub: b.state === 'past' ? 'profit less planned profit' : 'at the recent pace' } ] : [],
      blocks: has ? [ table(T('{month}, line by line', { month: { mo: ms } }), 'A minus means worse than planned. Rent and bills that nobody recorded yet are included.', [{ l: 'Line', f: 'x' }, { l: 'Planned', f: 'm' }, { l: 'So far', f: 'm' }, { l: 'Better or worse', f: 'm' }, { l: 'Used', f: 'p' }, { l: 'Result', f: 'x' }], money, null, { bold: money.map(function (r, i) { return i; }).filter(function (i) { return /^(All running costs|Profit)$/.test(money[i][0]); }) }),
        chart('Planned and real costs', 'Largest first', { type: 'bars', yf: 'm', labels: b.lines.slice(0, 7).map(function (l) { return l.type; }), series: [{ name: 'Planned', tone: 'prev1', values: b.lines.slice(0, 7).map(function (l) { return l.plan; }) }, { name: 'So far', tone: 'brand', values: b.lines.slice(0, 7).map(function (l) { return l.actual; }) }] }, true) ].concat(known.length ? [
        chart(T('Profit in {y}', { y: y }), 'Months without recorded costs stay empty', { type: 'bars', yf: 'm', labels: year.map(function (x) { return d.monthName(x.ms); }), titles: year.map(function (x) { return monthLabel(x.ms); }), series: [{ name: 'Planned', tone: 'prev1', values: year.map(function (x) { return x.plan ? x.planProfit : null; }) }, { name: 'Real', tone: 'brand', values: year.map(function (x) { return past(x) && x.recorded ? x.profit : null; }) }] }, true),
        table('Month by month', 'Open a month at the top to see its lines', [{ l: 'Month', f: 'mo' }, { l: 'Planned income', f: 'm' }, { l: 'Income after fees', f: 'm' }, { l: 'Cost budget', f: 'm' }, { l: 'Running costs', f: 'm' }, { l: 'Planned profit', f: 'm' }, { l: 'Profit', f: 'm' }], known.map(function (x) { return [x.ms, x.plan ? x.planIncome : null, x.income, x.plan ? x.planCost : null, x.recorded ? x.cost : null, x.plan ? x.planProfit : null, past(x) && x.recorded ? x.profit : null]; })) ] : []) : [] };
  };
  B.units = function (E, p) {
    var u = E.units(p.from, p.to), t = u.total, best = u.rows[0], lose = u.rows.filter(function (r) { return r.costKnown && r.left < 0; });
    return { kpis: [ { l: 'Left after unit costs', v: sumOf(u.rows, function (r) { return r.left; }), f: 'm', hl: true, sub: T('{n} units', { n: { n: u.rows.length } }) }, { l: 'Best unit', v: best ? uname(best.unit) : null, f: 't', sub: best ? T('{x} left', { x: { m: best.left } }) : null }, { l: 'Units below their costs', v: lose.length, f: 'n', sub: null }, { l: 'Rent share of income', v: t.net > 0 ? sumOf(u.rows, function (r) { return r.rent; }) / t.net : null, f: 'p', sub: T('guide: {p} at most', { p: { p: E.targets.rentShare } }) }, { l: 'Company costs', v: u.general, f: 'm', sub: 'not tied to a unit' } ],
      blocks: [ chart('What each unit leaves', 'Income after site fees less the unit’s own costs', { type: 'hbars', yf: 'm', rows: u.rows.map(function (r) { return { label: uname(r.unit), value: r.left, sub: r.costKnown ? null : 'no costs known' }; }) }),
        chart('Occupancy against break-even', 'The dark line is the occupancy that covers the unit’s costs', { type: 'hbars', yf: 'p', max: 1, rows: u.rows.filter(function (r) { return r.avail; }).map(function (r) { return { label: uname(r.unit), value: r.occ, mark: r.needOcc == null ? null : Math.min(1, r.needOcc), tone: r.needOcc != null && r.occ < r.needOcc ? 'bad' : 'brand' }; }) }),
        table('Unit by unit', 'Rent and bills that are only in the unit file are counted as an estimate', [{ l: 'Unit', f: 'u' }, { l: 'Nights', f: 'n' }, { l: 'Occupancy', f: 'p' }, { l: 'Per night', f: 'm' }, { l: 'Income after fees', f: 'm' }, { l: 'Rent', f: 'm' }, { l: 'Other costs', f: 'm' }, { l: 'Left', f: 'm' }, { l: 'Rent share', f: 'p' }, { l: 'Break-even nights', f: 'n' }, { l: 'Lowest rate', f: 'm' }], u.rows.map(function (r) { return [r.unit, r.nights, r.occ, r.perNight, r.net, r.rent || null, r.costKnown ? r.other : null, r.left, r.rentShare, r.need == null ? null : Math.ceil(r.need), r.rate || null]; }).concat([['__general', null, null, null, t.net - sumOf(u.rows, function (r) { return r.net; }) || null, null, u.general, -u.general, null, null, null]]), ['Total', t.nights, t.occ, t.perNight, t.net, sumOf(u.rows, function (r) { return r.rent; }), sumOf(u.rows, function (r) { return r.other; }) + u.general, t.adj, null, null, null]) ],
      notes: ['Lowest rate is what a night must bring after site fees to cover the unit’s costs at the nights it sold. Two records of the same unit are shown as one.'] };
  };
  B.demand = function (E) {
    var q = E.demand;
    return { kpis: [ { l: 'Next 30 nights sold', v: q.n30.occ, f: 'p', hl: true, sub: T('{a} sold, {b} open', { a: { n: q.n30.nights }, b: { n: q.n30.open } }) }, { l: 'Days 31 to 60', v: q.n60.occ, f: 'p', sub: T('{a} sold, {b} open', { a: { n: q.n60.nights }, b: { n: q.n60.open } }) }, { l: 'Days 61 to 90', v: q.n90.occ, f: 'p', sub: T('{a} sold, {b} open', { a: { n: q.n90.nights }, b: { n: q.n90.open } }) }, { l: 'Booked in 14 days', v: q.pace, f: 'n', sub: T('nights; {n} in the 14 days before', { n: { n: q.paceBefore } }) }, { l: 'Income already booked', v: q.all.net, f: 'm', sub: 'after site fees, 90 days' } ],
      blocks: [ chart('Nights sold and open, week by week', 'All units on sale', { type: 'stack', yf: 'n', labels: q.weeks.map(function (w) { return d.fmt(w.from); }), titles: q.weeks.map(function (w) { return d.fmtRange(w.from, w.to); }), series: [{ name: 'Sold', tone: 'brand', values: q.weeks.map(function (w) { return w.nights; }) }, { name: 'Open', tone: 'prev2', values: q.weeks.map(function (w) { return w.open; }) }] }),
        chart('Take-home per booked night', 'After site fees, by week', { type: 'line', yf: 'm', labels: q.weeks.map(function (w) { return d.fmt(w.from); }), titles: q.weeks.map(function (w) { return d.fmtRange(w.from, w.to); }), series: [{ name: 'Per night', tone: 'brand', values: q.weeks.map(function (w) { return w.perNight; }) }] }),
        { kind: 'heat', title: 'The next 90 nights, unit by unit', sub: 'Filled is sold, grey is blocked, empty is open; the mark under a night is a Friday or Saturday', grid: q.grid, from: E.today, wide: true },
        table('By month', 'Whole months; this month includes the nights already stayed', [{ l: 'Month', f: 'mo' }, { l: 'Nights sold', f: 'n' }, { l: 'Occupancy', f: 'p' }, { l: 'Per night', f: 'm' }, { l: 'Income after fees', f: 'm' }, { l: 'Open nights left', f: 'n' }], q.months.map(function (m) { return [m.ms, m.full.nights, m.full.occ, m.full.perNight, m.full.net, m.open]; })) ],
      notes: ['Cancelled bookings are left out of the pace, so an older period can read a little low.'] };
  };
  B.sites = function (E, p) {
    var s = E.sites(p.from, p.to), r = s.rows, live = r.filter(function (x) { return x.nights; }), color = {}; D.channelOrder.forEach(function (c, i) { color[c] = CAT[i % CAT.length]; });
    return { kpis: [ { l: 'Largest site', v: s.top ? U.platName(s.top.site) : null, f: 't', hl: true, sub: s.top ? T('{p} of the income', { p: { p: s.top.share } }) : null }, { l: 'Fees paid', v: s.total.fees, f: 'm', sub: s.total.gross ? T('{p} of what guests paid', { p: { p: s.total.fees / s.total.gross } }) : null }, { l: 'Take-home per night', v: s.total.perNight, f: 'm', sub: 'all sites' }, { l: 'Direct share', v: s.total.net > 0 ? sumOf(r.filter(function (x) { return x.site === 'direct'; }), function (x) { return x.net; }) / s.total.net : null, f: 'p', sub: 'website and walk-in' }, { l: 'Cancelled', v: sumOf(r, function (x) { return x.made; }) ? sumOf(r, function (x) { return x.cancelled; }) / sumOf(r, function (x) { return x.made; }) : null, f: 'p', sub: 'of bookings in this period' } ],
      blocks: [ chart('Where the income comes from', 'After site fees', { type: 'hbars', yf: 'm', rows: live.map(function (x) { return { label: U.platName(x.site), value: x.net, color: color[x.site], sub: pct(x.share) }; }) }),
        chart('What one night leaves', 'After site fees', { type: 'hbars', yf: 'm', rows: live.slice().sort(function (a, b) { return b.perNight - a.perNight; }).map(function (x) { return { label: U.platName(x.site), value: x.perNight, color: color[x.site] }; }) }),
        table('Site by site', 'Cancellations and lead time use the bookings that arrive in this period', [{ l: 'Site', f: 's' }, { l: 'Nights', f: 'n' }, { l: 'Guests paid', f: 'm' }, { l: 'Fees', f: 'm' }, { l: 'Fee share', f: 'p' }, { l: 'Income after fees', f: 'm' }, { l: 'Share', f: 'p' }, { l: 'Per night', f: 'm' }, { l: 'Cancelled', f: 'p' }, { l: 'Days ahead', f: 'n' }, { l: 'Average stay', f: 'n1' }], r.map(function (x) { return [x.site, x.nights, x.gross, x.fees, x.feePct, x.net, x.share, x.perNight, x.cancel, x.leadMed, x.lenAvg]; }), ['Total', s.total.nights, s.total.gross, s.total.fees, s.total.gross ? s.total.fees / s.total.gross : null, s.total.net, s.total.net ? 1 : null, s.total.perNight, null, null, null]) ] };
  };
  B.market = function (E) {
    var k = E.market, ds = k.days, weeks = [];
    if (k.state !== 'live') return { kpis: [], blocks: [{ kind: 'text', title: 'No live competitor prices yet', sub: '', text: k.state === 'old' ? 'The competitor prices are more than 30 days old. Refresh them in Pricing, under Competitor set.' : 'Connect real competitors in Pricing, under Competitor set. This report never uses sample prices.', go: 'pricing', wide: true }] };
    for (var i = 0; i < ds.length; i += 7) { var l = ds.slice(i, i + 7), op = l.filter(function (x) { return x.open; }), n = sumOf(op, function (x) { return x.open; }); if (n) weeks.push([l[0].date, n, sumOf(op, function (x) { return x.ours * x.open; }) / n, sumOf(op, function (x) { return x.med * x.open; }) / n]); }
    return { kpis: [ { l: 'Your open nights', v: k.ours, f: 'm', sub: T('{n} nights in 60 days', { n: { n: k.open } }) }, { l: 'Competitors’ middle price', v: k.med, f: 'm', sub: 'on the same nights' }, { l: 'Difference', v: k.gap, f: 'p', hl: true, sub: k.gap == null ? null : k.gap < 0 ? 'you are below' : 'you are above' }, { l: 'Well below', v: k.low, f: 'n', sub: 'nights more than 10% under' }, { l: 'Well above', v: k.high, f: 'n', sub: 'nights more than 10% over' } ],
      blocks: [ chart('Your open nights against the middle price', 'A gap in your line means that night is sold out', { type: 'line', yf: 'm', labels: ds.map(function (x) { return d.fmt(x.date); }), titles: ds.map(function (x) { return d.dowName(x.date) + ' ' + d.fmt(x.date); }), series: [{ name: 'You', tone: 'brand', values: ds.map(function (x) { return x.open ? x.ours : null; }) }, { name: 'Competitors’ middle price', tone: 'prev1', dash: true, values: ds.map(function (x) { return x.med; }) }] }, true),
        table('Week by week', 'Open nights only', [{ l: 'Week from', f: 'd' }, { l: 'Open nights', f: 'n' }, { l: 'Your price', f: 'm' }, { l: 'Middle price', f: 'm' }, { l: 'Difference', f: 'p' }], weeks.map(function (w) { return w.concat([w[2] / w[3] - 1]); })) ],
      notes: [k.site ? T('Your price is what a guest sees on {site}, before cleaning fees and taxes. The middle price is the median of the live competitors for each unit size, checked on {date}. Only totals are shown, never one listing.', { site: { s: k.site }, date: { d: String(k.at).slice(0, 10) } }) : T('Your price is the nightly price a guest sees, before cleaning fees and taxes. The middle price is the median of the live competitors for each unit size, checked on {date}. Only totals are shown, never one listing.', { date: { d: String(k.at).slice(0, 10) } })] };
  };
  var SL = [['price', 'Price per night', -30, 30, '%'], ['occ', 'Occupancy', -40, 40, 'pts'], ['fee', 'Booking-site fees', -15, 15, 'pts'], ['rent', 'Rent', -30, 30, '%'], ['other', 'Other costs', -50, 50, '%'], ['units', 'Units', -3, 10, 'units']];
  function wiArgs() { var o = {}; SL.forEach(function (s) { var v = +st.wi[s[0]] || 0; o[s[0]] = s[0] === 'units' ? v : v / 100; }); return o; }
  function wiRows(a, b) { return [['Nights a month', a.nights, b.nights, 'n'], ['Occupancy', a.occ, b.occ, 'p'], ['Take-home per night', a.each, b.each, 'm'], ['Income after fees', a.net, b.net, 'm'], ['Rent', a.rent, b.rent, 'm'], ['Other costs', a.other + a.variable, b.other + b.variable, 'm'], ['Profit a month', a.profit, b.profit, 'm'], ['Margin', a.margin, b.margin, 'p'], ['Break-even occupancy', a.needOcc, b.needOcc, 'p'], ['Months to earn back what is left', a.payback, b.payback, 'n1']]; }
  B.whatif = function (E) {
    var a = E.whatif({}), b = E.whatif(wiArgs()), used = SL.filter(function (s) { return +st.wi[s[0]]; }).map(function (s) { var v = +st.wi[s[0]]; return O.tr(s[1]) + ' ' + (v > 0 ? '+' : '−') + Math.abs(v) + (s[4] === '%' ? '%' : s[4] === 'pts' ? ' pts' : ''); });
    return { whatif: true, a: a, b: b, kpis: [], used: used, blocks: [ chart('Now and with your changes', 'An average month', { type: 'bars', yf: 'm', labels: ['Income', 'Rent', 'Other costs', 'Profit'], series: [{ name: 'Now', tone: 'prev1', values: [a.net, a.rent, a.other + a.variable, a.profit] }, { name: 'With your changes', tone: 'brand', values: [b.net, b.rent, b.other + b.variable, b.profit] }] }),
      { kind: 'table', cmp: true, title: 'Side by side', sub: used.join(', ') || 'Move a slider to see a difference', cols: [{ l: 'Line', f: 'x' }, { l: 'Now', f: 'v' }, { l: 'With your changes', f: 'v' }], rows: wiRows(a, b).map(function (r) { return [r[0], f(r[1], r[3]), f(r[2], r[3])]; }) } ],
      notes: [T('Starts from {month}: its price, occupancy and fees, and today’s rent and fixed costs. A higher price usually sells fewer nights; move both to see the balance. More units bring more rent, but purchases and deposits are not in this sum.', { month: { mo: E.whatifBase.ms } })] };
  };
  var VERD = { yes: ['Favourable', 'ok'], wait: ['Not yet', 'warn'], no: ['Do not add', 'bad'] }, STATE = { pass: ['Passes', 'ok'], fail: ['Fails', 'bad'], watch: ['Watch', 'warn'], unknown: ['Not known', 'neutral'] };
  B.repeat = function (E) {
    var g = E.guests(), site = {}, sites; g.back.forEach(function (x) { x.visits.slice(1).forEach(function (v) { site[v.site] = (site[v.site] || 0) + 1; }); }); sites = Object.keys(site).sort(function (a, b) { return site[b] - site[a]; });
    var often = [1, 2, 3].map(function (n) { return { label: O.tr(['One visit', 'Two visits', 'Three or more'][n - 1]), value: n === 1 ? g.all - g.back.length : g.back.filter(function (x) { return n === 2 ? x.visits.length === 2 : x.visits.length > 2; }).length }; });
    return { kpis: [ { l: 'Guests who came back', v: g.back.length, f: 'n', hl: true, sub: T('of {n} guests', { n: { n: g.all } }) }, { l: 'Share of guests', v: g.share, f: 'p' }, { l: 'Income from later visits', v: g.net, f: 'm', sub: 'after site fees' }, { l: 'Site fees on later visits', v: g.fees, f: 'm' }, { l: 'Worth inviting again', v: g.invite.length, f: 'n', sub: 'left 14 days ago or more' } ],
      blocks: [ chart('How often guests stay', 'Guests by number of visits', { type: 'hbars', yf: 'n', rows: often }), chart('Where they booked again', 'Later visits by booking site', { type: 'hbars', yf: 'n', rows: sites.map(function (k) { return { label: U.platName(k), value: site[k] }; }) }),
        table('Guests who came back', 'Most visits first', [{ l: 'Guest', f: 't' }, { l: 'Visits', f: 'n' }, { l: 'Nights', f: 'n' }, { l: 'Income after fees', f: 'm' }, { l: 'Last stay', f: 'd' }, { l: 'Next stay', f: 'd' }, { l: 'Sites', f: 't' }, { l: 'Matched by', f: 'x' }], g.back.map(function (x) { return [x.name, x.visits.length, x.nights, x.net, x.last ? x.last.in : null, x.next ? x.next.in : null, x.sites.map(U.platName).join(', '), x.sure ? 'Phone or e-mail' : 'Name only']; }), null, { max: 10, wrap: true, people: true, empty: 'No guest has come back yet.', gos: g.back.map(function (x) { return 'guest:' + x.id; }) }),
        table('Worth inviting again', 'Earlier guests with no new booking, the best first', [{ l: 'Guest', f: 't' }, { l: 'Visits', f: 'n' }, { l: 'Nights', f: 'n' }, { l: 'Income after fees', f: 'm' }, { l: 'Left on', f: 'd' }, { l: 'Site', f: 's' }], g.invite.map(function (x) { return [x.name, x.visits.length, x.nights, x.net, x.last.out, x.last.site]; }), null, { wrap: true, people: true, goLabel: 'Write', gos: g.invite.map(function (x) { return 'invite:' + x.id; }) }) ],
      notes: ['Stays that touch, or two units at the same time, count as one visit. Guests are matched by phone number, their own e-mail address, or their full name.', 'Booking sites do not allow you to use the contact details they give you to move a guest off their site. Offer direct booking only to guests who booked with you directly or who ask for it.'] };
  };
  /* a message to an earlier guest: copied by the person, never sent by Orbique */
  function guestLetter(id) {
    var g = engine().guests().invite.filter(function (x) { return x.id === id; })[0]; if (!g) return; var b = D.bookings.filter(function (x) { return x.id === id; })[0], ct = O.contact(b), ws = O.ws(), own = g.last.site === 'direct', p = D.propById[b.propertyId] || {};
    var t = [O.tpl('Hello {name},', { name: g.name.split(' ')[0] }), O.tpl(g.visits.length > 1 ? 'Thank you for staying with us {n} times.' : 'Thank you for staying with us.', { n: g.visits.length }) + ' ' + O.tr('We hope you got home well.'),
      own ? O.tr('If you come back, write to us here and we will look for a good unit for your dates.') : O.tr('If you come back, we would be glad to host you again.'), ws.name || ''].join('\n\n');
    U.modal({ title: O.tpl('Message to {name}', { name: g.name }), sub: 'Read it, change what you want, then copy it and send it yourself', body: '<div class="small muted" style="margin-bottom:8px">' + U.plat(g.last.site) + ' · ' + esc(p.unitNo || p.short || p.name || '') + ' · ' + d.fmtRange(g.last.in, g.last.out) + (ct.phone ? ' · ' + esc(ct.phone) : '') + '</div><textarea class="input" id="hr-letter" rows="10" style="width:100%;height:auto;line-height:1.5" aria-label="Message">' + esc(t) + '</textarea>' + (own ? '' : '<div class="note" style="margin-top:10px">This guest booked on a booking site. Write in that site’s own chat, and do not ask the guest to book elsewhere.</div>'),
      actions: [{ label: 'Close' }, { label: 'Open the booking', onClick: function () { O.go('bookings', { bookingId: id }); } }, { label: 'Copy', kind: 'primary', onClick: function (close, el) { U.copy(O.$('#hr-letter', el).value, 'message'); return false; } }] });
  }
  B.alerts = function (E) {
    var l = E.alerts(), m = E.month(E.focus), ms = last(E, 6, E.focus).map(E.month).filter(function (x) { return x.recorded; }), t = l.types.filter(function (x) { return x.month === E.focus; }).sort(function (a, b) { return b.diff - a.diff; });
    function row(x) { return { pill: x.level, text: x.title, sub: x.why, go: 'cost:' + x.id, seen: x.id, back: x.seen }; }
    return { alertSet: true, kpis: [ { l: 'Alerts to look at', v: l.open.length, f: 'n', hl: true }, { l: 'Money in them', v: l.sum, f: 'm' }, { l: 'Running costs', v: m.recorded ? m.cost : null, f: 'm', sub: monthLabel(E.focus) }, { l: 'Cost per sold night', v: m.recorded && m.nights ? m.cost / m.nights : null, f: 'm', sub: monthLabel(E.focus) } ],
      blocks: [ { kind: 'list', wide: true, title: 'What to look at', sub: 'Red first, then the largest', rows: l.open.map(row), empty: 'No cost stands out right now.' },
        chart('Cost per sold night', 'Running costs with estimates, months with recorded costs only', { type: 'bars', yf: 'm', labels: ms.map(function (x) { return d.monthName(x.ms).slice(0, 3); }), titles: ms.map(function (x) { return monthLabel(x.ms); }), series: [{ name: 'Cost per sold night', tone: 'brand', values: ms.map(function (x) { return x.nights ? x.cost / x.nights : null; }) }] }),
        chart('Above and below the usual', monthLabel(E.focus), { type: 'hbars', yf: 'm', cost: true, rows: t.filter(function (x) { return Math.abs(x.diff) >= 1; }).slice(0, 10).map(function (x) { return { label: O.tr(x.type), value: x.diff, tone: x.diff > 0 ? 'bad' : 'brand' }; }) }),
        table('Each cost against the usual', monthLabel(E.focus), [{ l: 'Type', f: 'x' }, { l: 'Recorded', f: 'm' }, { l: 'Average before', f: 'm' }, { l: 'Usual for these nights', f: 'm' }, { l: 'Above the usual', f: 'm', cost: true }], t.map(function (x) { return [x.type, x.now, x.usual, x.fair, x.diff]; }), null, { empty: 'Needs two earlier months with recorded costs.' }) ].concat(l.away.length ? [{ kind: 'list', wide: true, title: 'Put away', sub: 'You looked at these', rows: l.away.map(row) }] : []),
      notes: ['Average before = up to three earlier months with recorded costs. Costs that follow the nights are raised when more nights were sold. Rent is compared with the unit file.'] };
  };
  /* what the accountant should know, as phrases: on screen in the reader's language, in the file in English */
  function packNotes(c) {
    var l = []; if (c.notOver) l.push({ pill: 'medium', text: 'The period is not over yet, so nights and costs can still change.' });
    if (!c.costs) l.push({ pill: 'high', text: 'No costs are recorded for this period, so the profit is too high.' });
    if (c.bare.n) l.push({ pill: 'medium', text: T('Costs without a receipt: {n}, together {x}.', { n: { n: c.bare.n }, x: { m: c.bare.sum } }) });
    if (c.missing >= 1) l.push({ pill: 'medium', text: T('Rent and bills in the unit files that are not recorded as paid: {x}. They are not in the profit.', { x: { m: c.missing } }) });
    if (c.est.n) l.push({ pill: 'low', text: T('Stays with an estimated site fee: {n}, fees of {x}. The site’s invoice has the exact figure.', { n: { n: c.est.n }, x: { m: c.est.sum } }) });
    if (c.claims.n) l.push({ pill: 'low', text: T('Staff claims not approved yet: {n}, together {x}. They are counted as costs.', { n: { n: c.claims.n }, x: { m: c.claims.sum } }) }); return l;
  }
  B.pack = function (E, p) {
    var W = { 'Room income': T('Room income'), 'Cleaning income': T('Cleaning income'), 'Extra charges': T('Extra charges'), 'Booking site fees': T('Booking site fees') }, x = O.accountPack.data(E, p), t = x.totals, n = x.receipts.length;
    return { pack: true, receipts: n, kpis: [ { l: 'Income', v: t.income, f: 'm', sub: T('{n} nights', { n: { n: t.nights } }) }, { l: 'Site fees', v: t.fees, f: 'm' }, { l: 'Running costs', v: t.opex, f: 'm', sub: 'as recorded' }, { l: 'Profit', v: t.profit, f: 'm', hl: true }, { l: 'Purchases', v: t.capex, f: 'm', sub: 'not part of profit' } ],
      blocks: [ { kind: 'list', title: 'Check before you send it', sub: 'The pack tells your accountant the same', rows: packNotes(x.checks), empty: 'Nothing to check: every cost has a receipt.' },
        { kind: 'list', title: 'What is inside', sub: 'One ZIP file; the lists open in Excel', rows: [ { text: 'Profit and loss (PDF)' }, { text: T('Income, stay by stay: {n}', { n: { n: t.stays } }) }, { text: T('Costs and purchases: {n}, each with the name of its receipt', { n: { n: x.checks.costs } }) }, { text: T('Deposits, loans and unpaid amounts on {date}: {n}', { date: { d: x.end }, n: { n: x.owed.length - 1 } }) }, { text: T('Payouts received: {n}, together {x}', { n: { n: x.payouts.length - 1 }, x: { m: t.payouts } }) }, { text: T('Receipts, photos and PDFs: {n}', { n: { n: n } }) } ] },
        table('Profit and loss', periodText(p), [{ l: 'Line', f: 'x' }, { l: 'Amount', f: 'm' }], x.lines.map(function (l) { return [/^Purchase: /.test(l[0]) ? T('Purchase: {type}', { type: { t: l[0].slice(10) } }) : W[l[0]] || l[0], l[1]]; }), null, { wide: true }) ],
      notes: ['Income counts by the nights stayed inside the period. Guest names, phone numbers and e-mails are left out of the pack; staff names are in it as the people who paid.'] };
  };
  function alertSettings() {
    var l = engine().alerts();
    U.modal({ title: 'Alert settings', body: '<div class="form-grid"><div class="field"><label for="al-pct">Warn when a cost is this much above the usual (%)</label><input id="al-pct" type="number" min="1" max="500" class="input" value="' + Math.round(l.pct * 100) + '"></div><div class="field"><label for="al-min">and by at least this amount</label><input id="al-min" type="number" min="0" class="input" value="' + l.min + '"></div></div><label class="row-flex" style="margin-top:10px"><input type="checkbox" id="al-bell"' + (l.bell ? ' checked' : '') + '> <span>Show new alerts in the bell, for people who can see these reports</span></label>',
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) { var p = +O.$('#al-pct', el).value, m = +O.$('#al-min', el).value; if (!(p >= 1 && p <= 500) || !(m >= 0)) { U.toast('Enter a share from 1 to 500 and an amount of zero or more', 'bad'); return false; } var bell = O.$('#al-bell', el).checked; save(function (x) { x.costAlerts = { pct: p / 100, min: m, bell: bell }; }); } }] });
  }
  /* the bell: only for people who may see the finance reports, and only once the records were read (a little after opening) */
  O.notifiers = O.notifiers || [];
  O.notifiers.push(function () {
    if (!FI.allowed() || !HR.bellReady || loading()) return []; var l = engine().alerts(), o = l.open.filter(function (x) { return x.level !== 'low'; }); if (!l.bell || !o.length) return [];
    return o.length > 2 ? [{ icon: '💸', tone: 'warn', t: O.tpl('{n} cost alerts', { n: o.length }), s: say(o[0].title), go: ['reports', { report: 'alerts' }] }] : o.map(function (x) { return { icon: '💸', tone: 'warn', t: say(x.title), s: say(x.why), go: ['reports', { report: 'alerts' }] }; });
  });
  HR.warmBell = function () { if (!FI.allowed()) return; Promise.all([FI.load(), O.unitFile && O.unitFile.allowed() ? O.unitFile.load().catch(function () {}) : null]).then(function () { HR.bellReady = true; if (O._started) O.paintShell(); }, function () {}); };
  setTimeout(function () { HR.warmBell(); }, 12000); O.on('workspace', function () { HR.bellReady = false; setTimeout(function () { HR.warmBell(); }, 6000); });
  var LEASE = { keep: 'Renew', lower: 'Ask for less', leave: 'Leave or change', unknown: 'Not known' };
  B.leases = function (E) {
    var l = E.leases(), w = l.rows.filter(function (r) { return r.rent != null; }), n = l.next, kn = w.filter(function (r) { return r.carry != null; }), hi = Math.max.apply(null, kn.map(function (r) { return Math.max(r.rent, r.carry); }).concat([1])) * 1.03;
    return { kpis: [ { l: 'Decide next', v: n ? d.fmtY(n.decide) : null, f: 't', hl: true, sub: n ? uname(n.unit) : 'no end dates written down' }, { l: 'Leases ending in six months', v: l.soon.length, f: 'n' }, { l: 'Rent a month', v: w.length ? l.rent : null, f: 'm', sub: T('{n} leases', { n: { n: w.length } }) }, { l: 'Could be saved a month', v: kn.length ? l.save : null, f: 'm', sub: 'if landlords agree to the asked rents' }, { l: 'Deposits to get back', v: w.length ? l.deposits : null, f: 'm', sub: 'when the leases end' } ],
      blocks: [ chart('Rent against what each unit can carry', 'The dark line is the highest rent before the unit loses money', { type: 'hbars', yf: 'm', max: hi, rows: kn.map(function (r) { return { label: uname(r.unit), value: r.rent, mark: Math.max(0, Math.min(1, r.carry / hi)), markText: O.tpl('Can carry {x}', { x: fmt.money(r.carry) }), tone: r.rent > r.carry ? 'bad' : 'brand' }; }) }),
        chart('What each unit leaves a month', 'After its rent, its other costs and its share of the company costs', { type: 'hbars', yf: 'm', rows: kn.map(function (r) { return { label: uname(r.unit), value: r.left, sub: r.bare ? 'only the rent is known' : null }; }) }),
        table('Lease by lease', 'The one that ends first is on top', [{ l: 'Unit', f: 'u' }, { l: 'Ends', f: 'd' }, { l: 'Decide by', f: 'd' }, { l: 'Rent', f: 'm' }, { l: 'Rent share', f: 'p' }, { l: 'Can carry', f: 'm' }, { l: 'Left', f: 'm' }, { l: 'Ask for', f: 'm' }, { l: 'Advice', f: 'x' }],
          w.map(function (r) { return [r.unit, r.end, r.decide || null, r.rent, r.rentShare == null ? null : r.rentShare, r.carry, r.left, r.ask, r.state === 'ended' ? 'Lease has ended' : LEASE[r.advice]]; }), null, { wrap: true, goLabel: 'Write', empty: 'No lease is written in the unit files yet.', gos: w.map(function (r) { return 'lease:' + r.unit; }) }),
        { kind: 'list', wide: true, title: 'Before you sign again', sub: 'What to settle with the landlord', rows: ['Short stays allowed in writing, by the landlord and the building.', 'The right to leave early, with the shortest notice you can get.', 'The same rent for the whole term, or a written limit on any rise.', 'Who pays for the aircon, water heater and other repairs.', 'The deposit moved to the new lease, not paid twice.'].map(function (x) { return { text: x }; }) } ],
      notes: [T('Averages of {months}. Can carry = income after site fees − the unit’s other costs − its share of the company costs ({x} a month each). “Ask for” is never more than 15% off. When no notice period is filed, two months are assumed.', { months: { w: l.months.map(monthLabel).join(', ') || '–' }, x: { m: l.rows.length ? l.rows[0].share : 0 } })] };
  };
  /* a message to the landlord, in the language of the screen; copied by the person, never sent by Orbique */
  function leaseLetter(k) {
    var r = engine().leases().rows.filter(function (x) { return x.unit === k; })[0]; if (!r) return; var gone = r.advice === 'leave';
    var t = [O.tr('Hello,'), O.tpl(r.end ? 'I am writing about {unit}. Our lease ends on {date}.' : 'I am writing about the lease of {unit}.', { unit: uname(k), date: r.end ? d.fmtY(r.end) : '' }),
      gone && r.carry < r.rent / 2 ? O.tpl('At the present rent of {rent} a month I cannot continue, so I will hand the unit back at the end of the lease.', { rent: fmt.money(r.rent) }) : gone ? O.tpl('At the present rent of {rent} a month I cannot continue. If the rent can come down to {ask}, I would be glad to stay for another year. Otherwise I will hand the unit back at the end of the lease.', { rent: fmt.money(r.rent), ask: fmt.money(Math.floor(r.carry / 10) * 10) }) :
        r.ask ? O.tpl('I would like to renew for another year. Based on what the unit earns now, I ask for a rent of {ask} a month instead of {rent}.', { ask: fmt.money(r.ask), rent: fmt.money(r.rent) }) : O.tpl('I would like to renew for another year at the same rent of {rent} a month.', { rent: fmt.money(r.rent) }),
      gone && r.carry < r.rent / 2 ? O.tr('Please tell me how and when the deposit will be returned.') : O.tr('Please confirm in writing that short stays remain allowed and that the deposit moves to the new lease.'), O.tr('Thank you.')].join('\n\n');
    U.modal({ title: O.tpl('Message about {unit}', { unit: uname(k) }), sub: 'Read it, change what you want, then copy it and send it yourself', body: '<textarea class="input" id="hr-letter" rows="13" style="width:100%;height:auto;line-height:1.5" aria-label="Message">' + esc(t) + '</textarea>', actions: [{ label: 'Close' }, { label: 'Open the unit file', onClick: function () { O.go('properties', { propertyId: r.file, unitTab: 'file' }); } }, { label: 'Copy', kind: 'primary', onClick: function (close, el) { U.copy(O.$('#hr-letter', el).value, 'message'); return false; } }] });
  }
  /* the kept offers side by side, and what adding more than one would ask of the bank balance */
  function offerBlock(E) {
    var l = E.offers(); if (!l.length) return [];
    return [table('Your offers side by side', 'The best first; all judged by the same guides', [{ l: 'Offer', f: 't' }, { l: 'Answer', f: 'x' }, { l: 'Rent', f: 'm' }, { l: 'Expected a month', f: 'm' }, { l: 'Must be sold', f: 'p' }, { l: 'Highest sensible rent', f: 'm' }, { l: 'Money to start', f: 'm' }, { l: 'Reward to risk', f: 'v' }],
      l.map(function (q) { var o = q.o, k = q.known; return [q.name, VERD[o.verdict][0], o.in.rent, k ? o.cases.expected.month : null, k ? o.needOcc : null, k ? o.fairRent : null, k ? o.cash : null, !k ? '–' : o.ratio == null ? O.tr('No loss') : fmt.num(o.ratio, 1) + ' : 1']; }), null, { wrap: true, gos: l.map(function (q) { return 'offer:' + q.id; }) })];
  }
  function moreBlock(E, a) {
    var n = Math.max(1, Math.round(a.units || 1));
    return table('If you add more of the same', 'The same unit several times. More units may take guests from each other, which is not in these figures.', [{ l: 'Units', f: 't' }, { l: 'Expected profit a year', f: 'm' }, { l: 'Money needed to start', f: 'm' }, { l: 'Loss if you leave early', f: 'm' }, { l: E.balance ? 'Months of costs left in the bank' : 'Months of your profit to pay the start', f: 'v' }],
      [n, n + 1, n + 2, n + 4].map(function (k) { var o = E.addUnit(Object.assign({}, a, { units: k })); return [String(k), o.cases.expected.year, o.cash, o.loss, !E.balance ? o.startMonths == null ? '–' : fmt.num(o.startMonths, 1) : o.reserve == null ? '–' : o.reserve < 0 ? O.tr('Not enough') : fmt.num(o.reserve, 1)]; }), null, { wrap: true });
  }
  B.growth = function (E) {
    var o = E.addUnit(st.add), a = o.in, c = o.cases, un = o.unknown.length, m = function (v) { return un ? null : v; }, d13 = [], i;
    for (i = 0; i <= 12; i++) d13.push(i);
    function path(k) { return d13.map(function (i) { return m(-o.cash + c[k].month * i); }); }
    return { growth: true, o: o, view: Object.assign(E.growthView(o), { answer: true }), kpis: [ { l: 'Answer', v: VERD[o.verdict][0], f: 't', hl: true, sub: un ? 'some figures are missing' : null }, { l: 'Expected profit a year', v: m(c.expected.year), f: 'm', sub: T('{p} sold at {x} a night', { p: { p: c.expected.occ }, x: { m: c.expected.each } }) }, { l: 'Reward against risk', v: un ? null : o.ratio == null ? 'No loss' : fmt.num(o.ratio, 1) + ' : 1', f: 't', sub: T('guide: {g} to 1', { g: { n: +a.ratio, dp: 1 } }) }, { l: 'Highest sensible rent', v: m(o.fairRent), f: 'm', sub: 'passes both money tests' }, { l: 'Money needed to start', v: a.rent ? o.cash : null, f: 'm', sub: T('{x} of it is the deposit', { x: { m: o.depositSum } }) } ],
      blocks: offerBlock(E).concat(un ? [] : [ chart('A year in three cases', 'Profit of the new unit after its own costs', { type: 'hbars', yf: 'm', rows: [['bad', 'Bad case', 'bad'], ['expected', 'Expected case', 'prev1'], ['good', 'Good case', 'brand']].map(function (k) { return { label: k[1], value: c[k[0]].year, tone: c[k[0]].year < 0 ? 'bad' : k[2] === 'bad' ? 'prev1' : k[2], sub: pct(c[k[0]].occ) }; }) }),
        chart('Your money in this unit, month by month', 'Starts with what you pay before the first guest; the deposit is still yours when the lease ends', { type: 'line', yf: 'm', labels: d13.map(String), titles: d13.map(function (i) { return 'Month ' + i; }), series: [{ name: 'Expected case', tone: 'brand', values: path('expected') }, { name: 'Good case', tone: 'accent', dash: true, values: path('good') }, { name: 'Bad case', tone: 'bad', dash: true, values: path('bad') }] }) ])
        .concat([{ kind: 'tests', title: 'Is the risk worth it?', sub: 'What is not known is never counted as a pass', rows: o.tests, wide: true }],
        un ? [] : [{ kind: 'table', cmp: true, wide: true, title: 'The working', sub: 'For one month, unless it says a year', cols: [{ l: 'Line', f: 'x' }, { l: 'Bad case', f: 'v' }, { l: 'Expected case', f: 'v' }, { l: 'Good case', f: 'v' }], rows: [['Occupancy', 'occ', 'p'], ['Take-home per night', 'each', 'm'], ['Nights sold', 'nights', 'n1'], ['Income after fees', 'income', 'm'], ['Rent, bills and cleaning', 'costs', 'm'], ['Profit a month', 'month', 'm'], ['Profit a year', 'year', 'm']].map(function (q) { return [q[0], f(c.bad[q[1]], q[2]), f(c.expected[q[1]], q[2]), f(c.good[q[1]], q[2])]; }).concat([['Loss if you leave early', f(o.loss, 'm'), '', '']]) }],
        un ? [] : [moreBlock(E, a)],
        [{ kind: 'actions', title: 'What would make the business run better', sub: 'In your own units and records, ranked by what each one could bring or save', list: E.actions, wide: true }]),
      notes: [T('The loss in a bad case is the monthly loss until you can leave, the deposit if it is lost, any rent still owed, and the setup cost. The reward is the profit of a good year. Occupancy starts from the middle of your past months and the price from {month}. The guides are Orbique’s rules of thumb; change them to yours.', { month: { mo: E.add.priceMonth } })] };
  };
  var ADDF = [['The new unit', [['units', 'Units to add', 1, 1, 20], ['rent', 'Rent a month', 1, 0], ['bills', 'Bills a month', 1, 0, null, 'electricity, water, Wi-Fi, supplies, repairs'], ['clean', 'Cleaning per stay', 1, 0], ['setup', 'Setup cost', 1, 0, null, 'furniture, stamp duty, agent fee']]], ['What it should earn', [['occ', 'Occupancy (%)', 100, 0, 100], ['each', 'Take-home per night', 1, 0, null, 'after site fees']]], ['The agreement', [['deposit', 'Deposit (months of rent)', 1, 0, 24], ['advance', 'Rent paid in advance (months)', 1, 0, 24], ['exit', 'Months until you can leave', 1, 0, 60], ['owed', 'Rent still owed after leaving (months)', 1, 0, 60]]], ['The cases and guides', [['upOcc', 'Good case: more occupancy (points)', 100, 0, 100], ['upPrice', 'Good case: higher price (%)', 100, 0, 300], ['downOcc', 'Bad case: less occupancy (points)', 100, 0, 100], ['downPrice', 'Bad case: lower price (%)', 100, 0, 100], ['ratio', 'Reward against risk, at least', 1, 0.1, 20], ['reserve', 'Months of costs left in the bank', 1, 0, 24], ['startMonths', 'Months of profit to pay the start, at most', 1, 0, 60]]]], ADDK = {};
  ADDF.forEach(function (g) { g[1].forEach(function (x) { ADDK[x[0]] = x; }); });
  function addForm(E) {
    var a = Object.assign({}, E.add.start, st.add);
    return ADDF.map(function (g, i) { return (i === 3 ? '<details class="hr-more"><summary>' + esc(O.tr(g[0])) + '</summary>' : '<div class="lb">' + esc(O.tr(g[0])) + '</div>') + '<div class="hr-af">' + g[1].filter(function (x) { return x[0] !== (E.balance ? 'startMonths' : 'reserve'); }).map(function (x) { var v = a[x[0]]; return '<label title="' + esc(x[5] ? O.tr(x[5]) : '') + '"><span>' + esc(O.tr(x[1])) + (x[5] ? '<small>' + esc(O.tr(x[5])) + '</small>' : '') + '</span><input type="number" inputmode="decimal" step="any" class="input" data-af="' + x[0] + '" min="' + x[3] + '"' + (x[4] ? ' max="' + x[4] + '"' : '') + ' value="' + (v == null ? '' : Math.round(v * x[2] * 100) / 100) + '" placeholder="' + esc(O.tr('Not known')) + '"></label>'; }).join('') + (i === 2 ? '<label><span>' + O.tr('Deposit lost if you leave early') + '</span><select class="select" data-af="lost"><option value="1"' + (a.lost ? ' selected' : '') + '>Yes</option><option value="0"' + (a.lost ? '' : ' selected') + '>No</option></select></label><label><span>' + O.tr('Short stays allowed in writing') + '</span><select class="select" data-af="allowed">' + [['unknown', 'Not known'], ['yes', 'Yes'], ['no', 'No']].map(function (q) { return '<option value="' + q[0] + '"' + (a.allowed === q[0] ? ' selected' : '') + '>' + O.tr(q[1]) + '</option>'; }).join('') + '</select></label>' : '') + '</div>' + (i === 3 ? '</details>' : ''); }).join('');
  }
  function build(id) { var E = engine(), p = period(), x = B[id](E, p); x.id = id; x.period = BY[id].period ? id === 'health' ? monthLabel(p.to) : periodText(p) : d.fmtY(D.TODAY); if (id !== 'whatif' && id !== 'growth' && id !== 'pack') x.view = id === 'budget' ? E.view(id, budMonth(E), budMonth(E)) : E.view(id, id === 'health' ? p.to : p.from, p.to); if (id === 'budget') x.period = monthLabel(budMonth(E)); return x; }
  HR.build = build;

  /* ------------------------------------------------------------------ on screen */
  var draws = [];
  function tone(s, i) { return s.color || O.chart.toneColor(s.tone || 'brand'); }
  function cardOf(b, inner, flush) { return '<div class="card' + (b.wide ? ' wide' : '') + '"><div class="card-head"><div class="hd"><h3>' + esc(say(b.title)) + '</h3>' + (b.sub ? '<div class="sub">' + esc(say(b.sub)) + '</div>' : '') + '</div>' + (b.right || '') + '</div><div class="card-body' + (flush ? ' flush' : '') + '">' + inner + '</div></div>'; }
  function hbHTML(s) {
    if (!s.rows.length) return U.empty('Nothing to show for this range.');
    var hi = s.max || Math.max.apply(null, s.rows.map(function (r) { return r.value || 0; }).concat([0])), lo = s.max ? 0 : Math.min.apply(null, s.rows.map(function (r) { return r.value || 0; }).concat([0])), span = hi - lo || 1, z = -lo / span * 100;
    return s.rows.map(function (r) { var v = r.value || 0, w = Math.abs(v) / span * 100, col = r.color || O.chart.toneColor(r.tone || (v < 0 ? 'bad' : 'brand')); return '<div class="hr-hb" title="' + esc(O.tr(r.label) + ': ' + f(r.value, s.yf)) + '"><div class="l">' + esc(r.label) + (r.sub ? ' <span class="est">' + esc(r.sub) + '</span>' : '') + '</div><div class="tr"><i style="left:' + (v < 0 ? z - w : z).toFixed(2) + '%;width:' + w.toFixed(2) + '%;background:' + col + '"></i>' + (r.mark != null ? '<u style="left:' + (r.mark * 100).toFixed(1) + '%" title="' + esc(r.markText || O.tpl('Break-even at {p}', { p: pct(r.mark) })) + '"></u>' : '') + '</div><div class="v' + ((s.cost ? v > 0 : v < 0) ? ' neg' : '') + '">' + esc(f(r.value, s.yf)) + '</div></div>'; }).join('');
  }
  function steps(s) { var run = 0; return s.steps.map(function (x) { var a = x.total ? 0 : run, b = x.total ? x.value : run + x.value; run = b; return { label: x.label, value: x.value, total: x.total, lo: Math.min(a, b), hi: Math.max(a, b) }; }); }
  function waterfall(el, s) {
    el.classList.add('chart');
    function draw() {
      var L = steps(s), W = Math.max(280, el.clientWidth || 560), H = 250, pb = 40, pt = 22, pl = 6, hi = Math.max.apply(null, L.map(function (x) { return x.hi; }).concat([1])), lo = Math.min(0, Math.min.apply(null, L.map(function (x) { return x.lo; }))), Y = function (v) { return pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo)); }, gw = (W - pl * 2) / L.length, bw = Math.min(64, gw * 0.66), h = '<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" role="img" aria-label="' + esc(O.tr('From guest payments to profit')) + '"><line x1="0" x2="' + W + '" y1="' + Y(0) + '" y2="' + Y(0) + '" style="stroke:var(--border-strong)"/>';
      L.forEach(function (x, i) {
        var cx = pl + gw * i + gw / 2, y = Y(x.hi), hh = Math.max(2, Y(x.lo) - y), col = x.total ? (x.value < 0 ? 'var(--c-bad)' : 'var(--brand-strong)') : 'var(--c-prev1)', words = O.tr(x.label).split(' '), l1 = words.length > 1 && gw < 90 ? words.slice(0, Math.ceil(words.length / 2)).join(' ') : words.join(' '), l2 = words.length > 1 && gw < 90 ? words.slice(Math.ceil(words.length / 2)).join(' ') : '';
        h += '<rect x="' + (cx - bw / 2) + '" y="' + y + '" width="' + bw + '" height="' + hh + '" rx="3" style="fill:' + col + '"><title>' + esc(O.tr(x.label) + ': ' + fmt.money(x.value)) + '</title></rect><text x="' + cx + '" y="' + (y - 6) + '" text-anchor="middle" style="font-size:' + (gw < 70 ? 10.5 : 12) + 'px;font-weight:700;fill:var(--text)">' + esc(fmt.moneyShort(x.value)) + '</text><text class="axis-label" x="' + cx + '" y="' + (H - 22) + '" text-anchor="middle">' + esc(l1) + '</text>' + (l2 ? '<text class="axis-label" x="' + cx + '" y="' + (H - 9) + '" text-anchor="middle">' + esc(l2) + '</text>' : '');
        if (i < L.length - 1) { var run = x.total ? x.value : x.value < 0 ? x.lo : x.hi; h += '<line x1="' + (cx + bw / 2) + '" x2="' + (cx + gw - bw / 2) + '" y1="' + Y(run) + '" y2="' + Y(run) + '" style="stroke:var(--c-prev1);stroke-dasharray:3 3"/>'; }
      });
      el.innerHTML = h + '</svg>';
    }
    draw(); if (window.ResizeObserver) { var w0 = el.clientWidth; new ResizeObserver(function () { if (Math.abs(el.clientWidth - w0) > 4) { w0 = el.clientWidth; draw(); } }).observe(el); }
  }
  function drawSpec(el, s) {
    if (s.type === 'waterfall') return waterfall(el, s);
    var o = { labels: s.labels.map(function (l) { return O.tr(l); }), series: s.series.map(function (x) { return { name: O.tr(x.name), values: x.values, tone: x.tone, dash: x.dash }; }), height: 240, yFormat: axis(s.yf), tipTitle: s.titles ? function (i) { return O.tr(s.titles[i]); } : undefined, ariaLabel: O.tr(s.series.map(function (x) { return x.name; }).join(', ')) };
    if (s.type === 'line') { var all = []; s.series.forEach(function (x) { x.values.forEach(function (v) { if (v != null) all.push(v); }); }); var lo = Math.min.apply(null, all.concat([0])); o.area = s.area; if (lo < 0) { var hi = Math.max.apply(null, all.concat([1])), step = nice(Math.max(hi, -lo) / 2); o.yMin = -Math.ceil(-lo / step) * step; o.yMax = o.yMin + 4 * step; while (o.yMax < hi) { step = nice(step * 1.2); o.yMin = -Math.ceil(-lo / step) * step; o.yMax = o.yMin + 4 * step; } } else o.yMin = 0; O.chart.line(el, o); }
    else { o.stacked = s.type === 'stack'; O.chart.bars(el, o); }
  }
  function nice(v) { var p = Math.pow(10, Math.floor(Math.log10(v || 1))), c = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]; for (var i = 0; i < c.length; i++) if (v <= c[i] * p * 1.0001) return c[i] * p; return 10 * p; }
  function legend(s) { return s.series && s.series.length > 1 ? '<div style="margin-top:8px">' + O.chart.legend(s.series.map(function (x) { return { name: x.name, tone: x.tone, square: s.type !== 'line', dash: x.dash }; })) + '</div>' : ''; }
  function cell(v, c) {
    if (c.f === 'uu') return v ? esc(uname(v)) : ''; if (c.f === 'u' && v === '__general') return O.tr('Company costs'); if (c.f === 'x') return esc(v == null ? '' : say(v)); if (c.f === 's' && D.channels[v]) return U.plat(v);
    var neg = isNum(c.f) && (c.cost ? v > 0 : v < 0); return (neg ? '<span class="neg">' : '') + esc(f(v, c.f)) + (neg ? '</span>' : '');
  }
  function tableHTML(b) {
    if (!b.rows.length) return U.empty(b.empty || 'Nothing to show for this range.');
    return '<div class="table-wrap"><table class="table fit' + (b.cmp ? ' hr-cmp' : '') + (b.wrap ? ' hr-wrap' : '') + '"><thead><tr>' + b.cols.map(function (c) { return '<th class="' + (isNum(c.f) || c.f === 'v' ? 'num' : '') + '">' + esc(c.l) + '</th>'; }).join('') + (b.gos ? '<th></th>' : '') + '</tr></thead><tbody>' +
      b.rows.map(function (r, i) { return '<tr' + (b.bold && b.bold.indexOf(i) >= 0 ? ' class="b"' : '') + (b.max && i >= b.max ? ' data-xtra style="display:none"' : '') + '>' + r.map(function (v, j) { return '<td class="' + (isNum(b.cols[j].f) || b.cols[j].f === 'v' ? 'num' : '') + '">' + cell(v, b.cols[j]) + '</td>'; }).join('') + (b.gos ? '<td class="right">' + (b.gos[i] ? '<button type="button" class="btn btn-ghost btn-xs" data-hr-go="' + esc(b.gos[i]) + '">' + (b.goLabel || 'Open') + '</button>' : '') + '</td>' : '') + '</tr>'; }).join('') + '</tbody>' +
      (b.foot ? '<tfoot><tr>' + b.foot.map(function (v, j) { return '<td class="' + (isNum(b.cols[j].f) ? 'num' : '') + '">' + (v == null || v === '' ? '' : j === 0 ? esc(O.tr(v)) : cell(v, b.cols[j])) + '</td>'; }).join('') + (b.gos ? '<td></td>' : '') + '</tr></tfoot>' : '') + '</table></div>' + (b.max && b.rows.length > b.max ? '<div style="padding:10px 14px"><button type="button" class="btn btn-ghost btn-sm" data-hr-all>' + esc(O.tpl('Show all {n}', { n: b.rows.length })) + '</button></div>' : '');
  }
  var GO = { owed: 'Open the list', payouts: 'See the payouts', budget: 'See the budget', demand: 'See open nights', market: 'Compare prices', units: 'See the unit', leases: 'See the leases', sites: 'Compare sites', cash: 'See the weeks' };
  function actHTML(a, i, here) { return '<div class="hr-act"><span class="i">' + (i + 1) + '</span><div><b>' + esc(say(a.title)) + '</b><div class="w">' + esc(say(a.why)) + '</div>' + (a.go && a.go !== here ? '<button type="button" class="btn btn-ghost btn-xs" data-hr-open="' + a.go + '">' + esc(GO[a.go] || 'Open') + '</button>' : '') + '</div><div class="r">' + esc(fmt.money(a.rm)) + '<small>' + (a.per === 'month' ? 'a month' : 'once') + '</small></div></div>'; }
  var PILL = { high: ['High', 'bad'], medium: ['Medium', 'warn'], low: ['Low', 'neutral'] }, BAND = { strong: ['Strong', 'ok'], steady: ['Steady', 'info'], watch: ['Needs attention', 'warn'], risk: ['At risk', 'bad'] };
  function partTone(n) { return n >= 75 ? 'var(--ok)' : n >= 40 ? 'var(--warn)' : 'var(--c-bad)'; }
  function gapAct(g) { return !g.go ? '' : g.go.indexOf('item:') === 0 ? '<button type="button" class="btn btn-ghost btn-xs" data-hr-add="' + g.go.slice(5) + '">Add</button>' : BY[g.go] ? '<button type="button" class="btn btn-ghost btn-xs" data-hr-open="' + g.go + '">Open</button>' : O.allowed(g.go) ? '<button type="button" class="btn btn-ghost btn-xs" data-go="' + g.go + '">Open</button>' : ''; }
  function blockHTML(b, id) {
    if (b.kind === 'chart') { if (b.spec.type === 'hbars') return cardOf(b, hbHTML(b.spec)); draws.push(b.spec); return cardOf(b, '<div data-hr-chart="' + (draws.length - 1) + '" style="min-height:240px"></div>' + legend(b.spec)); }
    if (b.kind === 'table') return cardOf(b, tableHTML(b), true);
    if (b.kind === 'actions') return cardOf(b, b.list.length ? b.list.slice(0, 8).map(function (a, i) { return actHTML(a, i, id); }).join('') : U.empty('Nothing stands out to do right now.'));
    if (b.kind === 'parts') return cardOf(Object.assign({ right: FI.canEdit() ? '<button type="button" class="btn btn-ghost btn-xs" data-hr-targets>Change targets</button>' : '' }, b), '<div class="hr-parts">' + b.parts.map(function (p) { return '<div class="hr-part"><div class="t">' + esc(p.name) + '<span>' + (p.score == null ? '<span class="muted">' + esc(O.tr('not known')) + '</span>' : p.score + ' / 100') + '</span></div><div class="bar"><i style="width:' + (p.score || 0) + '%;background:' + partTone(p.score) + '"></i></div><div class="x">' + esc(say(p.text)) + ' <span class="muted">' + esc(O.tpl('Weight {n}%.', { n: p.weight })) + '</span></div></div>'; }).join('') + '</div>');
    if (b.kind === 'list' && !b.rows.length) return cardOf(b, U.empty(b.empty || 'Nothing to show for this range.', '✓'));
    if (b.kind === 'list') return cardOf(b, '<ul class="hr-list">' + b.rows.map(function (r) { return '<li' + (r.go ? ' class="act"' : '') + '>' + (r.pill ? U.pill(PILL[r.pill][0], PILL[r.pill][1]) : '') + '<span class="grow">' + (r.sub ? '<b>' + esc(say(r.text)) + '</b><span class="muted small" style="display:block">' + esc(say(r.sub)) + '</span>' : esc(say(r.text))) + '</span>' + (r.go ? '<button type="button" class="btn btn-ghost btn-xs" data-hr-go="' + esc(r.go) + '">See</button>' : '') + (r.seen && FI.canEdit() ? '<button type="button" class="btn btn-ghost btn-xs" data-hr-seen="' + esc(r.seen) + '">' + (r.back ? 'Bring back' : 'Put away') + '</button>' : '') + '</li>'; }).join('') + '</ul>');
    if (b.kind === 'gaps') return cardOf(b, b.list.length ? '<ul class="hr-list">' + b.list.map(function (g) { return '<li><span class="grow">' + esc(say(g.text)) + '</span>' + gapAct(g) + '</li>'; }).join('') + '</ul>' : U.empty('Nothing is missing.', '✓'));
    if (b.kind === 'review') return cardOf(b, '<ul class="hr-list">' + b.rows.map(function (r) { var s = r.state === 'done' ? ['Done', 'ok'] : r.state === 'better' ? ['Better', 'info'] : ['Still open', 'warn']; return '<li>' + U.pill(s[0], s[1]) + '<span class="grow">' + esc(say(r.title)) + '</span></li>'; }).join('') + '</ul>');
    if (b.kind === 'tests') return cardOf(b, '<ul class="hr-list">' + b.rows.map(function (r) { return '<li>' + U.pill(STATE[r.state][0], STATE[r.state][1]) + '<span class="grow"><b>' + esc(O.tr(r.name)) + '.</b> ' + esc(say(r.text)) + '</span></li>'; }).join('') + '</ul>');
    if (b.kind === 'heat') return cardOf(b, '<div class="hr-heat"><div class="rw"><span class="u"></span>' + (b.grid[0] ? b.grid[0].cells.map(function (c, i) { var x = d.add(b.from, i); return '<span class="mk">' + (d.day(x) === 1 || i === 0 ? d.fmt(x) : '') + '</span>'; }).join('') : '') + '</div>' + b.grid.map(function (g) { return '<div class="rw"><span class="u" title="' + esc(uname(g.unit)) + '">' + esc(uname(g.unit)) + '</span>' + g.cells.map(function (c, i) { var x = d.add(b.from, i); return '<i class="' + (c || 'off') + (d.isWeekend(x) ? ' we' : '') + '" title="' + esc(d.dowName(x) + ' ' + d.fmt(x) + ': ' + O.tr(c === 'booked' ? 'sold' : c === 'blocked' ? 'blocked' : c === 'open' ? 'open' : 'not on sale')) + '"></i>'; }).join('') + '</div>'; }).join('') + '</div>');
    if (b.kind === 'payouts') return cardOf(b, b.list.length ? '<ul class="hr-list">' + b.list.map(function (s) { return '<li style="flex-wrap:wrap;align-items:center"><span style="min-width:110px">' + U.plat(s.site) + '</span><span class="grow small">' + esc(say(!s.upto ? T('{x} of the last 60 days not confirmed', { x: { m: s.unconfirmed } }) : s.late ? T('{x} late, {y} on the way', { x: { m: s.late }, y: { m: s.soon } }) : T('{y} on the way', { y: { m: s.soon } }))) + '</span><label class="small muted">Paid for check-outs up to <input type="date" class="input" style="width:146px" data-hr-upto="' + s.site + '" value="' + esc(s.upto || '') + '"' + (FI.canEdit() ? '' : ' disabled') + '></label><button type="button" class="btn btn-ghost btn-xs" data-hr-go="site:' + s.site + '">Stays</button></li>'; }).join('') + '</ul>' : U.empty('No booking-site stays in the last 60 days.'));
    if (b.kind === 'text') return cardOf(b, '<p style="margin:0 0 12px;line-height:1.5">' + esc(say(b.text)) + '</p>' + (O.allowed(b.go) ? '<button type="button" class="btn btn-primary" data-go="' + b.go + '">Open Pricing</button>' : ''));
    return '';
  }
  function viewHTML(v, id) {
    var L = { high: ['Sure', 'ok'], medium: ['Fairly sure', 'info'], low: ['Not sure yet', 'warn'] }[v.sure.level];
    function col(t, a) { return a.length ? '<div><div class="lb">' + t + '</div>' + a.map(function (x) { return '<p>' + esc(say(x)) + '</p>'; }).join('') + '</div>' : ''; }
    return '<section class="card hr-view"><div class="hd">' + O.icon('sparkle') + '<h3>The analyst’s view</h3>' + U.pill(L[0], L[1]) + (v.sure.gaps.length ? '<span class="small muted">' + esc(O.tpl('Gaps in the records: {n}', { n: v.sure.gaps.length })) + '</span>' : '') + '</div><div class="cols">' + col(v.answer ? 'The answer' : 'What happened', v.what) + col('Why', v.why) + col('What it means', v.means) + '</div>' +
      (v.act.length && id !== 'health' ? '<div class="hr-acts"><div class="lb" style="margin-top:8px">What I would do</div>' + v.act.map(function (a, i) { return actHTML(a, i, id); }).join('') + '</div>' : '') + '</section>';
  }
  function kpisHTML(l) { return l.length ? U.kpis(l.map(function (k) { return { label: k.l, value: '<span class="' + (isNum(k.f) && k.v < 0 ? 'neg' : '') + '">' + esc(f(k.v, k.f)) + '</span>', sub: k.sub ? esc(say(k.sub)) : null, title: k.sub ? say(k.sub) : '', hl: k.hl }; })) : ''; }
  function ringHTML(s) {
    var n = s.total == null ? 0 : s.total, R = 66, C = 2 * Math.PI * R * 0.75, col = s.band ? 'var(--' + BAND[s.band][1] + ')' : 'var(--c-prev2)';
    return '<div class="hr-ring"><svg viewBox="0 0 160 160" aria-hidden="true"><g transform="rotate(135 80 80)" fill="none" stroke-width="12" stroke-linecap="round"><circle cx="80" cy="80" r="' + R + '" style="stroke:var(--c-grid)" stroke-dasharray="' + C + ' 1000"/>' + (n ? '<circle class="arc" cx="80" cy="80" r="' + R + '" style="stroke:' + col + '" stroke-dasharray="' + C + ' 1000" stroke-dashoffset="' + C + '" data-to="' + (C * (1 - n / 100)) + '"/>' : '') + '</g></svg><div class="mid"><span class="n">' + (s.total == null ? '–' : n) + '</span><span class="o">out of 100</span></div></div>';
  }
  function periodSelect(id) {
    var E = engine(), ms = E.months.slice().reverse().slice(0, 24), opt = function (v, l) { return '<option value="' + v + '"' + (st.period === v || (v === E.focus && st.period === 'focus') ? ' selected' : '') + '>' + esc(O.tr(l)) + '</option>'; };
    return '<select class="select" data-hr-period aria-label="Period">' + (id === 'health' ? '' : '<optgroup label="Period">' + opt('l3', 'Last 3 months') + opt('ytd', 'This year') + opt('l12', 'Last 12 months') + opt('all', 'Since the start') + '</optgroup>') + '<optgroup label="Month">' + ms.map(function (m) { return opt(m, monthLabel(m)); }).join('') + '</optgroup></select>';
  }
  function budSelect(E) { var l = [], m = FH.addMonths(E.thisMonth, 14); while (m >= E.first && l.length < 40) { l.push(m); m = FH.addMonths(m, -1); } return '<select class="select" data-hr-bmonth aria-label="Month">' + l.map(function (x) { return '<option value="' + x + '"' + (x === budMonth(E) ? ' selected' : '') + '>' + esc(monthLabel(x)) + (E.budgets[x] ? ' ✓' : '') + '</option>'; }).join('') + '</select>'; }
  function dl(id) { var no = O.can('reports.export') ? '' : ' disabled title="' + esc(O.tr('Downloading reports needs the "Download reports" permission (Staff access)')) + '"'; return '<button type="button" class="btn btn-ghost btn-sm" data-hr-csv="' + id + '"' + no + '>' + O.icon('download') + 'CSV</button><button type="button" class="btn btn-ghost btn-sm" data-hr-pdf="' + id + '"' + no + '>' + O.icon('file') + 'PDF</button>'; }
  function loading() { var a = FI.state(), b = O.unitFile && O.unitFile.allowed() ? O.unitFile.state() : { loaded: true }; return a.error && !a.loaded ? a.error : !a.loaded || !(b.loaded || b.error) ? true : null; }
  function wait(w) { return '<div class="hr"><div class="card">' + (w === true ? U.empty('Working out your figures…', '…') : U.empty(w, '⚠', '<button type="button" class="btn btn-primary" data-hr-retry>Try again</button>')) + '</div></div>'; }

  HR.hub = function () {
    draws = []; var w = loading(); if (w) return wait(w);
    var E = engine(), s = E.score(E.focus), v = E.view('health', E.focus, E.focus), i = E.invest, c = E.cash, o = E.owed, q = E.demand, u = E.units(E.focus, E.focus), si = E.sites(E.focus, E.focus), k = E.market, m = s.month, mon = monthLabel(E.focus), l6 = last(E, 6, E.focus).map(E.month), wi = E.whatif({ price: 0.05 }), wb = E.whatif({}), gr = E.addUnit(st.add);
    function spark(vals2, bars) { return bars ? mini(vals2) : O.chart.spark(vals2, { h: 46, w: 240 }); }
    function mini(rows) { var mx = Math.max.apply(null, rows.map(function (r) { return Math.abs(r[0] || 0) + (r[1] || 0); }).concat([1])), n = rows.length, g = 240 / Math.max(n, 1); return '<svg viewBox="0 0 240 46" preserveAspectRatio="none" aria-hidden="true">' + rows.map(function (r, x) { var h = Math.abs(r[0] || 0) / mx * 44, h2 = (r[1] || 0) / mx * 44; return '<rect x="' + (x * g + 1) + '" y="' + (46 - h) + '" width="' + Math.max(1, Math.min(g - 2, 26)) + '" height="' + h + '" style="fill:var(' + (r[0] < 0 ? '--c-bad' : '--brand-strong') + ')"/>' + (h2 ? '<rect x="' + (x * g + 1) + '" y="' + (46 - h - h2) + '" width="' + Math.max(1, Math.min(g - 2, 26)) + '" height="' + h2 + '" style="fill:var(--c-prev2)"/>' : ''); }).join('') + '</svg>'; }
    function tile(id, v1, sub, g) { var r = BY[id]; return '<button type="button" class="hr-tile" data-hr-open="' + id + '"><span class="h">' + O.icon(r.icon) + '<span>' + esc(r.name) + '</span><span class="go">' + O.icon('right') + '</span></span><span class="v' + (/^−/.test(v1) ? ' bad' : '') + '">' + esc(O.tr(v1)) + '</span><span class="s">' + esc(say(sub)) + '</span><span class="g">' + (g || '') + '</span></button>'; }
    var tiles = [
      tile('invested', fmt.money(i.put), i.ahead ? T('put in; {x} more than that has come back', { x: { m: -i.left } }) : i.payback ? T('put in; {x} still to earn back, about {n} months', { x: { m: i.left }, n: { n: Math.ceil(i.payback) } }) : T('put in; {x} still to earn back', { x: { m: i.left } }), spark(i.months.map(function (x) { return x.cumBack - x.cumIn; }))),
      tile('profit', s.profit == null ? '–' : fmt.money(s.profit), s.margin == null ? 'Record the running costs to see the profit' : T('profit in {month}, {p} of the income', { month: mon, p: { p: s.margin } }), spark(l6.map(function (x) { return [x.recorded ? x.adj : 0]; }), 1)),
      tile('cash', fmt.money(c.start == null ? c.cases.expected.end : c.cases.cautious.low.v), c.start == null ? 'left over in the next 13 weeks in the expected case' : T('lowest point in 13 weeks if nothing more sells, week to {date}', { date: { d: c.cases.cautious.low.date } }), spark(c.cases.expected.line.map(function (x) { return x.close; }))),
      tile('owed', fmt.money(o.inTotal), T('owed to you with deposits; you owe {x}', { x: { m: o.outTotal } }), spark([[o.staysTotal], [o.late + o.soon], [o.otherTotal], [o.depositsTotal], [-o.outTotal]], 1)),
      tile('payouts', fmt.money(E.payouts.recent), E.payouts.list.length ? T('arrived in the last 90 days; {n} stays still to match', { n: { n: E.payouts.open.length } }) : 'no payouts written down yet; read a statement to start', spark(E.payouts.sites.map(function (r) { return [r.paid]; }), 1)),
      (function () { var b = E.budget(E.thisMonth); return b.plan ? tile('budget', fmt.money(b.end), T('expected profit in {month}; planned {x}', { month: monthLabel(E.thisMonth), x: { m: b.planProfit } }), spark([[b.planProfit], [b.end]], 1)) : tile('budget', '–', 'no budget for this month yet', ''); })(),
      tile('units', u.rows[0] ? uname(u.rows[0].unit) : '–', u.rows[0] ? T('leaves the most in {month}: {x}', { month: mon, x: { m: u.rows[0].left } }) : 'No stays yet', spark(u.rows.slice(0, 16).map(function (r) { return [r.left]; }), 1)),
      (function () { var l = E.alerts(); return tile('alerts', fmt.num(l.open.length), l.open.length ? T('costs to look at, together {x}', { x: { m: l.sum } }) : 'no cost stands out', spark(l.open.slice(0, 16).map(function (x) { return [x.rm]; }), 1)); })(),
      (function () { var l = E.leases(), n = l.next; return tile('leases', n ? d.fmt(n.decide) : '–', n ? T('decide on the lease of {unit}; it ends on {date}', { unit: { u: n.unit }, date: { d: n.end } }) : 'no lease end dates written down yet', spark(l.rows.filter(function (r) { return r.left != null; }).map(function (r) { return [r.left]; }), 1)); })(),
      (function () { var g = E.guests(); return tile('repeat', fmt.num(g.back.length), g.all ? T('of {n} guests came back or booked again', { n: { n: g.all } }) : 'No stays yet', spark(g.back.slice(0, 16).map(function (x) { return [x.visits.length]; }), 1)); })(),
      tile('demand', pct(q.n30.occ), T('of the next 30 nights sold; {n} open', { n: { n: q.n30.open } }), spark(q.weeks.map(function (x) { return [x.nights, x.open]; }), 1)),
      tile('sites', si.top ? U.platName(si.top.site) : '–', si.top ? T('brings {p} of the income in {month}', { p: { p: si.top.share }, month: mon }) : 'No stays yet', spark(si.rows.filter(function (r) { return r.net > 0; }).map(function (r) { return [r.net]; }), 1)),
      tile('market', k.state === 'live' && k.gap != null ? (k.gap > 0 ? '+' : '') + pct(k.gap) : '–', k.state === 'live' && k.gap != null ? 'your open nights against the competitors’ middle price' : 'No live competitor prices to compare with', k.state === 'live' ? spark(k.days.map(function (x) { return x.open ? x.ours / x.med : null; })) : ''),
      tile('whatif', (wi.profit - wb.profit >= 0 ? '+' : '') + fmt.money(wi.profit - wb.profit), 'a month if prices rose 5% and the same nights sold', mini([-0.1, -0.05, 0, 0.05, 0.1].map(function (z) { return [E.whatif({ price: z }).profit]; }))),
      tile('growth', VERD[gr.verdict][0], gr.unknown.length ? 'on adding a unit: some figures are still missing' : T('on adding a unit: {x} a year in the expected case', { x: { m: gr.cases.expected.year } }), gr.unknown.length ? '' : mini(['bad', 'expected', 'good'].map(function (z) { return [gr.cases[z].year]; }))),
      tile('pack', monthLabel(E.focus), O.accountPack.data(E, { from: E.focus, to: E.focus }).checks.bare.n ? T('ready to download; costs without a receipt: {n}', { n: { n: O.accountPack.data(E, { from: E.focus, to: E.focus }).checks.bare.n } }) : 'ready to download', '') ];
    return '<div class="hr">' + '<section class="card hr-hero">' + ringHTML(s) + '<div class="tx"><div class="top"><h2>Business health</h2>' + (s.band ? U.pill(BAND[s.band][0], BAND[s.band][1]) : '') + O.curSwitchHTML() + '</div>' + v.what.concat(v.means.slice(0, 2)).map(function (x) { return '<p>' + esc(say(x)) + '</p>'; }).join('') +
      '<div class="foot"><button type="button" class="btn btn-primary" data-hr-open="health">See what is behind it</button><button type="button" class="btn btn-ghost" data-hr-pdf="master"' + (O.can('reports.export') ? '' : ' disabled') + '>' + O.icon('download') + 'Full business review (PDF)</button><button type="button" class="hr-meter" data-hr-gaps title="See what is missing"><span class="progress"><i style="width:' + Math.round(E.complete * 100) + '%"></i></span>' + esc(O.tpl('Records {n}% complete', { n: Math.round(E.complete * 100) })) + '</button></div></div></section>' +
      cardOf({ title: 'Do this next', sub: 'Ranked by what each one could bring or save', wide: true }, E.actions.length ? E.actions.slice(0, 3).map(function (a, n) { return actHTML(a, n); }).join('') : U.empty('Nothing stands out to do right now.')) +
      '<div class="hr-tiles">' + tiles.join('') + '</div></div>';
  };
  HR.report = function (id) {
    draws = []; st.id = id; var w = loading(), r = BY[id];
    var head = '<div class="hr-bar"><button type="button" class="btn btn-ghost btn-sm" data-lib>' + O.icon('left') + 'All reports</button><div class="ttl"><h2>' + esc(r.name) + '</h2><div class="ds">' + esc(r.desc) + '</div></div>';
    if (w) return '<div class="hr">' + head + '</div></div>' + wait(w);
    var x = build(id), E = engine();
    head += '<select class="select" data-hr-switch aria-label="Switch to another report">' + TOP.map(function (t) { return '<option value="' + t.id + '"' + (t.id === id ? ' selected' : '') + '>' + esc(O.tr(t.name)) + '</option>'; }).join('') + '</select>' + (r.period ? periodSelect(id) : id === 'budget' ? budSelect(E) : '') + O.curSwitchHTML() + dl(id) + '</div>';
    var bar = (x.kase ? U.seg(FH.CASES.map(function (c) { return [c, O.tr(CASE[c][0])]; }), st.kase, 'data-hr-case') : '') + (x.pack ? '<button type="button" class="btn btn-primary btn-sm" data-hr-pack' + (O.can('reports.export') ? '' : ' disabled') + '>' + O.icon('download') + 'Download the pack (ZIP)</button>' + (x.receipts ? '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="hr-packrc" checked> <span>With the receipts</span></label>' : '') : '') + (x.alertSet && FI.canEdit() ? '<button type="button" class="btn btn-ghost btn-sm" data-hr-alset>Alert settings</button>' : '') + (FI.canEdit() ? (x.add || []).map(function (k) { return '<button type="button" class="btn btn-ghost btn-sm" data-hr-add="' + k + '">' + O.icon('plus') + esc(FI.KINDS[k].add) + '</button>'; }).join('') + (x.budget ? '<button type="button" class="btn btn-primary btn-sm" data-hr-budget>' + O.icon(x.budget === 'new' ? 'plus' : 'edit') + (x.budget === 'new' ? 'Make a budget' : 'Change the budget') + '</button>' : '') + (x.read ? '<button type="button" class="btn btn-primary btn-sm" data-hr-read>' + O.icon('upload') + 'Read a statement</button>' : '') + (x.sitePay ? '<button type="button" class="btn btn-ghost btn-sm" data-hr-sitepay>Payment dates</button>' : '') : '');
    var est = E.gaps.filter(function (g) { return g.id === 'files'; })[0];
    return '<div class="hr">' + head + (id === 'health' ? '<section class="card hr-hero">' + ringHTML(E.score(period().to)) + '<div class="tx">' + heroText(x, E.score(period().to)) + '</div></section>' : x.view && !x.growth ? viewHTML(x.view, id) : '') + (est ? '<div class="note warn">' + esc(say(est.text)) + '</div>' : '') + (bar ? '<div class="hr-add">' + bar + '</div>' : '') + (x.growth ? '' : kpisHTML(x.kpis)) +
      (x.growth ? growthHTML(x, E) : x.whatif ? '<div class="hr-wi"><div class="card"><div class="card-head"><div class="hd"><h3>Move the sliders</h3><div class="sub">Everything updates as you move</div></div><button type="button" class="btn btn-ghost btn-xs" data-hr-reset>Reset</button></div><div class="card-body">' + SL.map(function (s) { return '<div class="hr-sl"><div class="t"><label for="wi-' + s[0] + '">' + esc(s[1]) + '</label><span data-wv="' + s[0] + '"></span></div><input type="range" id="wi-' + s[0] + '" data-wi="' + s[0] + '" min="' + s[2] + '" max="' + s[3] + '" step="1" value="' + (+st.wi[s[0]] || 0) + '"></div>'; }).join('') + '</div></div><div class="hr" data-wi-out></div></div>' : '<div class="hr-grid">' + x.blocks.map(function (b) { return blockHTML(b, id); }).join('') + '</div>') +
      (x.notes || []).map(function (n) { return '<div class="note">' + esc(say(n)) + '</div>'; }).join('') + '</div>';
  };
  function offerNow(E) { return st.offer ? E.offers().filter(function (q) { return q.id === st.offer; })[0] || null : null; }
  function offerBar(E) {
    var now = offerNow(E);
    return '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px">' + (now ? '<div class="small" style="width:100%">' + esc(O.tpl('Showing the offer {name}', { name: now.name })) + '</div><button type="button" class="btn btn-primary btn-sm" data-hr-osave>Save changes</button>' : '') +
      '<button type="button" class="btn btn-' + (now ? 'ghost' : 'primary') + ' btn-sm" data-hr-onew>' + (now ? 'Keep as a new offer' : 'Keep as an offer') + '</button>' + (now ? '<button type="button" class="btn btn-ghost btn-sm" data-hr-odel>Delete</button>' : '') +
      '<button type="button" class="btn btn-ghost btn-sm" data-hr-asave>Use as my starting figures</button></div><div class="small muted" style="margin-top:8px">Keep each flat you are offered, then compare them side by side.</div>';
  }
  function saveOffer(name, id) {
    var E = engine(), a = Object.assign({}, E.add.start, st.add), keep = {}, old = id && FI.list().filter(function (x) { return x.id === id; })[0]; E.askFields.forEach(function (k) { if (a[k] !== undefined) keep[k] = a[k]; });
    return FI.save(Object.assign({}, old || {}, { kind: 'offer', name: name, date: D.TODAY, cur: O.viewCur(), in: keep }, old ? { id: id } : {})).then(function (x) { st.offer = x.id; U.toast('Saved'); api.again(); return true; }, function (e) { U.toast(FI.errorText(e), 'bad'); return false; });
  }
  function offerModal() {
    U.modal({ title: 'Keep as an offer', body: '<div class="field"><label for="hr-oname">Name</label><input id="hr-oname" class="input" maxlength="60" placeholder="Building, floor or agent"></div>', actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) {
      var v = O.$('#hr-oname', el).value.trim(); if (!v) { U.toast('Give the offer a name', 'bad'); return false; } if (el._busy) return false; el._busy = true; saveOffer(v).then(function (ok) { el._busy = false; if (ok) close(); }); return false; } }] });
  }
  function growthHTML(x, E) { return '<div class="hr-wi hr-gr"><div class="card"><div class="card-head"><div class="hd"><h3>About the new unit</h3><div class="sub">Starts from your own records; change anything</div></div><button type="button" class="btn btn-ghost btn-xs" data-hr-areset>Reset</button></div><div class="card-body">' + addForm(E) + (FI.canEdit() ? offerBar(E) : '') + '</div></div><div class="hr" data-add-out></div></div>'; }
  function paintAdd(root) {
    var out = O.$('[data-add-out]', root); if (!out) return; draws = []; var x = B.growth(engine());
    out.innerHTML = '<div class="hr-verd">' + U.pill(VERD[x.o.verdict][0], VERD[x.o.verdict][1]) + '</div>' + viewHTML(x.view, 'health') + kpisHTML(x.kpis) + '<div class="hr-grid">' + x.blocks.map(function (b) { return blockHTML(b, 'growth'); }).join('') + '</div>';
    drawAll(out);
  }
  function heroText(x, s) { var v = x.view; return '<div class="top"><h2>' + esc(x.period) + '</h2>' + (s.band ? U.pill(BAND[s.band][0], BAND[s.band][1]) : '') + '</div>' + v.what.concat(v.why, v.means).map(function (t) { return '<p>' + esc(say(t)) + '</p>'; }).join(''); }
  function paintWhatIf(root) {
    var out = O.$('[data-wi-out]', root); if (!out) return; var E = engine(), b0 = E.whatifBase; draws = [];
    SL.forEach(function (s) { var v = +st.wi[s[0]] || 0, b = O.$('[data-wv="' + s[0] + '"]', root), now = s[0] === 'price' ? fmt.money(b0.gross * (1 + v / 100)) : s[0] === 'occ' ? pct(Math.max(0, Math.min(1, b0.occ + v / 100))) : s[0] === 'fee' ? pct(Math.max(0, b0.fee + v / 100), 1) : s[0] === 'rent' ? fmt.money(b0.rent * (1 + v / 100)) : s[0] === 'other' ? fmt.money(b0.other * (1 + v / 100)) : fmt.num(Math.max(0, b0.units + v)); b.textContent = now + (v ? ' (' + (v > 0 ? '+' : '−') + Math.abs(v) + (s[4] === '%' ? '%' : '') + ')' : ''); });
    var x = B.whatif(E), dp = x.b.profit - x.a.profit;
    out.innerHTML = kpisHTML([{ l: 'Profit a month', v: x.b.profit, f: 'm', hl: true, sub: dp ? T(dp > 0 ? '{x} more than now' : '{x} less than now', { x: { m: Math.abs(dp) } }) : 'as now' }, { l: 'Break-even occupancy', v: x.b.needOcc, f: 'p', sub: T('at {p} sold', { p: { p: x.b.occ } }) }, { l: 'Months to earn back', v: x.b.payback, f: 'n1', sub: b0.left ? T('{x} left', { x: { m: b0.left } }) : 'nothing left to earn back' }]) + x.blocks.map(function (b) { return blockHTML(b); }).join('');
    drawAll(out);
  }
  function drawAll(root) { O.$$('[data-hr-chart]', root).forEach(function (el) { drawSpec(el, draws[+el.dataset.hrChart]); }); U.fitTables(root); }

  /* a = {open(id), library(), again()} from reports.js */
  HR.wire = function (root, a) {
    api = a; if (O.$('[data-wi-out]', root)) paintWhatIf(root); else if (O.$('[data-add-out]', root)) paintAdd(root); else drawAll(root);
    requestAnimationFrame(function () { requestAnimationFrame(function () { O.$$('.hr-ring .arc', root).forEach(function (c) { c.style.strokeDashoffset = c.dataset.to; }); }); });
    FI.load(); if (O.unitFile && O.unitFile.allowed()) O.unitFile.load().catch(function () {});
    root.oninput = function (e) { if (e.target.dataset && e.target.dataset.af) { readAdd(e.target); paintAdd(root); return; } var k = e.target.dataset && e.target.dataset.wi; if (k) { st.wi[k] = +e.target.value; paintWhatIf(root); } };
    root.onchange = function (e) {
      var t = e.target, s = t.dataset || {};
      if ('hrBmonth' in s) { st.bud = t.value; api.again(); } else if ('hrPeriod' in s) { st.period = t.value; api.again(); } else if ('hrSwitch' in s) api.open(t.value);
      else if (s.hrUpto) { var v = t.value; if (v && v > D.TODAY) { U.toast('Choose a date up to today', 'bad'); return; } save(function (x) { x.paidUpto = x.paidUpto || {}; if (v) x.paidUpto[s.hrUpto] = v; else delete x.paidUpto[s.hrUpto]; }); }
    };
    O.curSwitchWire(root); snapshot();
  };
  function readAdd(t) {
    var k = t.dataset.af, x = ADDK[k]; if (k === 'lost') st.add.lost = t.value === '1'; else if (k === 'allowed') st.add.allowed = t.value;
    else if (t.value.trim() === '' || !isFinite(+t.value)) st.add[k] = null; else { var v = Math.max(x[3], +t.value); if (x[4]) v = Math.min(x[4], v); st.add[k] = v / x[2]; }
  }
  function save(fn, done) { FI.saveSettings(fn).then(function () { U.toast('Saved'); if (done) done(); }, function (e) { U.toast(FI.errorText(e), 'bad'); if (api) api.again(); }); }
  /* once a month, what was advised, so that next month's report can check it */
  function snapshot() {
    if (loading() || !FI.canEdit()) return; var E = engine(), k = E.thisMonth.slice(0, 7), S = FI.settings(); if ((S.advice && S.advice[k]) || !E.actions.length || snapshot.busy === k) return;
    snapshot.busy = k; FI.saveSettings(function (x) { x.advice = x.advice || {}; if (!x.advice[k]) x.advice[k] = E.adviceSnapshot(); Object.keys(x.advice).sort().slice(0, -6).forEach(function (o) { delete x.advice[o]; }); }).catch(function (e) { console.warn('advice not saved', e); });
  }
  HR.click = function (e) {
    var q = function (s) { return e.target.closest('[' + s + ']'); }, t;
    if ((t = q('data-hr-open'))) { api.open(t.getAttribute('data-hr-open')); return true; }
    if ((t = q('data-hr-add'))) { if (FI.canEdit()) { var kd = t.getAttribute('data-hr-add'); if (kd === 'payout') O.payouts.edit(); else FI.edit(kd); } return true; }
    if ((t = q('data-hr-all'))) { O.$$('[data-xtra]', t.closest('.card')).forEach(function (x) { x.style.display = ''; }); t.parentNode.remove(); return true; }
    if (q('data-hr-budget')) { O.budget.edit(budMonth(engine())); return true; }
    if (q('data-hr-read')) { O.payouts.read(); return true; }
    if ((t = q('data-hr-go'))) { go(t.getAttribute('data-hr-go')); return true; }
    if ((t = q('data-hr-case'))) { st.kase = t.getAttribute('data-hr-case'); api.again(); return true; }
    if (q('data-hr-gaps')) { gapsModal(); return true; } if (q('data-hr-targets')) { targetsModal(); return true; } if (q('data-hr-sitepay')) { HR.payoutDates(); return true; }
    if (q('data-hr-onew')) { offerModal(); return true; } if (q('data-hr-osave')) { var ow = offerNow(engine()); if (ow) saveOffer(ow.name, ow.id); return true; }
    if (q('data-hr-odel')) { U.confirm('Delete this offer?', 'Delete', 'danger').then(function (ok) { if (ok) FI.remove(st.offer).then(function () { st.offer = null; U.toast('Deleted'); api.again(); }, function (er) { U.toast(FI.errorText(er), 'bad'); }); }); return true; }
    if ((t = q('data-hr-pack'))) { var pp = period(), pe = engine(), rc = O.$('#hr-packrc'); O.accountPack.download(pe, pp, { label: periodText(pp), texts: HR.packTexts(pp), receipts: !!(rc && rc.checked) }, t); return true; }
    if (q('data-hr-alset')) { alertSettings(); return true; }
    if ((t = q('data-hr-seen'))) { var sid = t.getAttribute('data-hr-seen'); t.disabled = true; save(function (x) { x.costSeen = x.costSeen || {}; if (x.costSeen[sid]) delete x.costSeen[sid]; else x.costSeen[sid] = D.TODAY; Object.keys(x.costSeen).forEach(function (k) { if (x.costSeen[k] < d.add(D.TODAY, -400)) delete x.costSeen[k]; }); }); return true; }
    if (q('data-hr-areset')) { st.offer = null; st.add = Object.assign({}, engine().add.base); api.again(); return true; } if (q('data-hr-asave')) { var keep = Object.assign({}, engine().add.start, st.add); save(function (x) { x.addUnit = keep; }); return true; }
    if (q('data-hr-reset')) { st.wi = {}; api.again(); return true; } if (q('data-hr-retry')) { FI.load(true); if (O.unitFile && O.unitFile.allowed()) O.unitFile.load(true).catch(function () {}); return true; }
    if ((t = q('data-hr-csv'))) { if (!t.disabled) csv(t.getAttribute('data-hr-csv')); return true; }
    if ((t = q('data-hr-pdf'))) { if (!t.disabled) pdf(t.getAttribute('data-hr-pdf')); return true; }
    return false;
  };
  function go(x) {
    var i = x.indexOf(':'), k = x.slice(0, i), id = x.slice(i + 1);
    if (k === 'item') { var it = FI.list().filter(function (y) { return y.id === id; })[0]; if (it) FI.edit(it.kind, it); }
    else if (k === 'payout') { var po = FI.list().filter(function (y) { return y.id === id; })[0]; if (po) O.payouts.edit(po); }
    else if (k === 'cost') { var al = engine().alerts(), hit = al.open.concat(al.away).filter(function (y) { return y.id === id; })[0]; if (hit) O.go('expenses', { tab: 'expenses', from: hit.month, to: FH.monthEnd(hit.month), q: hit.type ? hit.type : '' }); }
    else if (k === 'lease') leaseLetter(id); else if (k === 'invite') guestLetter(id); else if (k === 'guest') O.go('bookings', { bookingId: id });
    else if (k === 'offer') { var of = engine().offers().filter(function (y) { return y.id === id; })[0]; if (of) { st.offer = id; st.add = Object.assign({}, of.in); api.again(); window.scrollTo(0, 0); } }
    else if (k === 'stay') { O.go('bookings', { bookingId: id }); }
    else if (k === 'file') O.go('properties', { propertyId: id }); else if (k === 'go') O.go(id); else if (k === 'site') siteModal(id);
  }
  function gapsModal() { var E = engine(); U.modal({ title: 'What is missing from the records', body: '<div class="hr">' + (E.gaps.length ? '<ul class="hr-list">' + E.gaps.map(function (g) { return '<li><span class="grow">' + esc(say(g.text)) + '</span>' + gapAct(g) + '</li>'; }).join('') + '</ul>' : U.empty('Nothing is missing.', '✓')) + '</div>', actions: [{ label: 'Close' }], onOpen: function (el, close) { el.addEventListener('click', function (e) { var t = e.target.closest('[data-go]'); if (t) { close(); O.go(t.dataset.go); return; } if (e.target.closest('[data-hr-add],[data-hr-open]')) { close(); HR.click(e); } }); } }); }
  function siteModal(site) {
    var s = engine().owed.sites[site]; if (!s) return; var S = FI.settings(), un = S.unpaid || {}, l = s.list.slice().sort(function (a, b) { return a.out < b.out ? 1 : -1; });
    U.modal({ title: O.tpl('{site} payouts', { site: U.platName(site) }), size: 'wide', body: '<div class="note" style="margin-bottom:10px">Tick a stay the site has still not paid, even though it is before the date you confirmed.</div>' + (l.length ? '<div class="table-wrap"><table class="table"><thead><tr><th>Stay</th><th>Usual payout</th><th class="num">Amount</th><th>Not paid</th></tr></thead><tbody>' + l.map(function (x) { return '<tr><td>' + esc(x.guest || x.id) + '<div class="small muted">' + d.fmtRange(x.in, x.out) + '</div></td><td>' + d.fmt(x.due) + '</td><td class="num">' + fmt.money(x.amount) + '</td><td><input type="checkbox" data-bk="' + esc(x.id) + '"' + (un[x.id] ? ' checked' : '') + ' aria-label="Not paid"></td></tr>'; }).join('') + '</tbody></table></div>' : U.empty('No stays waiting for a payout.')) + '<div style="margin-top:10px"><label class="small">Add a stay that is before the date: booking number <input class="input" data-extra style="width:190px"></label></div>',
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) {
        var ex = O.$('[data-extra]', el).value.trim(), hit = ex ? D.bookings.filter(function (b) { return b.id === ex || String(b.reservationCode || '').toUpperCase() === ex.toUpperCase(); })[0] : null; if (ex && !hit) { U.toast('No booking has that number', 'bad'); return false; }
        var on = {}; O.$$('[data-bk]', el).forEach(function (c) { on[c.dataset.bk] = c.checked; }); if (hit) on[hit.id] = true;
        save(function (x) { x.unpaid = x.unpaid || {}; Object.keys(on).forEach(function (k) { if (on[k]) x.unpaid[k] = true; else delete x.unpaid[k]; }); });
      } }] });
  }
  /* when each site's money arrives: how it pays (after check-in or check-out, weekly or monthly), the bank's working days,
     and sites that hold payouts back. Also opened from Revenue & Expenses. */
  HR.payoutDates = function () {
    var S = FI.settings(), set = S.payoutDays || {}, hold = S.payoutHold || {}, list = U.channelsInUse().filter(function (c) { return c !== 'direct'; }), DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var HOW = [['in', 'after check-in'], ['out', 'after check-out'], ['week', 'every week'], ['month', 'every month']];
    function opt(l, v) { return l.map(function (x) { return '<option value="' + x[0] + '"' + (String(x[0]) === String(v) ? ' selected' : '') + '>' + esc(O.tr(x[1])) + '</option>'; }).join(''); }
    function when(how, n) { return how === 'week' ? '<select class="select" data-n aria-label="Weekday">' + opt(DOW.map(function (x, i) { return [i, x]; }), n) + '</select>' : '<input type="number" class="input" data-n min="' + (how === 'month' ? 1 : 0) + '" max="' + (how === 'month' ? 31 : 90) + '" value="' + (+n || 0) + '" aria-label="Days"><span class="small muted">' + esc(O.tr(how === 'month' ? 'day of the month' : 'days')) + '</span>'; }
    U.modal({ title: 'Payment dates', sub: 'When each site’s money reaches your bank', size: 'wide', cls: 'hr-pd', body: list.map(function (c) {
      var r = FH.payoutRule(S, c); return '<div class="pd-row" data-sp="' + c + '"><div class="pd-h">' + U.plat(c) + (set[c] ? '' : U.pill('Estimate', 'neutral')) + '<label class="small"><input type="checkbox" data-hold' + (hold[c] ? ' checked' : '') + '> <span>Payouts on hold</span></label></div><div class="pd-f"><select class="select" data-how aria-label="How it pays">' + opt(HOW, r[0]) + '</select><span data-w>' + when(r[0], r[1]) + '</span><span class="pd-b"><input type="number" class="input" data-b min="0" max="20" value="' + (+r[2] || 0) + '" aria-label="Working days at the bank"><span class="small muted">working days at the bank</span></span></div></div>'; }).join('') +
      '<div class="note" style="margin-top:10px">These start as estimates from the sites’ own help pages. Set them to what your bank statement shows. “Every week” counts stays that checked out before that weekday; “every month” counts the month before.</div><div class="field" style="margin-top:14px"><label for="hr-payday">Day of the month you make all payments</label><input id="hr-payday" type="number" min="1" max="28" class="input" style="width:90px" value="' + (S.payDay || '') + '"><div class="small muted">Leave it empty to use each bill’s own date.</div></div>' + '<button type="button" class="btn btn-ghost btn-sm" style="margin-top:12px" data-bal>Start the forecast from a bank balance (optional)</button>',
      onOpen: function (el, close) { O.$('[data-bal]', el).addEventListener('click', function () { close(); FI.edit('balance'); }); el.addEventListener('change', function (e) { if (e.target.dataset.how == null) return; var h = e.target.value; O.$('[data-w]', e.target.closest('[data-sp]')).innerHTML = when(h, h === 'week' ? 4 : h === 'month' ? 15 : 1); }); },
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) {
        var o = {}, held = {}, lim = { in: [0, 90], out: [0, 90], week: [0, 6], month: [1, 31] };
        O.$$('[data-sp]', el).forEach(function (r) {
          var c = r.dataset.sp, h = O.$('[data-how]', r).value, n = Math.round(+O.$('[data-n]', r).value || 0), v = [h, Math.max(lim[h][0], Math.min(lim[h][1], n))], b = Math.max(0, Math.min(20, Math.round(+O.$('[data-b]', r).value || 0))), was = FH.payoutRule(S, c); if (b) v.push(b);
          if (set[c] || v.join() !== was.join()) o[c] = v; /* an estimate nobody touched stays an estimate */ if (O.$('[data-hold]', r).checked) held[c] = true;
        });
        var pd = Math.round(+O.$('#hr-payday', el).value || 0); if (pd < 0 || pd > 28) { U.toast('Choose a day from 1 to 28', 'bad'); return false; } save(function (x) { x.payoutDays = o; x.payoutHold = held; if (pd) x.payDay = pd; else delete x.payDay; });
      } }] });
  };
  function targetsModal() {
    var t = engine().targets, F = [['margin', 'Profit margin, at least (%)', 100], ['cushion', 'Nights sold beyond break-even, at least (%)', 100], ['cashMonths', 'Months of fixed costs in the bank', 1], ['topSite', 'Largest booking site, at most (% of income)', 100], ['rentShare', 'Rent, at most (% of income after fees)', 100], ['rating', 'Guest rating', 1]].filter(function (x) { return x[0] !== 'cashMonths' || engine().balance; });
    U.modal({ title: 'Your targets', body: '<div class="note" style="margin-bottom:12px">These start as Orbique’s rules of thumb, not industry facts. Change them to what you aim for.</div><div class="form-grid">' + F.map(function (x) { return '<div class="field"><label for="tg-' + x[0] + '">' + esc(x[1]) + '</label><input id="tg-' + x[0] + '" type="number" step="any" class="input" value="' + Math.round(t[x[0]] * x[2] * 100) / 100 + '"></div>'; }).join('') + '</div>',
      actions: [{ label: 'Use the starting targets', onClick: function () { save(function (x) { delete x.targets; }); } }, { label: 'Save', kind: 'primary', onClick: function (close, el) { var o = {}, bad = false; F.forEach(function (x) { var v = +O.$('#tg-' + x[0], el).value / x[2]; if (!(v > 0) || (x[2] === 100 && v > 1) || (x[0] === 'topSite' && v >= 0.8) || (x[0] === 'rating' && (v <= 4 || v > 5))) bad = true; o[x[0]] = v; }); if (!engine().balance && FI.settings().targets && FI.settings().targets.cashMonths) o.cashMonths = FI.settings().targets.cashMonths; if (bad) { U.toast('Check the targets: shares go from 1 to 100, the largest site stays under 80 and the rating is between 4 and 5', 'bad'); return false; } save(function (x) { x.targets = o; }); } }] });
  }

  /* ------------------------------------------------------------------ files */
  function base(id) { return (O.ws().name + '-' + id + '-' + D.TODAY).toLowerCase().replace(/[^a-z0-9]+/g, '-'); }
  function raw(v, c) { if (v == null) return ''; if (c.f === 'm') return (Math.round(v * 100) / 100).toFixed(2); if (c.f === 'p') return (v * 100).toFixed(1) + '%'; if (c.f === 'n1') return (+v).toFixed(1); if (c.f === 'd' || c.f === 'mo') return c.f === 'mo' ? String(v).slice(0, 7) : v; return plainCell(v, c); }
  function plainCell(v, c) { if (v == null || v === '') return isNum(c.f) ? '-' : ''; if (c.f === 'uu') return uname(v); if (c.f === 'u' && v === '__general') return 'Company costs'; if (c.f === 'x') return en(v); return f(v, c.f); }
  function safeCSV(rows) { return rows.map(function (r) { return r.map(function (v) { return typeof v === 'string' && /^[=+@]/.test(v) ? "'" + v : v; }); }); } /* a name that starts like a formula stays text */
  function csvRows(x) {
    var r = [[BY[x.id].name, x.period], ['Amounts in', fmt.cur()], []];
    if (x.view) { ['what', 'why', 'means'].forEach(function (k) { x.view[k].forEach(function (s, i) { r.push([i ? '' : { what: 'What happened', why: 'Why', means: 'What it means' }[k], en(s)]); }); }); x.view.act.forEach(function (a, i) { r.push([i ? '' : 'What to do', en(a.title), en(a.why), Math.round(a.rm), a.per]); }); r.push([]); }
    x.kpis.forEach(function (k) { r.push([k.l, k.v == null ? '' : raw(k.v, k), k.sub ? en(k.sub) : '']); });
    x.blocks.forEach(function (b) {
      var t = en(b.title);
      if (b.kind === 'table') { r.push([], [t], b.cols.map(function (c) { return c.l; })); b.rows.forEach(function (y) { r.push(y.map(function (v, j) { return raw(v, b.cols[j]); })); }); if (b.foot) r.push(b.foot.map(function (v, j) { return j ? raw(v === '' ? null : v, b.cols[j]) : v; })); }
      else if (b.kind === 'chart' && b.spec.type === 'hbars') { r.push([], [t]); b.spec.rows.forEach(function (y) { r.push([y.label, raw(y.value, { f: b.spec.yf })]); }); }
      else if (b.kind === 'chart' && b.spec.type === 'waterfall') { r.push([], [t]); b.spec.steps.forEach(function (y) { r.push([y.label, raw(y.value, { f: 'm' })]); }); }
      else if (b.kind === 'chart') { r.push([], [t], [''].concat(b.spec.series.map(function (s) { return s.name; }))); (b.spec.titles || b.spec.labels).forEach(function (l, i) { r.push([l].concat(b.spec.series.map(function (s) { return raw(s.values[i], { f: b.spec.yf }); }))); }); }
      else if (b.kind === 'parts') { r.push([], [t], ['Part', 'Score', 'Weight', 'Working']); b.parts.forEach(function (p) { r.push([p.name, p.score == null ? '' : p.score, p.weight, en(p.text)]); }); }
      else if (b.kind === 'actions') { r.push([], [t], ['Action', 'Why', 'Amount', 'How often']); b.list.forEach(function (a) { r.push([en(a.title), en(a.why), Math.round(a.rm), a.per]); }); }
      else if (b.kind === 'heat') { r.push([], [t], ['Unit'].concat((b.grid[0] ? b.grid[0].cells : []).map(function (c, i) { return d.add(b.from, i); }))); b.grid.forEach(function (g) { r.push([uname(g.unit)].concat(g.cells.map(function (c) { return c || ''; }))); }); }
      else if (b.kind === 'list') { r.push([], [t]); b.rows.forEach(function (y) { r.push([en(y.text), y.pill || '', y.sub ? en(y.sub) : '']); }); } else if (b.kind === 'gaps') { r.push([], [t]); b.list.forEach(function (g) { r.push([en(g.text)]); }); }
      else if (b.kind === 'tests') { r.push([], [t]); b.rows.forEach(function (y) { r.push([y.name, STATE[y.state][0], en(y.text)]); }); }
      else if (b.kind === 'review') { r.push([], [t]); b.rows.forEach(function (y) { r.push([en(y.title), y.state]); }); } else if (b.kind === 'payouts') { r.push([], [t], ['Site', 'Paid up to', 'Late', 'On the way', 'Not confirmed']); b.list.forEach(function (s) { r.push([U.platName(s.site), s.upto || '', s.late.toFixed(2), s.soon.toFixed(2), s.unconfirmed.toFixed(2)]); }); }
    });
    (x.notes || []).forEach(function (n) { r.push([], [en(n)]); }); return safeCSV(r);
  }
  HR.packTexts = function (p) { return packNotes(O.accountPack.data(engine(), p).checks).map(function (r) { return asc(en(r.text)); }); };
  HR.csvRows = function (id) { return csvRows(build(id)); };
  function csv(id) { if (!O.can('reports.export')) return; O.downloadCSV(base(BY[id].name) + '.csv', csvRows(build(id))); }

  /* the PDF pages: the same charts as vectors, so they print sharp */
  function rgb(c) { var t = { brand: (O.theme.current && O.theme.current.primary) || '#0B5D54', accent: (O.theme.current && O.theme.current.accent) || '#C9A227', prev1: '#8C96A5', prev2: '#C3C9D2', bad: '#D97757', ok: '#15803D', info: '#1D4ED8', warn: '#B45309' }, h = String(t[c] || c || '#0B5D54'); if (!/^#[0-9a-f]{6}$/i.test(h)) h = '#0B5D54'; return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function asc(s) { return String(s == null ? '' : s).replace(/[−–—]/g, '-').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/≤/g, '<=').replace(/[^\x20-\x7e\xa0-\xff]/g, '').trim(); }
  function pdfChart(doc, x, y, w, h, s) { /* returns the y below it */
    var pl = 15, pb = 7, pt = 3, bx = x + pl, bw = w - pl - 2, by = y + pt, bh = h - pt - pb, F = axis(s.yf);
    function txt(t, a, b, o, size, col) { doc.setFont('helvetica', o && o.bold ? 'bold' : 'normal'); doc.setFontSize(size || 6.5); var c = col || [95, 107, 122]; doc.setTextColor(c[0], c[1], c[2]); doc.text(asc(t), a, b, o && o.align ? { align: o.align } : undefined); }
    function fill(c) { var a = rgb(c); doc.setFillColor(a[0], a[1], a[2]); }
    if (s.type === 'hbars') {
      var hi = s.max || Math.max.apply(null, s.rows.map(function (r) { return r.value || 0; }).concat([0])), lo = s.max ? 0 : Math.min.apply(null, s.rows.map(function (r) { return r.value || 0; }).concat([0])), sp = hi - lo || 1, lw = 34, tw = w - lw - 22, rh = Math.min(7.5, h / Math.max(1, s.rows.length)), z = x + lw + -lo / sp * tw;
      s.rows.forEach(function (r, i) { var yy = y + i * rh, v = r.value || 0, l = Math.abs(v) / sp * tw, n = asc(r.label); doc.setFontSize(7); while (n.length > 3 && doc.getTextWidth(n) > lw - 2) n = n.slice(0, -1); txt(n, x, yy + rh * 0.62, null, 7, [20, 24, 31]); fill(r.color || r.tone || (v < 0 ? 'bad' : 'brand')); if (l > 0) doc.rect(v < 0 ? z - l : z, yy + rh * 0.2, l, rh * 0.55, 'F'); if (r.mark != null) { doc.setDrawColor(20, 24, 31); doc.setLineWidth(0.5); doc.line(z + r.mark * tw, yy + rh * 0.08, z + r.mark * tw, yy + rh * 0.87); doc.setLineWidth(0.2); } txt(f(r.value, s.yf), x + w, yy + rh * 0.62, { align: 'right', bold: true }, 7, [20, 24, 31]); });
      return y + Math.max(rh, s.rows.length * rh) + 2;
    }
    if (s.type === 'waterfall') {
      var L = steps(s), mx = Math.max.apply(null, L.map(function (q) { return q.hi; }).concat([1])), mn = Math.min(0, Math.min.apply(null, L.map(function (q) { return q.lo; }))), Yw = function (v) { return by + 3 + (bh - 3) * (1 - (v - mn) / (mx - mn)); }, g = w / L.length;
      L.forEach(function (q, i) { var cx = x + g * i + g / 2, b = Math.min(20, g * 0.65); fill(q.total ? (q.value < 0 ? 'bad' : 'brand') : 'prev1'); doc.rect(cx - b / 2, Yw(q.hi), b, Math.max(0.4, Yw(q.lo) - Yw(q.hi)), 'F'); txt(fmt.moneyShort(q.value), cx, Yw(q.hi) - 1.2, { align: 'center', bold: true }, 7, [20, 24, 31]); txt(q.label, cx, y + h - 2, { align: 'center' }, 6.5); });
      doc.setDrawColor(205, 211, 220); doc.line(x, Yw(0), x + w, Yw(0)); return y + h + 1;
    }
    var all = []; if (s.type === 'stack') s.labels.forEach(function (l, i) { all.push(sumOf(s.series, function (q) { return q.values[i] || 0; })); }); else s.series.forEach(function (q) { q.values.forEach(function (v) { if (v != null) all.push(v); }); });
    var top = nice(Math.max.apply(null, all.concat([1]))), bot = Math.min.apply(null, all.concat([0])); bot = bot < 0 ? -nice(-bot) : 0; var Y = function (v) { return by + bh * (1 - (v - bot) / (top - bot)); }, n = s.labels.length;
    for (var i = 0; i <= 4; i++) { var gv = bot + (top - bot) * i / 4; doc.setDrawColor(230, 233, 238); doc.line(bx, Y(gv), bx + bw, Y(gv)); txt(F(gv, true), bx - 1.5, Y(gv) + 1, { align: 'right' }, 6); }
    if (bot < 0) { doc.setDrawColor(150, 158, 170); doc.line(bx, Y(0), bx + bw, Y(0)); }
    var ev = Math.max(1, Math.ceil(n / Math.floor(bw / 13))), gw = bw / Math.max(1, n);
    for (i = 0; i < n; i += ev) txt(s.labels[i], s.type === 'line' ? bx + (n > 1 ? i * bw / (n - 1) : bw / 2) : bx + gw * (i + 0.5), y + h - 2.5, { align: 'center' }, 6);
    if (s.type === 'line') s.series.slice().reverse().forEach(function (q) { var c = rgb(q.color || q.tone), prev = null; doc.setDrawColor(c[0], c[1], c[2]); doc.setLineWidth(q.dash ? 0.45 : 0.7); if (doc.setLineDashPattern) doc.setLineDashPattern(q.dash ? [1.6, 1.1] : [], 0); q.values.forEach(function (v, k) { if (v == null) { prev = null; return; } var pt2 = [bx + (n > 1 ? k * bw / (n - 1) : bw / 2), Y(v)]; if (prev) doc.line(prev[0], prev[1], pt2[0], pt2[1]); else if (q.values[k + 1] == null) { fill(q.color || q.tone); doc.circle(pt2[0], pt2[1], 0.5, 'F'); } prev = pt2; }); if (doc.setLineDashPattern) doc.setLineDashPattern([], 0); doc.setLineWidth(0.2); });
    else for (i = 0; i < n; i++) { var acc = 0, m = s.series.length, b2 = s.type === 'stack' ? Math.min(10, gw * 0.7) : Math.min(7, gw * 0.76 / m); s.series.forEach(function (q, k) { var v = q.values[i]; if (!v) return; fill(q.color || q.tone); if (s.type === 'stack') { doc.rect(bx + gw * (i + 0.5) - b2 / 2, Y(acc + v), b2, Math.max(0.1, Y(acc) - Y(acc + v) - 0.25), 'F'); acc += v; } else doc.rect(bx + gw * (i + 0.5) - b2 * m / 2 + k * b2 + 0.15, Math.min(Y(v), Y(0)), b2 - 0.3, Math.max(0.2, Math.abs(Y(v) - Y(0))), 'F'); }); }
    if (s.series.length > 1) { var lx = bx; s.series.forEach(function (q) { fill(q.color || q.tone); doc.rect(lx, y + h + 0.6, 2.6, 2, 'F'); txt(q.name, lx + 3.6, y + h + 2.4, null, 6.5); doc.setFontSize(6.5); lx += doc.getTextWidth(asc(q.name)) + 9; }); return y + h + 6; }
    return y + h + 1;
  }
  /* columns are as wide as what is in them, words wrap and a figure is never cut: the type gets smaller first */
  function pdfTable(doc, y, cols, rows, o) {
    var PAD = 3, W = 186, size = 8.2, need, right = cols.map(function (c) { return c.align === 'right'; });
    function wide(t, b) { doc.setFont('helvetica', b ? 'bold' : 'normal'); return doc.getTextWidth(String(t)); }
    function measure() {
      doc.setFontSize(size);
      need = cols.map(function (c, i) { var all = rows.map(function (r) { return r[i] == null ? '' : String(r[i]); }), full = Math.max.apply(null, all.map(function (t) { return wide(t, 1); }).concat([0])), word = Math.max.apply(null, all.concat([c.label]).map(function (t) { return Math.max.apply(null, String(t).split(' ').map(function (q) { return wide(q, 1); })); })); return { min: (right[i] ? Math.max(full, word) : word) + PAD, full: Math.max(full, right[i] ? 0 : wide(c.label, 1)) + PAD }; });
      return sumOf(need, function (n) { return n.min; });
    }
    while (measure() > W && size > 5) size -= 0.3;
    var spare = W - sumOf(need, function (n) { return n.min; }), want = sumOf(need, function (n) { return Math.max(0, n.full - n.min); }), w = need.map(function (n) { return n.min + (want > 0 ? Math.max(0, n.full - n.min) * Math.min(1, spare / want) : 0); }), rest = W - sumOf(w); w = w.map(function (v) { return v + Math.max(0, rest) / cols.length; });
    var lh = size * 0.42;
    function lines(r, b) { doc.setFontSize(size); doc.setFont('helvetica', b ? 'bold' : 'normal'); return r.map(function (t, i) { return doc.splitTextToSize(String(t == null ? '' : t), w[i] - PAD + 0.2); }); }
    function row(L, b, head) {
      var n = Math.max.apply(null, L.map(function (l) { return l.length; })), h = n * lh + 2.2, x = 12;
      if (head) { doc.setFillColor(243, 244, 247); doc.rect(12, y - lh - 0.6, W, h, 'F'); doc.setTextColor(95, 107, 122); } else doc.setTextColor(20, 24, 31);
      doc.setFontSize(size); doc.setFont('helvetica', b ? 'bold' : 'normal');
      L.forEach(function (l, i) { l.forEach(function (t, k) { doc.text(t, right[i] ? x + w[i] - PAD / 2 : x + PAD / 2, y + k * lh, right[i] ? { align: 'right' } : undefined); }); x += w[i]; });
      if (!head) { doc.setDrawColor(230, 233, 238); doc.line(12, y + (n - 1) * lh + 1.5, 12 + W, y + (n - 1) * lh + 1.5); }
      y += h;
    }
    var H = lines(cols.map(function (c) { return c.label; }), true); row(H, true, true);
    rows.forEach(function (r, i) { var b = (o && o.boldLast && i === rows.length - 1) || (o && o.bold && o.bold.indexOf(i) >= 0), L = lines(r, b), n = Math.max.apply(null, L.map(function (l) { return l.length; })); if (y + n * lh > 283) { doc.addPage(); y = 20; row(H, true, true); } row(L, b); });
    return y + 1;
  }
  HR.pdfTable = pdfTable;
  function pdfDoc(o, x, first) { /* o = {doc, y}: one report */
    var doc = o.doc, y = o.y;
    function need(h) { if (y + h > 282) { doc.addPage(); y = 18; } }
    function para(t, opt) { opt = opt || {}; doc.setFont('helvetica', opt.bold ? 'bold' : 'normal'); doc.setFontSize(opt.size || 9); var l = doc.splitTextToSize(asc(t), opt.width || 186); need(l.length * (opt.size || 9) * 0.42 + 2); y = O.pdf.text(doc, y, asc(t), opt); }
    function head(t, sub, h) { need((h || 0) + 14); y += 2; y = O.pdf.text(doc, y + 1, asc(t), { bold: true, size: 10.5 }); if (sub) y = O.pdf.text(doc, y - 0.5, asc(sub), { muted: true, size: 7.5 }); y += 1.5; }
    if (!first) { y = O.pdf.text(doc, y, asc(BY[x.id].name), { bold: true, size: 15 }) + 1; y = O.pdf.text(doc, y, asc(x.period), { muted: true, size: 9 }) + 1; }
    if (x.view) { ['what', 'why', 'means'].forEach(function (k) { if (!x.view[k].length) return; need(9); y = O.pdf.text(doc, y, { what: x.view.answer ? 'The answer' : 'What happened', why: 'Why', means: 'What it means' }[k], { bold: true, size: 8.5, muted: true }) - 0.5; para(x.view[k].map(en).join(' '), { size: 9.5 }); y += 0.5; }); if (x.view.act.length && x.id !== 'health') { need(9); y = O.pdf.text(doc, y, 'What to do', { bold: true, size: 8.5, muted: true }) - 0.5; x.view.act.forEach(function (a, i) { para((i + 1) + '. ' + en(a.title) + ' (' + fmt.money(a.rm) + (a.per === 'month' ? ' a month' : '') + '). ' + en(a.why), { size: 9 }); }); } y += 3; }
    if (x.used) para(x.used.length ? 'Changes: ' + x.used.join(', ') : 'No changes set: both columns show today.', { size: 9 });
    if (x.kpis.length) { need(22); var cw = 186 / x.kpis.length; x.kpis.forEach(function (k, i) { var cx = 12 + i * cw; doc.setDrawColor(227, 230, 235); doc.roundedRect(cx, y - 2, cw - 2, 18, 1.5, 1.5, 'S'); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(95, 107, 122); doc.text(asc(k.l), cx + 2, y + 2); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(20, 24, 31); var t = asc(f(k.v, k.f)); while (t.length > 3 && doc.getTextWidth(t) > cw - 5) t = t.slice(0, -1); doc.text(t || '-', cx + 2, y + 7.5); if (k.sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(6); doc.setTextColor(95, 107, 122); doc.text(doc.splitTextToSize(asc(en(k.sub)), cw - 5).slice(0, 2), cx + 2, y + 11); } }); y += 22; }
    x.blocks.forEach(function (b) {
      var t = en(b.title), s = b.sub ? en(b.sub) : '';
      if (b.kind === 'chart') { var h = b.spec.type === 'hbars' ? Math.min(90, Math.max(8, b.spec.rows.length * 7)) : 52; if (b.spec.type === 'hbars' && !b.spec.rows.length) return; if (b.spec.type === 'hbars' && b.spec.rows.length > 24) b = { spec: Object.assign({}, b.spec, { rows: b.spec.rows.slice(0, 24) }) }; head(t, s, h + 6); y = pdfChart(doc, 12, y, 186, h, b.spec) + 3; }
      else if (b.kind === 'table') { if (!b.rows.length) return; head(t, s, 20); var rows = b.rows.map(function (r) { return r.map(function (v, j) { return asc(plainCell(v, b.cols[j])); }); }); if (b.foot) rows.push(b.foot.map(function (v, j) { return j ? (v == null || v === '' ? '' : asc(plainCell(v, b.cols[j]))) : v; })); y = pdfTable(doc, y + 2.5, b.cols.map(function (c, i) { return { label: asc(c.l), align: isNum(c.f) || c.f === 'v' ? 'right' : undefined }; }), rows, { boldLast: !!b.foot, bold: b.bold }) + 2; }
      else if (b.kind === 'parts') { head(t, s, 40); y = pdfTable(doc, y + 2.5, [{ label: 'Part', w: 34 }, { label: 'Score', w: 14, align: 'right' }, { label: 'Weight', w: 14, align: 'right' }, { label: 'Working', w: 124 }], b.parts.map(function (p) { return [p.name, p.score == null ? 'not known' : String(p.score), p.weight + '%', asc(en(p.text))]; })) + 2; }
      else if (b.kind === 'actions') { head(t, s, 14); b.list.slice(0, 8).forEach(function (a, i) { para((i + 1) + '. ' + en(a.title) + ' - ' + fmt.money(a.rm) + (a.per === 'month' ? ' a month' : ' once'), { bold: true, size: 9 }); y -= 0.8; para(en(a.why), { size: 8.5, muted: true }); }); y += 2; }
      else if (b.kind === 'list') { head(t, s, 8); b.rows.forEach(function (r) { para('- ' + (r.pill ? PILL[r.pill][0] + ': ' : '') + en(r.text) + (r.sub ? ' ' + en(r.sub) : ''), { size: 9 }); }); y += 2; }
      else if (b.kind === 'gaps') { if (!b.list.length) return; head(t, s, 8); b.list.forEach(function (g) { para('- ' + en(g.text), { size: 9 }); }); y += 2; }
      else if (b.kind === 'tests') { head(t, s, 30); y = pdfTable(doc, y + 2.5, [{ label: 'Test', w: 42 }, { label: 'Result', w: 18 }, { label: 'Working', w: 126 }], b.rows.map(function (q) { return [q.name, STATE[q.state][0], asc(en(q.text))]; })) + 2; }
      else if (b.kind === 'review') { head(t, s, 8); b.rows.forEach(function (r) { para('- ' + { done: 'Done', better: 'Better', open: 'Still open' }[r.state] + ': ' + en(r.title), { size: 9 }); }); y += 2; }
      else if (b.kind === 'payouts') { if (!b.list.length) return; head(t, 'What each site has paid, by the dates confirmed in Orbique', 16); y = pdfTable(doc, y + 2.5, [{ label: 'Site', w: 46 }, { label: 'Paid up to', w: 35 }, { label: 'Late', w: 35, align: 'right' }, { label: 'On the way', w: 35, align: 'right' }, { label: 'Not confirmed', w: 35, align: 'right' }], b.list.map(function (z) { return [U.platName(z.site), z.upto ? d.fmtY(z.upto) : 'not set', fmt.money(z.late), fmt.money(z.soon), fmt.money(z.unconfirmed)]; })) + 2; }
      else if (b.kind === 'heat') { head(t, s, Math.min(120, b.grid.length * 4 + 6)); var cw2 = 160 / 90; for (var i = 0; i < 90; i++) { var dx = d.add(b.from, i); if (i === 0 || d.day(dx) === 1) { doc.setFontSize(6); doc.setTextColor(95, 107, 122); doc.text(asc(d.fmt(dx)), 38 + i * cw2, y); } } y += 1.5; b.grid.forEach(function (g) { if (y > 280) { doc.addPage(); y = 18; } doc.setFontSize(6.5); doc.setTextColor(20, 24, 31); doc.text(asc(uname(g.unit)).slice(0, 18), 12, y + 2.4); g.cells.forEach(function (c, k) { var col = c === 'booked' ? rgb('brand') : c === 'blocked' ? rgb('prev2') : [240, 242, 245]; if (!c) return; doc.setFillColor(col[0], col[1], col[2]); doc.rect(38 + k * cw2, y, cw2 - 0.25, 3, 'F'); }); y += 3.8; }); y += 3; }
      else if (b.kind === 'text') { head(t, '', 8); para(en(b.text), { size: 9 }); }
    });
    (x.notes || []).forEach(function (n) { para(en(n), { muted: true, size: 7.5 }); });
    o.y = y; return o;
  }
  var DEFS = [['Income after site fees', 'What guests paid for the room and cleaning, less the booking sites’ fees, counted on the nights stayed. Tourism tax is not income.'], ['Running costs', 'Expenses recorded as running costs, plus rent and bills that are in the unit files but were not recorded (shown as estimates).'], ['Profit', 'Income after site fees less running costs. Purchases, deposits, loans and your own money are not in it.'], ['Break-even nights', 'Fixed costs divided by what one night leaves after site fees and per-night costs.'], ['Occupancy', 'Nights sold divided by nights on sale. Blocked nights are not on sale.'], ['Cash cases', 'Cautious: only the nights already booked. Expected: open nights sell as in the last two months. Strong: ten points more occupancy.'], ['Middle price', 'The median of the live competitors’ prices for a night. Only totals are used, never one listing.'], ['Score', 'Seven parts, each from 0 to 100, by weight. Targets are Orbique’s rules of thumb unless you changed them; they are not industry facts.']];
  function scorePDF(doc, s) { /* the ring on the first page */
    var cx = 32, cy = 60, R = 15, c = s.band ? rgb(BAND[s.band][1]) : [195, 201, 210]; function arc(a0, a1, col) { doc.setDrawColor(col[0], col[1], col[2]); doc.setLineWidth(3); var p = null; for (var a = a0; a <= a1 + 0.01; a += 3) { var q = [cx + R * Math.cos(a * Math.PI / 180), cy + R * Math.sin(a * Math.PI / 180)]; if (p) doc.line(p[0], p[1], q[0], q[1]); p = q; } doc.setLineWidth(0.2); }
    if (doc.setLineCap) doc.setLineCap('round'); arc(135, 405, [237, 240, 243]); if (s.total) arc(135, 135 + 270 * s.total / 100, c); if (doc.setLineCap) doc.setLineCap('butt');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(20, 24, 31); doc.text(s.total == null ? '-' : String(s.total), cx, cy + 2, { align: 'center' }); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(95, 107, 122); doc.text('out of 100', cx, cy + 7, { align: 'center' });
  }
  HR.makePDF = function (id) { /* -> Promise<{doc, name}> (also used by the tests) */
    var E = engine();
    if (id !== 'master') { var x = build(id); return O.pdf.start(asc(BY[id].name), asc(x.period)).then(function (o) { pdfDoc(o, x, true); return { doc: o.doc, name: base(BY[id].name) + '.pdf' }; }); }
    var keep = { period: st.period, kase: st.kase, bud: st.bud }; st.kase = 'expected'; st.period = 'focus'; st.bud = E.budgets[E.focus] ? E.focus : null; var all; try { all = TOP.filter(function (t) { return t.id !== 'pack' && (t.id !== 'budget' || E.budgets[budMonth(E)]); }).map(function (t) { return build(t.id); }); } finally { st.bud = keep.bud; st.period = keep.period; st.kase = keep.kase; }
    return O.pdf.start('Business review', monthLabel(E.focus)).then(function (o) {
      var doc = o.doc, s = E.score(E.focus), v = all[0].view; scorePDF(doc, s);
      var y = 46, W = 140; y = O.pdf.text(doc, y, s.band ? 'Business health: ' + BAND[s.band][0].toLowerCase() : 'Business health', { bold: true, size: 14, x: 58, width: W }) + 1; v.what.concat(v.means).forEach(function (t) { y = O.pdf.text(doc, y, asc(en(t)), { size: 9.5, x: 58, width: W }); });
      y = O.pdf.text(doc, y, asc('Records are ' + Math.round(E.complete * 100) + '% complete. Page 2 onwards shows each report; the last page lists what is missing and what each figure means.'), { size: 8, muted: true, x: 58, width: W });
      o.y = Math.max(y, 84); all[0].blocks = all[0].blocks.filter(function (b) { return b.kind !== 'gaps'; }); all.forEach(function (x) { x.blocks = x.blocks.filter(function (b) { return !b.people; }); }); /* the full review can go to a bank or partner: no guest names in it */ var vw = all[0].view; all[0].view = null; pdfDoc(o, all[0], true); all[0].view = vw;
      all.slice(1).forEach(function (x) { doc.addPage(); o.y = 20; if (x.id === 'whatif') x.used = x.used || []; pdfDoc(o, x); });
      doc.addPage(); var z = 20; z = O.pdf.text(doc, z, 'What is missing and what the figures mean', { bold: true, size: 15 }) + 2; if (E.gaps.length) { E.gaps.forEach(function (g) { z = O.pdf.text(doc, z, asc('- ' + en(g.text)), { size: 9 }); }); z += 4; }
      DEFS.forEach(function (q) { z = O.pdf.text(doc, z, asc(q[0]), { bold: true, size: 9 }) - 0.6; z = O.pdf.text(doc, z, asc(q[1]), { size: 9 }) + 0.8; });
      return { doc: doc, name: base('business-review') + '.pdf' };
    });
  };
  function pdf(id) { if (!O.can('reports.export')) return; HR.makePDF(id).then(function (r) { return O.pdf.save(r.doc, r.name); }).catch(function (e) { if (!/jspdf missing/.test(e && e.message)) { console.error(e); U.toast('The PDF could not be made. Please try again.', 'bad'); } }); }
})();
