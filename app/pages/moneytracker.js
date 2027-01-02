/* Revenue & Expenses: the money tracker around the Expenses page (page id 'expenses', so links and permissions stay).
   Tabs: Money (enter what came in and went out each day; what should be left; how much of the coming costs it covers),
   Payouts (what each booking site still has to send, when it should reach the bank, one tap when it arrives), Rent and
   bank details (one card per unit, read from and saved to its unit file) and Expenses (app/pages/expenses.js).

   Who: people with the finance records (O.finItems.allowed(): account owners unless an owner switches it on for others);
   the bank cards also need the unit files (O.unitFile.allowed()). Everyone else sees the plain Expenses page.
   Where: money in = finance records of kind 'income' (or 'payout' for a booking site); money out = ordinary expenses;
   settings.track {from, opening}, settings.payoutDays / payoutHold / paidUpto / payoutAlert. Bank details are only ever in
   table unit_files. Sums: api/_lib/shared/moneytrack.cjs and finhealth.cjs; the owner's alert: api/_lib/payout-alert.js.
   docs/notes/money-tracker.md. O.moneyTracker: can(), render(root, ctx), tabs(id), wireTabs(root, ctx). */
(function () {
  var O = window.O, D = O.data, d = O.d, U = O.ui, esc = O.esc, fmt = O.fmt, FI = O.finItems, MT = O.moneytrack, FH = O.finhealth, UD = O.unitdue;
  var T = O.moneyTracker = {}, st = { tab: 'money', horizon: 'd30', dir: 'in', f: {}, days: 10, show: {}, site: '' }, ctxNow = null;
  function UF() { return O.unitFile && O.unitFile.allowed() ? O.unitFile : null; }

  O.css('moneytracker', `
.mt-tabs{margin-bottom:14px;max-width:100%;overflow-x:auto;scrollbar-width:none;} .mt-tabs .seg{flex-wrap:nowrap;} .mt-tabs button{white-space:nowrap;}
.mt{display:flex;flex-direction:column;gap:14px;} .mt .kpis{margin-bottom:0;}
.mt-hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);}
.mt-hero > div{padding:18px 20px;min-width:0;} .mt-hero > div + div{border-left:1px solid var(--border);}
.mt-hero .lb{font-size:12.5px;font-weight:700;color:var(--text-2);display:flex;align-items:center;gap:8px;flex-wrap:wrap;} .mt-hero .lb .select{width:auto;margin-left:auto;}
.mt-hero .big{font-family:var(--font-head);font-weight:800;font-size:36px;line-height:1.1;margin:8px 0 4px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;} .mt .neg{color:var(--bad);}
.mt-sum{display:flex;flex-wrap:wrap;gap:4px 18px;font-size:13px;color:var(--text-2);margin-top:8px;} .mt-sum b{color:var(--text);font-variant-numeric:tabular-nums;}
.mt-bar{display:flex;height:16px;border-radius:8px;background:var(--surface-2);border:1px solid var(--border);overflow:hidden;margin:12px 0 9px;} .mt-bar i{display:block;height:100%;} .mt-bar .a{background:var(--brand-strong);} .mt-bar .b{background:repeating-linear-gradient(135deg,var(--brand-strong) 0 4px,var(--brand-soft) 4px 8px);}
.mt-key{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12.5px;color:var(--text-2);} .mt-key i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px;} .mt-key .a{background:var(--brand-strong);} .mt-key .b{background:repeating-linear-gradient(135deg,var(--brand-strong) 0 3px,var(--brand-soft) 3px 6px);}
.mt-say{margin-top:11px;font-size:13.5px;line-height:1.5;font-weight:600;}
.mt-two{display:grid;grid-template-columns:minmax(300px,380px) minmax(0,1fr);gap:14px;align-items:start;} .mt-col{display:flex;flex-direction:column;gap:14px;min-width:0;}
.mt-dir{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:12px;} .mt-dir button{min-height:42px;border:1px solid var(--border);border-radius:9px;background:var(--surface);font:inherit;font-weight:700;font-size:13.5px;color:var(--text-2);cursor:pointer;} .mt-dir button.on{background:var(--brand-soft);border-color:var(--brand-strong);color:var(--brand-text);}
.mt-form .form-grid{gap:10px;} .mt-form .full{grid-column:1/-1;} .mt-form .amt{font-size:20px;font-weight:800;font-family:var(--font-head);} .mt-form .hint{font-size:12px;color:var(--muted);line-height:1.4;}
.mt-row{display:flex;gap:12px;align-items:center;padding:10px 16px;border-top:1px solid var(--border);font-size:13px;} .mt-row:first-child{border-top:none;} .mt-row .grow{flex:1;min-width:0;} .mt-row .grow b{overflow-wrap:anywhere;} .mt-row .dt{width:74px;flex:none;font-weight:700;font-variant-numeric:tabular-nums;} .mt-row .dt small{display:block;font-weight:600;font-size:11px;color:var(--muted);} .mt-row .s{font-size:12px;color:var(--muted);margin-top:1px;} .mt-row .a{font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums;text-align:right;}
button.mt-row{width:100%;background:none;border-left:none;border-right:none;border-bottom:none;font:inherit;font-size:13px;color:inherit;text-align:left;cursor:pointer;} button.mt-row:hover{background:var(--surface-2);}
.mt-day{display:flex;align-items:baseline;gap:10px;padding:10px 16px 8px;background:var(--surface-2);border-top:1px solid var(--border);font-size:12.5px;} .mt-day b{font-size:13px;} .mt-day .r{margin-left:auto;color:var(--text-2);font-variant-numeric:tabular-nums;text-align:right;} .mt-day + .mt-row{border-top:none;}
.mt .in{color:var(--ok);} .mt-foot{padding:11px 16px;border-top:1px solid var(--border);display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:12.5px;color:var(--text-2);}
.mt-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:14px;}
.mt-site .top{display:flex;align-items:center;gap:8px;padding:13px 16px 0;} .mt-site .top .pill{margin-left:auto;} .mt-site .v{font-family:var(--font-head);font-weight:800;font-size:23px;padding:8px 16px 0;font-variant-numeric:tabular-nums;} .mt-site .w{padding:2px 16px 12px;font-size:12.5px;color:var(--text-2);line-height:1.45;} .mt-site .mt-foot .btn{margin-left:auto;}
.mt-bank{display:flex;flex-direction:column;} .mt-bank .top{display:flex;align-items:flex-start;gap:10px;padding:14px 16px 0;} .mt-bank .top h3{font-size:16px;font-weight:800;} .mt-bank .top .pill{margin-left:auto;flex:none;}
.mt-bank .rent{display:flex;align-items:baseline;gap:8px;padding:8px 16px 12px;flex-wrap:wrap;} .mt-bank .rent b{font-family:var(--font-head);font-weight:800;font-size:23px;font-variant-numeric:tabular-nums;} .mt-bank .rent span{font-size:12.5px;color:var(--text-2);}
.mt-bank dl{margin:0;padding:10px 16px;border-top:1px solid var(--border);display:grid;grid-template-columns:auto minmax(0,1fr);gap:7px 14px;font-size:13px;flex:1;align-content:start;} .mt-bank dt{color:var(--muted);} .mt-bank dd{margin:0;text-align:right;font-weight:600;overflow-wrap:anywhere;} .mt-bank dd .btn{margin-left:4px;} .mt-bank .no{font-variant-numeric:tabular-nums;letter-spacing:.03em;}
.mt-bank .none{padding:14px 16px;border-top:1px solid var(--border);font-size:13px;color:var(--text-2);flex:1;line-height:1.45;}
.mt-acts{display:flex;gap:8px;flex-wrap:wrap;padding:11px 16px;border-top:1px solid var(--border);}
@media (max-width:980px){.mt-two,.mt-hero{grid-template-columns:minmax(0,1fr);} .mt-hero > div + div{border-left:none;border-top:1px solid var(--border);}}
@media (max-width:560px){.mt-hero .big{font-size:31px;} .mt-hero > div{padding:16px;} .mt-row.act{flex-wrap:wrap;} .mt-row.act .btns{flex-basis:100%;padding-left:86px;} .mt-form .form-grid{grid-template-columns:repeat(2,minmax(0,1fr));} .mt .btn,.mt .select{min-height:40px;}}
`);

  var TABS = [['money', 'Money'], ['payouts', 'Payouts'], ['bank', 'Rent and bank details'], ['expenses', 'Expenses']];
  function shown(id) { return id !== 'bank' || !!UF(); }
  T.can = function () { return !!(FI && FI.allowed()); };
  T.tabs = function (id) { return '<div class="mt-tabs">' + U.seg(TABS.filter(function (t) { return shown(t[0]); }), id, 'data-mt-tab') + '</div>'; };
  T.wireTabs = function (root, ctx) { var h = O.$('.mt-tabs', root); if (h) h.addEventListener('click', function (e) { var b = e.target.closest('[data-mt-tab]'); if (b && b.dataset.mtTab !== st.tab) { st.tab = b.dataset.mtTab; ctx.rerender(); window.scrollTo(0, 0); } }); var on = h && O.$('button.on', h); if (on && h.scrollWidth > h.clientWidth) h.scrollLeft = Math.max(0, on.offsetLeft - 40); };

  function money(n) { return fmt.money(n, { dp: Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2 }); }
  function amt(v) { var n = parseFloat(String(v || '').replace(/[,\s]/g, '').replace(/^[^\d.\-]+/, '')); return isFinite(n) ? Math.round(n * 100) / 100 : null; }
  function tpl(t, v) { return esc(O.tpl(t, v)); }
  function oops(e) { U.toast(FI.errorText(e), 'bad'); }
  function save(fn, done) { return FI.saveSettings(fn).then(function () { U.toast('Saved'); if (done) done(); }, oops); }
  function E() { return O.healthReports.engine(); }
  function unitName(k) { var g = k && E().unit[k]; return g ? g.short : ''; }
  function unitOf(pid) { var p = D.propById[pid]; return p ? p.unitNo || p.short || p.name : ''; }
  function pctText(x) { return x == null ? '–' : Math.floor(x * 100 + 1e-9) + '%'; }
  function when(x) { var n = d.diff(D.TODAY, x); return n === 0 ? O.tr('today') : n === 1 ? O.tr('tomorrow') : n === -1 ? O.tr('yesterday') : n < 0 ? O.tpl('{n} days ago', { n: -n }) : O.tpl('in {n} days', { n: n }); }
  function start() { return (FI.settings().track || {}).from || d.monthStart(D.TODAY); }
  function until() { var t = D.TODAY; return st.horizon === 'month' ? d.monthEnd(t) : st.horizon === 'next' ? d.monthEnd(d.addMonths(d.monthStart(t), 1)) : d.add(t, st.horizon === 'd60' ? 59 : 29); }
  function calc() {
    var e = E(), to = until(), X = e.raw;
    return MT.track({ today: D.TODAY, from: start(), opening: (FI.settings().track || {}).opening, until: to, items: X.items, expenses: X.expenses, bookings: X.bookings, dues: e.dues(to), arrivals: e.payoutsAhead(90) });
  }
  function busy() { var u = UF(), b = u && u.state(); return !FI.state().loaded || (b && !b.loaded && !b.error); }

  /* ------------------------------------------------------------------ the page */
  T.render = function (root, ctx) {
    ctxNow = ctx; var p = (ctx.fresh && ctx.params) || {};
    if (ctx.fresh) { if (p.tab) st.tab = p.tab; else if (p.person || p.cls || p.claim || p.from || p.preset || typeof p.q === 'string') st.tab = 'expenses'; else st.tab = 'money'; }
    if (!TABS.some(function (t) { return t[0] === st.tab; }) || !shown(st.tab)) st.tab = 'money';
    if (st.tab === 'expenses') return false;
    FI.load(); if (UF()) UF().load().catch(function () {});
    ctx.setActions(O.curSwitchHTML() + (st.tab === 'money' ? '<button type="button" class="btn btn-ghost" data-mt="csv">' + O.icon('download') + 'Export CSV</button>' : st.tab === 'payouts' ? '<button type="button" class="btn btn-ghost" data-mt="dates">' + O.icon('calendar') + 'Payment dates</button>' : ''));
    O.curSwitchWire(ctx.actionsEl); ctx.actionsEl.onclick = click;
    var s = FI.state(), body = !s.loaded && s.error ? U.empty(s.error, '⚠️', '<button type="button" class="btn btn-ghost" data-mt="retry">Try again</button>') : busy() ? '<div class="card"><div class="card-body muted">Loading…</div></div>' : st.tab === 'money' ? moneyTab() : st.tab === 'payouts' ? payoutsTab() : bankTab();
    var ds = O.$('#tb-desc'); if (ds) ds.textContent = O.tr('What came in, what went out, what is left and what is on its way');
    root.innerHTML = T.tabs(st.tab) + '<div class="mt">' + body + '</div>';
    T.wireTabs(root, ctx); var h = O.$('.mt', root); h.addEventListener('click', click); h.addEventListener('change', change);
    var f = O.$('.mt-form', root); if (f) { f.addEventListener('submit', function (e) { e.preventDefault(); submit(); }); f.addEventListener('input', function (e) { if (e.target.dataset.k) st.f[e.target.dataset.k] = e.target.value; }); }
    return true;
  };
  function again() { if (O.state.page === 'expenses' && ctxNow) ctxNow.rerender(); }
  O.on('finitems', function () { if (O._started && O.state.page === 'expenses' && T.can()) hold(); });
  O.on('unitfiles', function () { if (O._started && O.state.page === 'expenses' && T.can() && st.tab !== 'expenses') hold(); });
  /* a record saved elsewhere must not redraw the field being typed in */
  function hold() { if (st.tab === 'expenses') return; var a = document.activeElement; if (a && a.closest && a.closest('.mt-form') && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && O.$('.mt-hero')) { a.addEventListener('blur', function () { setTimeout(again, 150); }, { once: true }); return; } again(); }

  /* ------------------------------------------------------------------ Money */
  function moneyTab() {
    var t = calc(), can = FI.canEdit();
    var say = t.need <= 0 ? O.tr('Nothing is due in this time. Rent and bills come from the unit files, other fixed costs from last month’s expenses.')
      : t.short ? O.tpl('On {date} the money no longer covers what is due, even with the payouts expected by then. {gap} is missing by {end}.', { date: d.fmt(t.short.date), gap: money(t.gap || -t.short.v), end: d.fmt(t.until) })
      : t.cover >= 1 ? O.tr('The money you should have already covers everything due in this time.') : O.tr('With the payouts on the way, everything due in this time is covered.');
    if (t.short && !t.gap) say = O.tpl('On {date} the money is {gap} short for what is due. Later payouts make up for it by {end}.', { date: d.fmt(t.short.date), gap: money(-t.low.v), end: d.fmt(t.until) });
    var a = Math.min(1, t.cover || 0), b = Math.max(0, Math.min(1, t.coverWith || 0) - a);
    var hero = '<div class="card mt-hero"><div><div class="lb">Money you should have left</div><div class="big' + (t.left < 0 ? ' neg' : '') + '" data-left>' + money(t.left) + '</div><div class="small muted">' + tpl('From what you entered since {date}, not your bank balance', { date: d.fmtY(t.from) }) + '</div><div class="mt-sum">' + (t.opening ? '<span>Started with <b>' + money(t.opening) + '</b></span>' : '') + '<span>Came in <b>' + money(t.in) + '</b></span><span>Went out <b>' + money(t.out) + '</b></span></div>' + (can ? '<button type="button" class="btn btn-ghost btn-sm" style="margin-top:12px" data-mt="start">Change the starting day</button>' : '') + '</div>' +
      '<div><div class="lb"><label for="mt-hz">How much of the coming costs it covers</label><select class="select" id="mt-hz" data-hz>' + [['month', 'Rest of this month'], ['d30', 'Next 30 days'], ['d60', 'Next 60 days'], ['next', 'To the end of next month']].map(function (x) { return '<option value="' + x[0] + '"' + (st.horizon === x[0] ? ' selected' : '') + '>' + esc(O.tr(x[1])) + '</option>'; }).join('') + '</select></div><div class="big" data-cover>' + pctText(t.cover) + '</div><div class="small muted">' + tpl('{x} is due by {date}', { x: money(t.need), date: d.fmt(t.until) }) + '</div>' +
      '<div class="mt-bar" role="img" aria-label="' + tpl('{a} covered now, {b} with the payouts on the way', { a: pctText(t.cover), b: pctText(t.coverWith) }) + '"><i class="a" style="width:' + (a * 100) + '%"></i><i class="b" style="width:' + (b * 100) + '%"></i></div><div class="mt-key"><span><i class="a"></i>' + tpl('Covered now: {p}', { p: pctText(t.cover) }) + '</span><span><i class="b"></i>' + tpl('With {x} of payouts on the way: {p}', { x: money(t.arriving), p: pctText(t.coverWith) }) + '</span></div>' +
      '<div class="mt-say' + (t.short ? ' neg' : '') + '">' + esc(say) + '</div>' + (t.perDay ? '<div class="small muted" style="margin-top:3px">' + tpl('That is {x} more to bring in each day until then.', { x: money(t.perDay) }) + '</div>' : '') + '</div></div>';
    return hero + '<div class="mt-two"><div class="mt-col">' + (can ? form() : '') + '</div><div class="mt-col">' + checkCard() + costsCard(t) + '</div></div>' + ledger(t);
  }

  var OTHER_IN = 'other';
  function srcs() { return U.channelsInUse().filter(function (c) { return c !== 'direct'; }).map(function (c) { return [c, U.platName(c)]; }).concat([['direct', O.tr('Direct guest')], [OTHER_IN, O.tr('Other income')]]); }
  function types(sel) { var g = O.exptypes ? O.exptypes.grouped(D.expenseTypes, D.expenseSetup) : [{ cat: { name: '' }, types: D.expenseTypes }]; return '<option value="">' + esc(O.tr('Choose a type')) + '</option>' + g.filter(function (x) { return x.types.length; }).map(function (x) { var o = x.types.filter(function (t) { return t !== 'Others'; }).map(function (t) { return '<option value="' + esc(t) + '"' + (t === sel ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join(''); return g.length > 1 && o ? '<optgroup label="' + esc(x.cat.name) + '">' + o + '</optgroup>' : o; }).join('') + '<option value="Others"' + (sel === 'Others' ? ' selected' : '') + '>Others</option>'; }
  function form() {
    var f = st.f, out = st.dir === 'out', l = srcs(); if (!f.date) f.date = D.TODAY; if (!f.src) f.src = l[0][0];
    if (out && !O.can('expenses.record')) out = false;
    var fl = function (id, t, h, full) { return '<div class="field' + (full ? ' full' : '') + '"><label for="mt-' + id + '">' + esc(t) + '</label>' + h + '</div>'; };
    var hint = out ? '' : f.src === 'direct' ? 'Stays you mark as paid in Bookings are added here by themselves. Enter only other money from a guest.' : f.src === OTHER_IN ? '' : 'Saved as a payout and matched with the stays it is for.';
    return '<form class="card mt-form" novalidate autocomplete="off"><div class="card-head"><h3>Enter money</h3></div><div class="card-body"><div class="mt-dir"><button type="button" data-dir="in" class="' + (out ? '' : 'on') + '" aria-pressed="' + !out + '">Money in</button><button type="button" data-dir="out" class="' + (out ? 'on' : '') + '" aria-pressed="' + out + '">Money out</button></div><div class="form-grid">' +
      fl('amount', O.tpl('Amount ({cur})', { cur: fmt.cur() }), '<input id="mt-amount" class="input amt" data-k="amount" inputmode="decimal" placeholder="0.00" value="' + esc(f.amount || '') + '">') + fl('date', 'Date', '<input id="mt-date" type="date" class="input" data-k="date" max="' + D.TODAY + '" value="' + esc(f.date) + '">') +
      (out ? fl('type', 'What for', '<select id="mt-type" class="select" data-k="type">' + types(f.type) + '</select>') : fl('src', 'Where from', '<select id="mt-src" class="select" data-k="src">' + l.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === f.src ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select>')) +
      (out || f.src === 'direct' || f.src === OTHER_IN ? fl('unit', 'Unit', '<select id="mt-unit" class="select" data-k="unit">' + U.propOptions(f.unit || '', { all: 'General / company' }) + '</select>') : '') +
      fl('note', out && f.type === 'Others' ? 'What was it?' : 'Note (optional)', '<input id="mt-note" class="input" data-k="note" maxlength="120" value="' + esc(f.note || '') + '">', out || f.src === 'direct' || f.src === OTHER_IN) + '</div>' + (hint ? '<div class="hint" style="margin-top:9px">' + esc(O.tr(hint)) + '</div>' : '') +
      '<button type="submit" class="btn btn-primary" style="width:100%;margin-top:12px">' + (out ? 'Save money out' : 'Save money in') + '</button>' + (out ? '<button type="button" class="btn btn-quiet btn-sm" style="width:100%;margin-top:6px" data-mt="more">Add a receipt or a claim in Expenses</button>' : '') + '</div></form>';
  }
  function begin() { /* the first entry fixes the starting day, so the sum does not start again at zero next month */
    if ((FI.settings().track || {}).from) return Promise.resolve(); var day = d.monthStart(D.TODAY);
    return FI.saveSettings(function (x) { if (!x.track || !x.track.from) x.track = Object.assign({}, x.track, { from: day }); });
  }
  function submit() {
    var f = st.f, a = amt(f.amount), out = st.dir === 'out'; if (st.saving) return;
    if (!(a > 0)) { U.toast('Enter the amount', 'bad'); O.$('#mt-amount').focus(); return; }
    if (!f.date || f.date > D.TODAY) { U.toast('Choose a date up to today', 'bad'); return; }
    if (f.date < start()) U.toast(O.tpl('This is before {date}, so it is saved but not counted in the money left.', { date: d.fmt(start()) }));
    var clear = function () { st.f = { date: f.date, src: f.src }; }, note = String(f.note || '').trim();
    if (out) {
      if (!f.type) { U.toast('Choose what it was for', 'bad'); O.$('#mt-type').focus(); return; }
      if (f.type === 'Others' && !note) { U.toast('Say what it was for', 'bad'); O.$('#mt-note').focus(); return; }
      var v = O.state.viewer, M = D.payMethods || [], e = { id: O.uid('EX'), date: f.date, propertyId: f.unit || null, type: f.type, costClass: O.exptypes ? O.exptypes.info(D.expenseSetup, f.type).cls : 'opex', amount: a, paidBy: v, method: M.indexOf('Bank transfer') >= 0 ? 'Bank transfer' : M[0], receipt: false, files: [], note: f.type === 'Others' ? '' : note, recordedBy: v, createdAt: D.NOW };
      if (f.type === 'Others') e.otherType = note;
      begin().catch(function () {}); clear(); D.expenses.unshift(e); U.toast(O.tpl('{x} saved as money out', { x: money(a) })); O.emit('data', { type: 'expense', id: e.id }); return;
    }
    st.saving = true; var end = function () { st.saving = false; };
    if (f.src === 'direct' || f.src === OTHER_IN) {
      begin().then(function () { return FI.save({ kind: 'income', source: f.src, date: f.date, amount: a, title: note, unit: f.unit || null, cur: O.viewCur() }); }).then(function () { end(); clear(); U.toast(O.tpl('{x} saved as money in', { x: money(a) })); again(); }, function (x) { end(); oops(x); }); return;
    }
    /* a payout: tie it to its stays when that is clear, else let the owner tick them */
    var open = E().payouts.open.filter(function (s) { return s.site === f.src && s.in <= f.date; }), g = O.payoutread.suggest({ site: f.src, date: f.date, amount: a }, open), pre = { site: f.src, date: f.date, amount: a, desc: O.payoutread.clean(note), stays: g.ids.map(function (id) { return { id: id, amount: null }; }), cur: O.viewCur() };
    if (g.how !== 'fit') { begin().then(function () { end(); clear(); again(); O.payouts.edit(null, pre); }, function (x) { end(); oops(x); }); return; }
    begin().then(function () { return FI.save(Object.assign({ kind: 'payout' }, pre)); }).then(function () { end(); clear(); var s = open.filter(function (x) { return x.id === g.ids[0]; })[0]; U.toast(O.tpl('{x} saved and matched with {who}', { x: money(a), who: s && s.guest ? s.guest : g.ids.length })); again(); }, function (x) { end(); oops(x); });
  }

  function costName(x) { return x.title || (x.kind === 'rent' ? O.tr('Rent') : x.type ? O.tr(x.type.charAt(0).toUpperCase() + x.type.slice(1)) : O.tr('Cost')); }
  function costsCard(t) {
    var n = st.show.costs ? 400 : 7, l = t.costs; if (!l.length) return '<div class="card"><div class="card-head"><h3>Costs coming up</h3></div><div class="card-body">' + U.empty('Nothing is due in this time.', '✓') + '</div></div>';
    return '<div class="card"><div class="card-head"><div><h3>Costs coming up</h3><div class="sub">' + tpl('{x} by {date}', { x: money(t.need), date: d.fmt(t.until) }) + '</div></div></div><div>' + l.slice(0, n).map(function (x) {
      return '<div class="mt-row"><span class="dt">' + esc(d.fmt(x.date)) + '</span><span class="grow"><b>' + esc(costName(x)) + '</b><div class="s">' + esc([x.unit ? unitName(x.unit) : x.party || O.tr('General / company'), x.kind === 'claim' ? O.tr('claim to pay back') : x.guess ? O.tr('not recorded yet this month') : x.late ? O.tr('overdue') : ''].filter(Boolean).join(' · ')) + '</div></span>' + (x.ok ? U.pill('Covered', 'ok') : U.pill('Not covered yet', 'warn')) + '<span class="a">' + money(x.amount) + '</span></div>'; }).join('') + '</div>' + (l.length > n || st.show.costs ? '<div class="mt-foot"><button type="button" class="btn btn-quiet btn-sm" data-show="costs">' + (st.show.costs ? 'Show fewer' : tpl('Show all {n}', { n: l.length })) + '</button></div>' : '') + '</div>';
  }

  var KIND = { income: 'Income', payout: 'Payout', direct: 'Direct stay, marked as paid', ownerin: 'Money you put in', ownerout: 'Money you took out', deposit: 'Deposit you paid', receivable: 'Money owed to you', loan: 'Loan', held: 'Guest deposit you hold' };
  function moveText(m) {
    if (m.kind === 'expense') { var e = D.expenses.filter(function (x) { return x.id === m.id; })[0] || {}; return [e.type === 'Others' && e.otherType ? e.otherType : m.expense.type, [unitOf(e.propertyId), e.note].filter(Boolean).join(' · ')]; }
    if (m.kind === 'direct') return [m.booking.guest || O.tr('Guest'), [O.tr(KIND.direct), unitOf(m.booking.unit)].filter(Boolean).join(' · ')];
    var i = m.item; if (m.kind === 'payout') return [O.tpl('{site} payout', { site: U.platName(i.site) }), (i.stays || []).map(function (s) { var b = D.bookings.filter(function (x) { return x.id === s.id; })[0]; return b && b.guest ? b.guest.name : ''; }).filter(Boolean).slice(0, 3).join(', ') || i.desc || O.tr('not matched with a stay')];
    if (m.kind === 'income') return [i.title || O.tr(i.source === 'direct' ? 'Direct guest' : 'Other income'), [i.title ? O.tr(i.source === 'direct' ? 'Direct guest' : 'Other income') : '', unitOf(i.unit)].filter(Boolean).join(' · ')];
    return [i.title || O.tr(KIND[m.kind]), [i.title ? O.tr(KIND[m.kind]) : '', i.party, m.part ? O.tr(m.amount > 0 ? 'came back' : 'paid back') : ''].filter(Boolean).join(' · ')];
  }
  function ledger(t) {
    var l = t.days.slice(0, st.days);
    return '<div class="card"><div class="card-head"><div><h3>Day by day</h3><div class="sub">' + tpl('Since {date}', { date: d.fmtY(t.from) }) + '</div></div></div>' + (l.length ? l.map(function (x) {
      return '<div class="mt-day"><b>' + esc(d.dowName(x.date) + ' ' + d.fmt(x.date)) + '</b><span class="r">' + (x.in ? '<span class="in">+' + money(x.in) + '</span> ' : '') + (x.out ? '<span>−' + money(x.out) + '</span> ' : '') + '· ' + tpl('left {x}', { x: money(x.close) }) + '</span></div>' + x.list.map(function (m) { var w = moveText(m); return '<button type="button" class="mt-row" data-move="' + esc(m.kind + ':' + m.id) + '"><span class="grow"><b>' + esc(w[0]) + '</b>' + (w[1] ? '<div class="s">' + esc(w[1]) + '</div>' : '') + '</span><span class="a' + (m.amount > 0 ? ' in' : '') + '">' + (m.amount > 0 ? '+' : '−') + money(Math.abs(m.amount)) + '</span></button>'; }).join(''); }).join('') : '<div class="card-body">' + U.empty('Nothing entered yet. Enter today’s money in or out to start.', '📒') + '</div>') + (t.days.length > l.length ? '<div class="mt-foot"><button type="button" class="btn btn-quiet btn-sm" data-show="days">Show more days</button></div>' : '') + '</div>';
  }
  function openMove(k) {
    var i = k.indexOf(':'), kind = k.slice(0, i), id = k.slice(i + 1), it = FI.list().filter(function (x) { return x.id === id; })[0];
    if (kind === 'expense') { var e = D.expenses.filter(function (x) { return x.id === id; })[0]; if (e) O.go('expenses', { tab: 'expenses', from: e.date, to: e.date }); }
    else if (kind === 'direct') O.go('bookings', { bookingId: id });
    else if (it && FI.canEdit()) { if (kind === 'payout') O.payouts.edit(it); else if (kind === 'income') editIncome(it); else FI.edit(kind, it); }
  }
  function editIncome(it) {
    U.modal({ title: 'Money in', body: '<div class="form-grid"><div class="field"><label for="mi-a">' + tpl('Amount ({cur})', { cur: fmt.cur() }) + '</label><input id="mi-a" class="input" inputmode="decimal" value="' + it.amount + '"></div><div class="field"><label for="mi-d">Date</label><input id="mi-d" type="date" class="input" max="' + D.TODAY + '" value="' + esc(it.date) + '"></div><div class="field"><label for="mi-s">Where from</label><select id="mi-s" class="select">' + [['direct', 'Direct guest'], ['other', 'Other income']].map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === it.source ? ' selected' : '') + '>' + esc(O.tr(x[1])) + '</option>'; }).join('') + '</select></div><div class="field"><label for="mi-u">Unit</label><select id="mi-u" class="select">' + U.propOptions(it.unit || '', { all: 'General / company' }) + '</select></div><div class="field full" style="grid-column:1/-1"><label for="mi-n">Note (optional)</label><input id="mi-n" class="input" maxlength="120" value="' + esc(it.title || '') + '"></div></div>',
      actions: [{ label: 'Delete', onClick: function (close) { U.confirm('Delete this entry?', 'Delete', 'danger').then(function (ok) { if (ok) FI.remove(it.id).then(function () { close(); U.toast('Deleted'); }, oops); }); return false; } }, { label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) {
        var v = function (x) { return O.$('#mi-' + x, el).value.trim(); }, a = amt(v('a')); if (!(a > 0)) { U.toast('Enter the amount', 'bad'); return false; } if (!v('d') || v('d') > D.TODAY) { U.toast('Choose a date up to today', 'bad'); return false; }
        FI.save(Object.assign({}, it, { amount: a, date: v('d'), source: v('s'), unit: v('u') || null, title: v('n') })).then(function () { close(); U.toast('Saved'); }, oops); return false; } }] });
  }
  function startModal() {
    var k = FI.settings().track || {};
    U.modal({ title: 'Where the count starts', body: '<div class="note" style="margin-bottom:12px">Money in and out is added up from this day on. Choose the day you begin entering everything.</div><div class="form-grid"><div class="field"><label for="ms-d">Count from</label><input id="ms-d" type="date" class="input" max="' + D.TODAY + '" value="' + start() + '"></div><div class="field"><label for="ms-o">' + tpl('Money kept from before, optional ({cur})', { cur: fmt.cur() }) + '</label><input id="ms-o" class="input" inputmode="decimal" placeholder="0" value="' + (k.opening || '') + '"></div></div>',
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) { var day = O.$('#ms-d', el).value, o = O.$('#ms-o', el).value.trim(), n = o ? amt(o) : 0; if (!day || day > D.TODAY) { U.toast('Choose a date up to today', 'bad'); return false; } if (n == null) { U.toast('Enter a number, or leave it empty', 'bad'); return false; } save(function (x) { x.track = { from: day }; if (n) x.track.opening = n; }, again); } }] });
  }
  function csv() {
    var t = calc(), rows = [['Date', 'Kind', 'What', 'Details', 'Money in', 'Money out', 'Left']], run = t.left, c = function (s) { return /^[=+@\-]/.test(s) ? "'" + s : s; };
    t.moves.forEach(function (m) { var w = moveText(m); rows.push([m.date, m.kind === 'expense' ? 'Expense' : KIND[m.kind] || m.kind, c(String(w[0] || '')), c(String(w[1] || '')), m.amount > 0 ? m.amount.toFixed(2) : '', m.amount < 0 ? (-m.amount).toFixed(2) : '', run.toFixed(2)]); run = Math.round((run - m.amount) * 100) / 100; });
    rows.push([t.from, 'Started with', '', '', '', '', t.opening.toFixed(2)]); O.downloadCSV('Revenue-and-expenses-' + t.from + '-to-' + D.TODAY + '.csv', rows);
  }

  /* ------------------------------------------------------------------ Payouts */
  function groups(f) { return MT.groups(E().payoutsAhead(90).filter(f)); }
  function guests(g) { var n = g.stays.map(function (s) { return s.guest || s.id; }); return n.slice(0, 2).join(', ') + (n.length > 2 ? ' +' + (n.length - 2) : ''); }
  function ruleText(c) {
    var r = FH.payoutRule(FI.settings(), c), n = +r[1] || 0, D7 = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var t = r[0] === 'week' ? O.tpl('Pays every {day}', { day: O.tr(D7[n % 7]) }) : r[0] === 'month' ? O.tpl('Pays on day {n} of the month after check-out', { n: n }) : O.tpl(r[0] === 'in' ? 'Pays {days} after check-in' : 'Pays {days} after check-out', { days: O.tr(fmt.plural(n, 'day')) });
    return t + (r[2] ? ', ' + O.tpl('then {days} at the bank', { days: O.tr(fmt.plural(r[2], 'working day')) }) : '');
  }
  /* "has it arrived?": the payouts whose day has passed, newest first */
  function checkCard() {
    var l = groups(function (x) { return x.state === 'check'; }).reverse(), n = st.show.check ? 400 : 4, can = FI.canEdit(); if (!l.length) return soonCard();
    return (st.tab === 'money' ? soonCard() : '') + '<div class="card"><div class="card-head"><div><h3>Has this arrived?</h3><div class="sub">' + tpl('{x} should have reached your bank by now', { x: money(l.reduce(function (s, g) { return s + g.amount; }, 0)) }) + '</div></div></div><div>' + l.slice(0, n).map(function (g) { return '<div class="mt-row act"><span class="dt">' + esc(d.fmt(g.date)) + '<small>' + esc(when(g.date)) + '</small></span><span class="grow">' + U.plat(g.site) + '<div class="s">' + esc(guests(g)) + '</div></span><span class="a">' + money(g.amount) + '</span>' + (can ? '<span class="btns"><button type="button" class="btn btn-ghost btn-xs" data-got="' + esc(g.key) + '">It arrived</button></span>' : '') + '</div>'; }).join('') + '</div><div class="mt-foot">' + (l.length > n || st.show.check ? '<button type="button" class="btn btn-quiet btn-sm" data-show="check">' + (st.show.check ? 'Show fewer' : tpl('Show all {n}', { n: l.length })) + '</button>' : '') + (can ? '<button type="button" class="btn btn-quiet btn-sm" data-mt="older">Older ones were already paid</button>' : '') + '</div></div>';
  }
  function soonCard() {
    if (st.tab !== 'money') return '';
    var l = groups(function (x) { return x.state === 'coming' && x.due <= d.add(D.TODAY, 30); }).slice(0, 4);
    return '<div class="card"><div class="card-head"><h3>Payouts on the way</h3><button type="button" class="btn btn-quiet btn-sm" data-tab="payouts">See all</button></div><div>' + (l.length ? l.map(row).join('') : '<div class="card-body">' + U.empty('No payouts are expected in the next 30 days.') + '</div>') + '</div></div>';
  }
  function row(g) { var near = d.diff(D.TODAY, g.date) <= 3; return '<div class="mt-row"><span class="dt">' + esc(d.fmt(g.date)) + '<small>' + esc(when(g.date)) + '</small></span><span class="grow">' + U.plat(g.site) + '<div class="s">' + esc(guests(g) + (g.est ? ' · ' + O.tr('estimated date') : '')) + '</div></span>' + (near ? U.pill('Next 3 days', 'info') : '') + '<span class="a">' + money(g.amount) + '</span></div>'; }
  function payoutsTab() {
    var all = E().payoutsAhead(90), S = FI.settings(), can = FI.canEdit(), T0 = D.TODAY, sum = function (f) { return all.filter(f).reduce(function (s, x) { return s + x.amount; }, 0); }, coming = function (n) { return function (x) { return x.state === 'coming' && x.due <= d.add(T0, n); }; };
    var held = sum(function (x) { return x.state === 'hold'; }), sites = U.channelsInUse().filter(function (c) { return c !== 'direct'; }), K = MT.alertDays(S);
    var k = U.kpis([{ label: 'Next 3 days', value: money(sum(coming(3))), sub: fmt.plural(groups(coming(3)).length, 'payout'), hl: true }, { label: 'Next 7 days', value: money(sum(coming(7))), sub: fmt.plural(groups(coming(7)).length, 'payout') }, { label: 'Next 30 days', value: money(sum(coming(30))), sub: fmt.plural(groups(coming(30)).length, 'payout') }, { label: 'Should have arrived', value: money(sum(function (x) { return x.state === 'check'; })), sub: 'check your bank' }].concat(held ? [{ label: 'On hold', value: money(held), sub: 'no date yet' }] : []));
    var cards = '<div class="mt-grid">' + sites.map(function (c) {
      var mine = all.filter(function (x) { return x.site === c; }), on = !!(S.payoutHold || {})[c], g = MT.groups(mine.filter(function (x) { return x.state === 'coming'; })), tot = mine.filter(function (x) { return x.state !== 'check' && (on || x.in <= T0); }).reduce(function (s, x) { return s + x.amount; }, 0), late = mine.filter(function (x) { return x.state === 'check'; }).reduce(function (s, x) { return s + x.amount; }, 0);
      return '<div class="card mt-site"><div class="top">' + U.plat(c) + (on ? U.pill('On hold', 'warn') : (S.payoutDays || {})[c] ? '' : U.pill('Estimate', 'neutral')) + '</div><div class="v">' + money(tot) + '</div><div class="w">' + esc(O.tr(on ? 'held back for stays already finished' : 'for stays that have started, still to come')) + '<br>' + (on ? esc(O.tr('This site is holding your payouts.')) : g.length ? tpl('Next: {x} on {date}', { x: money(g[0].amount), date: d.fmt(g[0].date) }) : esc(O.tr('No payout expected in the next 90 days'))) + (late ? '<br>' + tpl('{x} should have arrived', { x: money(late) }) : '') + '</div><div class="mt-foot"><span>' + esc(ruleText(c)) + '</span>' + (can ? '<button type="button" class="btn btn-quiet btn-xs" data-mt="dates">Change</button>' : '') + '</div></div>'; }).join('') + '</div>';
    var l = MT.groups(all.filter(function (x) { return x.state === 'coming'; })), n = st.show.all ? 400 : 12;
    var list = '<div class="card"><div class="card-head"><div><h3>When the money should arrive</h3><div class="sub">Worked out from your bookings and each site’s payment dates, for the next 90 days</div></div>' + (can ? '<div class="row-flex wrap"><button type="button" class="btn btn-ghost btn-sm" data-mt="read">Read a statement</button><button type="button" class="btn btn-primary btn-sm" data-mt="addpay">' + O.icon('plus') + 'Add a payout</button></div>' : '') + '</div><div>' + (l.length ? l.slice(0, n).map(row).join('') : U.empty('No payouts are expected in the next 90 days.')) + '</div>' + (l.length > n || st.show.all ? '<div class="mt-foot"><button type="button" class="btn btn-quiet btn-sm" data-show="all">' + (st.show.all ? 'Show fewer' : tpl('Show all {n}', { n: l.length })) + '</button></div>' : '') + '</div>';
    var al = '<div class="card"><div class="card-body row-flex wrap" style="gap:10px"><span class="grow"><b>Payout alert</b><div class="small muted">Every morning at 9, in the bell and on the phone. Only account owners get it.</div></span><select class="select" style="width:auto" data-alert aria-label="Payout alert"' + (can ? '' : ' disabled') + '>' + [[0, 'Off'], [1, 'Payouts up to tomorrow'], [3, 'Payouts in the next 3 days'], [7, 'Payouts in the next 7 days']].map(function (x) { return '<option value="' + x[0] + '"' + (K === x[0] ? ' selected' : '') + '>' + esc(O.tr(x[1])) + '</option>'; }).join('') + '</select></div></div>';
    return k + checkCard() + cards + list + al;
  }
  function gotIt(key) {
    var g = groups(function (x) { return x.state === 'check'; }).filter(function (x) { return x.key === key; })[0]; if (!g) return;
    begin().then(function () { O.payouts.edit(null, { site: g.site, date: g.date, amount: g.amount, stays: g.stays.map(function (s) { return { id: s.id, amount: null }; }), cur: O.viewCur() }); }, oops);
  }
  /* before the tracker: money that came before the count started is not entered one by one */
  function olderModal() {
    var l = E().payoutsAhead(90).filter(function (x) { return x.state === 'check'; }), by = {}; l.forEach(function (x) { var b = by[x.site] || (by[x.site] = { n: 0, a: 0 }); b.n++; b.a += x.amount; });
    U.modal({ title: 'Older ones were already paid', body: '<div class="note" style="margin-bottom:12px">Choose the sites that have paid everything up to a day. Those stays stop showing as waiting. Nothing is added to your money left.</div>' + Object.keys(by).map(function (c) { return '<label class="row-flex" style="padding:7px 0;gap:10px"><input type="checkbox" data-c="' + c + '"><span class="grow">' + U.plat(c) + '<div class="small muted">' + tpl('{n} stays, {x}', { n: by[c].n, x: money(by[c].a) }) + '</div></span></label>'; }).join('') + '<div class="field" style="margin-top:10px"><label for="mo-d">Paid for all stays that checked out up to</label><input id="mo-d" type="date" class="input" style="width:170px" max="' + D.TODAY + '" value="' + d.add(start(), -1) + '"></div>',
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) { var day = O.$('#mo-d', el).value, c = O.$$('[data-c]:checked', el).map(function (x) { return x.dataset.c; }); if (!c.length) { U.toast('Choose at least one site', 'bad'); return false; } if (!day || day > D.TODAY) { U.toast('Choose a date up to today', 'bad'); return false; } save(function (x) { x.paidUpto = x.paidUpto || {}; c.forEach(function (k) { if (!x.paidUpto[k] || x.paidUpto[k] < day) x.paidUpto[k] = day; }); }); } }] });
  }

  /* ------------------------------------------------------------------ Rent and bank details */
  function cards() { /* one per physical unit: of two records of one unit, the one whose file has the rent or the bank */
    var e = E(), by = {}, out = [];
    D.properties.filter(function (p) { return !p.archived && O.inCur(p); }).forEach(function (p) { var k = e.unitKeyOf[p.id] || p.id, f = UF().get(p.id) || {}, w = ((f.owner || {}).accountNo ? 2 : 0) + ((f.lease || {}).rent ? 1 : 0), c = { p: p, k: k, f: f, w: w }; if (!by[k]) { by[k] = c; out.push(k); } else if (w > by[k].w) by[k] = c; });
    return out.map(function (k) { var c = by[k], L = c.f.lease || {}; c.L = L; c.o = c.f.owner || {}; c.rent = +L.rent || 0; c.next = UD.nextRent(L, D.TODAY); c.paid = !!(L.paidUntil && L.paidUntil >= d.monthStart(D.TODAY)) || (c.rent > 0 && E().rentPaid(k)); return c; }).sort(function (a, b) { return (a.rent ? 0 : 1) - (b.rent ? 0 : 1) || (a.paid ? 1 : 0) - (b.paid ? 1 : 0) || String((a.next || {}).date || '9').localeCompare(String((b.next || {}).date || '9')) || a.p.name.localeCompare(b.p.name); });
  }
  function monthDays() { return d.diff(d.monthStart(D.TODAY), d.monthEnd(D.TODAY)) + 1; }
  function bankTab() {
    var l = cards(), R = l.filter(function (c) { return c.rent; }), tot = R.reduce(function (s, c) { return s + c.rent; }, 0), due = R.filter(function (c) { return !c.paid; }), miss = l.filter(function (c) { return !c.o.accountNo; }).length, u = UF().state(), can = FI.canEdit();
    if (!u.loaded) return U.empty(u.error || 'The unit files could not be loaded. Please try again.', '⚠️', '<button type="button" class="btn btn-ghost" data-mt="retry">Try again</button>');
    return U.kpis([{ label: 'Rent each month', value: money(tot), sub: fmt.plural(R.length, 'unit'), hl: true }, { label: 'Rent per day', value: money(Math.round(tot / monthDays() * 100) / 100), sub: 'to set aside this month' }, { label: 'Still to pay this month', value: money(due.reduce(function (s, c) { return s + c.rent; }, 0)), sub: fmt.plural(due.length, 'unit') }, { label: 'Without bank details', value: fmt.num(miss), sub: miss ? 'add them on the card' : 'all filled in' }]) +
      '<div class="mt-grid">' + l.map(function (c) {
        var o = c.o, show = st.show['acc' + c.p.id], n = c.next, pill = !c.rent ? '' : c.paid ? U.pill('Paid this month', 'ok') : !n ? U.pill('No due day', 'neutral') : n.overdue ? U.pill(O.tpl('Overdue since {date}', { date: d.fmt(n.date) }), 'bad') : U.pill(O.tpl('Due {date}', { date: d.fmt(n.date) }), d.diff(D.TODAY, n.date) <= 7 ? 'warn' : 'neutral');
        var rows = [['Bank', o.bank], ['Account name', o.holder], ['Account number', o.accountNo, 1], ['SWIFT', o.swift], ['Reference', o.payRef]].filter(function (x) { return x[1]; });
        return '<div class="card mt-bank" data-unit="' + esc(c.p.id) + '"><div class="top"><div><h3>' + esc(c.p.unitNo || c.p.short || c.p.name) + '</h3><div class="small muted">' + esc([c.p.owner, c.L.method].filter(Boolean).join(' · ') || c.p.name) + '</div></div>' + pill + '</div><div class="rent">' + (c.rent ? '<b>' + money(c.rent) + '</b><span>' + tpl('a month · {x} a day', { x: money(Math.round(c.rent / monthDays() * 100) / 100) }) + '</span>' : '<span>No rent in the unit file yet</span>') + '</div>' +
          (rows.length ? '<dl>' + rows.map(function (x) { return '<dt>' + esc(O.tr(x[0])) + '</dt><dd' + (x[2] ? ' class="no"' : '') + '>' + esc(x[2] && !show ? UD.mask(x[1]) : x[1]) + (x[2] ? '<button type="button" class="btn btn-quiet btn-xs" data-b="show">' + (show ? 'Hide' : 'Show') + '</button><button type="button" class="btn btn-quiet btn-xs" data-b="copyno">Copy</button>' : '') + '</dd>'; }).join('') + '</dl>' : '<div class="none">No bank details yet. Add the account the rent goes to.</div>') +
          '<div class="mt-acts">' + (o.accountNo ? '<button type="button" class="btn btn-ghost btn-sm" data-b="copyall">' + O.icon('copy') + 'Copy all</button>' : '') + (can && c.rent && n && !c.paid && d.diff(D.TODAY, n.date) <= 31 ? '<button type="button" class="btn btn-primary btn-sm" data-b="paid">Mark paid</button>' : '') + (can ? '<button type="button" class="btn btn-quiet btn-sm" data-b="edit">' + (rows.length ? 'Edit' : 'Add bank details') + '</button>' : '') + '</div></div>'; }).join('') + '</div><div class="small muted">Kept in each unit’s file. Only people who can open unit files see these cards.</div>';
  }
  function bankClick(b, pid) {
    var c = cards().filter(function (x) { return x.p.id === pid; })[0]; if (!c) return; var o = c.o, a = b.dataset.b;
    if (a === 'show') { st.show['acc' + pid] = !st.show['acc' + pid]; again(); }
    else if (a === 'copyno') U.copy(String(o.accountNo).replace(/[\s-]/g, ''), O.tr('account number'));
    else if (a === 'copyall') U.copy([O.tpl('Rent {unit}', { unit: c.p.unitNo || c.p.name }), o.bank, o.holder, o.accountNo, o.swift ? 'SWIFT ' + o.swift : '', c.rent ? money(c.rent) : '', o.payRef ? O.tpl('Reference: {x}', { x: o.payRef }) : ''].filter(Boolean).join('\n'), O.tr('bank details'));
    else if (a === 'paid') {
      var n = c.next; U.confirm(O.tpl('Mark {x} rent for {unit} as paid? It is also recorded as an expense.', { x: money(c.rent), unit: c.p.unitNo || c.p.name }), O.tr('Mark paid')).then(function (ok) { if (!ok) return; begin().catch(function () {}); UF().markPaid(pid, { key: 'rent:' + pid, propertyId: pid, kind: 'rent', title: 'Rent to the owner', date: n.date, amount: c.rent }).then(function () { U.toast('Marked as paid'); }, function (e) { U.toast(e && e.message || 'Something went wrong. Please try again.', 'bad'); }); });
    } else if (a === 'edit') bankEdit(c);
  }
  function bankEdit(c) {
    var o = c.o, L = c.L, f = function (id, t, v, more) { return '<div class="field"><label for="mb-' + id + '">' + esc(t) + '</label><input id="mb-' + id + '" class="input" autocomplete="off" value="' + esc(v == null ? '' : v) + '"' + (more || ' maxlength="80"') + '></div>'; };
    U.modal({ title: O.tpl('Rent and bank details: {unit}', { unit: c.p.unitNo || c.p.name }), sub: 'Saved in the unit file', body: '<div class="form-grid">' + f('rent', O.tpl('Rent a month ({cur})', { cur: fmt.cur() }), L.rent, ' inputmode="decimal"') + f('day', 'Due on day of the month', L.dueDay, ' type="number" min="1" max="31"') + f('bank', 'Bank', o.bank) + f('holder', 'Account name', o.holder) + f('acc', 'Account number', o.accountNo, ' maxlength="40" inputmode="numeric"') + f('swift', 'SWIFT', o.swift, ' maxlength="20"') + f('ref', 'Payment reference', o.payRef) + '</div>',
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) {
        var v = function (x) { return O.$('#mb-' + x, el).value.trim(); }, rent = v('rent') ? amt(v('rent')) : null, day = v('day') ? +v('day') : null; if (v('rent') && !(rent > 0)) { U.toast('Enter the rent as a number', 'bad'); return false; } if (day != null && !(day >= 1 && day <= 31 && day % 1 === 0)) { U.toast('Choose a day from 1 to 31', 'bad'); return false; }
        var cur = UF().get(c.p.id) || {}, next = Object.assign({}, cur), lease = Object.assign({}, cur.lease), ow = Object.assign({}, cur.owner); if (rent) lease.rent = rent; else delete lease.rent; if (day) lease.dueDay = day; else delete lease.dueDay;
        [['bank', 'bank'], ['holder', 'holder'], ['acc', 'accountNo'], ['swift', 'swift'], ['ref', 'payRef']].forEach(function (x) { if (v(x[0])) ow[x[1]] = v(x[0]); else delete ow[x[1]]; });
        next.lease = UD.restartRent(cur.lease, lease, D.TODAY); next.owner = ow; UF().save(c.p.id, next).then(function () { close(); U.toast('Saved'); }, function (e) { U.toast(e && e.message || 'Something went wrong. Please try again.', 'bad'); }); return false; } }] });
  }

  /* ------------------------------------------------------------------ clicks */
  function click(e) {
    var t = e.target.closest('button'); if (!t) return; var m = t.dataset.mt;
    if (t.dataset.dir) { st.dir = t.dataset.dir; again(); var a = O.$('#mt-amount'); if (a) a.focus({ preventScroll: true }); }
    else if (t.dataset.tab) { st.tab = t.dataset.tab; again(); window.scrollTo(0, 0); }
    else if (t.dataset.show) { if (t.dataset.show === 'days') st.days += 20; else st.show[t.dataset.show] = !st.show[t.dataset.show]; again(); }
    else if (t.dataset.move) openMove(t.dataset.move);
    else if (t.dataset.got) gotIt(t.dataset.got);
    else if (t.dataset.b) bankClick(t, t.closest('[data-unit]').dataset.unit);
    else if (m === 'start') startModal(); else if (m === 'csv') csv(); else if (m === 'dates') O.healthReports.payoutDates(); else if (m === 'older') olderModal();
    else if (m === 'addpay') begin().then(function () { O.payouts.edit(); }, oops); else if (m === 'read') O.payouts.read();
    else if (m === 'more') { st.tab = 'expenses'; again(); window.scrollTo(0, 0); } else if (m === 'retry') { FI.load(true); if (UF()) UF().load(true).catch(function () {}); }
  }
  function change(e) {
    var t = e.target; if (t.dataset.hz != null) { st.horizon = t.value; again(); }
    else if (t.dataset.alert != null) { var n = +t.value; save(function (x) { x.payoutAlert = n; }); }
    else if (t.dataset.k === 'src' || t.dataset.k === 'type') { st.f[t.dataset.k] = t.value; var id = t.id; again(); var x = document.getElementById(id); if (x) x.focus(); }
  }
})();
