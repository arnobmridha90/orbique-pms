/* Orbique Command Center: the invoice and the on-screen receipt ("stay ticket", picked by Arnob on 2 Jan 2027).
   One model (O.invoice.model) feeds both the preview (O.invoice.html) and the A4 file (O.invoice.pdf), so they cannot
   disagree. The charge rows always come from O.invoice.lines (core.js).

   The money on an invoice:
     total     the charges (b.total)
     deposit   refundable, never part of b.total or of any revenue figure: D.invoiceSettings.deposit, on direct bookings
               invoiced from depositFrom on; once the booking is paid, what was really taken (b.depositPaid)
     received  b.partPaid [{at, amount, method}] and, once b.paidAt is set, the rest
   How guests pay (bank, account, DuitNow QR) is D.invoiceSettings.pay, printed only on unpaid direct invoices.
   The downloaded receipt stays the formal one (O.formal in core.js). */
(function () {
  var O = window.O, D = O.data, d = O.d, U = O.ui, C = O.color, esc = O.esc;
  function r2(n) { return Math.round((+n || 0) * 100) / 100; }
  function sumOf(list) { return r2((list || []).reduce(function (s, x) { return s + (+x.amount || 0); }, 0)); }

  O.invoice.dueDate = function (b) { /* sites pay by arrival; direct guests 7 days before it, never before the invoice itself */
    if (b.channel !== 'direct') return b.checkIn;
    var due = d.add(b.checkIn, -7);
    return b.invoiceDate && due < b.invoiceDate ? b.invoiceDate : due;
  };
  O.invoice.money = function (b) {
    var S = D.invoiceSettings || {}, parts = b.partPaid || [], got = sumOf(parts), total = r2(b.total), dep;
    if (b.paidAt) dep = r2(b.depositPaid);
    else dep = b.channel === 'direct' && +S.deposit > 0 && S.depositFrom && (b.invoiceDate || D.TODAY) >= S.depositFrom ? r2(S.deposit) : 0;
    var received = parts.map(function (p) { return { at: p.at, amount: r2(p.amount), method: p.method || '' }; }), rest = r2(total + dep - got);
    if (b.paidAt && (rest > 0 || !received.length)) received.push({ at: b.paidAt, amount: rest, method: b.payMethod || '' });
    return { total: total, deposit: dep, received: received, got: got, due: b.paidAt ? 0 : Math.max(0, rest), owed: b.paidAt ? 0 : Math.max(0, r2(total - got)) };
  };
  /* the charge rows, made to add up to b.total. Booking sites often leave the tourism tax out of the total (they collect it
     themselves) or put service tax in it without a line of its own */
  function rowsOf(b) {
    var site = b.channel === 'direct' ? '' : U.platName(b.channel), note = '', place = ' · ' + O.guestPlace(b).name;
    var rows = O.invoice.lines(b).map(function (l, i) {
      var t = String(l[0]); if (i === 0 && t.slice(-place.length) === place) t = 'Stay, ' + t.slice(0, -place.length); /* the ticket already names the place */
      var q = String(l[1] || '');
      if (/ nights? × /.test(q) && Math.abs(Math.round(b.nightly) * b.nights - l[2]) > 0.01) q = q.split(' × ')[0] + (b.nights > 1 ? ', average ' + O.fmt.money(l[2] / b.nights, { cur: b, dp: 2 }) : ''); /* a rounded rate would not multiply out */
      return [t, q, r2(l[2])];
    });
    function diff() { return r2(b.total - rows.reduce(function (s, r) { return s + r[2]; }, 0)); }
    if (Math.abs(diff()) > 0.01 && site) {
      var tax = rows.filter(function (r) { return /^Tourism tax/.test(r[0]); })[0];
      if (tax) { rows.splice(rows.indexOf(tax), 1); note = 'Tourism tax of ' + O.fmt.money(tax[2], { cur: b, dp: 2 }) + ' is collected separately and is not in this total.'; }
    }
    var x = diff();
    if (x > 0.01) rows.push([site ? 'Taxes and charges on ' + site : 'Other charges', '', x]);
    else if (x < -0.01) rows.push(['Discount', '', x]);
    return { rows: rows, note: note };
  }
  O.invoice.model = function (b, kind) {
    var isR = kind === 'receipt', ws = O.ws(), S = D.invoiceSettings || {}, m = O.invoice.money(b), direct = b.channel === 'direct', site = U.platName(b.channel);
    var p = D.propById[b.propertyId], t = O.unitType(b.unitTypeId) || (p && O.typeOf(p)), bd = (t && O.building(t.buildingId)) || {}, gp = O.guestPlace(b);
    var money = function (n) { return O.fmt.money(n, { cur: b, dp: 2 }); }, num = function (n) { return O.fmt.money(n, { cur: b, dp: 2, bare: true }); };
    var day = function (iso) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(String(iso).slice(0, 10) + 'T00:00:00Z').getUTCDay()]; };
    var ch = rowsOf(b), sums = [['Total charges', num(m.total), true]], pay = null, band;
    if (m.deposit) sums.push([b.paidAt ? 'Security deposit, refundable' : 'Security deposit, refunded after check-out', num(m.deposit)]);
    m.received.forEach(function (r) { sums.push(['Received ' + d.fmtY(r.at) + (r.method ? ', ' + r.method.replace(/^Paid via/, 'via') : ''), (r.amount < 0 ? '' : '−') + num(Math.abs(r.amount))]); });
    var got = r2(m.received.reduce(function (s, r) { return s + r.amount; }, 0));
    if (isR) band = ['Amount received', 'Paid in full on ' + d.fmtY(b.paidAt), money(got)];
    else if (b.paidAt) band = ['Paid in full', 'Nothing more to pay', money(0)];
    else if (direct) band = ['Balance due', 'Please pay by ' + d.fmtY(O.invoice.dueDate(b)), money(m.due)];
    else band = ['Total', b.paymentCollect === 'property' ? 'Payable at the property' : 'Collected by ' + site, money(m.due)];
    if (!isR && !b.paidAt && (direct || b.paymentCollect === 'property')) {
      var y = S.pay || {}, l = [];
      if (y.acct) { l.push((y.bank ? y.bank + ', ' : '') + (y.name || ws.legal || ws.name)); l.push('Account ' + y.acct); }
      if (y.qr) l.push(y.acct ? 'Or scan the DuitNow QR code' : 'Scan the DuitNow QR code');
      if (!l.length) l.push('Contact us to arrange payment' + (ws.phone ? ': ' + ws.phone : ''));
      l.push('Reference ' + (b.invoiceNo || b.id));
      pay = { lines: l, qr: y.qr || '' };
    }
    var reg = /^add your/i.test(ws.regNo || '') ? '' : ws.regNo, c = (O.theme.current && O.theme.current.primary && O.theme.current) || ws.brand || {};
    var P = c.primary || '#0B5D54', bg = c.dark || P, ink = C.ink(bg), A = [P, c.accent, C.mix(bg, ink, 0.6)].filter(function (x) { return x && C.contrast(x, bg) >= 2; })[0] || ink;
    return {
      title: isR ? 'Receipt' : 'Invoice', no: (isR ? b.receiptNo : b.invoiceNo) || 'Not issued yet', date: (isR ? b.paidAt : b.invoiceDate) ? d.fmtY(isR ? b.paidAt : b.invoiceDate) : '',
      unit: t ? t.name : gp.name, place: t ? bd.name || gp.area || '' : gp.area || '',
      ci: ['Check-in, ' + day(b.checkIn), d.fmtY(b.checkIn), 'from ' + O.fmt.time(b.checkInTime || bd.checkInTime || '15:00')],
      co: ['Check-out, ' + day(b.checkOut), d.fmtY(b.checkOut), 'by ' + O.fmt.time(b.checkOutTime || bd.checkOutTime || '12:00')],
      nights: b.nights + ' night' + (b.nights === 1 ? '' : 's'),
      facts: [['Guest', b.guest.name], ['Booking', b.id], ['Guests', String(b.guests || '–')], ['Payment', b.paidAt ? 'Paid in full' : m.got ? 'Part paid' : direct || b.paymentCollect === 'property' ? 'Awaiting payment' : 'Via ' + site]],
      cur: O.fmt.cur(b), rows: ch.rows.map(function (r) { return [r[0], r[1], (r[2] < 0 ? '−' : '') + num(Math.abs(r[2]))]; }), sums: sums, band: band, note: ch.note, pay: pay,
      from: [ws.legal || ws.name].concat(reg ? ['Reg. no. ' + reg] : [], ws.address ? [ws.address] : [], [[ws.email, ws.domain].filter(Boolean).join('  ·  ')]).filter(Boolean),
      col: { bg: bg, ink: ink, soft: C.mix(ink, bg, 0.22), line: A, tint: C.mix(P, C.WHITE, 0.9), rule: C.mix(P, '#DDDDDD', 0.85), text: '#26221F', muted: '#625C56' }
    };
  };

  O.css('invoicedoc', [
    "@font-face{font-family:Figtree;font-weight:400;font-display:swap;src:url(/fonts/figtree-regular.ttf) format('truetype');} @font-face{font-family:Figtree;font-weight:700;font-display:swap;src:url(/fonts/figtree-bold.ttf) format('truetype');}",
    ".tdoc{font-family:Figtree,var(--font-body);font-size:13.5px;line-height:1.45;color:var(--tx);padding:26px 28px;container-type:inline-size;}",
    '.tdoc *{box-sizing:border-box;min-width:0;} .tdoc .mu{color:var(--mu);} .tdoc .r{text-align:right;}',
    '.tdoc .th{display:flex;justify-content:space-between;align-items:center;gap:14px;} .tdoc .ws-logo{width:58px;height:58px;border-radius:8px;} .tdoc .tt{font-size:24px;line-height:1.1;font-weight:700;}',
    '.tdoc .tk{margin-top:18px;border-radius:16px;background:var(--bg0);color:var(--ik);} .tdoc .tk .so{color:var(--so);font-size:12.5px;}',
    '.tdoc .t1{padding:18px 22px 20px;display:flex;flex-direction:column;gap:14px;} .tdoc .tu{display:flex;justify-content:space-between;align-items:baseline;gap:4px 16px;flex-wrap:wrap;} .tdoc .tu b{font-size:16px;}',
    '.tdoc .ts{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:16px;align-items:center;} .tdoc .ts .dd{font-size:22px;line-height:1.15;font-weight:700;white-space:nowrap;}',
    '.tdoc .tn{display:flex;align-items:center;gap:8px;font-weight:700;white-space:nowrap;} .tdoc .tn i{flex:1;height:2px;background:var(--ln);}',
    '.tdoc .t2{position:relative;border-top:2px dashed #FFFFFF;padding:12px 22px 14px;display:flex;justify-content:space-between;gap:8px 18px;flex-wrap:wrap;} .tdoc .t2 b{font-weight:700;overflow-wrap:anywhere;}',
    '.tdoc .t2::before,.tdoc .t2::after{content:"";position:absolute;top:-11px;width:20px;height:20px;border-radius:50%;background:#FFFFFF;} .tdoc .t2::before{left:-10px;} .tdoc .t2::after{right:-10px;}',
    '.tdoc table{margin-top:18px;} .tdoc th{font-size:12px;font-weight:400;text-transform:none;letter-spacing:0;color:var(--mu);border-bottom:1px solid var(--ru);padding:0 0 7px;} .tdoc td{font-size:13.5px;padding:9px 0;border-bottom:1px solid var(--ru);vertical-align:top;} .tdoc td+td,.tdoc th+th{text-align:right;padding-left:12px;} .tdoc td:first-child{font-weight:700;} .tdoc td:last-child{font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums;}',
    '.tdoc .su{margin:6px 0 0 auto;max-width:330px;} .tdoc .su div{display:flex;justify-content:space-between;gap:16px;padding:5px 0;} .tdoc .su span+span{white-space:nowrap;} .tdoc .su .b{font-weight:700;}',
    '.tdoc .bd{margin-top:10px;border-radius:12px;background:var(--ti);padding:13px 18px;display:flex;justify-content:space-between;align-items:center;gap:6px 16px;flex-wrap:wrap;} .tdoc .bd b{font-size:15px;} .tdoc .bd .am{font-size:25px;line-height:1.1;font-weight:700;white-space:nowrap;}',
    '.tdoc .no{margin-top:10px;font-size:12.5px;} .tdoc .tf{margin-top:26px;display:flex;justify-content:space-between;align-items:flex-end;gap:18px;flex-wrap:wrap;font-size:12.5px;} .tdoc .pay{display:flex;gap:14px;align-items:center;} .tdoc .pay img{width:92px;height:92px;object-fit:contain;flex:none;} .tdoc .fr{margin-left:auto;text-align:right;color:var(--mu);max-width:290px;overflow-wrap:anywhere;}',
    '@container (max-width:470px){.tdoc .t1{padding:16px 16px 18px;} .tdoc .t2{padding:12px 16px 14px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));} .tdoc .ts{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;} .tdoc .tn{grid-column:1 / -1;grid-row:2;} .tdoc .ts .dd{font-size:18px;} .tdoc .su{max-width:none;} .tdoc .fr{margin-left:0;text-align:left;max-width:none;}}',
    '@media (max-width:560px){.tdoc{padding:18px 16px;}}'
  ].join('\n'));

  /* on screen: kind 'invoice' | 'receipt' */
  O.invoice.html = function (b, kind) {
    var m = O.invoice.model(b, kind), c = m.col, cell = function (x, cls) { return '<div class="' + (cls || '') + '"><div class="so">' + esc(x[0]) + '</div><div class="dd">' + esc(x[1]) + '</div><div class="so">' + esc(x[2]) + '</div></div>'; };
    return '<div class="doc tdoc" data-no-i18n style="--bg0:' + c.bg + ';--ik:' + c.ink + ';--so:' + c.soft + ';--ln:' + c.line + ';--ti:' + c.tint + ';--ru:' + c.rule + ';--tx:' + c.text + ';--mu:' + c.muted + '">' +
      '<div class="th">' + O.theme.logoHTML(O.ws(), '#FFFFFF') + '<div class="r"><div class="tt">' + m.title + '</div><div class="mu">' + esc(m.no) + (m.date ? ', ' + esc(m.date) : '') + '</div></div></div>' +
      '<div class="tk"><div class="t1"><div class="tu"><b>' + esc(m.unit) + '</b><span class="so">' + esc(m.place) + '</span></div><div class="ts">' + cell(m.ci) + '<div class="tn"><i></i>' + esc(m.nights) + '<i></i></div>' + cell(m.co, 'r') + '</div></div>' +
      '<div class="t2">' + m.facts.map(function (f) { return '<div><div class="so">' + f[0] + '</div><b>' + esc(f[1]) + '</b></div>'; }).join('') + '</div></div>' +
      '<table><thead><tr><th scope="col">Description</th><th scope="col">Quantity and rate</th><th scope="col">Amount (' + esc(m.cur) + ')</th></tr></thead><tbody>' +
      m.rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td><td>' + esc(r[2]) + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<div class="su">' + m.sums.map(function (s) { return '<div' + (s[2] ? ' class="b"' : '') + '><span>' + esc(s[0]) + '</span><span>' + esc(s[1]) + '</span></div>'; }).join('') + '</div>' +
      '<div class="bd"><div><b>' + esc(m.band[0]) + '</b><div class="mu">' + esc(m.band[1]) + '</div></div><div class="am">' + esc(m.band[2]) + '</div></div>' +
      (m.note ? '<div class="no mu">' + esc(m.note) + '</div>' : '') +
      '<div class="tf">' + (m.pay ? '<div class="pay">' + (m.pay.qr ? '<img src="' + esc(m.pay.qr) + '" alt="DuitNow QR code">' : '') + '<div><b>How to pay</b>' + m.pay.lines.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('') + '</div></div>' : '') +
      '<div class="fr">' + m.from.map(function (l, i) { return i ? '<div>' + esc(l) + '</div>' : '<b>' + esc(l) + '</b>'; }).join('') + '</div></div></div>';
  };

  /* Figtree for the PDF (public/fonts, same origin); without it (offline, a file opened from disk) Helvetica is used */
  var fontP = null;
  function fonts() {
    if (fontP) return fontP;
    var base = O.FONT_BASE || (location.protocol === 'file:' ? null : '/fonts/'); /* O.FONT_BASE: the browser tests */
    fontP = !base ? Promise.resolve(null) : Promise.all(['figtree-regular.ttf', 'figtree-bold.ttf'].map(function (f) {
      return fetch(base + f).then(function (r) { if (!r.ok) throw new Error('font'); return r.arrayBuffer(); }).then(function (a) {
        var u = new Uint8Array(a), s = ''; if (u[0] !== 0 || u[1] !== 1) throw new Error('font'); /* an HTML page in place of the file */
        for (var i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
        return btoa(s);
      });
    })).catch(function () { fontP = null; return null; });
    return fontP;
  }
  function image(src) {
    return new Promise(function (res) {
      if (!src) return res(null);
      var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = src;
    });
  }

  /* raw: give back {name, data (ArrayBuffer)} instead of saving the file */
  O.invoice.pdf = function (b, kind, raw) {
    if (kind === 'receipt') return O.formal.pdf(b, 'receipt', raw);
    if (!O.pdf.ready()) { U.toast('The PDF library did not load. Check your connection and try again.', 'bad'); return Promise.resolve(false); }
    var m = O.invoice.model(b, 'invoice');
    return Promise.all([O.theme.logoPNG(O.ws(), 480), fonts(), image(m.pay && m.pay.qr)]).then(function (got) {
      /* drawn in the design's own pixels: the page is 794 x 1123 */
      var doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true }), K = 210 / 794, X0 = 52, X1 = 742, BOTTOM = 1080, FONT = 'helvetica', c = m.col, y;
      if (got[1]) { ['normal', 'bold'].forEach(function (s, i) { doc.addFileToVFS('Figtree-' + s + '.ttf', got[1][i]); doc.addFont('Figtree-' + s + '.ttf', 'Figtree', s); }); FONT = 'Figtree'; }
      function rgb(h) { return C.hexToRgb(h); }
      function clean(s) { return String(s).replace(/−/g, FONT === 'Figtree' ? '−' : '-').replace(/[\u00a0\u202f]/g, ' '); }
      var KNOWN = FONT === 'Figtree' ? /^[\x20-\x7e\xa0-\xff\u0100-\u017f–—‘’“”•…−€]*$/ : /^[\x20-\x7e\xa0-\xff–—‘’“”•…€]*$/;
      function set(o) { doc.setFont(FONT, o.b ? 'bold' : 'normal'); doc.setFontSize((o.s || 14.5) * 0.75); var t = rgb(o.c || c.text); doc.setTextColor(t[0], t[1], t[2]); }
      function canvasOf(s, o, z) { var cv = document.createElement('canvas'), cx = cv.getContext('2d'), f = (o.b ? '700 ' : '400 ') + (o.s || 14.5) * z + 'px Figtree, Inter, "Noto Sans", sans-serif'; cx.font = f; cv.width = Math.ceil(cx.measureText(s).width) + 2; cv.height = Math.ceil((o.s || 14.5) * 1.5 * z); cx = cv.getContext('2d'); cx.font = f; cx.fillStyle = o.c || c.text; cx.fillText(s, 0, (o.s || 14.5) * 1.1 * z); return cv; }
      function width(s, o) { s = clean(s); if (!KNOWN.test(s)) return canvasOf(s, o, 1).width; set(o); return doc.getTextWidth(s) / K; }
      /* y is the baseline. Letters the PDF font lacks (Chinese, Bangla, Arabic names...) are drawn by the browser instead */
      function put(s, x, yy, o) {
        o = o || {}; s = clean(s); if (!s) return;
        if (KNOWN.test(s)) { set(o); doc.text(s, x * K, yy * K, { align: o.r ? 'right' : 'left' }); return; }
        var cv = canvasOf(s, o, 4), w = cv.width / 4, h = cv.height / 4; doc.addImage(cv.toDataURL('image/png'), 'PNG', (o.r ? x - w : x) * K, (yy - (o.s || 14.5) * 1.1) * K, w * K, h * K);
      }
      function wrap(s, w, o) { /* words first, then letters for anything still too long */
        var out = [], line = '';
        String(s).split(/\s+/).forEach(function (word) {
          var t = line ? line + ' ' + word : word;
          if (width(t, o) <= w) { line = t; return; }
          if (line) out.push(line); line = word;
          while (width(line, o) > w && line.length > 1) { var n = line.length; while (n > 1 && width(line.slice(0, n), o) > w) n--; out.push(line.slice(0, n)); line = line.slice(n); }
        });
        if (line) out.push(line); return out.length ? out : [''];
      }
      function fit(s, w, o) { var z = Object.assign({}, o); while (z.s > 11 && width(s, z) > w) z.s -= 0.5; if (width(s, z) > w) { s = String(s); while (s.length > 2 && width(s + '…', z) > w) s = s.slice(0, -1); s += '…'; } return [s, z]; }
      function rule(yy, col, t) { var q = rgb(col); doc.setDrawColor(q[0], q[1], q[2]); doc.setLineWidth((t || 1) * K); doc.line(X0 * K, yy * K, X1 * K, yy * K); }
      function box(x, yy, w, h, r, col) { var q = rgb(col); doc.setFillColor(q[0], q[1], q[2]); doc.roundedRect(x * K, yy * K, w * K, h * K, r * K, r * K, 'F'); }
      function room(h) { if (y + h <= BOTTOM) return false; doc.addPage(); y = 60; return true; }

      if (got[0]) doc.addImage(got[0], 'PNG', X0 * K, 48 * K, 72 * K, 72 * K, undefined, 'FAST'); else put(O.ws().name, X0, 92, { s: 26, b: 1 });
      put(m.title, X1, 84, { s: 30, b: 1, r: 1 }); put(m.no + (m.date ? ', ' + m.date : ''), X1, 108, { c: c.muted, r: 1 });

      /* the ticket */
      var T = 146, L = X0 + 30, R = X1 - 30, mid = T + 175, f;
      box(X0, T, X1 - X0, 253, 18, c.bg);
      var pw = Math.min(260, width(m.place, { s: 14 })); f = fit(m.place, 260, { s: 14, c: c.soft }); put(f[0], R, T + 43, Object.assign(f[1], { r: 1 }));
      f = fit(m.unit, R - L - pw - 20, { s: 19, b: 1, c: c.ink }); put(f[0], L, T + 43, f[1]);
      var big = { s: 30, b: 1, c: c.ink }, so = { s: 13.5, c: c.soft };
      [[m.ci, L, 0], [m.co, R, 1]].forEach(function (z) { put(z[0][0], z[1], T + 86, Object.assign({ r: z[2] }, so)); put(z[0][1], z[1], T + 119, Object.assign({ r: z[2] }, big)); put(z[0][2], z[1], T + 142, Object.assign({ r: z[2] }, so)); });
      var a0 = L + width(m.ci[1], big) + 22, a1 = R - width(m.co[1], big) - 22, nw = width(m.nights, { s: 15, b: 1 }), cx = (a0 + a1) / 2, ln = rgb(c.line);
      put(m.nights, cx - nw / 2, T + 114, { s: 15, b: 1, c: c.ink });
      doc.setDrawColor(ln[0], ln[1], ln[2]); doc.setLineWidth(2 * K);
      if (cx - nw / 2 - 10 > a0) { doc.line(a0 * K, (T + 109) * K, (cx - nw / 2 - 10) * K, (T + 109) * K); doc.line((cx + nw / 2 + 10) * K, (T + 109) * K, a1 * K, (T + 109) * K); }
      doc.setDrawColor(255, 255, 255); doc.setLineWidth(2 * K); doc.setLineDashPattern([6 * K, 4 * K], 0); doc.line((X0 + 13) * K, mid * K, (X1 - 13) * K, mid * K); doc.setLineDashPattern([], 0);
      doc.setFillColor(255, 255, 255); doc.circle(X0 * K, mid * K, 13 * K, 'F'); doc.circle(X1 * K, mid * K, 13 * K, 'F');
      var fx = [L, L + 250, L + 400, L + 490], fw = [235, 135, 80, R - L - 490];
      m.facts.forEach(function (q, i) { put(q[0], fx[i], mid + 31, { s: 13.5, c: c.soft }); var g = fit(q[1], fw[i], { s: 14.5, b: 1, c: c.ink }); put(g[0], fx[i], mid + 54, g[1]); });

      /* the charges */
      var CQ = 590, CD = 300;
      function head() { put('Description', X0, y, { s: 13, c: c.muted }); put('Quantity and rate', CQ, y, { s: 13, c: c.muted, r: 1 }); put('Amount (' + (KNOWN.test(m.cur) ? m.cur : O.curOf(b)) + ')', X1, y, { s: 13, c: c.muted, r: 1 }); y += 14; rule(y, c.rule); }
      y = T + 253 + 35; head();
      m.rows.forEach(function (r) {
        var ds = wrap(r[0], r[1] ? CD : 500, { b: 1 }), qs = r[1] ? wrap(r[1], CQ - X0 - CD - 20, {}) : [''], h = 21 * Math.max(ds.length, qs.length) + 21;
        if (room(h)) head();
        ds.forEach(function (s, i) { put(s, X0, y + 26 + i * 21, { b: 1 }); }); qs.forEach(function (s, i) { put(s, CQ, y + 26 + i * 21, { r: 1 }); }); put(r[2], X1, y + 26, { b: 1, r: 1 });
        y += h; rule(y, c.rule);
      });
      y += 8;
      m.sums.forEach(function (s) { var ls = wrap(s[0], 280, { b: s[2] }); room(ls.length * 20 + 12); ls.forEach(function (t, i) { put(t, X1 - 370, y + 20 + i * 20, { b: s[2] }); }); put(s[1], X1, y + 20, { b: s[2], r: 1 }); y += ls.length * 20 + 12; });
      y += 14; room(78); box(X0, y, X1 - X0, 78, 14, c.tint);
      put(m.band[0], X0 + 24, y + 34, { s: 18, b: 1 }); put(m.band[1], X0 + 24, y + 56, { c: c.muted }); put(m.band[2], X1 - 24, y + 51, { s: 34, b: 1, r: 1 }); y += 78;
      if (m.note) { y += 24; put(m.note, X0, y, { s: 13, c: c.muted }); }

      /* foot: how to pay on the left, the business on the right, at the bottom of the last page */
      var S13 = { s: 13.5 }, from = []; m.from.forEach(function (t, i) { wrap(t, 300, { s: 13.5, b: !i }).forEach(function (q) { from.push([q, !i]); }); });
      var qr = got[2], px = X0 + (qr ? 124 : 0), pl = []; if (m.pay) m.pay.lines.forEach(function (t) { wrap(t, 370 - (px - X0), S13).forEach(function (q) { pl.push(q); }); });
      var H = Math.max(from.length * 20, m.pay ? Math.max((pl.length + 1) * 21, qr ? 104 : 0) : 0);
      y += 28; room(H); var base = BOTTOM;
      from.forEach(function (t, i) { put(t[0], X1, base - (from.length - 1 - i) * 20, { s: 13.5, b: t[1], c: c.muted, r: 1 }); });
      if (m.pay) {
        var top = base - pl.length * 21; put('How to pay', px, top, { s: 13.5, b: 1 }); pl.forEach(function (t, i) { put(t, px, top + (i + 1) * 21, S13); });
        if (qr) { var w = qr.naturalWidth || 1, hh = qr.naturalHeight || 1, k = 104 / Math.max(w, hh), cv = document.createElement('canvas'); cv.width = Math.round(w * Math.min(1, 800 / Math.max(w, hh))); cv.height = Math.round(hh * Math.min(1, 800 / Math.max(w, hh))); var g2 = cv.getContext('2d'); g2.fillStyle = '#FFFFFF'; g2.fillRect(0, 0, cv.width, cv.height); g2.drawImage(qr, 0, 0, cv.width, cv.height); doc.addImage(cv.toDataURL('image/png'), 'PNG', X0 * K, (base + 4 - hh * k) * K, w * k * K, hh * k * K); }
      }
      var n = doc.getNumberOfPages(); if (n > 1) for (var i = 1; i <= n; i++) { doc.setPage(i); put(m.no + ', page ' + i + ' of ' + n, 397 + width(m.no + ', page ' + i + ' of ' + n, { s: 12 }) / 2, 1107, { s: 12, c: c.muted, r: 1 }); }
      var fn = 'Invoice-' + m.no + '.pdf', bytes = doc.output('arraybuffer');
      return raw ? { name: fn, data: bytes } : O.download(fn, bytes, 'application/pdf');
    }).catch(function (e) { if (window.console) console.error(e); U.toast('Could not make the PDF. Try again.', 'bad'); return false; });
  };

  /* the email and WhatsApp text that goes with the documents (guests get it in English, like the documents; staff can change it) */
  O.invoice.message = function (b, kinds) {
    var what = kinds.length > 1 ? 'invoice and payment receipt are' : kinds[0] === 'receipt' ? 'payment receipt is' : 'invoice is';
    return 'Hi ' + String(b.guest.name || '').split(' ')[0] + ', thank you for booking ' + O.guestPlace(b).name + ' (' + d.fmtRange(b.checkIn, b.checkOut) + '). Your ' + what + ' attached.\n\n' + O.ws().name;
  };
  O.invoice.subject = function (b, kinds) {
    var s = kinds.map(function (k) { return k === 'receipt' ? 'receipt ' + (b.receiptNo || '') : 'invoice ' + (b.invoiceNo || ''); }).join(' and ');
    return s.charAt(0).toUpperCase() + s.slice(1) + ' for your stay at ' + O.guestPlace(b).name;
  };
})();
