/* The monthly budget in Reports: planned nights, income after site fees, running costs by type and purchases. One finance
   record per month (kind 'budget', id BUD-2027-01), the same access as the other finance records (app/pages/finitems.js).
   A new one starts from the records (E.budgetStart). O.budget.edit('2027-01-01'). Figures: O.finhealth (E.budget). */
(function () { /* loads after finitems.js: pages load in name order */
  var O = window.O, D = O.data, d = O.d, U = O.ui, esc = O.esc, fmt = O.fmt, FI = O.finItems, FH = O.finhealth;
  O.css('budget', `
.bu-l{display:flex;gap:10px;align-items:center;padding:5px 0;font-size:13px;} .bu-l .grow{flex:1;min-width:0;} .bu-l .input{width:130px;text-align:right;flex:none;} .bu-l small{display:block;color:var(--muted);font-size:11.5px;}
.bu-t{display:flex;justify-content:space-between;gap:12px;border-top:1px solid var(--border);margin-top:8px;padding-top:10px;font-weight:800;font-size:14px;font-variant-numeric:tabular-nums;}
`);
  function label(ms) { return d.monthName(ms) + ' ' + ms.slice(0, 4); }
  function n(v) { var x = parseFloat(String(v || '').replace(/,/g, '')); return isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : v === '' ? 0 : null; }
  O.budget = { edit: function (ms) {
    if (!FI.canEdit()) return;
    var E = O.healthReports.engine(), old = E.budgets[ms], b = JSON.parse(JSON.stringify(old || E.budgetStart(ms))), start = E.budgetStart(ms), costs = b.costs || {}, acts = [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', onClick: function (close, el) { save(close, el); return false; } }];
    if (old) acts.unshift({ label: 'Delete', onClick: function (close) { U.confirm('Delete this budget?', 'Delete', 'danger').then(function (ok) { if (ok) FI.remove(old.id).then(function () { close(); U.toast('Deleted'); }, oops); }); return false; } });
    function row(id, l, v, sub) { return '<div class="bu-l"><label class="grow" for="bu-' + id + '">' + esc(O.tr(l)) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</label><input id="bu-' + id + '" class="input" inputmode="decimal" value="' + (v ? String(v) : '') + '" placeholder="0"></div>'; }
    function lines() { return Object.keys(costs).map(function (t, i) { return '<div class="bu-l"><label class="grow" for="bu-c' + i + '">' + esc(O.tr(t)) + (start.costs[t] ? '<small>' + esc(O.tpl('usually about {x}', { x: fmt.money(start.costs[t]) })) + '</small>' : '') + '</label><input id="bu-c' + i + '" class="input" inputmode="decimal" data-ct="' + esc(t) + '" value="' + (costs[t] || '') + '" placeholder="0"></div>'; }).join(''); }
    function more() { var l = (D.expenseTypes || []).filter(function (t) { return costs[t] == null; }); return l.length ? '<select class="select" data-more aria-label="Add a cost type" style="width:auto;margin-top:6px"><option value="">' + esc(O.tr('Add a cost type')) + '</option>' + l.map(function (t) { return '<option value="' + esc(t) + '">' + esc(O.tr(t)) + '</option>'; }).join('') + '</select>' : ''; }
    var yearLeft = 12 - +ms.slice(5, 7);
    U.modal({ title: O.tpl('Budget for {month}', { month: label(ms) }), sub: 'Amounts are for the whole month', actions: acts,
      body: '<div class="note" style="margin-bottom:10px">' + (old ? 'Change what you want and save.' : 'Filled in from your own records: recent occupancy and price, your fixed costs and the usual other costs. Change what you want.') + '</div>' + row('nights', 'Nights sold', b.nights) + row('income', 'Income after site fees', b.income, E.recent.perNight ? O.tpl('a night has left {x} lately', { x: fmt.money(E.recent.perNight) }) : '') +
        '<div class="label" style="margin:12px 0 2px">Running costs</div><div data-lines></div>' + '<div class="label" style="margin:12px 0 2px">Not part of profit</div>' + row('capex', 'Purchases', b.capex, O.tr('furniture, appliances, renovation')) + '<div class="bu-t"><span>Planned profit</span><span data-p></span></div>' +
        '<div class="field" style="margin-top:14px"><label for="bu-for">Use it for</label><select id="bu-for" class="select"><option value="1">This month only</option>' + (yearLeft ? '<option value="y">' + esc(O.tpl('This month to December {y}', { y: ms.slice(0, 4) })) + '</option>' : '') + '<option value="12">This month and the next 11</option></select><div class="small muted">Months that already have a budget are replaced.</div></div>',
      onOpen: function (el) {
        function paint() { O.$('[data-lines]', el).innerHTML = lines() + more(); total(); }
        function total() { var t = 0; O.$$('[data-ct]', el).forEach(function (x) { t += n(x.value) || 0; }); var p = (n(O.$('#bu-income', el).value) || 0) - t; O.$('[data-p]', el).textContent = fmt.money(p); O.$('[data-p]', el).className = p < 0 ? 'neg' : ''; }
        el.addEventListener('input', function (e) { var t = e.target; if (t.dataset.ct != null) costs[t.dataset.ct] = n(t.value); if (t.id === 'bu-nights' && E.recent.perNight) { var v = n(t.value); if (v != null) O.$('#bu-income', el).value = Math.round(v * E.recent.perNight); } total(); });
        el.addEventListener('change', function (e) { if (e.target.dataset.more != null && e.target.value) { var t = e.target.value; costs[t] = 0; paint(); O.$$('[data-ct]', el).filter(function (x) { return x.dataset.ct === t; })[0].focus(); } }); paint();
      } });
    function oops(e) { U.toast(FI.errorText(e), 'bad'); }
    function save(close, el) {
      var v = function (id) { return n(O.$('#bu-' + id, el).value.trim()); }, x = { nights: v('nights'), income: v('income'), capex: v('capex') }, c = {}, bad = x.nights == null || x.income == null || x.capex == null;
      O.$$('[data-ct]', el).forEach(function (i) { var a = n(i.value.trim()); if (a == null) bad = true; else if (a) c[i.dataset.ct] = a; }); if (bad) { U.toast('Enter amounts of zero or more', 'bad'); return; }
      if (!x.income && !Object.keys(c).length) { U.toast('Enter the income or at least one cost', 'bad'); return; }
      var w = O.$('#bu-for', el).value, k = w === 'y' ? yearLeft + 1 : +w, all = [], now = O.healthReports.engine().budgets, i; if (save.busy) return; save.busy = true;
      for (i = 0; i < k; i++) { var m = FH.addMonths(ms, i); all.push(Object.assign({}, now[m] || {}, { id: 'BUD-' + m.slice(0, 7), kind: 'budget', month: m, cur: O.viewCur() }, x, { costs: c })); }
      Promise.all(all.map(function (y) { return FI.save(y); })).then(function () { close(); U.toast(k > 1 ? O.tpl('Budget saved for {n} months', { n: k }) : 'Saved'); }, function (e) { save.busy = false; oops(e); });
    }
  } };
})();
