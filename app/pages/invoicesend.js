/* Orbique Command Center: sending the invoice and receipt to the guest (O.invoice.email, O.invoice.send).
   Email really goes out (POST /api/messages send-docs) and the document is marked as sent only after the server says so.
   WhatsApp cannot carry a file from here: the window gives the PDF and opens the chat, and a person marks it as sent.
   The PDF and the text come from invoicedoc.js. */
(function () {
  var O = window.O, D = O.data, U = O.ui;
  function EMAIL(x) { return /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i.test(String(x || '').trim()); }
  function b64(buf) { var a = new Uint8Array(buf), s = '', i; for (i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); }
  function live() { return !!(O.auth && O.auth.enabled && O.auth.enabled() && O.auth.orgId && O.auth.orgId() && O.auth.inbox); }
  function mark(b, kinds, via, to) {
    var s = { via: via, at: D.TODAY, time: D.NOW_TIME, to: to || '' };
    kinds.forEach(function (k) { b[k === 'receipt' ? 'receiptSent' : 'invoiceSent'] = Object.assign({}, s); D.sentLog.unshift({ at: D.NOW, bookingId: b.id, kind: k, via: via, to: s.to, by: O.state.viewer }); });
  }
  /* an address the guest can be emailed at ('' when there is none, or it is the booking site's own) */
  O.invoice.emailOf = function (b) {
    var e = String((b.guest && b.guest.email) || '').trim();
    return EMAIL(e) && !/@((www\.|support\.)?(trip|ctrip|booking|agoda|airbnb|expedia)\.com)$/i.test(e) ? e : '';
  };
  /* email the documents. o {to (left out: the booking's own address), text}. -> Promise<{demo}>, rejected when nothing went out */
  O.invoice.email = function (b, kinds, o) {
    o = o || {};
    var docs = [];
    return kinds.reduce(function (p, k) {
      return p.then(function () { return O.invoice.pdf(b, k, true); }).then(function (f) { if (!f || !f.data) throw new Error(O.tr('Could not make the PDF. Try again.')); docs.push({ kind: k, name: f.name, data: b64(f.data) }); });
    }, Promise.resolve()).then(function () {
      if (!live()) return { demo: true }; /* a local copy with no server */
      return O.auth.inbox('send-docs', { bookingId: b.id, docs: docs, text: o.text || O.invoice.message(b, kinds), to: o.to || '', subject: O.invoice.subject(b, kinds) });
    }).then(function (r) {
      var nb = D.booking(b.id) || b; /* the list may have been reloaded while it was going out */
      mark(nb, kinds, 'Email', o.to || (r && r.to) || O.invoice.emailOf(nb));
      if (o.to && nb.guest && !String(nb.guest.email || '').trim() && O.can('bookings.edit')) nb.guest.email = o.to;
      return r || {};
    });
  };
  O.invoice.send = function (b, kinds) {
    if (!O.can('invoices.send')) { U.toast('Your access does not include sending invoices and receipts. An account owner can allow it in Staff Access.', 'bad'); return; }
    kinds = (kinds || ['invoice', 'receipt']).filter(function (k) { return k !== 'receipt' || b.paidAt; });
    if (!kinds.length) kinds = ['invoice'];
    var esc = O.esc, mail = O.invoice.emailOf(b), phone = String((b.guest && b.guest.phone) || '').trim(), seeAll = O.can('bookings.contacts'), S = D.invoiceSettings || {};
    var pref = kinds[0] === 'receipt' ? S.autoReceipt : S.autoInvoice;
    var via = pref === 'WhatsApp' && phone ? 'WhatsApp' : mail || !phone ? 'Email' : 'WhatsApp', busy = false, typed = false;
    var site = b.channel !== 'direct' ? U.platName(b.channel) : '';
    var body = O.html('<div class="stack">' +
      '<div class="field"><label>Send by</label><div class="seg snd-via"><button type="button" data-v="Email">Email</button><button type="button" data-v="WhatsApp">WhatsApp</button></div></div>' +
      '<div class="field"><label>Attach</label><label class="check"><input type="checkbox" name="inv"' + (kinds.indexOf('invoice') >= 0 ? ' checked' : '') + '><span>' + esc(O.tpl('Invoice {no} (PDF)', { no: b.invoiceNo || '' })) + '</span></label>' +
      '<label class="check"><input type="checkbox" name="rcp"' + (kinds.indexOf('receipt') >= 0 ? ' checked' : '') + (b.paidAt ? '' : ' disabled') + '><span>' + esc(b.paidAt ? O.tpl('Payment receipt {no} (PDF)', { no: b.receiptNo || '' }) : O.tr('Payment receipt (created when payment arrives)')) + '</span></label></div>' +
      '<div class="field snd-tof"><label for="snd-to">To</label><input class="input snd-to" id="snd-to" type="email" autocomplete="off" maxlength="200"><span class="hint snd-hint"></span></div>' +
      '<div class="field"><label for="snd-msg">Message</label><textarea class="textarea snd-msg" id="snd-msg" rows="5" maxlength="3500"></textarea></div>' +
      '<div class="snd-wa stack"><div class="note">Orbique cannot put a file into WhatsApp for you. Get the PDF, open the chat, attach the PDF there and send it. Then mark it as sent here.</div>' +
      '<div class="row-flex wrap"><button type="button" class="btn btn-ghost" data-wa="pdf">' + O.icon('download') + 'Get the PDF</button><button type="button" class="btn btn-ghost" data-wa="chat">' + O.icon('whatsapp') + 'Open WhatsApp chat</button></div></div>' +
      '<div class="snd-err note warn" role="alert" style="color:var(--bad)" hidden></div></div>');
    var $ = function (s) { return O.$(s, body); }, to = $('.snd-to'), msg = $('.snd-msg'), go;
    function picked() { var k = []; if ($('[name=inv]').checked) k.push('invoice'); if ($('[name=rcp]').checked) k.push('receipt'); return k; }
    function err(t) { var e = $('.snd-err'); e.hidden = !t; e.textContent = t || ''; }
    function text() { if (!typed) msg.value = O.invoice.message(b, picked().length ? picked() : kinds); }
    function paint() {
      var em = via === 'Email';
      O.$$('.snd-via button', body).forEach(function (x) { x.classList.toggle('on', x.dataset.v === via); x.setAttribute('aria-pressed', String(x.dataset.v === via)); });
      $('.snd-tof').hidden = !em; $('.snd-wa').hidden = em;
      $('[data-wa=chat]').disabled = !phone || !seeAll; if (!phone || !seeAll) $('[data-wa=chat]').title = O.tr(phone ? 'Your access does not include guest contacts' : 'This booking has no phone number');
      $('.snd-hint').textContent = !em ? '' : mail ? (seeAll ? O.tr('The answer comes back to your Orbique inbox.') : O.tr('Goes to the email address on the booking.'))
        : site ? O.tpl('{site} gave no email address for this guest. Ask the guest for one, or use WhatsApp.', { site: site }) : O.tr('This booking has no email address yet. It is saved on the booking when you send.');
      if (go) go.textContent = O.tr(busy ? 'Sending…' : em ? 'Send email' : 'Mark as sent');
      err('');
    }
    to.value = seeAll ? mail : ''; if (!seeAll && mail) { to.disabled = true; to.placeholder = O.tr('Email address on the booking'); }
    $('.snd-via').onclick = function (e) { var x = e.target.closest('button'); if (!x || busy) return; via = x.dataset.v; paint(); };
    msg.oninput = function () { typed = true; };
    body.addEventListener('change', function (e) { if (e.target.type === 'checkbox') { text(); err(''); } });
    body.addEventListener('click', function (e) {
      var x = e.target.closest('[data-wa]'); if (!x) return;
      if (x.dataset.wa === 'chat') { window.open('https://wa.me/' + waNo(phone) + '?text=' + encodeURIComponent(msg.value), '_blank', 'noopener'); return; }
      if (!picked().length) { err(O.tr('Choose at least one document')); return; }
      x.disabled = true; picked().reduce(function (p, k) { return p.then(function () { return O.invoice.pdf(b, k); }); }, Promise.resolve()).then(function () { x.disabled = false; }, function () { x.disabled = false; });
    });
    text();
    U.modal({
      title: O.tpl('Send to {guest}', { guest: b.guest.name }), sub: O.tpl('Booking {id} · total {amount}', { id: b.id, amount: O.fmt.money(b.total, { cur: b }) }), body: body, autofocus: false,
      actions: [{ label: 'Cancel' }, { label: 'Send email', kind: 'primary', id: 'snd-go', onClick: function (close) {
        if (busy) return false;
        var ks = picked(), addr = to.value.trim();
        if (!ks.length) { err(O.tr('Choose at least one document')); return false; }
        var what = O.tr(ks.length > 1 ? 'Invoice and receipt' : ks[0] === 'receipt' ? 'Receipt' : 'Invoice');
        if (via === 'WhatsApp') { mark(b, ks, 'WhatsApp', phone); U.toast(O.tpl('{what} marked as sent to {guest}', { what: what, guest: b.guest.name })); O.emit('data', { type: 'sent', bookingId: b.id }); return; }
        if (!to.disabled && !EMAIL(addr)) { err(O.tr(addr ? 'This email address does not look right.' : 'Enter the guest\'s email address.')); to.focus(); return false; }
        busy = true; paint(); go.disabled = true;
        O.invoice.email(b, ks, { to: to.disabled ? '' : addr, text: msg.value.trim() }).then(function (r) {
          close();
          U.toast(r.demo ? O.tpl('{what} marked as sent. This is a sample workspace, so no email went out.', { what: what }) : O.tpl('{what} emailed to {guest}', { what: what, guest: b.guest.name }));
          O.emit('data', { type: 'sent', bookingId: b.id });
        }, function (e) { busy = false; go.disabled = false; paint(); var t = O.tpl('Not sent. {why}', { why: O.tr((e && e.message) || 'Please try again.') }); err(t); if (!document.body.contains(body)) U.toast(t, 'bad'); });
        return false;
      } }],
      onOpen: function (el) { go = O.$('#snd-go', el); paint(); }
    });
  };
  /* digits for wa.me: a Malaysian number typed as 012... gets its country code */
  function waNo(p) { var n = p.replace(/\D/g, ''); return p.trim().charAt(0) === '+' ? n : n.slice(0, 2) === '00' ? n.slice(2) : n.charAt(0) === '0' ? '60' + n.slice(1) : n; }
})();
