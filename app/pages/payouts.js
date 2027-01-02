/* Payout matching in Reports: write down a payment from a booking site, or read a bank statement or a site's payout file,
   and tie it to the stays it covers. Kept as finance records of kind 'payout' {site, date, amount, desc, stays: [{id,
   amount|null}], ok}: the same access as the other finance records (app/pages/finitems.js). Reading and finding the stays:
   api/_lib/shared/payoutread.cjs, on the device; the statement itself is never sent or kept.
   O.payouts: edit(item), read(). Figures: O.finhealth (E.payouts). docs/notes/business-health.md. */
(function () {
  var O = window.O, D = O.data, d = O.d, U = O.ui, esc = O.esc, fmt = O.fmt, FI = O.finItems, R = O.payoutread;
  var P = O.payouts = {};
  O.css('payouts', `
.po-list{max-height:300px;overflow:auto;border:1px solid var(--border);border-radius:var(--r-sm);}
.po-list label{display:flex;gap:10px;align-items:center;padding:8px 11px;border-top:1px solid var(--border);font-size:13px;cursor:pointer;} .po-list label:first-child{border-top:none;}
.po-list .grow{flex:1;min-width:0;} .po-list b.num{white-space:nowrap;} .po-sum{display:flex;gap:6px 18px;flex-wrap:wrap;margin-top:10px;font-size:13px;} .po-sum b{font-variant-numeric:tabular-nums;}
.po-box textarea{min-height:130px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;} .po-row{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid var(--border);} .po-row .grow{flex:1;min-width:0;} .po-row .a{text-align:right;font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums;}
.po-tools{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:10px;} .po-tools .select{width:auto;}
`);
  function sites() { return U.channelsInUse().filter(function (c) { return c !== 'direct'; }); }
  function siteOpts(v, first) { return (first ? '<option value="">' + esc(O.tr(first)) + '</option>' : '') + sites().concat(v && sites().indexOf(v) < 0 ? [v] : []).map(function (c) { return '<option value="' + c + '"' + (c === v ? ' selected' : '') + '>' + esc(U.platName(c)) + '</option>'; }).join(''); }
  function engine() { return O.healthReports.engine(); }
  function bk(id) { return D.bookings.filter(function (b) { return b.id === id; })[0]; }
  function unitOf(b) { var p = D.propById[b.propertyId]; return p ? p.unitNo || p.short || p.name : ''; }
  function money(v) { return fmt.money(v, { dp: 2 }); }
  function amt(v) { var n = R.amountOf(v); return n == null ? null : Math.round(n * 100) / 100; }
  function expected(b) { return ((+b.accommodation || 0) + (+b.cleaningFee || 0) + O.stayprice.extras(b) - (+b.platformFee || 0)) * (O.metrics.live(b) ? 1 : O.metrics.kept(b) || 0); }
  function oops(e) { U.toast(FI.errorText(e), 'bad'); }

  /* one payout: its site, date and amount, and the stays it covers */
  /* pre: a new payout with its site, amount and stays already filled in (app/pages/moneytracker.js) */
  P.edit = function (item, pre) {
    if (!FI.canEdit()) return;
    var x = item ? JSON.parse(JSON.stringify(item)) : Object.assign({ kind: 'payout', site: sites()[0] || 'airbnb', date: D.TODAY, stays: [] }, pre || {}), mine = {}, on = {}, touched = !!(x.stays || []).length;
    (x.stays || []).forEach(function (s) { if (item) mine[s.id] = s; on[s.id] = true; });
    var fl = function (id, l, h) { return '<div class="field"><label for="po-' + id + '">' + l + '</label>' + h + '</div>'; };
    var acts = [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) { save(close, el); return false; } }];
    if (item) acts.unshift({ label: 'Delete', onClick: function (close) { U.confirm('Delete this payout? Its stays count as not paid again.', 'Delete', 'danger').then(function (ok) { if (ok) FI.remove(x.id).then(function () { close(); U.toast('Deleted'); }, oops); }); return false; } });
    U.modal({ title: item ? 'Payout' : 'Add a payout', sub: 'Money that reached your bank from a booking site', size: 'wide', actions: acts,
      body: '<div class="form-grid">' + fl('site', 'Booking site', '<select id="po-site" class="select">' + siteOpts(x.site) + '</select>') + fl('date', 'Arrived on', '<input id="po-date" type="date" class="input" max="' + D.TODAY + '" value="' + esc(x.date) + '">') + fl('amount', esc(O.tpl('Amount ({cur})', { cur: fmt.cur() })), '<input id="po-amount" class="input" inputmode="decimal" placeholder="0.00" value="' + (x.amount != null ? x.amount.toFixed(2) : '') + '">') + fl('desc', 'Note', '<input id="po-desc" class="input" maxlength="60" value="' + esc(x.desc || '') + '">') + '</div>' +
        '<div class="label" style="margin:14px 0 6px">Stays this payment covers</div><div class="po-list" data-l></div><div class="po-sum" data-s></div><label data-ok hidden style="display:flex;gap:8px;margin-top:10px;font-size:13px"><input type="checkbox" id="po-ok"' + (x.ok ? ' checked' : '') + '> <span>Nothing more is coming for these stays</span></label>',
      onOpen: function (el) {
        var g = function (id) { return O.$('#po-' + id, el); };
        function stays() { /* those still waiting, and those already in this payout */
          var o = engine().payouts.open.filter(function (s) { return s.site === g('site').value && !mine[s.id]; });
          if (g('site').value === x.site) Object.keys(mine).forEach(function (id) { var b = bk(id); if (b) o.push({ id: id, site: x.site, guest: b.guest && b.guest.name, in: b.checkIn, out: b.checkOut, due: b.checkOut, amount: expected(b) }); });
          return o.filter(function (s) { return on[s.id] || (s.in <= g('date').value && d.diff(s.out, g('date').value) <= 120); }).sort(function (a, b) { return (on[b.id] ? 1 : 0) - (on[a.id] ? 1 : 0) || (a.out < b.out ? 1 : -1); });
        }
        function find() { if (touched) return; var a = amt(g('amount').value); on = {}; if (a > 0 && g('date').value) R.suggest({ site: g('site').value, date: g('date').value, amount: a }, stays()).ids.forEach(function (id) { on[id] = true; }); }
        function sums() {
          var l = stays().filter(function (s) { return on[s.id]; }), e = l.reduce(function (t, s) { return t + s.amount; }, 0), a = amt(g('amount').value), df = a == null ? null : a - e, short = l.length && df != null && df < -Math.max(2, e * 0.1);
          O.$('[data-s]', el).innerHTML = l.length ? '<span>Stays <b>' + l.length + '</b></span><span>Expected <b>' + esc(money(e)) + '</b></span>' + (df != null ? '<span>Difference <b>' + esc((df > 0 ? '+' : '') + money(df)) + '</b></span>' : '') : '<span class="muted">Tick the stays, or save without them and come back later.</span>';
          O.$('[data-ok]', el).style.display = short ? 'flex' : 'none';
        }
        function paint() {
          var l = stays(); O.$('[data-l]', el).innerHTML = l.length ? l.slice(0, 80).map(function (s) { var b = bk(s.id); return '<label><input type="checkbox" data-st="' + esc(s.id) + '"' + (on[s.id] ? ' checked' : '') + '><span class="grow">' + esc(s.guest || s.id) + '<div class="small muted">' + esc(d.fmtRange(s.in, s.out) + (b ? ' · ' + unitOf(b) : '')) + '</div></span><b class="num">' + esc(money(s.amount)) + '</b></label>'; }).join('') : '<div class="small muted" style="padding:12px">No stays from this site are waiting for money on that date.</div>'; sums();
        }
        el.addEventListener('change', function (e) { var t = e.target; if (t.dataset.st) { touched = true; if (t.checked) on[t.dataset.st] = true; else delete on[t.dataset.st]; sums(); } else if (/^po-(site|date|amount)$/.test(t.id)) { if (t.id === 'po-site') { touched = false; on = {}; } find(); paint(); } });
        g('amount').addEventListener('input', function () { if (touched) sums(); });
        x._on = function () { return stays().filter(function (s) { return on[s.id]; }).map(function (s) { return s.id; }); }; paint();
      } });
    function save(close, el) {
      var v = function (id) { return O.$('#po-' + id, el).value.trim(); }, a = amt(v('amount'));
      if (!(a > 0)) { U.toast('Enter the amount', 'bad'); return; } if (!v('date') || v('date') > D.TODAY) { U.toast('Choose a date up to today', 'bad'); return; }
      var same = item && a === item.amount && v('site') === item.site, ids = x._on(); /* amounts read from a statement stay only while nothing changed */
      var keep = same && ids.length === (item.stays || []).length && ids.every(function (id) { return mine[id]; });
      var y = Object.assign({}, x, { site: v('site'), date: v('date'), amount: a, desc: R.clean(v('desc')), cur: x.cur || O.viewCur(), stays: keep ? item.stays : ids.map(function (id) { return { id: id, amount: null }; }), ok: O.$('[data-ok]', el).style.display !== 'none' && O.$('#po-ok', el).checked }); delete y._on;
      FI.save(y).then(function () { close(); U.toast('Saved'); }, oops);
    }
  };

  /* a statement: paste or choose a file, look at what was found, save the ticked ones */
  var HOW = { number: ['Matched by booking number', 'ok'], fit: ['Amount fits', 'ok'], check: ['Please check', 'warn'], none: ['No stay found', 'neutral'] };
  P.read = function () {
    if (!FI.canEdit()) return; var o = {}, rows = [], off = {};
    U.modal({ title: 'Read a statement', sub: 'A bank statement, or the payout file of a booking site', size: 'wide', cls: 'po-box',
      body: '<div class="note" style="margin-bottom:10px">Copy the lines from your online banking, PDF or spreadsheet and paste them here, or choose a CSV file. Everything is read on this device; only the payouts you save are kept.</div><textarea class="input" data-t aria-label="Statement lines" placeholder="' + esc(O.tr('Paste the lines here')) + '"></textarea>' +
        '<div class="po-tools"><label class="btn btn-ghost">' + O.icon('upload') + '<span>Choose a CSV file</span><input type="file" data-f hidden accept=".csv,.txt,.tsv,text/csv,text/plain"></label><div class="field" style="margin:0"><label for="po-from">Lines without a site name are from</label><select id="po-from" class="select">' + siteOpts('', 'Leave those lines out') + '</select></div></div><div data-o style="margin-top:14px"></div>',
      actions: [{ label: 'Cancel' }, { label: 'Save the ticked payouts', kind: 'primary', onClick: function (close) { save(close); return false; } }],
      onOpen: function (el) {
        var T = O.$('[data-t]', el), timer; T.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { o = {}; run(); }, 350); });
        O.$('[data-f]', el).onchange = function () { var f = this.files[0]; this.value = ''; if (!f) return; if (f.size > 3e6) { U.toast('That file is too large. Choose one under 3 MB.', 'bad'); return; } if (/\.(xlsx?|pdf|numbers)$/i.test(f.name)) { U.toast('Open that file and copy its lines into the box instead', 'bad'); return; } f.text().then(function (t) { T.value = t; o = {}; run(); }, function () { U.toast('The file could not be read', 'bad'); }); };
        el.addEventListener('change', function (e) { var t = e.target; if (t.dataset.on != null) { off[t.dataset.on] = !t.checked; count(); } else if (t.id === 'po-from' || t.dataset.order != null || t.dataset.col != null) { if (t.dataset.order != null) o.order = t.value; if (t.dataset.col != null) o.col = t.value; run(); } });
        function run() {
          var out = O.$('[data-o]', el); off = {}; rows = []; if (!T.value.trim()) { out.innerHTML = ''; return; }
          var refs = {}; D.bookings.forEach(function (b) { if (b.channel !== 'direct' && b.reservationCode) refs[R.norm(b.reservationCode)] = { id: b.id, site: b.channel }; });
          var r = R.read(T.value, { today: D.TODAY, cur: O.viewCur(), refs: refs, site: O.$('#po-from', el).value || null, order: o.order, col: o.col }), have = {}, open = engine().payouts.open;
          FI.list().forEach(function (y) { if (y.kind === 'payout') have[y.site + y.date + (+y.amount).toFixed(2)] = 1; });
          rows = r.rows.filter(function (y) { return y.date <= D.TODAY; }); var fut = r.rows.length - rows.length; rows.forEach(function (y) { y.dup = !!have[y.site + y.date + y.amount.toFixed(2)]; });
          R.matchAll(rows.filter(function (y) { return !y.dup; }), open); rows.forEach(function (y, i) { if (y.dup || y.how === 'check') off[i] = true; }); /* a guess is saved only once somebody has looked at it */
          var said = [[r.other, '{n} lines are not from a booking site'], [r.minus, '{n} lines are money out'], [r.nodate, '{n} lines have no date'], [r.wrongCur, '{n} lines are in another currency: add what reached your bank by hand'], [fut, '{n} lines have a date in the future']].filter(function (z) { return z[0]; }).map(function (z) { return O.tpl(z[1], { n: z[0] }); });
          out.innerHTML = (r.unsureOrder && rows.length ? '<div class="po-tools" style="margin:0 0 10px"><div class="field" style="margin:0"><label for="po-ord">Dates are written</label><select id="po-ord" class="select" data-order><option value="dmy"' + (r.order === 'dmy' ? ' selected' : '') + '>day / month / year</option><option value="mdy"' + (r.order === 'mdy' ? ' selected' : '') + '>month / day / year</option></select></div></div>' : '') +
            (r.cols.length > 1 ? '<div class="po-tools" style="margin:0 0 10px"><div class="field" style="margin:0"><label for="po-col">The money that arrived is in</label><select id="po-col" class="select" data-col>' + r.cols.map(function (c) { return '<option value="' + c.i + '"' + (c.i === r.col ? ' selected' : '') + '>' + esc(c.name || O.tpl('Column {n}', { n: c.i + 1 })) + '</option>'; }).join('') + '</select></div></div>' : '') +
            (rows.length ? '<b data-c></b>' + rows.map(function (y, i) { var h = y.dup ? ['Already saved', 'neutral'] : HOW[y.how], who = y.stays.map(function (s) { var b = bk(s.id); return b ? (b.guest && b.guest.name) || b.id : s.id; }); return '<div class="po-row"><input type="checkbox" data-on="' + i + '"' + (off[i] ? '' : ' checked') + ' aria-label="' + esc(O.tr('Save this payout')) + '"><div class="grow"><div class="row-flex wrap" style="gap:8px">' + U.plat(y.site) + '<span class="small">' + esc(d.fmtY(y.date)) + '</span>' + U.pill(h[0], h[1]) + '</div><div class="small muted" style="margin-top:4px">' + esc(who.length ? who.slice(0, 4).join(', ') + (who.length > 4 ? ' +' + (who.length - 4) : '') : y.desc) + '</div></div><div class="a">' + esc(money(y.amount)) + (who.length ? '<div class="small muted" style="font-weight:600">' + esc(O.tpl('expected {x}', { x: money(y.expected) })) + '</div>' : '') + '</div></div>'; }).join('') : U.empty('No payout from a booking site was found in these lines.')) + (said.length ? '<div class="small muted" style="margin-top:10px">' + said.map(esc).join('. ') + '.</div>' : ''); count();
        }
        function count() { var c = O.$('[data-c]', el), l = rows.filter(function (y, i) { return !off[i]; }); if (c) c.textContent = O.tpl('{n} payouts ticked, {x} together', { n: l.length, x: money(l.reduce(function (t, y) { return t + y.amount; }, 0)) }); }
      } });
    function save(close) {
      var l = rows.filter(function (y, i) { return !off[i]; }); if (!l.length) { U.toast('Nothing is ticked', 'bad'); return; } if (save.busy) return; save.busy = true;
      FI.addMany(l.map(function (y) { return { kind: 'payout', site: y.site, date: y.date, amount: y.amount, desc: y.desc, cur: O.viewCur(), stays: y.stays }; })).then(function () { close(); U.toast(O.tpl('{n} payouts saved', { n: l.length })); }, function (e) { save.busy = false; oops(e); });
    }
  };
})();
