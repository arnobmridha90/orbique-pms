/* Cut empty-room prices (Calendar → Rates & restrictions, and Pricing; Arnob, 2026-12-12).
   Pick the nights, the room categories (or every free room) and a percentage; Orbique shows the price before and after
   for every category and night (the take-home price: Orbique's own Flexible price), then asks for a confirmation and the
   owner's fingerprint, writes the cut and sends it to every booking site through the channel manager.
   - The plan comes from api/_lib/shared/ratecut.cjs (O.ratecut_core): only nights with a free unit, every plan of the
     type and of its units' own listings, the unit prices of the free units only. The last-minute deal stays on top.
   - Each cut is kept in D.rateCuts (newest first, 30) with every day as it was before: Undo puts back the days still as
     the cut left them and says how many were changed since. The bell's shared history gets a line for each.
   - Fingerprint: the phone app uses the phone's fingerprint (android BiometricPlugin); a browser uses this device's
     passkey (Windows Hello, Touch ID, Android's fingerprint) with user verification. A device with neither asks for the
     password. The test copy on this device (no sign-in) only asks for the confirmation.
   - The database keeps a cut day when an app that had not seen the cut saves an older copy (supabase 0034).
   Owner only (live), channels.rates in the test copy. The in-app assistant uses the same
   cut ("20% off Deluxe on open nights until 8 Jan"): plan(q) to preview it, run(q, how) to write it.
   Exposes O.ratecut {canUse, open, plan, previewHTML, run, undo, verify}. */
(function () {
  var O = window.O, D = O.data, d = O.d, esc = O.esc, fmt = O.fmt, U = O.ui;
  var C = O.ratecut_core;
  if (!C) return;
  O.sync.blob('rateCuts', 'demo', 30);
  var LOG_MAX = 30;
  var st = { from: null, to: null, pct: 10, all: true, picked: {}, res: null };

  function live() { return !!(O.auth && O.auth.enabled && O.auth.enabled() && O.auth.orgId && O.auth.orgId()); }
  function canUse() {
    if (!O.channel || !O.sync.canWrite()) return false;
    if (live()) { var r = O.auth.role && O.auth.role(); return r === 'owner' && !(O.auth.readOnly && O.auth.readOnly()) && !(O.auth.isPreviewing && O.auth.isPreviewing()); }
    return O.can('channels.rates');
  }
  function num(v) { if (v === null || v === undefined || v === '') return null; var n = +v; return isFinite(n) ? n : null; }
  function money(n) { return n == null ? '–' : fmt.money(n, { dp: n % 1 ? 2 : 0 }); }
  function log() { if (!Array.isArray(D.rateCuts)) D.rateCuts = []; return D.rateCuts; }
  function errText(e) { var m = (e && e.message) || ''; return m || O.tr('Something went wrong. Please try again.'); }

  /* the workspace's last-minute deal for one night (as api/_lib/channex-sync.js lastMinuteFactor) */
  function lastMinute(iso) {
    var x = D.lastMinuteDeal; if (!x || typeof x !== 'object') return 1;
    var pct = num(x.pct), days = num(x.days);
    if (pct === null || pct <= 0 || pct >= 60 || !days || days < 1 || days > 14) return 1;
    if (iso < D.TODAY || iso > d.add(D.TODAY, Math.floor(days) - 1)) return 1;
    if (x.until && iso > x.until) return 1;
    if (Array.isArray(x.skip) && x.skip.indexOf(iso) >= 0) return 1;
    if (Array.isArray(x.nights) && x.nights.indexOf(d.dow(iso)) < 0) return 1;
    return 1 - pct / 100;
  }
  function override(u, iso) { var o = D.priceOverrides && D.priceOverrides[u]; return o ? num(o[iso]) : null; }
  function inputs(extra) {
    var map = O.channel.rateMap();
    return Object.assign({
      today: D.TODAY, lastDay: d.add(D.TODAY, (O.channel.DAYS || 500) - 1),
      types: D.unitTypes, units: D.properties, bookings: D.bookings, blocks: D.blocks || [], plans: D.ratePlans || [],
      typeAvailability: O.assign.typeAvailability,
      rateOf: function (planId, iso) { var p = O.channel.plan(planId); return p ? O.channel.planRateIn(map, p, iso) : null; },
      dayOf: function (planId, iso) { return O.channel.dayIn(map, planId, iso); },
      override: override,
      unitPrice: function (u, iso) { var o = override(u, iso); if (o !== null && o > 0) return o; try { return D.rateFor(u, iso); } catch (e) { return null; } },
      lastMinute: lastMinute
    }, extra || {});
  }
  /* what the window has picked: {from, to, pct, typeIds (null = every category)} */
  function query() {
    var ids = st.all ? null : C.categories(D.unitTypes).filter(function (t) { return st.picked[t.id]; }).map(function (t) { return t.id; });
    return { from: st.from, to: st.to, pct: st.pct, typeIds: ids };
  }
  /* q as query(); the assistant also passes bookings and blocks, as they will be after the earlier steps of its plan */
  function plan(q) { return C.compute(inputs(Object.assign({ id: 'preview' }, q))); }
  function compute() { return plan(query()); }

  /* ---------------- writing ---------------- */
  function crRecord(map, planId, month) {
    var id = 'CR-' + planId + '-' + month, r = map[id];
    if (!r) { var p = O.channel.plan(planId) || {}; r = map[id] = { id: id, planId: planId, unitTypeId: p.unitTypeId, month: month, days: {} }; D.channelRates.push(r); }
    if (!r.days || typeof r.days !== 'object') r.days = {};
    return r;
  }
  function writeDays(list) {
    var map = O.channel.rateMap(), types = {};
    list.forEach(function (x) {
      var r = crRecord(map, x.planId, x.iso.slice(0, 7));
      r.days[x.iso] = x.day; types[r.unitTypeId] = 1;
    });
    return Object.keys(types);
  }
  function writeUnit(u, iso, value, how) {
    D.priceOverrides = D.priceOverrides || {}; D.priceOverrideMeta = D.priceOverrideMeta || {};
    var o = D.priceOverrides[u] = D.priceOverrides[u] || {}, m = D.priceOverrideMeta[u] = D.priceOverrideMeta[u] || {};
    if (value !== null && value > 0) { o[iso] = value; m[iso] = { how: how, by: O.state.viewer, at: D.NOW }; }
    else { delete o[iso]; delete m[iso]; }
  }
  function audit(text) { if (!Array.isArray(D.auditLog)) D.auditLog = []; D.auditLog.unshift({ at: D.NOW, by: O.state.viewer, cat: 'channels', text: text }); }
  function catNames(res) { return res.cats.filter(function (c) { return c.freeNights; }).map(function (c) { return c.name; }).join(', '); }
  function summary(run) { return O.tpl('{pct}% off empty rooms, {range}', { pct: run.pct, range: U.rangeLabel(run.from, run.to) }); }

  /* opts.quiet: no line in the audit log and the bell (the assistant writes its own) */
  function run(q, how, opts) {
    var id = O.uid('RC'), at = new Date().toISOString(), quiet = !!(opts && opts.quiet);
    /* worked out again at this moment, with the run's own id on every day */
    var res = C.compute(inputs({ from: q.from, to: q.to, pct: q.pct, typeIds: q.typeIds, id: id, at: at }));
    if (!res.ok) return { ok: false, message: res.problems.join(' ') };
    var types = writeDays(res.days);
    res.units.forEach(function (x) { writeUnit(x.u, x.d, x.now, 'cut'); });
    if (O.channel.fill) O.channel.fill(types);
    var rec = {
      id: id, at: D.NOW, stamp: at, by: O.state.viewer, from: q.from, to: q.to, pct: q.pct, typeIds: q.typeIds, how: how,
      cats: catNames(res), nights: res.nightsCut, plans: res.plansCut,
      days: res.days.map(function (x) { return { p: x.planId, d: x.iso, rate: x.day.rate, was: x.was }; }),
      units: res.units.map(function (x) { return [x.u, x.d, x.was, x.now]; }), undoneAt: null
    };
    var l = log(); l.unshift(rec); if (l.length > LOG_MAX) l.length = LOG_MAX;
    if (!quiet) audit(O.tpl('Cut empty-room prices: {what} ({cats})', { what: summary(rec), cats: rec.cats }));
    O.emit('data', { type: 'channel-rates' });
    if (!quiet && O.notify && O.notify.add) O.notify.add('ratecut:' + id, 'rate_cut', { text: summary(rec) + ' · ' + rec.cats }, { page: 'calendar' });
    return { ok: true, run: rec };
  }

  /* Undo in two saves: first the run is marked undone (the database then lets the old unit prices back in), then the
     days and unit prices go back */
  function undo(id, opts) {
    var quiet = !!(opts && opts.quiet);
    var run = log().filter(function (r) { return r.id === id; })[0];
    if (!run || run.undoneAt) return Promise.resolve({ ok: false, message: O.tr('This cut was already undone.') });
    var map = O.channel.rateMap();
    var plan = C.undoPlan(run, { today: D.TODAY, at: new Date().toISOString(), dayOf: function (p, iso) { return O.channel.dayIn(map, p, iso); }, override: override });
    run.undoneAt = D.NOW; run.undoneBy = O.state.viewer; run.kept = plan.kept;
    O.emit('data', { type: 'rate-cut' });
    return Promise.resolve(O.sync.flush()).then(function () { return O.sync.flush(); }).then(function () {
      var types = writeDays(plan.days);
      plan.units.forEach(function (x) { writeUnit(x.u, x.d, x.value, 'manual'); });
      if (O.channel.fill) O.channel.fill(types);
      if (!quiet) audit(O.tpl('Undid the empty-room price cut: {what}', { what: summary(run) }));
      O.emit('data', { type: 'channel-rates' });
      if (!quiet && O.notify && O.notify.add) O.notify.add('ratecut-undo:' + run.id, 'rate_cut_undo', { text: summary(run) }, { page: 'calendar' });
      return { ok: true, kept: plan.kept };
    });
  }

  /* ---------------- the fingerprint ----------------
     verify() -> Promise {ok, how: 'fingerprint' | 'passkey' | 'password' | 'practice', message} */
  function b64u(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; }
  function rnd(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return a; }
  function nativeBio() {
    var Cap = window.Capacitor;
    if (!Cap || typeof Cap.isNativePlatform !== 'function' || !Cap.isNativePlatform()) return null;
    if (typeof Cap.isPluginAvailable !== 'function' || !Cap.isPluginAvailable('Biometric') || typeof Cap.registerPlugin !== 'function') return null;
    try { return Cap.registerPlugin('Biometric'); } catch (e) { return null; }
  }
  function passkeyReady() {
    if (!window.PublicKeyCredential || !navigator.credentials || !window.isSecureContext || typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return Promise.resolve(false);
    return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(function (v) { return !!v; }, function () { return false; });
  }
  function credKey() { var u = O.auth && O.auth.user && O.auth.user(); return 'ratecut.passkey.' + ((u && u.id) || 'local'); }
  function uvFlag(authData) { var a = new Uint8Array(authData); return a.length > 32 && (a[32] & 0x04) === 0x04; }
  function passkeyCreate() {
    var u = (O.auth && O.auth.user && O.auth.user()) || { id: 'local', name: 'Owner' };
    return navigator.credentials.create({ publicKey: {
      challenge: rnd(32), rp: { name: 'Orbique', id: location.hostname },
      user: { id: new TextEncoder().encode(String(u.id)).slice(0, 64), name: u.email || u.login || u.name || 'owner', displayName: u.name || 'Owner' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000, attestation: 'none'
    } }).then(function (c) {
      if (!c) throw new Error('none');
      O.store.set(credKey(), b64u(c.rawId));
      return { ok: true, how: 'passkey' };
    });
  }
  function passkeyGet(id) {
    return navigator.credentials.get({ publicKey: { challenge: rnd(32), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id: unb64u(id) }], userVerification: 'required', timeout: 60000 } }).then(function (c) {
      if (!c || !c.response || !uvFlag(c.response.authenticatorData)) throw Object.assign(new Error('not verified'), { name: 'NotVerified' });
      return { ok: true, how: 'passkey' };
    });
  }
  /* a saved passkey that does not work (cancelled, or removed from the device: browsers do not say which) -> the
     password, with a button to set up this device's fingerprint again */
  function passkey() {
    var id = O.store.get(credKey(), null);
    if (!id) return passkeyCreate().catch(function (e) { return { ok: false, message: e && e.name === 'NotAllowedError' ? O.tr('The fingerprint check was cancelled. Nothing was changed.') : O.tr('The fingerprint check did not work on this device.') }; });
    return passkeyGet(id).catch(function () { return passwordCheck(true); });
  }
  function passwordCheck(again) {
    return new Promise(function (res) {
      var done = false;
      U.modal({
        title: 'Confirm with your password', size: 'sm',
        body: '<p class="small" style="margin:0 0 8px">' + esc(again ? O.tr('The fingerprint was not checked. Try again, or confirm with your password.') : O.tr('This device cannot check a fingerprint, so Orbique asks for your password instead.')) + '</p>' +
          (again ? '<button type="button" class="btn btn-ghost btn-sm" data-rc-again style="margin-bottom:8px">' + esc(O.tr('Try the fingerprint again')) + '</button>' : '') + '<input class="input" type="password" autocomplete="current-password" data-rc-pw aria-label="Password" style="width:100%"><div class="hint rc-pw-err" style="color:var(--bad)"></div>',
        actions: [{ label: 'Cancel', onClick: function () { done = true; res({ ok: false, message: O.tr('Not confirmed. Nothing was changed.') }); } },
          { label: 'Confirm', kind: 'primary', onClick: function (close, el) {
            var pw = O.$('[data-rc-pw]', el).value, err = O.$('.rc-pw-err', el), u = O.auth.user() || {};
            if (!pw) { err.textContent = O.tr('Enter your password.'); return false; }
            err.textContent = O.tr('Checking…');
            var p = u.email ? O.auth.supabase().auth.signInWithPassword({ email: u.email, password: pw }).then(function (r) { if (r.error) throw r.error; return r; })
              : O.auth.api('sign-in', { login: u.login, password: pw });
            p.then(function () { done = true; close(); res({ ok: true, how: 'password' }); }, function () { err.textContent = O.tr('That password is not right.'); });
            return false;
          } }],
        onOpen: function (el, close) {
          var b = O.$('[data-rc-again]', el); if (!b) return;
          /* the saved passkey may be gone from this device: make a new one (the device checks the fingerprint for it) */
          b.onclick = function () {
            O.store.set(credKey(), null);
            passkeyCreate().then(function (r) { done = true; close(); res(r); }, function () { O.$('.rc-pw-err', el).textContent = O.tr('The fingerprint check did not work on this device.'); });
          };
        },
        onClose: function () { if (!done) res({ ok: false, message: O.tr('Not confirmed. Nothing was changed.') }); }
      });
    });
  }
  function verify() {
    if (!live()) return Promise.resolve({ ok: true, how: 'practice' });
    var B = nativeBio();
    if (B) {
      return Promise.resolve(B.check()).then(function (c) {
        if (!c || !c.available) return passwordCheck();
        return B.verify({ title: O.tr('Confirm the price cut'), subtitle: O.tr('Touch the fingerprint sensor'), cancel: O.tr('Cancel') }).then(function () { return { ok: true, how: 'fingerprint' }; }, function (e) {
          return { ok: false, message: e && e.code === 'LOCKOUT' ? O.tr('Too many tries. Wait a moment and try again.') : O.tr('The fingerprint check was cancelled. Nothing was changed.') };
        });
      }, function () { return passwordCheck(); });
    }
    return passkeyReady().then(function (ok) { return ok ? passkey() : passwordCheck(); });
  }

  /* ---------------- the window ---------------- */
  O.css('ratecut', `
.rc-form{display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; margin-bottom:10px;}
.rc-form label{display:flex; flex-direction:column; gap:4px; font-size:12.5px; font-weight:600;}
.rc-cats{display:flex; flex-wrap:wrap; gap:6px 14px; margin:4px 0 12px;}
.rc-cats label{display:flex; align-items:center; gap:6px; font-size:13px;}
.rc-sum{margin:6px 0 10px;}
.rc-cat{margin-bottom:12px;}
.rc-cat h4{margin:0 0 4px; font-size:13.5px; display:flex; gap:8px; align-items:baseline; flex-wrap:wrap;}
.rc-tbl{width:100%; border-collapse:collapse; font-size:12.5px;}
.rc-tbl th,.rc-tbl td{padding:4px 6px; border-bottom:1px solid var(--line); text-align:left; white-space:nowrap;}
.rc-tbl td.n,.rc-tbl th.n{text-align:right; font-variant-numeric:tabular-nums;}
.rc-tbl tr.off td{color:var(--muted);}
.rc-tbl .new{font-weight:700; color:var(--ok);}
.rc-scroll{overflow-x:auto;}
.rc-hist{margin-top:12px;}
.rc-run{display:flex; gap:8px; align-items:center; justify-content:space-between; padding:6px 0; border-top:1px solid var(--line);}
.rc-bad{color:var(--bad); font-size:13px; margin:6px 0;}
`);

  function previewHTML(res, pct) {
    if (!res.ok) return res.problems.map(function (x) { return '<div class="rc-bad">' + esc(x) + '</div>'; }).join('');
    var h = '<div class="note rc-sum">' + esc(O.tpl('{nights} room-type nights get {pct}% off on every booking site ({plans} rate plans). Booked nights are not touched.', { nights: res.nightsCut, pct: pct, plans: res.plansCut })) +
      (res.cats.some(function (c) { return c.nights.some(function (n) { return n.free && n.lm < 1; }); }) ? ' ' + esc(O.tr('The last-minute deal still comes on top on the nights it covers (shown in brackets).')) : '') + '</div>';
    res.cats.forEach(function (c) {
      h += '<div class="rc-cat"><h4>' + esc(c.name) + '<span class="xs muted">' + esc(c.freeNights ? O.tpl('{n} of {count} nights have a free unit', { n: c.freeNights, count: c.nights.length }) : O.tr('Fully booked on these nights: no change')) + '</span></h4>';
      if (c.freeNights) {
        h += '<div class="rc-scroll"><table class="rc-tbl"><thead><tr><th>Night</th><th class="n">Free units</th><th class="n">Take-home now</th><th class="n">After the cut</th></tr></thead><tbody>' + c.nights.map(function (n) {
          var lm = n.free && n.after != null && n.lm < 1 ? ' <span class="xs muted">(' + esc(money(Math.round(n.after * n.lm * 100) / 100)) + ')</span>' : '';
          return '<tr class="' + (n.free ? '' : 'off') + '"><td>' + esc(d.dowName(n.iso) + ' ' + d.fmt(n.iso)) + '</td><td class="n">' + esc(n.free ? n.available + ' / ' + c.units : O.tr('Booked')) + '</td><td class="n">' + esc(money(n.now)) + '</td><td class="n">' + (n.free ? '<span class="new">' + esc(money(n.after)) + '</span>' + lm : '–') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      }
      h += '</div>';
    });
    return h;
  }
  function historyHTML() {
    var runs = log().slice(0, 6);
    if (!runs.length) return '';
    return '<details class="rc-hist"><summary>' + esc(O.tr('Earlier cuts')) + '</summary>' + runs.map(function (r) {
      var who = D.staffById && D.staffById(r.by), last = r.to < D.TODAY;
      return '<div class="rc-run"><div><div class="small">' + esc(summary(r)) + (r.cats ? ' · ' + esc(r.cats) : '') + '</div><div class="xs muted">' + esc(fmt.dateTime(r.at) + (who ? ' · ' + who.name : '')) +
        (r.undoneAt ? ' · ' + esc(O.tr('undone')) + (r.kept ? ' (' + esc(O.tpl('{n} kept: changed since', { n: r.kept })) + ')' : '') : '') + '</div></div>' +
        (r.undoneAt || last ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-rc-undo="' + esc(r.id) + '">' + esc(O.tr('Undo')) + '</button>') + '</div>';
    }).join('') + '</details>';
  }

  function open(onDone) {
    if (!canUse()) { U.toast(O.tr('Only the account owner can cut prices.'), 'bad'); return; }
    if (!st.from || st.from < D.TODAY) { st.from = D.TODAY; st.to = d.add(D.TODAY, 6); }
    var cats = C.categories(D.unitTypes);
    var body = '<div class="rc-form">' +
      '<label>First night<input class="input" type="date" data-rc="from" min="' + D.TODAY + '" value="' + esc(st.from) + '"></label>' +
      '<label>Last night<input class="input" type="date" data-rc="to" min="' + D.TODAY + '" value="' + esc(st.to) + '"></label>' +
      '<label>Cut by (%)<input class="input" type="number" inputmode="decimal" min="' + C.MIN_PCT + '" max="' + C.MAX_PCT + '" step="0.5" data-rc="pct" value="' + esc(st.pct) + '"></label></div><div class="rc-months" style="margin-bottom:12px"></div>' +
      '<div class="small" style="font-weight:600">Rooms</div><div class="rc-cats"><label><input type="checkbox" data-rc="all"' + (st.all ? ' checked' : '') + '> All free rooms</label>' +
      cats.map(function (t) { return '<label><input type="checkbox" data-rc-cat="' + esc(t.id) + '"' + (st.all || st.picked[t.id] ? ' checked' : '') + (st.all ? ' disabled' : '') + '> ' + esc(t.name) + '</label>'; }).join('') + '</div>' +
      '<div class="rc-prev"></div><div class="rc-histwrap"></div>';
    var m = U.modal({
      title: 'Cut empty-room prices', sub: 'Only nights with a free unit change. Every booking site gets the new prices.', size: 'lg', body: body, autofocus: false,
      actions: [{ label: 'Close' }, { label: 'Review and confirm', kind: 'primary', id: 'rc-go', onClick: function () { confirmStep(onDone); return false; } }],
      onOpen: function (el) {
        O.$('.rc-months', el).appendChild(U.monthChips(O.$('[data-rc=from]', el), O.$('[data-rc=to]', el)));
        function paint() {
          st.res = compute();
          O.$('.rc-prev', el).innerHTML = previewHTML(st.res, st.pct);
          O.$('.rc-histwrap', el).innerHTML = historyHTML();
          var go = O.$('#rc-go', el); if (go) go.disabled = !st.res.ok;
        }
        el.addEventListener('input', function (e) {
          var t = e.target, k = t.dataset.rc;
          if (k === 'from') { st.from = t.value; if (st.to < st.from) { st.to = st.from; O.$('[data-rc=to]', el).value = st.to; } }
          else if (k === 'to') st.to = t.value;
          else if (k === 'pct') st.pct = num(t.value);
          else return;
          paint();
        });
        el.addEventListener('change', function (e) {
          var t = e.target;
          if (t.dataset.rc === 'all') {
            st.all = t.checked;
            /* switched off: every category starts ticked, untick the ones to leave out */
            if (!st.all && !cats.some(function (c) { return st.picked[c.id]; })) cats.forEach(function (c) { st.picked[c.id] = true; });
            O.$$('[data-rc-cat]', el).forEach(function (x) { x.disabled = st.all; x.checked = st.all || !!st.picked[x.dataset.rcCat]; }); paint(); }
          else if (t.dataset.rcCat) { st.picked[t.dataset.rcCat] = t.checked; paint(); }
        });
        el.addEventListener('click', function (e) {
          var b = e.target.closest('[data-rc-undo]'); if (!b) return;
          var id = b.dataset.rcUndo;
          U.confirm(O.tr('The nights this cut changed go back to their earlier prices on every booking site. Nights changed since are kept.'), O.tr('Undo the cut'), 'primary', O.tr('Undo this price cut?')).then(function (ok) {
            if (!ok) return;
            b.disabled = true;
            undo(id).then(function (r) {
              if (!r.ok) { U.toast(r.message, 'bad'); return; }
              U.toast(r.kept ? O.tpl('Cut undone. {n} nights were changed since and were kept.', { n: r.kept }) : O.tr('Cut undone. The earlier prices are on their way to the booking sites.'));
              paint(); if (onDone) onDone();
            }, function (e2) { U.toast(errText(e2), 'bad'); paint(); });
          });
        });
        paint();
      }
    });
    st.modal = m;
  }

  function confirmStep(onDone) {
    var res = st.res = compute();
    if (!res.ok) return;
    var lines = res.cats.filter(function (c) { return c.freeNights; }).map(function (c) {
      var a = c.nights.filter(function (n) { return n.free && n.now != null; });
      var lo = Math.min.apply(null, a.map(function (n) { return n.after; })), hi = Math.max.apply(null, a.map(function (n) { return n.after; }));
      return '<li>' + esc(O.tpl('{name}: {n} nights, take-home {price}', { name: c.name, n: c.freeNights, price: a.length ? (lo === hi ? money(lo) : money(lo) + '–' + money(hi)) : '–' })) + '</li>';
    }).join('');
    U.modal({
      title: O.tpl('Cut {pct}% for {range}?', { pct: st.pct, range: U.rangeLabel(st.from, st.to) }), size: 'sm',
      body: '<ul style="margin:0 0 8px; padding-left:18px">' + lines + '</ul><p class="small" style="margin:0">' + esc(live() ? O.tr('The new prices go live on every booking site right away. You can undo the cut later.') : O.tr('Practice mode: nothing is sent to booking sites.')) + '</p>',
      actions: [{ label: 'Cancel' }, { label: live() ? 'Confirm with fingerprint' : 'Confirm', kind: 'primary', onClick: function (close, el) {
        var btn = O.$('.modal-foot .btn-primary', el); if (btn) { btn.disabled = true; btn.textContent = O.tr('Waiting for the fingerprint…'); }
        verify().then(function (v) {
          if (!v.ok) { close(); U.toast(v.message || O.tr('Not confirmed. Nothing was changed.'), 'bad'); return; }
          var r = run(query(), v.how);
          close();
          if (!r.ok) { U.toast(r.message, 'bad'); return; }
          if (st.modal) st.modal.close();
          U.toast(O.tpl('Prices cut on {n} room-type nights. They are on their way to every booking site.', { n: r.run.nights }));
          if (onDone) onDone();
        }, function (e) { close(); U.toast(errText(e), 'bad'); });
        return false;
      } }]
    });
  }

  O.ratecut = { canUse: canUse, open: open, plan: plan, previewHTML: previewHTML, run: run, undo: undo, verify: verify };
})();
