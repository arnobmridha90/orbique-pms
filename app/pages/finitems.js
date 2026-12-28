/* Finance records for the business health reports: deposits paid, other money owed to the business, money it owes, loans,
   guest deposits held, the owner's money in and out and bank balances, plus one 'settings' record (targets, when each
   booking site pays, how far each site has paid, last month's advice), and the payouts booking sites sent ('payout':
   app/pages/payouts.js) and one budget per month ('budget': app/pages/monthbudget.js). Shown and edited in Reports
   (app/pages/healthreports.js); the rules are in api/_lib/shared/finhealth.cjs; notes in docs/notes/business-health.md.

   Who: people with "See business health reports" (O.can('reports.finance')): account owners, and anyone an owner switches
   it on for. The database enforces the same rule (finance_can, supabase/migrations/0037_finance_items.sql).
   Where: never in D (which every member reads).
     signed in:       table finance_items, one row per record, with the member's own session (row level security)
     local test copy: this browser's storage (O.store 'finItems'), with sample records

   O.finItems: allowed(), load(force), state(), list(), settings(), save(item), remove(id), saveSettings(fn), edit(kind, item),
   seedDemo() (app/server/auth.js). Emits 'finitems'. */
(function () {
  var O = window.O, D = O.data, d = O.d, U = O.ui, esc = O.esc, fmt = O.fmt;
  var FI = O.finItems = {}, STALE_MS = 5 * 60e3, S = fresh(), queue = Promise.resolve();
  function fresh() { return { org: null, rows: {}, loaded: false, loading: null, error: null, at: 0 }; }
  function live() { return !!(O.auth && O.auth.enabled && O.auth.enabled() && O.auth.orgId && O.auth.orgId()); }
  function sb() { return O.auth.supabase(); }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function check() { var k = live() ? O.auth.orgId() : 'local'; if (S.org !== k) { S = fresh(); S.org = k; } }
  function plain(e) {
    var m = (e && (e.message || e.msg)) || '';
    if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) return 'Orbique could not be reached. Check your connection and try again.';
    if (e && (e.code === '42501' || /row-level security|permission denied/i.test(m))) return 'Your access does not include the finance records.';
    return e && e.shown ? m : 'Something went wrong. Please try again.';
  }
  function fail(msg) { var e = new Error(msg); e.shown = true; return e; }
  FI.errorText = plain;
  FI.allowed = function () { return O.can('reports.finance'); };
  FI.canEdit = function () { return FI.allowed() && !(live() && O.auth.readOnly && O.auth.readOnly()); };
  FI.state = function () { check(); return { loaded: S.loaded, loading: !!S.loading, error: S.error }; };
  FI.list = function () { check(); return Object.keys(S.rows).filter(function (k) { return k !== 'settings'; }).map(function (k) { return S.rows[k].data; }); };
  FI.settings = function () { check(); return (S.rows.settings && S.rows.settings.data) || {}; };

  FI.load = function (force) {
    check();
    if (!FI.allowed()) return Promise.resolve();
    if (S.loading) return S.loading;
    if (!force && S.at && Date.now() - S.at < (S.loaded ? STALE_MS : 60e3)) return Promise.resolve();
    var key = S.org;
    S.loading = (live() ? sb().from('finance_items').select('id, data, updated_at').eq('org_id', O.auth.orgId()).limit(5000).then(function (r) {
      if (r.error) throw r.error;
      var out = {}; (r.data || []).forEach(function (x) { out[x.id] = { data: Object.assign({}, x.data, { id: x.id }), at: x.updated_at }; }); return out;
    }) : Promise.resolve(local())).then(function (rows) { if (S.org !== key) return; S.rows = rows; S.loaded = true; S.error = null; S.at = Date.now(); S.loading = null; O.emit('finitems'); },
      function (e) { if (S.org !== key) return; S.loading = null; S.at = Date.now(); S.error = plain(e); O.emit('finitems'); });
    return S.loading;
  };
  function local() {
    var all = O.store.get('finItems', null);
    if (!all || typeof all !== 'object') { all = {}; demo(D.STORY || D.TODAY).forEach(function (x) { all[x.id] = { data: x, at: D.NOW }; }); O.store.set('finItems', all); }
    return clone(all);
  }

  /* one save after another; a record changed by someone else since it was loaded is not overwritten */
  function serial(fn) { var run = queue.then(fn, fn); queue = run.then(function () {}, function () {}); return run; }
  function put(id, data) {
    check();
    if (!FI.canEdit()) return Promise.reject(fail(FI.allowed() ? 'This workspace is paused, so nothing can be changed right now.' : 'Your access does not include the finance records.'));
    data = clone(data); data.id = id;
    if (!live()) { S.rows[id] = { data: data, at: D.NOW }; O.store.set('finItems', S.rows); O.emit('finitems'); return Promise.resolve(data); }
    var key = S.org, known = S.rows[id] && S.rows[id].at, t = sb().from('finance_items');
    var q = known ? t.update({ data: data }).eq('org_id', key).eq('id', id).eq('updated_at', known) : t.insert({ org_id: key, id: id, data: data });
    return q.select('data, updated_at').then(function (r) {
      if (S.org !== key) throw fail('You switched workspace, so this was not saved.');
      if (r.error && r.error.code !== '23505') throw r.error;
      var row = r.error ? null : (r.data || [])[0];
      if (!row) return FI.load(true).then(function () { var e = fail('Someone else changed this record just now. It has been reloaded: please make your change again.'); e.conflict = true; throw e; });
      S.rows[id] = { data: Object.assign({}, row.data, { id: id }), at: row.updated_at }; O.emit('finitems'); return S.rows[id].data;
    });
  }
  FI.save = function (item) {
    var id = item.id || O.uid('FI'), x = clone(item);
    if (!x.createdAt) { x.createdAt = D.NOW; x.createdBy = O.state.viewer; } x.updatedBy = O.state.viewer;
    return serial(function () { return put(id, x); });
  };
  /* several new records in one go (payouts read from a statement): all or none */
  FI.addMany = function (list) {
    var v = O.state.viewer, rows = list.map(function (x) { x = clone(x); x.id = O.uid('FI'); x.createdAt = D.NOW; x.createdBy = x.updatedBy = v; return x; });
    return serial(function () {
      check(); if (!FI.canEdit()) throw fail(FI.allowed() ? 'This workspace is paused, so nothing can be changed right now.' : 'Your access does not include the finance records.');
      if (!live()) { rows.forEach(function (x) { S.rows[x.id] = { data: x, at: D.NOW }; }); O.store.set('finItems', S.rows); O.emit('finitems'); return rows; }
      var key = S.org; return sb().from('finance_items').insert(rows.map(function (x) { return { org_id: key, id: x.id, data: x }; })).select('id, data, updated_at').then(function (r) {
        if (r.error) throw r.error; if (S.org !== key) return rows; (r.data || []).forEach(function (x) { S.rows[x.id] = { data: Object.assign({}, x.data, { id: x.id }), at: x.updated_at }; }); O.emit('finitems'); return rows;
      });
    });
  };
  FI.remove = function (id) {
    return serial(function () {
      check(); if (!FI.canEdit()) throw fail('Your access does not include the finance records.');
      if (!live()) { delete S.rows[id]; O.store.set('finItems', S.rows); O.emit('finitems'); return true; }
      return sb().from('finance_items').delete().eq('org_id', S.org).eq('id', id).then(function (r) { if (r.error) throw r.error; delete S.rows[id]; O.emit('finitems'); return true; });
    });
  };
  /* fn changes a copy of the settings; if someone else saved meanwhile it runs again on theirs */
  FI.saveSettings = function (fn) {
    function go() { var s = clone(FI.settings()); fn(s); return put('settings', s); }
    return serial(function () { return go().catch(function (e) { if (e && e.conflict) return go(); throw e; }); });
  };

  /* ---------------- the forms ---------------- */
  var KINDS = FI.KINDS = {
    deposit: { name: 'Deposit you paid', add: 'Add a deposit', what: 'What is it for?', hint: ['Security deposit', 'Utility deposit', 'Internet deposit', 'Access card deposit'], party: 'Paid to', date: 'Paid on', due: 'Expected back on', help: 'Money that should come back, such as a rent or internet deposit. It is not counted as a cost. Rent and utility deposits already in a unit file are included by themselves.' },
    receivable: { name: 'Money owed to you', add: 'Add money owed to you', what: 'What is it for?', party: 'Who owes it?', date: 'Since', due: 'Due on', help: 'For example a damage claim, a refund on its way or a partner’s share. Unpaid direct stays and booking-site payouts are already counted from the bookings.' },
    payable: { name: 'Money you owe', add: 'Add money you owe', what: 'What is it for?', party: 'Who do you owe?', date: 'Since', due: 'Due on', help: 'A supplier, contractor or tax payment you have not paid yet. Rent and bills in the unit files are already counted. Record it in Expenses when you pay it.' },
    loan: { name: 'Loan', add: 'Add a loan', what: 'What is it for?', party: 'Who lent it?', date: 'Received on', due: 'Paid off by', help: 'The part you repay is not a cost. Record interest in Expenses.' },
    held: { name: 'Guest deposit you hold', add: 'Add a guest deposit', what: 'Which stay or guest?', party: 'Guest', date: 'Received on', due: 'Give back on', help: 'Guest deposits are not income: you owe them back until the stay is over.' },
    ownerin: { name: 'Money you put in', add: 'Add money you put in', what: 'Note', party: 'From', date: 'Date', help: 'Your own or a partner’s money put into the business. It is not income.' },
    ownerout: { name: 'Money you took out', add: 'Add money you took out', what: 'Note', party: 'To', date: 'Date', help: 'Money taken out for yourself or a partner. It is not a cost.' },
    payout: { name: 'Payout', add: 'Add a payout' }, /* its form: app/pages/payouts.js */
    balance: { name: 'Bank balance', add: 'Add the bank balance', date: 'Balance on', help: 'What the business account shows today. The cash forecast starts from the newest one.' }
  };
  function money(n) { return fmt.money(n, { dp: Math.round(n) === n ? 0 : 2 }); }
  function amountOf(v) { var n = parseFloat(String(v || '').replace(/,/g, '')); return isFinite(n) ? Math.round(n * 100) / 100 : null; }
  FI.edit = function (kind, item) {
    var K = KINDS[kind], isNew = !item, x = clone(item) || { kind: kind, date: D.TODAY, parts: [] }, open = O.finhealth.remaining(x), parts = kind === 'balance' || /^owner/.test(kind) ? false : true;
    var f = function (id, label, html, full) { return '<div class="field' + (full ? ' full' : '') + '"><label for="fi-' + id + '">' + esc(label) + '</label>' + html + '</div>'; };
    var inp = function (id, v, more) { return '<input id="fi-' + id + '" class="input" value="' + esc(v == null ? '' : v) + '"' + (more || '') + '>'; };
    var body = '<div class="note" style="margin-bottom:12px">' + esc(K.help) + '</div><div class="form-grid">' +
      f('amount', O.tpl('Amount ({cur})', { cur: fmt.cur() }), inp('amount', x.amount, ' inputmode="decimal" placeholder="0.00"')) + f('date', K.date, inp('date', x.date, ' type="date" max="' + D.TODAY + '"')) +
      (K.what ? f('title', K.what, inp('title', x.title, ' maxlength="80"' + (K.hint ? ' list="fi-hint"' : '')) + (K.hint ? '<datalist id="fi-hint">' + K.hint.map(function (h) { return '<option value="' + esc(O.tr(h)) + '">'; }).join('') + '</datalist>' : '')) : '') +
      (K.party ? f('party', K.party, inp('party', x.party, ' maxlength="80"')) : '') +
      (parts ? f('unit', 'Unit', '<select id="fi-unit" class="select">' + U.propOptions(x.unit || '', { all: 'No unit' }) + '</select>') + f('due', K.due, inp('due', x.due, ' type="date"')) : '') +
      (kind === 'loan' ? f('monthly', O.tpl('Monthly repayment ({cur})', { cur: fmt.cur() }), inp('monthly', x.monthly, ' inputmode="decimal"')) + f('day', 'Day of the month', inp('day', x.day, ' type="number" min="1" max="31"')) : '') +
      (parts && !isNew ? f('status', 'Status', '<select id="fi-status" class="select">' + statuses(kind).map(function (s) { return '<option value="' + s[0] + '"' + ((x.status || 'open') === s[0] ? ' selected' : '') + '>' + esc(s[1]) + '</option>'; }).join('') + '</select>') : '') + '</div>' +
      (kind === 'deposit' && !isNew ? '<label class="fi-lost" hidden style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:13px"><input type="checkbox" id="fi-exp" checked> <span>Record what was lost as an expense</span></label>' : '') +
      (parts && !isNew ? '<div style="margin-top:14px"><div class="label" style="margin-bottom:6px">' + (kind === 'payable' || kind === 'loan' || kind === 'held' ? 'Paid so far' : 'Received so far') + '</div>' + ((x.parts || []).map(function (p, i) { return '<div class="row-flex" style="padding:4px 0;font-size:13px"><span class="grow">' + esc(d.fmtY(p.date)) + '</span><b class="num">' + money(p.amount) + '</b><button type="button" class="btn btn-ghost btn-xs" data-rm="' + i + '" aria-label="Remove">×</button></div>'; }).join('') || '<div class="small muted">Nothing yet</div>') +
        (open > 0 ? '<div class="row-flex wrap" style="margin-top:8px"><input id="fi-padd" class="input" style="width:120px" inputmode="decimal" placeholder="' + esc(money(open)) + '" aria-label="Amount"><input id="fi-pdate" type="date" class="input" style="width:150px" value="' + D.TODAY + '" aria-label="Date"></div>' : '') + '</div>' : '');
    var acts = [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) { submit(close, el); return false; } }];
    if (!isNew) acts.unshift({ label: 'Delete', kind: 'ghost', onClick: function (close) { U.confirm('Delete this record? It leaves every report.', 'Delete', 'danger').then(function (ok) { if (ok) FI.remove(x.id).then(function () { close(); U.toast('Deleted'); }, function (e) { U.toast(plain(e), 'bad'); }); }); return false; } });
    U.modal({ title: isNew ? K.add : K.name, body: body, actions: acts, onOpen: function (el) {
      el.addEventListener('click', function (e) { var b = e.target.closest('[data-rm]'); if (b) { x.parts.splice(+b.dataset.rm, 1); b.parentNode.remove(); } });
      var s = O.$('#fi-status', el), l = O.$('.fi-lost', el); function paint() { if (l) { l.hidden = !(s && s.value === 'lost' && item.status !== 'lost'); } } if (s) { s.onchange = paint; paint(); }
    } });
    function submit(close, el) {
      var v = function (id) { var n = O.$('#fi-' + id, el); return n ? n.value.trim() : ''; }, amt = amountOf(v('amount'));
      if (amt == null || (kind !== 'balance' && amt <= 0)) { U.toast('Enter the amount', 'bad'); return; }
      if (!v('date')) { U.toast('Choose the date', 'bad'); return; }
      if (parts && !v('title')) { U.toast('Say what it is for', 'bad'); return; }
      x.amount = amt; x.date = v('date'); x.cur = x.cur || O.viewCur();
      if (K.what) x.title = v('title'); if (K.party) x.party = v('party');
      if (parts) { x.unit = v('unit') || null; x.due = v('due') || null; if (!isNew) x.status = v('status'); }
      if (kind === 'loan') { x.monthly = amountOf(v('monthly')); x.day = +v('day') || null; }
      var add = amountOf(v('padd')); if (add > 0) x.parts = (x.parts || []).concat([{ amount: add, date: v('pdate') || D.TODAY }]);
      var paid = (x.parts || []).reduce(function (s, p) { return s + p.amount; }, 0);
      if (paid > amt + 0.005) { U.toast('The payments add up to more than the amount', 'bad'); return; }
      var lost = kind === 'deposit' && !isNew && x.status === 'lost' && item.status !== 'lost', left = Math.round((amt - paid) * 100) / 100, box = O.$('#fi-exp', el);
      if (parts && !isNew && paid >= amt - 0.005 && x.status !== 'lost') x.status = 'done';
      FI.save(x).then(function (saved) {
        if (lost && left > 0 && box && box.checked) lostExpense(saved, left);
        close(); U.toast('Saved');
      }, function (e) { U.toast(plain(e), 'bad'); if (e && e.conflict) close(); });
    }
  };
  function statuses(kind) {
    return kind === 'deposit' ? [['open', 'Held by them'], ['requested', 'Asked for it back'], ['done', 'Returned'], ['lost', 'Lost']]
      : kind === 'receivable' ? [['open', 'Not received'], ['requested', 'Reminder sent'], ['done', 'Received'], ['lost', 'Written off']] : [['open', 'Not paid'], ['done', kind === 'held' ? 'Given back' : 'Paid']];
  }
  FI.statusText = function (kind, s) { return (statuses(kind).filter(function (x) { return x[0] === (s || 'open'); })[0] || statuses(kind)[0])[1]; };
  /* a deposit that does not come back is a cost on the day it is lost */
  function lostExpense(it, left) {
    var key = 'fin:' + it.id; if (D.expenses.some(function (e) { return e.sourceKey === key; })) return;
    var types = D.expenseTypes || [], v = O.state.viewer;
    D.expenses.unshift({ id: O.uid('EX'), date: D.TODAY, propertyId: it.unit || null, type: types.indexOf('Others') >= 0 ? 'Others' : types[types.length - 1] || 'Others', costClass: 'opex', costKind: 'variable', amount: left, cur: it.unit ? undefined : it.cur, paidBy: v, method: (D.payMethods || [])[0], receipt: false, receiptImg: null, receiptName: '', note: O.tpl('Deposit not returned: {what}', { what: it.title }), recordedBy: v, createdAt: D.NOW, source: 'finance', sourceKey: key });
    O.emit('data', { type: 'expense' });
  }

  /* ---------------- sample records (demo and local test copy): made-up figures ---------------- */
  function demo(t) {
    var a = function (n) { return d.add(t, n); }, p = function (id) { return D.propById[id] ? id : null; };
    var out = [
      { id: 'FI-D1', kind: 'balance', amount: 48500, date: a(-2) },
      { id: 'FI-D2', kind: 'deposit', title: 'Internet deposit', party: 'Fibre provider (sample)', unit: p('kls'), amount: 300, date: a(-120), due: null, parts: [] },
      { id: 'FI-D3', kind: 'receivable', title: 'Broken lamp, damage claim', party: 'Booking site (sample)', unit: p('or4'), amount: 420, date: a(-40), due: a(-12), parts: [] },
      { id: 'FI-D4', kind: 'payable', title: 'New sofa, second half', party: 'Furniture shop (sample)', unit: p('bf3b'), amount: 1900, date: a(-9), due: a(12), parts: [] },
      { id: 'FI-D5', kind: 'loan', title: 'Set-up loan', party: 'Bank (sample)', amount: 60000, date: a(-125), monthly: 1500, day: 5, parts: [1, 2, 3, 4].map(function (i) { return { amount: 1500, date: d.addMonths(a(-1), i - 4) }; }) },
      { id: 'FI-D6', kind: 'held', title: 'Stay deposit', party: 'Sample guest', amount: 300, date: a(-3), due: a(3), parts: [] },
      { id: 'FI-D7', kind: 'ownerin', title: 'Start-up money', party: 'Owner', amount: 80000, date: a(-125) },
      { id: 'settings', paidUpto: { airbnb: a(-6), booking: a(-20) } }
    ];
    /* payouts for some finished stays: Airbnb one by one, Booking.com several at once and a little short */
    var done = function (c) { return D.bookings.filter(function (b) { return b.channel === c && b.status === 'checked_out' && b.checkOut <= a(-8) && b.checkOut >= a(-60) && +b.accommodation > 0; }).sort(function (x, y) { return x.checkOut < y.checkOut ? 1 : -1; }); }, net = function (b) { return (+b.accommodation || 0) + (+b.cleaningFee || 0) - (+b.platformFee || 0); }, two = function (v) { return Math.round(v * 100) / 100; };
    done('airbnb').slice(0, 6).forEach(function (b, i) { out.push({ id: 'FI-PA' + i, kind: 'payout', site: 'airbnb', date: d.add(b.checkIn, 3), amount: two(net(b)), stays: [{ id: b.id, amount: null }] }); });
    var few = done('booking').slice(0, 4); if (few.length) out.push({ id: 'FI-PB', kind: 'payout', site: 'booking', date: a(-3), amount: two(few.reduce(function (t, b) { return t + net(b); }, 0) * 0.965), stays: few.map(function (b) { return { id: b.id, amount: null }; }) });
    out.forEach(function (x) { if (x.kind) x.createdAt = D.NOW; }); return out;
  }
  FI.seedDemo = function () {
    if (!live() || !FI.allowed()) return Promise.resolve(0);
    var rows = demo(D.TODAY).map(function (x) { return { org_id: O.auth.orgId(), id: x.id, data: x }; });
    return sb().from('finance_items').upsert(rows, { onConflict: 'org_id,id' }).then(function (r) { if (r.error) throw r.error; return FI.load(true).then(function () { return rows.length; }); });
  };
})();
