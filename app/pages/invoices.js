/* Orbique Command Center v4 — Invoices & receipts
   One invoice per booking (created when the booking is confirmed), one payment receipt (created when payment arrives).
   Both are generated from booking + guest details by O.invoice (core.js) and carry the workspace logo and colours.
   v4: the statistics strip moved to Statistics. Only "Awaiting payment" stays at the top (every open invoice, any date,
   with the overdue ones called out). Then filters (invoice date range, status, platform, property, search), the document
   table with view / PDF / send / record payment, bulk send with a channel per guest, CSV export, settings, preview, send log.
   Permissions: invoices.send (send buttons), invoices.payments (record payment), invoices.settings (settings card). */
(function () {
  var O = window.O, D = O.data, M = O.metrics, d = O.d, U = O.ui, esc = O.esc, fmt = O.fmt;

  /* ---- shared money setup (identical block in invoices.js, expenses.js, financials.js; runs once) ---- */
  var CLAIM = 'Paid personally (claim)';
  (function moneyInit() {
    if (D._moneyReady) return; D._moneyReady = true;
    D.expenses.forEach(function (e) {
      if (e.method !== CLAIM || e.claimStatus) return;
      var age = d.diff(e.date, D.STORY0 || D.TODAY); /* seed data, relative to the demo's own day (shifted later with D) */
      if (age <= 10) e.claimStatus = 'pending';
      else if (age <= 18) { e.claimStatus = 'approved'; e.approvedAt = d.add(e.date, 2); e.approvedBy = 's1'; }
      else { e.claimStatus = 'reimbursed'; e.approvedAt = d.add(e.date, 2); e.approvedBy = 's1'; e.reimbursedAt = d.add(e.date, 6); }
    });
    D.invoiceSettings = D.invoiceSettings || {
      autoInvoice: 'auto', autoReceipt: 'auto', invPattern: 'INV-{YYYY}-{seq}', rcpPattern: 'RCP-{YYYY}-{seq}',
      tourismTax: true, sst: false, sstNo: '', sstRate: 8, dueDays: 7
    };
  })();

  var S = D.invoiceSettings; /* re-pointed at every render (the saved settings object) */
  var st = { preset: 'last30', from: null, to: null, status: 'all', plat: '', prop: '', q: '', sel: {}, limit: 25, preview: 'invoice' };
  /* what this viewer may do (Staff Access) */
  function canSend() { return O.can('invoices.send'); }
  function canPay() { return O.can('invoices.payments'); }
  function canSet() { return O.can('invoices.settings'); }
  var NO_SEND = 'Your access does not include sending invoices and receipts';
  var NO_PAY = 'Your access does not include recording payments';
  var STATUSES = [['all', 'All'], ['notsent', 'Invoice not sent'], ['sent', 'Invoice sent'], ['awaiting', 'Awaiting payment'], ['paid', 'Paid'], ['rcpnotsent', 'Receipt not sent']];
  var PRESETS = ['today', 'yesterday', 'last7', 'last30', 'mtd', 'last90', 'qtd', 'lastQuarter', 'ytd', 'since'];
  var PAY_METHODS = ['FPX online banking', 'Card (Visa)', 'DuitNow QR', 'Bank transfer', 'Cash'];

  O.css('invoices', [
    '.pg-invoices{display:flex;flex-direction:column;gap:14px;}',
    /* awaiting payment: the one figure at the top */
    '.pg-invoices .inv-await{display:flex;align-items:center;gap:12px 20px;flex-wrap:wrap;padding:14px 18px;box-shadow:inset 3px 0 0 var(--brand-strong),var(--shadow);}',
    '.pg-invoices .inv-await .aw-main{display:flex;align-items:baseline;gap:2px 12px;flex-wrap:wrap;min-width:0;}',
    '.pg-invoices .inv-await .aw-k{font-size:11px;font-weight:700;color:var(--muted);flex-basis:100%;}',
    '.pg-invoices .inv-await .aw-od{padding-left:20px;border-left:1px solid var(--border);align-self:stretch;}',
    '.pg-invoices .inv-await .aw-v{font-family:var(--font-head);font-size:24px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap;}',
    '.pg-invoices .inv-await .aw-n{font-size:13px;color:var(--text-2);font-weight:600;}',
    '.pg-invoices .inv-await .aw-od{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;color:var(--text-2);}',
    '.pg-invoices .inv-await .aw-acts{margin-left:auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap;}',
    '.pg-invoices .inv-due{font-size:11.5px;color:var(--muted);margin-top:1px;white-space:nowrap;} .pg-invoices .inv-due.od{color:var(--bad);font-weight:700;}',
    '.pg-invoices .inv-ro{display:flex;gap:8px;align-items:center;font-size:12px;color:var(--muted);margin-bottom:12px;} .pg-invoices .inv-ro svg{width:14px;height:14px;flex-shrink:0;}',
    '.pg-invoices .ib[disabled]{opacity:0.4;cursor:not-allowed;}',
    '.pg-invoices .inv-empty{text-align:center;padding:0 16px 22px;}',
    '.pg-invoices fieldset.inv-set{border:none;margin:0;padding:0;min-width:0;}',
    '.pg-invoices fieldset.inv-set[disabled] .switch, .pg-invoices fieldset.inv-set[disabled] .seg, .pg-invoices fieldset.inv-set[disabled] .input{opacity:0.6;cursor:not-allowed;}',
    '.pg-invoices .toolbar{margin-bottom:0;}',
    '.pg-invoices .inv-filters{display:flex;flex-direction:column;gap:10px;padding:12px 16px;border-bottom:1px solid var(--border);}',
    '.pg-invoices .inv-filters .select{width:auto;min-width:150px;height:36px;padding-top:0;padding-bottom:0;}',
    '.pg-invoices .inv-filters .search{min-width:220px;}',
    '.pg-invoices .chip .n{margin-left:1px;}',
    '.pg-invoices input[type=checkbox]{accent-color:var(--brand-strong);width:16px;height:16px;margin:0;vertical-align:middle;}',
    '.pg-invoices .inv-bulk{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 16px;background:var(--brand-soft);border-bottom:1px solid var(--border);font-size:13px;}',
    '.pg-invoices .inv-bulk b{font-weight:800;}',
    '.pg-invoices .inv-table td{padding:9px 7px;} .pg-invoices .inv-table th{padding:9px 7px;}',
    '.pg-invoices .inv-table th:first-child, .pg-invoices .inv-table td:first-child{padding-left:16px;width:34px;}',
    '.pg-invoices .inv-table th:last-child, .pg-invoices .inv-table td:last-child{padding-right:16px;}',
    '.pg-invoices .inv-table tr.on td{background:var(--brand-soft-2);}',
    '.pg-invoices .inv-no{font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap;}',
    '.pg-invoices .inv-sub{font-size:11.5px;color:var(--muted);margin-top:1px;white-space:nowrap;}',
    '.pg-invoices .inv-guest{display:flex;align-items:center;gap:8px;min-width:0;}',
    '.pg-invoices .inv-guest .inv-nm{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:160px;}',
    '.pg-invoices .inv-acts{display:flex;gap:4px;justify-content:flex-end;align-items:center;white-space:nowrap;}',
    '.pg-invoices .ib{width:30px;height:30px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--border);background:var(--surface);border-radius:8px;color:var(--text-2);flex-shrink:0;padding:0;}',
    '.pg-invoices .ib:hover{background:var(--surface-2);border-color:var(--border-strong);}',
    '.pg-invoices .ib svg{width:15px;height:15px;}',
    '.pg-invoices .btn-xs svg{width:13px;height:13px;}',
    '.pg-invoices .inv-more-row{display:flex;justify-content:center;padding:10px;border-top:1px solid var(--border);}',
    '.pg-invoices .inv-bottom{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:14px;align-items:start;}',
    '.pg-invoices .set-row{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:12px 0;border-bottom:1px solid var(--border);}',
    '.pg-invoices .set-row:first-child{padding-top:0;} .pg-invoices .set-row:last-child{border-bottom:none;padding-bottom:0;}',
    '.pg-invoices .set-row .t{font-weight:700;font-size:13px;} .pg-invoices .set-row .s{font-size:12px;color:var(--muted);margin-top:2px;max-width:380px;}',
    '.pg-invoices .set-row .seg button{padding:5px 9px;font-size:12px;}',
    '.pg-invoices .set-row .ctl{flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:6px;}',
    '.pg-invoices .set-num{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin-top:8px;}',
    '.pg-invoices .set-num .input{font-family:ui-monospace,Menlo,monospace;font-size:12.5px;}',
    '.pg-invoices .co{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:12.5px;margin-top:8px;}',
    '.pg-invoices .co dt{color:var(--muted);font-weight:600;} .pg-invoices .co dd{margin:0;font-weight:600;min-width:0;overflow-wrap:anywhere;}',
    '.pg-invoices .sst-fields{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,0.6fr);gap:10px;margin-top:10px;}',
    '.pg-invoices .pv-wrap{max-height:640px;overflow:auto;}',
    '.pg-invoices .pay-qr{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;} .pg-invoices .pay-qr img{width:84px;height:84px;object-fit:contain;border:1px solid var(--border);border-radius:8px;} .pg-invoices .pay-qr input{position:absolute;width:1px;height:1px;opacity:0;}',
    '.pg-invoices .c-total .inv-sub{font-weight:500;}',
    '.pg-invoices .log-row{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--border);font-size:12.5px;}',
    '.pg-invoices .log-row:last-child{border-bottom:none;}',
    '.pg-invoices .log-ic{width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:var(--surface-2);border:1px solid var(--border);color:var(--text-2);flex-shrink:0;}',
    '.pg-invoices .log-ic svg{width:14px;height:14px;}',
    '.pg-invoices .log-row .when{margin-left:auto;color:var(--muted);font-size:11.5px;white-space:nowrap;}',
    '.inv-menu{position:fixed;z-index:150;min-width:210px;}',
    '.inv-menu .pop-opt svg{width:15px;height:15px;color:var(--muted);}',
    '.inv-menu .pop-opt[disabled]{opacity:0.45;cursor:not-allowed;}',
    '.inv-menu .pop-opt{justify-content:flex-start;}',
    '.inv-bsend .bs-row{display:grid;grid-template-columns:22px minmax(0,1fr);gap:10px;align-items:center;cursor:pointer;padding:9px 0;border-bottom:1px solid var(--border);}',
    '.inv-bsend .bs-row:last-child{border-bottom:none;}',
    '.inv-bsend .bs-row .bs-nm{font-weight:700;font-size:13px;text-align:left;} .inv-bsend .bs-row .bs-nm span{font-weight:600;font-size:12px;color:var(--muted);margin-left:4px;} .inv-bsend .bs-row .bs-sb{font-size:11.5px;color:var(--muted);margin-top:1px;overflow-wrap:anywhere;}',
    '.inv-bsend .bs-list{max-height:340px;overflow:auto;border:1px solid var(--border);border-radius:10px;padding:0 12px;}',
    '@media (max-width:1100px){.pg-invoices .inv-bottom{grid-template-columns:minmax(0,1fr);}}',
    '@media (max-width:760px){',
    ' .pg-invoices .inv-table thead{display:none;}',
    ' .pg-invoices .inv-table, .pg-invoices .inv-table tbody{display:block;}',
    ' .pg-invoices .inv-table tr{display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:4px 10px;padding:12px 14px;border-bottom:1px solid var(--border);}',
    ' .pg-invoices .inv-table td{display:block;border:none;padding:0 !important;}',
    ' .pg-invoices .inv-table td:first-child{grid-row:1 / span 4;width:auto;}',
    ' .pg-invoices .inv-table td.c-inv{grid-column:2;} .pg-invoices .inv-table td.c-total{grid-column:3;grid-row:1;text-align:right;font-weight:800;}',
    ' .pg-invoices .inv-table td.c-guest{grid-column:2 / span 2;} .pg-invoices .inv-table td.c-guest .inv-sub{display:none;}',
    ' .pg-invoices .inv-table td.c-prop{grid-column:2;} .pg-invoices .inv-table td.c-stay{grid-column:3;text-align:right;white-space:nowrap;}',
    ' .pg-invoices .inv-table td.c-prop, .pg-invoices .inv-table td.c-stay{font-size:12px;color:var(--muted);}',
    ' .pg-invoices .inv-table td.c-stay .inv-sub{display:inline;} .pg-invoices .inv-table td.c-stay .inv-sub::before{content:" · ";}',
    ' .pg-invoices .inv-table td.c-ist .inv-sub, .pg-invoices .inv-table td.c-rst .inv-sub{margin:0;}',
    ' .pg-invoices .inv-table td.c-ist, .pg-invoices .inv-table td.c-rst{grid-column:2 / span 2;display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center;font-size:11.5px;color:var(--muted);} .pg-invoices .inv-table td .inv-sub{white-space:normal;}',
    ' .pg-invoices .inv-table td.c-ist .inv-sub{display:none;}',
    ' .pg-invoices .inv-table td.c-ist::before{content:"Invoice";} .pg-invoices .inv-table td.c-rst::before{content:"Receipt";}',
    ' .pg-invoices .inv-table td.c-acts{grid-column:2 / span 2;margin-top:6px;}',
    ' .pg-invoices .inv-acts{justify-content:flex-start;flex-wrap:wrap;}',
    ' .pg-invoices .inv-acts .btn-xs{padding:9px 12px;} .pg-invoices .ib{width:40px;height:40px;}',
    ' .pg-invoices .btn, .pg-invoices .chip, .pg-invoices .select, .pg-invoices .input, .pg-invoices .dr-btn, .pg-invoices .seg button{min-height:40px;} .pg-invoices .search{height:40px;} .pg-invoices .switch::before{content:"";position:absolute;inset:-10px -4px;}',
    ' .pg-invoices input.check-in{width:22px;height:22px;}',
    ' .pg-invoices .inv-filters .select{flex:1 1 140px;min-width:0;} .pg-invoices .inv-filters .search{flex:1 1 100%;} .pg-invoices .inv-filters .dr{max-width:100%;}',
    ' .pg-invoices .inv-filters .chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:0 16px;}',
    ' .pg-invoices .inv-guest .inv-nm{max-width:none;}',
    ' .pg-invoices .set-row{flex-direction:column;} .pg-invoices .set-row .ctl{align-items:flex-start;}',
    ' .pg-invoices .set-num, .pg-invoices .sst-fields{grid-template-columns:minmax(0,1fr);}',
    ' .pg-invoices .inv-await{padding:12px 14px;} .pg-invoices .inv-await .aw-od{padding-left:0;border-left:none;} .pg-invoices .inv-await .aw-acts{margin-left:0;width:100%;} .pg-invoices .inv-await .aw-acts .btn-ghost{flex:1;min-height:40px;}',
    ' .pg-invoices .inv-table td.c-rst .inv-due{display:inline;margin:0;}',
    '}'
  ].join('\n'));

  /* ------------------------------------------------------------------ data helpers */
  function range() {
    if (st.preset) { var p = U.preset(st.preset); return { from: p.from, to: p.to }; }
    return { from: st.from, to: st.to };
  }
  /* old records can point at a property that was removed */
  function prop(id) { return D.propById[id] || { id: id, name: 'Removed property', short: 'Removed property', area: '' }; }
  /* when the money is due: platforms pay out by arrival, direct guests pay 7 days before arrival (or at booking if later) */
  function dueDate(b) { return O.invoice.dueDate(b); }
  function openInvoices() { return D.bookings.filter(function (b) { return b.invoiceNo && b.status !== 'cancelled' && !b.paidAt; }); }
  function isOverdue(b) { return !b.paidAt && b.status !== 'cancelled' && dueDate(b) < D.TODAY; }
  function base() { /* invoices in range + platform + property (not status / search) */
    var r = range();
    return D.bookings.filter(function (b) {
      return b.invoiceNo && b.status !== 'cancelled' && b.invoiceDate >= r.from && b.invoiceDate <= r.to &&
        (!st.plat || b.channel === st.plat) && (!st.prop || b.propertyId === st.prop);
    });
  }
  function matchQ(b) {
    if (!st.q) return true;
    var q = st.q.toLowerCase();
    return [b.guest.name, b.id, b.invoiceNo, b.receiptNo || '', prop(b.propertyId).name].join(' ').toLowerCase().indexOf(q) >= 0;
  }
  function matchStatus(b, s) {
    switch (s) {
      case 'notsent': return !b.invoiceSent;
      case 'sent': return !!b.invoiceSent;
      case 'awaiting': return !b.paidAt;
      case 'paid': return !!b.paidAt;
      case 'rcpnotsent': return !!b.paidAt && !b.receiptSent;
      default: return true;
    }
  }
  function rows() {
    var list = base().filter(function (b) { return matchQ(b) && matchStatus(b, st.status); });
    /* awaiting payment reads like a collections list: the soonest (or longest overdue) due date first */
    if (st.status === 'awaiting') return list.sort(function (a, b) { var x = dueDate(a), y = dueDate(b); return x !== y ? (x < y ? -1 : 1) : (a.invoiceNo < b.invoiceNo ? -1 : 1); });
    return list.sort(function (a, b) { return a.invoiceDate !== b.invoiceDate ? (a.invoiceDate < b.invoiceDate ? 1 : -1) : (a.invoiceNo < b.invoiceNo ? 1 : -1); });
  }
  function sum(list, f) { return list.reduce(function (s, x) { return s + f(x); }, 0); }
  function unsent(list) { return list.filter(function (b) { return !b.invoiceSent || (b.paidAt && !b.receiptSent); }); }
  function addrFor(b, via) { return via === 'WhatsApp' ? b.guest.phone : b.guest.email; }
  /* guest phone and email are shown only with bookings.contacts (local copies; see docs/notes/v4-finance.md) */
  function canContacts() { return O.can('bookings.contacts'); }
  function maskPhone(ph) {
    ph = String(ph || ''); var n = ph.replace(/\D/g, '').length, seen = 0;
    return ph.replace(/\d/g, function (ch) { seen++; return seen <= 2 || seen > n - 2 ? ch : '•'; });
  }
  function maskEmail(em) {
    var m = /^([^@]*)@(.*)$/.exec(String(em || '')); if (!m) return em ? '•••' : '';
    return (m[1].charAt(0) || '') + '•••@' + m[2];
  }
  function shownAddr(b, via) { var a = addrFor(b, via); return canContacts() ? a : via === 'WhatsApp' ? maskPhone(a) : maskEmail(a); }
  function seqOf(no) { var m = /(\d+)\D*$/.exec(String(no || '')); return m ? +m[1] : 0; }
  function nextNo(kind, skipId) {
    var key = kind === 'invoice' ? 'invoiceNo' : 'receiptNo';
    var max = O.raw('bookings').reduce(function (m, x) { return x[key] && x.id !== skipId ? Math.max(m, seqOf(x[key])) : m; }, 1000);
    var cfg = D.invoiceSettings || {};
    var pat = (kind === 'invoice' ? cfg.invPattern : cfg.rcpPattern) || (kind === 'invoice' ? 'INV-{YYYY}-{seq}' : 'RCP-{YYYY}-{seq}');
    return pat.replace(/\{YYYY\}/g, D.TODAY.slice(0, 4)).replace(/\{YY\}/g, D.TODAY.slice(2, 4)).replace(/\{MM\}/g, D.TODAY.slice(5, 7)).replace(/\{seq\}/g, String(max + 1));
  }
  /* core O.invoice.markPaid always writes RCP-YYYY-n. Apply the receipt numbering format from the settings card on top of it,
     wherever a payment is recorded (this page, the booking drawer). With the default format the number is identical. */
  if (!O.invoice._fmtWrapped) {
    O.invoice._fmtWrapped = true;
    var coreMarkPaid = O.invoice.markPaid;
    O.invoice.markPaid = function (b, method) {
      var was = b.paidAt;
      var r = coreMarkPaid.apply(this, arguments);
      if (!was && b.paidAt && D.invoiceSettings) {
        var want = nextNo('receipt', b.id);
        if (want !== b.receiptNo) { b.receiptNo = want; O.emit('data', { type: 'payment', bookingId: b.id }); }
      }
      return r;
    };
  }

  /* ------------------------------------------------------------------ actions */
  function recordPayment(b) {
    if (!canPay()) { U.toast(NO_PAY + '. An account owner can allow it in Staff Access.', 'bad'); return; }
    var body = O.html('<div class="stack"></div>'), m2 = function (n) { return fmt.money(n, { dp: 2, cur: b }); };
    function paint() {
      var m = O.invoice.money(b), parts = b.partPaid || [];
      body.innerHTML = '<div class="note">' + esc(b.guest.name) + ' · ' + esc(prop(b.propertyId).name) + ' · ' + d.fmtRange(b.checkIn, b.checkOut) + '<br>' + esc(O.tpl('Invoice {no}', { no: b.invoiceNo })) + ' · <b>' + esc(O.tpl('{amount} to pay', { amount: m2(m.due) })) + '</b>' +
        (m.deposit ? '<br>' + esc(O.tpl('Includes the {amount} refundable deposit', { amount: m2(m.deposit) })) : '') + '</div>' +
        (parts.length ? '<div><div class="label">Already received</div>' + parts.map(function (p, i) { return '<div class="list-row"><div class="lr-main">' + esc(m2(p.amount)) + '<div class="lr-sub">' + esc(d.fmtY(p.at)) + ' · ' + esc(O.tr(p.method)) + '</div></div><button type="button" class="btn btn-quiet btn-xs" data-rmpart="' + i + '">Remove</button></div>'; }).join('') + '</div>' : '') +
        '<div class="form-grid"><div class="field"><label for="inv-pa">' + esc(O.tpl('Amount received ({cur})', { cur: fmt.cur(b) })) + '</label><input class="input" id="inv-pa" type="number" inputmode="decimal" min="0.01" step="0.01" value="' + m.due.toFixed(2) + '"></div>' +
        '<div class="field"><label for="inv-pm">Payment method</label><select class="select" id="inv-pm">' + PAY_METHODS.map(function (x) { return '<option value="' + esc(x) + '">' + esc(x) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="inv-pd">Payment date</label><input class="input" id="inv-pd" type="date" value="' + D.TODAY + '" max="' + D.TODAY + '"></div></div>' +
        '<div class="note brand pay-hint"></div><div class="small pay-err" role="alert" style="color:var(--bad)"></div>';
      hint();
    }
    function hint() {
      var m = O.invoice.money(b), v = +O.$('#inv-pa', body).value || 0, left = Math.round((m.owed - v) * 100) / 100;
      O.$('.pay-hint', body).textContent = left > 0 ? O.tpl('Saved as a part payment. {amount} of the charges is still to pay, and the invoice shows it.', { amount: m2(left) })
        : O.tpl('Receipt {no} is created as soon as you save.', { no: nextNo('receipt') }) + ' ' + (S.autoReceipt === 'off' || !canSend() ? '' : O.tr('The send window opens next, so you can send it to the guest.'));
    }
    paint();
    body.addEventListener('input', function (e) { if (e.target.id === 'inv-pa') { O.$('.pay-err', body).textContent = ''; hint(); } });
    body.addEventListener('click', function (e) {
      var x = e.target.closest('[data-rmpart]'); if (!x) return;
      b.partPaid.splice(+x.dataset.rmpart, 1); if (!b.partPaid.length) delete b.partPaid;
      O.emit('data', { type: 'payment', bookingId: b.id }); paint(); U.toast('Part payment removed');
    });
    U.modal({
      title: 'Record payment', sub: O.tpl('From {guest}', { guest: b.guest.name }), body: body,
      actions: [{ label: 'Cancel' }, {
        label: 'Record payment', kind: 'primary', onClick: function () {
          var m = O.invoice.money(b), v = Math.round((+O.$('#inv-pa', body).value || 0) * 100) / 100, how = O.$('#inv-pm', body).value, pd = O.$('#inv-pd', body).value;
          if (!pd || pd > D.TODAY) pd = D.TODAY;
          if (!(v > 0) && m.due > 0) { O.$('.pay-err', body).textContent = O.tr('Enter the amount you received.'); return false; }
          if (v > m.due + 0.005) { O.$('.pay-err', body).textContent = O.tpl('That is more than the {amount} still to pay.', { amount: m2(m.due) }); return false; }
          if (v < m.owed - 0.005) {
            (b.partPaid = b.partPaid || []).push({ at: pd, amount: v, method: how });
            U.toast(O.tpl('Part payment of {amount} recorded', { amount: m2(v) }));
            O.emit('data', { type: 'payment', bookingId: b.id }); return;
          }
          var dep = Math.round((m.got + v - m.total) * 100) / 100; if (dep > 0) b.depositPaid = dep; /* refundable: kept out of the total */
          O.invoice.markPaid(b, how); b.paidAt = pd;
          U.toast('Payment recorded. Receipt ' + b.receiptNo + ' created.');
          O.emit('data', { type: 'payment', bookingId: b.id });
          if (S.autoReceipt !== 'off' && canSend()) setTimeout(function () { O.invoice.send(D.booking(b.id) || b, ['receipt']); }, 0); /* a person presses Send */
        }
      }]
    });
  }
  O.invoice.record = function (b) { S = D.invoiceSettings || S; recordPayment(b); }; /* the booking drawer uses the same form */
  /* document preview; "Send to guest" only for people who may send */
  function viewDoc(b, kind) {
    if (kind === 'receipt' && !b.paidAt) { if (canPay()) recordPayment(b); else U.toast('No payment yet, so there is no receipt. ' + NO_PAY + '.', 'bad'); return; }
    var isR = kind === 'receipt', acts = [{ label: 'Download PDF', onClick: function () { O.invoice.pdf(b, kind); return false; } }];
    if (canSend()) acts.push({ label: 'Send to guest', kind: 'primary', onClick: function () { setTimeout(function () { O.invoice.send(b, [kind]); }, 0); } });
    else acts.push({ label: 'Close', kind: 'primary' });
    U.modal({ title: isR ? 'Payment receipt ' + (b.receiptNo || '') : 'Invoice ' + b.invoiceNo, sub: b.guest.name + ' · ' + prop(b.propertyId).name, size: 'wide',
      body: '<div class="pv-wrap inv-pv">' + O.invoice.html(b, kind) + '</div>', actions: acts, autofocus: false });
  }
  function sendOne(b) {
    if (!canSend()) { U.toast(NO_SEND + '. An account owner can allow it in Staff Access.', 'bad'); return; }
    O.invoice.send(b, b.paidAt ? ['invoice', 'receipt'] : ['invoice']);
  }
  /* email many guests, one after the other. hand: the rows were ticked by hand (else only stays that have not ended start ticked) */
  function bulkSend(list, hand) {
    var onlyNew = true, busy = false, stop = false, pick = {}, state = {}, go;
    list.forEach(function (b) { pick[b.id] = hand || b.checkOut >= D.TODAY; });
    var body = O.html('<div class="stack inv-bsend">' +
      '<div class="note">Each guest gets an email with their own invoice, plus the payment receipt when the booking is paid. Guests with no email address are skipped: send theirs on WhatsApp from the booking.</div>' +
      '<label class="check"><input type="checkbox" name="onlynew" checked><span>Skip documents that were already sent</span></label>' +
      '<div class="bs-list">' + list.map(function (b) {
        return '<label class="bs-row" data-id="' + esc(b.id) + '"><input type="checkbox" class="check-in" data-pick aria-label="' + esc(O.tpl('Send to {guest}', { guest: b.guest.name })) + '"><div style="min-width:0"><div class="bs-nm">' + esc(b.guest.name) + '<span>' + esc(b.invoiceNo) + '</span></div><div class="bs-sb bs-docs"></div></div></label>';
      }).join('') + '</div><div class="small muted bs-sum" role="status"></div></div>');
    function docsFor(b) {
      var out = [];
      if (!onlyNew || !b.invoiceSent) out.push('invoice');
      if (b.paidAt && (!onlyNew || !b.receiptSent)) out.push('receipt');
      return out;
    }
    function able(b) { return !!b && state[b.id] !== 'ok' && !!O.invoice.emailOf(b) && docsFor(b).length > 0; }
    function todo() { return list.map(function (b) { return D.booking(b.id); }).filter(function (b) { return b && pick[b.id] && able(b); }); }
    function paint() {
      O.$$('.bs-row', body).forEach(function (row) {
        var b = D.booking(row.dataset.id); if (!b) return;
        var docs = docsFor(b), box = O.$('[data-pick]', row), s = state[b.id], el = O.$('.bs-docs', row);
        box.disabled = busy || !able(b); box.checked = s === 'ok' || (able(b) && !!pick[b.id]);
        el.style.color = s && s !== 'ok' && s !== 'busy' ? 'var(--bad)' : '';
        el.textContent = s === 'ok' ? O.tr('Sent') : s === 'busy' ? O.tr('Sending…') : s ? O.tpl('Not sent. {why}', { why: O.tr(s) })
          : !docs.length ? O.tr('Nothing new to send') : !O.invoice.emailOf(b) ? O.tr('No email address on the booking')
          : O.i18nKeep(docs.map(function (k) { return k === 'invoice' ? O.tr('Invoice') : O.tpl('Receipt {no}', { no: b.receiptNo }); }).join(' + ') + ' → ' + shownAddr(b, 'Email'));
      });
      var n = todo().length, no = list.filter(function (b) { return !O.invoice.emailOf(b); }).length;
      if (!busy) O.$('.bs-sum', body).textContent = O.i18nKeep((n ? O.tpl('{guests} will get an email.', { guests: fmt.plural(n, 'guest') }) : O.tr('Nobody to email.')) + (no ? ' ' + O.tpl('{guests} with no email address.', { guests: fmt.plural(no, 'guest') }) : ''));
      if (go) { go.disabled = busy || !n; go.textContent = busy ? O.tr('Sending…') : O.tpl('Send {n}', { n: n }); }
    }
    body.addEventListener('change', function (e) {
      if (e.target.name === 'onlynew') onlyNew = e.target.checked;
      if (e.target.hasAttribute('data-pick')) pick[e.target.closest('.bs-row').dataset.id] = e.target.checked;
      paint();
    });
    U.modal({
      title: 'Email invoices and receipts', sub: O.tpl('{guests} in this list', { guests: fmt.plural(list.length, 'guest') }), body: body, size: 'wide', autofocus: false,
      onClose: function () { stop = true; },
      onOpen: function (el) { go = O.$('#bs-go', el); paint(); },
      actions: [{ label: 'Close' }, {
        label: 'Send', kind: 'primary', id: 'bs-go', onClick: function () {
          if (busy) return false;
          var q = todo(), sent = 0, bad = 0, demo = false, i = 0; if (!q.length) return false;
          busy = true; stop = false;
          (function next() {
            if (stop || i >= q.length) {
              busy = false; st.sel = {};
              if (sent) O.emit('data', { type: 'sent' });
              if (!stop) paint();
              U.toast(demo ? O.tpl('{guests} marked as sent. This is a sample workspace, so no email went out.', { guests: fmt.plural(sent, 'guest') })
                : O.tpl(bad ? 'Emailed {guests}. {bad} not sent: see the list.' : 'Emailed {guests}', { guests: fmt.plural(sent, 'guest'), bad: bad }), bad ? 'bad' : undefined);
              return;
            }
            var b = D.booking(q[i].id), t0 = Date.now(); i++;
            if (!able(b)) { next(); return; }
            state[b.id] = 'busy'; paint(); O.$('.bs-sum', body).textContent = O.tpl('Sending {i} of {n}. Keep this window open.', { i: i, n: q.length });
            O.invoice.email(b, docsFor(b)).then(function (r) { state[b.id] = 'ok'; sent++; demo = demo || !!r.demo; }, function (e) { state[b.id] = (e && e.message) || 'Please try again.'; bad++; })
              .then(function () { paint(); setTimeout(next, Math.max(0, demo ? 0 : 700 - (Date.now() - t0))); }); /* the email service takes two a second */
          })();
          return false;
        }
      }]
    });
  }
  function exportCSV(list) {
    var r = range();
    var cc = canContacts(); /* without bookings.contacts the phone and email columns are left out */
    var mc = O.multiCur(), cl = function (l) { return mc ? l : l + ' (' + fmt.cur() + ')'; }; /* several currencies: a Currency column instead of the symbol in the headers */
    var out = [['Invoice no', 'Invoice date', 'Receipt no', 'Paid on', 'Booking', 'Guest', 'Country'].concat(cc ? ['Phone', 'Email'] : []).concat(['Property', 'Platform', 'Check-in', 'Check-out', 'Nights', cl('Accommodation'), cl('Cleaning'), cl('Extra charges'), cl('Tourism tax'), cl('Total')]).concat(mc ? ['Currency'] : []).concat(['Payment method', 'Invoice sent', 'Receipt sent'])];
    list.forEach(function (b) {
      out.push([b.invoiceNo, b.invoiceDate, b.receiptNo || '', b.paidAt || '', b.id, b.guest.name, b.guest.countryName].concat(cc ? [b.guest.phone, b.guest.email] : []).concat([prop(b.propertyId).name, U.platName(b.channel), b.checkIn, b.checkOut, b.nights,
        b.accommodation.toFixed(2), b.cleaningFee.toFixed(2), O.stayprice.extras(b).toFixed(2), b.tourismTax.toFixed(2), b.total.toFixed(2)]).concat(mc ? [O.curOf(b)] : []).concat([b.paidAt ? b.payMethod : '',
        b.invoiceSent ? b.invoiceSent.at + ' by ' + b.invoiceSent.via : 'Not sent', b.receiptSent ? b.receiptSent.at + ' by ' + b.receiptSent.via : (b.paidAt ? 'Not sent' : 'Awaiting payment')]));
    });
    O.downloadCSV('Invoices-' + r.from + '-to-' + r.to + '.csv', out);
  }
  var menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function openMenu(btn, b) {
    closeMenu();
    menuEl = O.html('<div class="pop-menu open inv-menu" role="menu">' +
      '<button type="button" class="pop-opt" data-m="pdf-inv" role="menuitem">' + O.icon('download') + 'Download invoice PDF</button>' +
      '<button type="button" class="pop-opt" data-m="pdf-rcp" role="menuitem"' + (b.paidAt ? '' : ' disabled') + '>' + O.icon('download') + 'Download receipt PDF</button>' +
      (b.paidAt || !canPay() ? '' : '<button type="button" class="pop-opt" data-m="pay" role="menuitem">' + O.icon('check') + 'Record payment</button>') +
      '<button type="button" class="pop-opt" data-m="open" role="menuitem">' + O.icon('bookings') + 'Open booking ' + esc(b.id) + '</button></div>');
    document.body.appendChild(menuEl);
    var r = btn.getBoundingClientRect(), w = menuEl.offsetWidth, h = menuEl.offsetHeight;
    var top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = r.top - h - 6;
    top = Math.max(8, Math.min(window.innerHeight - h - 8, top));
    menuEl.style.top = top + 'px'; menuEl.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
    menuEl.addEventListener('click', function (e) {
      e.stopPropagation();
      var x = e.target.closest('[data-m]'); if (!x || x.disabled) return;
      var m = x.dataset.m; closeMenu();
      if (m === 'pdf-inv') O.invoice.pdf(b, 'invoice');
      if (m === 'pdf-rcp') O.invoice.pdf(b, 'receipt');
      if (m === 'pay') recordPayment(b);
      if (m === 'open') O.booking.open(b.id);
    });
  }
  document.addEventListener('click', function (e) { if (menuEl && !menuEl.contains(e.target)) closeMenu(); });
  window.addEventListener('scroll', closeMenu, true);
  window.addEventListener('resize', closeMenu);

  /* ------------------------------------------------------------------ render pieces */
  /* the one figure that stays at the top: every open invoice (any date) in the view currency, overdue ones called out */
  function awaitingCard() {
    var open = openInvoices().filter(O.inCur), od = open.filter(isOverdue), total = sum(open, function (b) { return O.invoice.money(b).owed; });
    var next = open.filter(function (b) { return !isOverdue(b); }).sort(function (a, b) { return dueDate(a) < dueDate(b) ? -1 : 1; })[0];
    var odHTML = od.length ? U.pill(od.length + ' overdue · ' + fmt.money(sum(od, function (b) { return O.invoice.money(b).owed; })), 'bad') + '<span>oldest due ' + d.fmt(od.map(dueDate).sort()[0]) + '</span>'
      : open.length ? U.pill('Nothing overdue', 'ok') + (next ? '<span>next due ' + (dueDate(next) === D.TODAY ? 'today' : d.fmt(dueDate(next))) + '</span>' : '') : '';
    var stats = O.allowed('statistics') ? '<button type="button" class="btn btn-quiet btn-sm" data-act="stats">' + O.icon('statistics') + 'See statistics</button>' : '';
    return '<div class="card inv-await"><div class="aw-main"><span class="aw-k">Awaiting payment</span><span class="aw-v">' + fmt.money(total) + '</span>' +
      '<span class="aw-n">' + (open.length ? fmt.plural(open.length, 'open invoice') + ', any date' : D.bookings.some(function (b) { return b.invoiceNo; }) ? 'Every invoice is paid' : 'No invoices yet') + '</span></div>' +
      (odHTML ? '<div class="aw-od">' + odHTML + '</div>' : '') +
      '<div class="aw-acts">' + (open.length ? '<button type="button" class="btn btn-ghost btn-sm" data-act="showopen">Show them</button>' : '') + stats + '</div></div>';
  }
  function filtersHTML(b0) {
    var q = b0.filter(matchQ);
    var chips = STATUSES.map(function (s) {
      var n = q.filter(function (b) { return matchStatus(b, s[0]); }).length;
      return '<button type="button" class="chip' + (st.status === s[0] ? ' on' : '') + '" data-status="' + s[0] + '" aria-pressed="' + (st.status === s[0]) + '">' + esc(s[1]) + ' <span class="n">' + n + '</span></button>';
    }).join('');
    return '<div class="inv-filters"><div class="toolbar"><span data-slot="range"></span>' +
      '<label class="sr-only" for="inv-plat">Platform</label><select class="select" id="inv-plat" data-f="plat"><option value="">All platforms</option>' + D.channelOrder.map(function (c) { return '<option value="' + c + '"' + (st.plat === c ? ' selected' : '') + '>' + esc(U.platName(c)) + '</option>'; }).join('') + '</select>' +
      '<label class="sr-only" for="inv-prop">Property</label><select class="select" id="inv-prop" data-f="prop">' + U.propOptions(st.prop, { all: 'All properties' }) + '</select>' +
      '<div class="search">' + O.icon('search') + '<label class="sr-only" for="inv-q">Search invoices</label><input id="inv-q" type="search" placeholder="Search guest or invoice" value="' + esc(st.q) + '"></div>' +
      '</div><div class="chips" role="group" aria-label="Status">' + chips + '</div></div>';
  }
  function rowHTML(b) {
    var p = prop(b.propertyId), on = !!st.sel[b.id];
    return '<tr class="click' + (on ? ' on' : '') + '" data-id="' + b.id + '">' +
      '<td><input type="checkbox" class="check-in" data-sel="' + b.id + '"' + (on ? ' checked' : '') + ' aria-label="Select invoice ' + esc(b.invoiceNo) + '"></td>' +
      '<td class="c-inv"><div class="inv-no">' + esc(b.invoiceNo) + '</div><div class="inv-sub">' + d.fmtY(b.invoiceDate) + '</div></td>' +

      '<td class="c-guest"><div class="inv-guest">' + U.platIcon(b.channel) + '<div style="min-width:0"><div class="inv-nm">' + esc(b.guest.name) + '</div><div class="inv-sub">' + esc(b.guest.countryName) + ' · ' + esc(b.id) + '</div></div></div></td>' +
      '<td class="c-prop"><span class="nowrap">' + esc(p.short) + '</span></td>' +
      '<td class="c-stay"><span class="nowrap">' + d.fmtRange(b.checkIn, b.checkOut) + '</span><div class="inv-sub">' + fmt.plural(b.nights, 'night') + '</div></td>' +
      '<td class="c-total num"><b>' + fmt.money(b.total, { cur: b }) + '</b>' + (b.tourismTax && O.tourismTaxApplies(b) ? '<div class="inv-sub">incl. tax ' + fmt.money(b.tourismTax, { cur: b }) + '</div>' : '') + (!b.paidAt && b.partPaid ? '<div class="inv-sub">' + esc(O.tpl('{amount} received', { amount: fmt.money(O.invoice.money(b).got, { cur: b }) })) + '</div>' : '') + '</td>' +
      '<td class="c-ist">' + O.invoice.statusHTML(b, 'invoice') + (b.invoiceSent ? '<div class="inv-sub">' + (b.invoiceSent.at === D.TODAY ? 'Today' : d.fmt(b.invoiceSent.at)) + '</div>' : '') + '</td>' +
      '<td class="c-rst">' + O.invoice.statusHTML(b, 'receipt') + (b.receiptNo ? '<div class="inv-sub">' + esc(O.tpl('{no} · paid {date}', { no: b.receiptNo, date: d.fmt(b.paidAt) })) + '</div>' : dueHTML(b)) + '</td>' +
      '<td class="c-acts"><div class="inv-acts">' +
      '<button type="button" class="ib" data-act="inv" aria-label="View invoice ' + esc(b.invoiceNo) + '" title="View invoice">' + O.icon('file') + '</button>' +
      (b.paidAt ? '<button type="button" class="ib" data-act="rcp" aria-label="View receipt ' + esc(b.receiptNo) + '" title="View receipt">' + O.icon('check') + '</button>'
        : '<button type="button" class="ib" data-act="rcp" aria-label="Record payment"' + (canPay() ? ' title="Record payment"' : ' disabled title="' + NO_PAY + '"') + '>' + O.icon('card') + '</button>') +
      '<button type="button" class="ib" data-act="send" aria-label="' + esc(O.tpl('Send to {guest}', { guest: b.guest.name })) + '"' + (canSend() ? ' title="Send to guest"' : ' disabled title="' + NO_SEND + '"') + '>' + O.icon('send') + '</button>' +
      '<button type="button" class="ib" data-act="more" aria-label="More actions for ' + esc(b.invoiceNo) + '" title="Download PDF and more">' + O.icon('more') + '</button>' +
      '</div></td></tr>';
  }
  function dueHTML(b) {
    if (b.paidAt || b.status === 'cancelled') return '';
    var due = dueDate(b), od = due < D.TODAY;
    return '<div class="inv-due' + (od ? ' od' : '') + '">' + (od ? 'Overdue since ' + d.fmt(due) : due === D.TODAY ? 'Due today' : 'Due ' + d.fmt(due)) + '</div>';
  }
  /* empty states: one sentence and the next useful action */
  function emptyHTML(b0) {
    if (b0.length) return U.empty('No invoices match these filters. Try another status or clear the search.', '🧾') + '<div class="inv-empty"><button type="button" class="btn btn-ghost btn-sm" data-act="clear">Clear filters</button></div>';
    var any = D.bookings.some(function (b) { return b.invoiceNo; });
    if (any) return U.empty('No invoices are dated in this range. Choose a longer date range.', '🧾') + '<div class="inv-empty"><button type="button" class="btn btn-ghost btn-sm" data-act="alldates">Show all dates</button></div>';
    var noProps = !D.properties.length, can = noProps ? O.can('properties.create') : O.can('bookings.create');
    return U.empty('Each confirmed booking gets its invoice here automatically, and a receipt once it is paid.', '🧾') +
      (can ? '<div class="inv-empty"><button type="button" class="btn btn-primary btn-sm" data-act="' + (noProps ? 'goprops' : 'gobookings') + '">' + O.icon('plus') + (noProps ? 'Add your first property' : 'Add a booking') + '</button></div>' : '');
  }
  function tableCard(b0, list) {
    var shown = list.slice(0, st.limit);
    var selIds = Object.keys(st.sel).filter(function (k) { return st.sel[k]; });
    var allOn = list.length && list.every(function (b) { return st.sel[b.id]; });
    var r = range();
    var head = '<div class="card-head"><div><h3>Invoices and receipts</h3><div class="sub">' + esc(O.tpl('{count} dated {range}', { count: fmt.plural(list.length, 'invoice'), range: U.rangeLabel(r.from, r.to) })) + (st.status !== 'all' ? ' · ' + esc(STATUSES.filter(function (s) { return s[0] === st.status; })[0][1].toLowerCase()) : '') + '</div></div>' +
      '<div class="row-flex wrap">' + (st.status !== 'all' || st.plat || st.prop || st.q ? '<button type="button" class="btn btn-quiet btn-sm" data-act="clear">Clear filters</button>' : '') + '</div></div>';
    var bulk = selIds.length ? '<div class="inv-bulk" role="region" aria-label="Selection"><b>' + selIds.length + ' selected</b><span class="muted">' + fmt.money(sum(selIds.map(D.booking).filter(function (b) { return b && O.inCur(b); }), function (b) { return b.total; })) + '</span>' +
      (canSend() ? '<button type="button" class="btn btn-primary btn-sm" data-act="bulksend">' + O.icon('send') + 'Send selected</button>' : '') +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="bulkcsv">' + O.icon('download') + 'Export selected</button>' +
      '<button type="button" class="btn btn-quiet btn-sm" data-act="selnone">Clear selection</button></div>' : '';
    var body = list.length ? '<div class="table-wrap"><table class="table inv-table"><thead><tr>' +
      '<th><input type="checkbox" class="check-in" data-selall' + (allOn ? ' checked' : '') + ' aria-label="Select all ' + list.length + ' invoices"></th>' +
      '<th>Invoice</th><th>Guest</th><th>Property</th><th>Stay</th><th class="num">Total</th><th>Invoice status</th><th>Receipt</th><th class="right">Actions</th></tr></thead><tbody>' +
      shown.map(rowHTML).join('') + '</tbody></table></div>' +
      (list.length > shown.length ? '<div class="inv-more-row"><button type="button" class="btn btn-ghost btn-sm" data-act="more-rows">Show ' + Math.min(25, list.length - shown.length) + ' more · ' + (list.length - shown.length) + ' hidden</button></div>' : '')
      : emptyHTML(b0);
    return '<div class="card inv-list">' + head + filtersHTML(b0) + bulk + body + '</div>';
  }
  function seg(name, val, opts, label) {
    return '<div class="seg" role="group" aria-label="' + esc(label || name) + '">' + opts.map(function (o) { return '<button type="button" data-set="' + name + '" data-v="' + o[0] + '" class="' + (val === o[0] ? 'on' : '') + '" aria-pressed="' + (val === o[0]) + '">' + esc(o[1]) + '</button>'; }).join('') + '</div>';
  }
  function settingsCard() {
    var ws = O.ws();
    var sendOpts = [['auto', 'Auto'], ['Email', 'Email'], ['WhatsApp', 'WhatsApp'], ['off', 'Off']];
    var ro = !canSet(), pay = S.pay || {};
    return '<div class="card"><div class="card-head"><div><h3>Invoice settings</h3><div class="sub">Applies to every invoice and receipt created from now on</div></div></div><div class="card-body">' +
      (ro ? '<div class="inv-ro">' + O.icon('lock') + 'You can see these settings. Your access does not include changing them.</div>' : '') +
      '<fieldset class="inv-set"' + (ro ? ' disabled' : '') + '>' +
      '<div class="set-row"><div><div class="t">Open the send window for new bookings</div><div class="s">After you add a direct booking, its invoice is ready to send. You press Send. Auto uses email when the booking has an address, else WhatsApp.</div></div><div class="ctl">' + seg('autoInvoice', S.autoInvoice, sendOpts, 'Open the send window for new bookings') + '</div></div>' +
      '<div class="set-row"><div><div class="t">Open the send window after a payment</div><div class="s">After you record a full payment, its receipt is ready to send. You press Send.</div></div><div class="ctl">' + seg('autoReceipt', S.autoReceipt, sendOpts, 'Open the send window after a payment') + '</div></div>' +
      '<div class="set-row" style="display:block"><div class="t">Numbering</div><div class="s">Use {YYYY}, {YY} and {MM} for the date and end with {seq}, the running number. Numbers never repeat or skip.</div>' +
      '<div class="set-num"><div class="field"><label for="inv-pat">Invoices</label><input class="input" id="inv-pat" data-pat="invPattern" value="' + esc(S.invPattern) + '"><span class="hint">Next: <b class="nx-inv">' + esc(nextNo('invoice')) + '</b></span></div>' +
      '<div class="field"><label for="rcp-pat">Receipts</label><input class="input" id="rcp-pat" data-pat="rcpPattern" value="' + esc(S.rcpPattern) + '"><span class="hint">Next: <b class="nx-rcp">' + esc(nextNo('receipt')) + '</b></span></div></div></div>' +
      '<div class="set-row" style="display:block"><div class="row-flex" style="justify-content:space-between;align-items:flex-start"><div><div class="t">Company details on documents</div><div class="s">Taken from your workspace.</div></div><button type="button" class="btn btn-ghost btn-xs" data-act="brand">' + O.icon('edit') + 'Edit in Brand &amp; Setup</button></div>' +
      '<dl class="co"><dt>Name</dt><dd>' + esc(ws.legal || ws.name) + '</dd><dt>Registration</dt><dd>' + (!ws.regNo || /^add /i.test(ws.regNo) ? '<span class="pill warn">Not added yet</span>' : esc(ws.regNo)) + '</dd><dt>Address</dt><dd>' + esc(ws.address || '–') + '</dd><dt>Contact</dt><dd>' + esc(ws.email || '') + ' · ' + esc(ws.phone || '') + '</dd></dl></div>' +
      '<div class="set-row" style="display:block"><div class="t">How guests pay</div><div class="s">Printed on unpaid invoices for direct bookings. Leave it empty to ask guests to contact you.</div>' +
      '<div class="set-num"><div class="field"><label for="pay-bank">Bank</label><input class="input" id="pay-bank" data-pay="bank" maxlength="60" value="' + esc(pay.bank || '') + '" placeholder="e.g. Maybank"></div>' +
      '<div class="field"><label for="pay-acct">Account number</label><input class="input" id="pay-acct" data-pay="acct" maxlength="40" inputmode="numeric" value="' + esc(pay.acct || '') + '"></div>' +
      '<div class="field"><label for="pay-name">Account name</label><input class="input" id="pay-name" data-pay="name" maxlength="80" value="' + esc(pay.name || '') + '" placeholder="' + esc(ws.legal || ws.name) + '"></div>' +
      '<div class="field"><label for="pay-dep">' + esc(O.tpl('Refundable deposit ({cur})', { cur: fmt.cur() })) + '</label><input class="input" id="pay-dep" type="number" inputmode="decimal" min="0" step="1" value="' + (+S.deposit || '') + '" placeholder="0"><span class="hint">Added to new direct invoices, never counted as revenue</span></div></div>' +
      '<div class="pay-qr">' + (pay.qr ? '<img src="' + esc(pay.qr) + '" alt="DuitNow QR code">' : '') + '<label class="btn btn-ghost btn-sm" for="pay-qr">' + O.icon('upload') + (pay.qr ? 'Replace DuitNow QR' : 'Add DuitNow QR') + '</label><input type="file" id="pay-qr" accept="image/png,image/jpeg,image/webp"' + (ro ? ' disabled' : '') + '>' + (pay.qr ? '<button type="button" class="btn btn-quiet btn-sm" data-act="qr-off">Remove</button>' : '') + '</div></div>' +
      '<div class="set-row"><div><div class="t">Tourism tax line</div><div class="s">RM 10 per room per night for foreign guests. Malaysians are exempt. Shown on the invoice and passed through, not counted as revenue.</div></div><div class="ctl"><button type="button" class="switch' + (S.tourismTax ? ' on' : '') + '" data-tog="tourismTax" role="switch" aria-checked="' + S.tourismTax + '" aria-label="Tourism tax line"></button></div></div>' +
      '<div class="set-row" style="display:block"><div class="row-flex" style="justify-content:space-between;align-items:flex-start;gap:14px"><div><div class="t">Service tax (SST)</div><div class="s">Turn on once you are registered. Registration is required when taxable sales pass RM 500,000 in 12 months.</div></div><button type="button" class="switch' + (S.sst ? ' on' : '') + '" data-tog="sst" role="switch" aria-checked="' + S.sst + '" aria-label="Service tax"></button></div>' +
      (S.sst ? '<div class="sst-fields"><div class="field"><label for="sst-no">SST registration no.</label><input class="input" id="sst-no" data-sst="sstNo" value="' + esc(S.sstNo) + '" placeholder="e.g. W10-1808-32000123"></div><div class="field"><label for="sst-rate">Rate</label><select class="select" id="sst-rate" data-sst="sstRate">' + [6, 8].map(function (r) { return '<option value="' + r + '"' + (+S.sstRate === r ? ' selected' : '') + '>' + r + '%</option>'; }).join('') + '</select></div></div>' : '') +
      '</div></fieldset></div></div>';
  }
  /* the QR picture, made small enough for the shared settings record (it must stay sharp enough to scan) */
  function readQR(file) {
    var url = URL.createObjectURL(file), im = new Image();
    im.onerror = function () { URL.revokeObjectURL(url); U.toast('That image could not be read. Try a PNG or JPG.', 'bad'); };
    im.onload = function () {
      var out = null, w = im.naturalWidth, h = im.naturalHeight;
      [[720, 'image/png'], [720, 'image/jpeg'], [560, 'image/jpeg'], [420, 'image/jpeg']].some(function (q) {
        var k = Math.min(1, q[0] / Math.max(w, h)), cv = document.createElement('canvas'), cx = cv.getContext('2d');
        cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k)); cx.fillStyle = '#FFFFFF'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height);
        var u = cv.toDataURL(q[1], 0.85); if (u.length < 110000) out = u; return !!out;
      });
      URL.revokeObjectURL(url);
      if (!out) { U.toast('That image is too detailed. Crop it to the QR code and try again.', 'bad'); return; }
      S.pay = S.pay || {}; S.pay.qr = out; U.toast('DuitNow QR saved. Scan it on a test invoice to be sure.'); O.emit('data', { type: 'invoiceSettings' });
    };
    im.src = url;
  }
  function previewCard() {
    var ok = function (b) { return b.invoiceNo && b.status !== 'cancelled' && D.propById[b.propertyId]; };
    var paid = D.bookings.filter(function (b) { return ok(b) && b.paidAt && b.tourismTax; }).sort(function (a, b) { return a.paidAt < b.paidAt ? 1 : -1; })[0] ||
      D.bookings.filter(function (b) { return ok(b) && b.paidAt; })[0] || D.bookings.filter(ok)[0];
    if (!paid) return '<div class="card"><div class="card-head"><div><h3>What guests receive</h3><div class="sub">Uses your logo and brand colours</div></div></div><div class="card-body">' + U.empty('A preview of the invoice and receipt appears here once you have your first booking.', '🧾') + '</div></div>';
    var pv = st.preview === 'receipt' && !paid.paidAt ? 'invoice' : st.preview;
    return '<div class="card"><div class="card-head"><div><h3>What guests receive</h3><div class="sub">' + esc(paid.guest.name) + ' · ' + esc(prop(paid.propertyId).short) + ' · uses your logo and brand colours</div></div>' +
      U.seg([['invoice', 'Invoice'], ['receipt', 'Receipt']], pv, 'data-pv') + '</div>' +
      '<div class="card-body"><div class="pv-wrap">' + O.invoice.html(paid, pv) + '</div>' + taxNote() + '</div></div>';
  }
  function taxNote() {
    var parts = [];
    if (S.sst) parts.push('add service tax (SST ' + (+S.sstRate || 8) + '%) on accommodation and cleaning' + (S.sstNo ? ' with registration ' + S.sstNo : ''));
    if (!S.tourismTax) parts.push('leave out the tourism tax line');
    return parts.length ? '<div class="note warn small" style="margin-top:10px">Invoices created from now on ' + esc(parts.join(' and ')) + '. Documents already issued, like this one, stay as they were.</div>' : '';
  }
  function logCard() {
    var ev = [];
    D.bookings.forEach(function (b) {
      if (b.status === 'cancelled') return;
      var invT = b.invoiceSent ? (b.invoiceSent.time || (b.invoiceSent.at === b.invoiceDate ? b.createdAt.slice(11, 16) : '09:00')) : null;
      if (b.invoiceSent) ev.push({ at: b.invoiceSent.at + 'T' + invT, b: b, kind: 'invoice', via: b.invoiceSent.via });
      if (b.receiptSent) ev.push({ at: b.receiptSent.at + 'T' + (b.receiptSent.time || (invT && b.invoiceSent.at === b.receiptSent.at ? invT : '09:30')), b: b, kind: 'receipt', via: b.receiptSent.via });
    });
    ev.sort(function (a, b) { return a.at !== b.at ? (a.at < b.at ? 1 : -1) : (a.kind === 'receipt' ? -1 : 1); });
    ev = ev.filter(function (e) { return e.at <= D.NOW || e.b.invoiceSent && e.b.invoiceSent.time; }).slice(0, 7);
    return '<div class="card"><div class="card-head"><div><h3>Recently sent</h3><div class="sub">Newest first</div></div></div><div class="card-body" style="padding-top:4px;padding-bottom:4px">' +
      (ev.length ? ev.map(function (e) {
        return '<div class="log-row"><span class="log-ic" aria-hidden="true">' + O.icon(e.via === 'WhatsApp' ? 'whatsapp' : 'mail') + '</span><div style="min-width:0"><div>' + O.tpl('{doc} to {guest}', { doc: { raw: '<b>' + esc(e.kind === 'invoice' ? O.tpl('Invoice {no}', { no: e.b.invoiceNo }) : O.tpl('Receipt {no}', { no: e.b.receiptNo })) + '</b>' }, guest: { raw: esc(e.b.guest.name) } }) + '</div><div class="small muted">' + esc(e.via) + ' · ' + esc(prop(e.b.propertyId).short) + '</div></div><span class="when">' + esc(e.at.slice(0, 10) === D.TODAY ? O.tpl('Today, {time}', { time: fmt.time(e.at.slice(11, 16)) }) : d.fmt(e.at.slice(0, 10))) + '</span></div>';
      }).join('') : U.empty('Nothing has been sent yet.', '✉')) +
      '</div><div class="card-foot">Emails go out from Orbique. WhatsApp ones were marked as sent by your team.</div></div>';
  }

  /* ------------------------------------------------------------------ page */
  O.page('invoices', {
    desc: 'One invoice per booking, one receipt per payment, sent straight to the guest',
    render: function (root, ctx) {
      closeMenu();
      if (!D.invoiceSettings) D.invoiceSettings = { autoInvoice: 'auto', autoReceipt: 'auto', invPattern: 'INV-{YYYY}-{seq}', rcpPattern: 'RCP-{YYYY}-{seq}', tourismTax: true, sst: false, sstNo: '', sstRate: 8, dueDays: 7 };
      S = D.invoiceSettings;
      if (ctx.fresh && ctx.params) {
        if (ctx.params.status) { st.status = ctx.params.status; st.limit = 25; }
        if (ctx.params.q || ctx.params.bookingId) st.q = ctx.params.q || ctx.params.bookingId;
      }
      var b0 = base(), list = rows(), todo = unsent(b0);
      Object.keys(st.sel).forEach(function (k) { if (!list.some(function (b) { return b.id === k; })) delete st.sel[k]; });
      ctx.setActions(O.curSwitchHTML() + '<button type="button" class="btn btn-ghost" data-top="csv"' + (list.length ? '' : ' disabled title="Nothing to export in this view"') + '>' + O.icon('download') + 'Export CSV</button>' +
        '<button type="button" class="btn btn-primary" data-top="sendall"' + (!canSend() ? ' disabled title="' + NO_SEND + '"' : todo.length ? '' : ' disabled title="Every invoice and receipt in this range has been sent"') + '>' + O.icon('send') + 'Send unsent' + (todo.length && canSend() ? ' (' + todo.length + ')' : '') + '</button>');
      root.innerHTML = '<div class="pg-invoices">' +
        awaitingCard() + tableCard(b0, list) +
        '<div class="inv-bottom">' + settingsCard() + '<div class="stack">' + previewCard() + logCard() + '</div></div></div>';

      U.mount(root, 'range', U.dateRange({
        preset: st.preset, from: st.from, to: st.to, presets: PRESETS,
        onChange: function (v) { st.preset = v.preset; st.from = v.from; st.to = v.to; st.limit = 25; ctx.rerender(); }
      }));

      var acts = ctx.actionsEl; O.curSwitchWire(acts);
      acts.onclick = function (e) {
        var x = e.target.closest('[data-top]'); if (!x || x.disabled) return;
        if (x.dataset.top === 'csv') exportCSV(rows());
        if (x.dataset.top === 'sendall') {
          if (!canSend()) return;
          var all = unsent(base());
          if (all.length) bulkSend(all);
        }
      };

      var page = O.$('.pg-invoices', root);
      page.addEventListener('click', function (e) {
        var t = e.target;
        var chip = t.closest('[data-status]'); if (chip) { st.status = chip.dataset.status; st.limit = 25; ctx.rerender(); return; }
        var pv = t.closest('[data-pv]'); if (pv) { st.preview = pv.dataset.pv; ctx.rerender(); return; }
        var sg = t.closest('[data-set]');
        if (sg) {
          if (!canSet()) return;
          S[sg.dataset.set] = sg.dataset.v;
          var lbl = sg.dataset.set === 'autoInvoice' ? 'Invoices' : 'Receipts';
          U.toast(O.tpl(sg.dataset.v === 'off' ? '{docs}: the send window will not open by itself' : '{docs}: the send window will open, ready to send', { docs: O.tr(lbl) }));
          O.emit('data', { type: 'invoiceSettings' }); return;
        }
        var tg = t.closest('[data-tog]');
        if (tg) {
          if (!canSet()) return;
          var k = tg.dataset.tog; S[k] = !S[k];
          U.toast(k === 'sst' ? (S.sst ? 'Service tax will be added to new invoices. Add your SST registration number.' : 'Service tax removed from new invoices') : (S.tourismTax ? 'Tourism tax line turned on' : 'Tourism tax line turned off for new invoices'));
          O.emit('data', { type: 'invoiceSettings' }); return;
        }
        if (t.matches('[data-selall]')) { var on = t.checked; rows().forEach(function (b) { if (on) st.sel[b.id] = true; else delete st.sel[b.id]; }); ctx.rerender(); return; }
        if (t.matches('[data-sel]')) { if (t.checked) st.sel[t.dataset.sel] = true; else delete st.sel[t.dataset.sel]; ctx.rerender(); return; }
        var a = t.closest('[data-act]');
        if (a) {
          var tr = a.closest('tr[data-id]'), b = tr ? D.booking(tr.dataset.id) : null, act = a.dataset.act;
          if (act === 'inv') viewDoc(b, 'invoice');
          else if (act === 'rcp') viewDoc(b, 'receipt');
          else if (act === 'send') sendOne(b);
          else if (act === 'more') { e.stopPropagation(); if (menuEl && menuEl._for === b.id) closeMenu(); else { openMenu(a, b); menuEl._for = b.id; } }
          else if (act === 'csv') exportCSV(rows());
          else if (act === 'clear') { st.status = 'all'; st.plat = ''; st.prop = ''; st.q = ''; ctx.rerender(); }
          else if (act === 'more-rows') { st.limit += 25; ctx.rerender(); }
          else if (act === 'bulksend') bulkSend(Object.keys(st.sel).map(D.booking).filter(Boolean), true);
          else if (act === 'bulkcsv') exportCSV(Object.keys(st.sel).map(D.booking).filter(Boolean));
          else if (act === 'selnone') { st.sel = {}; ctx.rerender(); }
          else if (act === 'brand') O.go('brand');
          else if (act === 'qr-off') { if (canSet() && S.pay) { delete S.pay.qr; U.toast('DuitNow QR removed'); O.emit('data', { type: 'invoiceSettings' }); } }
          else if (act === 'stats') O.go('statistics', { tab: 'invoices' });
          else if (act === 'showopen') {
            var open = openInvoices(); if (!open.length) return;
            st.preset = null; st.from = open.reduce(function (m, x) { return x.invoiceDate < m ? x.invoiceDate : m; }, D.TODAY); st.to = D.TODAY;
            st.status = 'awaiting'; st.plat = ''; st.prop = ''; st.q = ''; st.limit = 25; ctx.rerender();
            var card = O.$('.pg-invoices .inv-list'); if (card) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
          }
          else if (act === 'alldates') { st.preset = 'since'; st.from = null; st.to = null; ctx.rerender(); }
          else if (act === 'gobookings') O.go('bookings');
          else if (act === 'goprops') O.go('properties');
          return;
        }
        var row = t.closest('tr.click[data-id]');
        if (row && !t.closest('input,button,select,a')) O.booking.open(row.dataset.id);
      });
      page.addEventListener('change', function (e) {
        var t = e.target;
        if (t.dataset.f) { st[t.dataset.f] = t.value; st.limit = 25; ctx.rerender(); }
        if (t.dataset.pay && canSet()) { S.pay = S.pay || {}; S.pay[t.dataset.pay] = t.value.trim(); U.toast('Payment details saved'); O.emit('data', { type: 'invoiceSettings' }); }
        if (t.id === 'pay-dep' && canSet()) {
          var dv = Math.max(0, Math.round((+t.value || 0) * 100) / 100);
          if (dv && !+S.deposit) S.depositFrom = D.TODAY; /* invoices already out keep their amount */
          S.deposit = dv; U.toast(dv ? 'Deposit saved. New direct invoices show it.' : 'Deposit taken off new invoices'); O.emit('data', { type: 'invoiceSettings' });
        }
        if (t.id === 'pay-qr' && canSet() && t.files && t.files[0]) readQR(t.files[0]);
        if (t.dataset.sst && canSet()) { S[t.dataset.sst] = t.dataset.sst === 'sstRate' ? +t.value : t.value; U.toast('Service tax details saved'); O.emit('data', { type: 'invoiceSettings' }); }
        if (t.dataset.pat && canSet()) {
          var v = t.value.trim();
          if (!/\{seq\}$/.test(v)) { U.toast('End the format with {seq} so every number is unique and keeps counting up', 'bad'); t.value = S[t.dataset.pat]; var k0 = t.dataset.pat === 'invPattern' ? 'invoice' : 'receipt'; O.$(k0 === 'invoice' ? '.nx-inv' : '.nx-rcp', root).textContent = nextNo(k0); return; }
          S[t.dataset.pat] = v; U.toast('Numbering saved. New documents use ' + nextNo(t.dataset.pat === 'invPattern' ? 'invoice' : 'receipt'));
          O.emit('data', { type: 'invoiceSettings' });
        }
      });
      var qIn = O.$('#inv-q', root), qt;
      qIn.addEventListener('input', function () {
        clearTimeout(qt);
        qt = setTimeout(function () { st.q = qIn.value.trim(); st.limit = 25; var pos = qIn.selectionStart; ctx.rerender(); var n = O.$('#inv-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (er) {} } }, 220);
      });
      ['#inv-pat', '#rcp-pat'].forEach(function (sel) {
        var inp = O.$(sel, root); if (!inp) return;
        inp.addEventListener('input', function () {
          var kind = sel === '#inv-pat' ? 'invoice' : 'receipt', key = kind === 'invoice' ? 'invPattern' : 'rcpPattern', old = S[key];
          S[key] = inp.value || old; var nx = nextNo(kind); S[key] = old;
          O.$(kind === 'invoice' ? '.nx-inv' : '.nx-rcp', root).textContent = nx;
        });
      });
    }
  });
})();
