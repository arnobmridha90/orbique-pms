/* Orbique — the accountant pack (a report in pages/healthreports.js, O.accountPack): one ZIP with the profit and loss, the
   lists of income, costs, open amounts and payouts, and the receipts of the chosen months.
   The lists and the ZIP come from api/_lib/shared/accountpack.cjs (O.accountpack). The file is put together in the browser and
   downloaded; nothing is sent anywhere. Files are in English, like the other downloads. */
(function () {
  var O = window.O, D = O.data, M = O.metrics, d = O.d, U = O.ui, fmt = O.fmt;
  var P = O.accountPack = {}, busy = false;
  function person(id) { var s = id && D.staffById(id); return s ? s.name : id ? 'Removed person' : ''; }
  function unit(id) { var p = D.propById[id]; return p ? p.unitNo || p.short || p.name : id ? 'Removed unit' : 'No unit'; }

  P.data = function (E, p) {
    var missing = 0; E.months.forEach(function (m) { if (m >= p.from && m <= p.to) missing += E.month(m).missing.total; });
    return O.accountpack.build({ from: p.from, to: p.to, today: D.TODAY, cur: fmt.cur(), unit: unit, site: U.platName, missing: missing,
      bookings: D.bookings.filter(function (b) { return O.inCur(b); }).map(function (b) { return { id: b.id, unit: b.propertyId, site: b.channel, in: b.checkIn, out: b.checkOut, nights: +b.nights || d.diff(b.checkIn, b.checkOut), acc: b.accommodation, cln: b.cleaningFee, ext: O.stayprice.extras(b), fee: b.platformFee, est: !!b.feeEstimated, tax: b.tourismTax, live: M.live(b), kept: M.kept(b), paidAt: b.paidAt, receiptNo: b.receiptNo, invoiceNo: b.invoiceNo }; }),
      expenses: D.expenses.filter(function (e) { return e.date && O.inCur(e); }).map(function (e) { return { id: e.id, date: e.date.slice(0, 10), unit: e.propertyId || null, type: e.type || 'Others', details: e.type === 'Others' ? e.otherType : '', cls: e.costClass || 'opex', by: person(e.paidBy), method: e.method, claim: e.claimStatus || '', note: e.note, amount: +e.amount || 0, files: O.expFiles.list(e) }; }),
      items: O.finItems.list().filter(function (i) { return !O.multiCur() || !i.cur || i.cur === O.viewCur(); }).concat(
        E.owed.deposits.filter(function (x) { return x.file; }).map(function (x) { var f = O.unitFile.get(x.file); return { kind: 'deposit', title: x.title, party: 'Landlord', unit: x.file, amount: x.amount, date: (f && f.lease && f.lease.start) || null, due: x.due }; })) }); /* deposits written in the unit files */
  };
  function csv(rows) { return '\ufeff' + O.csv(rows.map(function (r) { return r.map(function (v) { return typeof v === 'string' && /^([=+@\t]|-(?!\d))/.test(v) ? "'" + v : v; }); })); }
  /* i18n:off  (the files are in English) */
  function pdf(x, label, texts) {
    return O.pdf.start('Accountant pack', label).then(function (o) {
      var doc = o.doc, y = O.pdf.text(doc, o.y, 'Profit and loss', { bold: true, size: 13 }) + 2, bold = [], m = function (v) { return fmt.money(v, { dp: 2 }).replace('−', '-'); };
      x.lines.forEach(function (l, i) { if (l[2]) bold.push(i); });
      y = O.healthReports.pdfTable(doc, y + 2, [{ label: 'Line' }, { label: 'Amount', align: 'right' }], x.lines.map(function (l) { return [l[0], m(l[1])]; }), { bold: bold }) + 3;
      y = O.pdf.text(doc, y, 'Tourism tax collected for the government, not income: ' + m(x.totals.tax), { size: 9 }) + 3;
      if (texts.length) { y = O.pdf.text(doc, y, 'Please note', { bold: true, size: 11 }) + 1; texts.forEach(function (t) { y = O.pdf.text(doc, y, '- ' + t, { size: 9 }); }); y += 3; }
      O.pdf.text(doc, y, 'Income counts by the nights stayed inside the period, before site fees. Costs count on the date of the expense, as recorded in Orbique. This is a working summary of the records, not audited accounts.', { muted: true, size: 8 });
      var n = doc.getNumberOfPages(); for (var i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(138, 148, 163); doc.text('Page ' + i + ' of ' + n, 105, 290, { align: 'center' }); }
      return new Uint8Array(doc.output('arraybuffer'));
    });
  }
  /* i18n:on */
  function fetchFile(f) {
    return O.expFiles.url(f).then(function (u) { if (!u) throw new Error('no address'); return fetch(u); }).then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); });
  }
  /* four at a time; a file that cannot be read is named in the pack instead of stopping it */
  function receipts(list, tell) {
    var out = [], lost = [], i = 0, done = 0;
    function next() { if (i >= list.length) return Promise.resolve(); var r = list[i++]; return fetchFile(r.file).then(function (u) { out.push({ name: r.name, data: u }); }, function () { lost.push(r.name); }).then(function () { tell(++done, list.length); return next(); }); }
    return Promise.all([next(), next(), next(), next()]).then(function () { out.sort(function (a, b) { return a.name < b.name ? -1 : 1; }); return { files: out, lost: lost.sort() }; });
  }
  /* -> Promise<{name, data, lost}> (also used by the tests). o = {label, texts: what to note, in English, receipts: bool, tell(n, of)} */
  P.make = function (E, p, o) {
    var x = P.data(E, p);
    return Promise.all([pdf(x, o.label, o.texts || []), o.receipts ? receipts(x.receipts, o.tell || function () {}) : { files: [], lost: [] }]).then(function (r) {
      /* i18n:off */
      var files = [{ name: '1 Profit and loss.pdf', data: r[0] }, { name: '2 Income.csv', data: csv(x.income) }, { name: '3 Costs.csv', data: csv(x.costs) }, { name: '4 Open amounts.csv', data: csv(x.owed) }, { name: '5 Payouts received.csv', data: csv(x.payouts) }].concat(r[1].files);
      if (r[1].lost.length) files.push({ name: 'Receipts that could not be read.txt', data: r[1].lost.join('\r\n') });
      /* i18n:on */
      return { name: (O.ws().name + '-accountant-' + p.from.slice(0, 7) + (p.to === p.from ? '' : '-to-' + p.to.slice(0, 7))).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.zip', data: O.accountpack.zip(files, D.TODAY), lost: r[1].lost, count: files.length };
    });
  };
  P.download = function (E, p, o, btn) {
    if (busy || !O.can('reports.export') || !O.finItems.allowed()) return; busy = true; var was = btn.innerHTML; btn.disabled = true; btn.textContent = O.tr('Putting the pack together…');
    P.make(E, p, Object.assign({ tell: function (n, of) { btn.textContent = O.tpl('Receipt {n} of {of}', { n: n, of: of }); } }, o)).then(function (r) {
      if (r.lost.length) U.toast(O.tpl('{n} receipts could not be read. The pack names them.', { n: r.lost.length }), 'bad');
      return O.download(r.name, new Blob([r.data], { type: 'application/zip' }), 'application/zip');
    }).catch(function (e) { if (!/jspdf missing/.test(e && e.message)) { console.error(e); U.toast('The pack could not be made. Please try again.', 'bad'); } }).then(function () { busy = false; btn.innerHTML = was; btn.disabled = false; });
  };
})();
