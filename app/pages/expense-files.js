/* Orbique — receipts on expenses: photos and PDFs (used by pages/expenses.js, O.expFiles).
   An expense keeps a list, e.files = [{id, path, name, mime, size}], and e.receipt says whether it has any.
     signed in:       the files are in the private Storage bucket expense-files (supabase/migrations/0036_expense_files.sql)
                      at <org id>/<expense id>/<file>; its policies decide who reads them. Opened with signed addresses.
     local test copy: the file itself is kept on the expense (data), up to 1.5 MB.
   Expenses saved before 2026-12-29 may hold one photo in e.receiptImg; it is shown as a file of its own ('old').
   In a form, a file just chosen is {id, blob, name, mime, size, url} until the expense is saved. */
(function () {
  var O = window.O, D = O.data, F = O.unitdue; /* F: which files are taken (PDF, JPEG, PNG, WebP, HEIC; 20 MB) and safe names */
  var BUCKET = 'expense-files', MAX = 10, LOCAL_MAX = 1.5 * 1048576, SIGNED_SECONDS = 3600;
  var X = O.expFiles = { MAX: MAX }, urls = {};
  function live() { return !!(O.auth && O.auth.enabled && O.auth.enabled() && O.auth.orgId && O.auth.orgId()); }
  function bucket() { return O.auth.supabase().storage.from(BUCKET); }
  function extMime(name) { var m = /\.(pdf|jpe?g|png|webp|heic|heif)$/i.exec(name || ''), x = m && m[1].toLowerCase(); return !x ? '' : x === 'pdf' ? 'application/pdf' : 'image/' + (x === 'jpg' ? 'jpeg' : x); }

  X.list = function (e) {
    var l = Array.isArray(e.files) ? e.files.slice() : [];
    if (e.receiptImg) l.unshift({ id: 'old', data: e.receiptImg, name: e.receiptName || 'Receipt photo', mime: 'image/jpeg' });
    return l;
  };
  X.isPhoto = function (f) { return /^image\//.test(f.mime || ''); };
  /* can the browser draw it? (HEIC only opens in the phone's own viewer) */
  X.canShow = function (f) { return /^image\/(jpeg|png|webp)$/.test(f.mime || ''); };

  /* a chosen or pasted File -> a form file, photos made smaller but still readable */
  X.prepare = function (file) {
    var mime = file.type || extMime(file.name), why = F.checkDoc(mime, file.size);
    if (why) return Promise.reject(new Error(why));
    return O.teamChat.shrink(file, 2000, 0.85).then(function (blob) {
      if (!live() && blob.size > LOCAL_MAX) throw new Error('The test copy only keeps files up to 1.5 MB.');
      var m = blob === file ? mime : blob.type, name = String(file.name || 'receipt');
      if (blob !== file) name = name.replace(/\.[^.]+$/, '') + '.jpg';
      return { id: O.uid('F'), blob: blob, name: name.slice(0, 120), mime: m, size: blob.size, url: URL.createObjectURL(blob) };
    });
  };
  function toData(blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result)); }; r.onerror = rej; r.readAsDataURL(blob); }); }
  /* store the new files of a form for expense `id` -> the list to keep on the expense. All or nothing. */
  X.store = function (id, files) {
    var org = live() ? O.auth.orgId() : null, done = [];
    return Promise.all(files.map(function (f) {
      if (!f.blob) return Promise.resolve(f);
      var out = { id: f.id, name: f.name, mime: f.mime, size: f.size };
      if (!org) return toData(f.blob).then(function (s) { out.data = s; return out; });
      out.path = org + '/' + id + '/' + f.id.toLowerCase() + '-' + F.safeName(f.name);
      return bucket().upload(out.path, f.blob, { contentType: f.mime, upsert: false }).then(function (r) {
        if (r.error) throw r.error;
        done.push(out.path); return out;
      });
    }).map(function (p) { return p.then(function (v) { return { v: v }; }, function (e) { return { e: e }; }); })).then(function (rs) {
      var bad = rs.filter(function (r) { return r.e; })[0];
      if (!bad && (!org || O.auth.orgId() === org)) return rs.map(function (r) { return r.v; });
      X.remove(done.map(function (p) { return { path: p }; }));
      console.error('receipt upload', bad && bad.e);
      throw new Error(bad && /row-level|policy|unauthori[sz]ed|403/i.test(bad.e.message || '') ? 'Your access does not include adding files to this expense.' : 'The file could not be uploaded. Please try again.');
    });
  };
  X.remove = function (files) {
    var paths = files.filter(function (f) { return f && f.path; }).map(function (f) { return f.path; });
    if (!paths.length || !live()) return Promise.resolve();
    return bucket().remove(paths).then(function (r) { if (r.error) console.error('receipt files', r.error); }, function (e) { console.error('receipt files', e); });
  };
  X.url = function (f) {
    if (f.url || f.data) return Promise.resolve(f.url || f.data);
    if (!f.path || !live()) return Promise.resolve(null);
    var hit = urls[f.path]; if (hit && hit.until > Date.now()) return Promise.resolve(hit.url);
    return bucket().createSignedUrl(f.path, SIGNED_SECONDS).then(function (r) {
      if (r.error || !r.data || !r.data.signedUrl) return null;
      urls[f.path] = { url: r.data.signedUrl, until: Date.now() + (SIGNED_SECONDS - 600) * 1000 };
      return r.data.signedUrl;
    }, function () { return null; });
  };
  X.open = function (f) {
    var app = f.path && O.native && O.native.browser && O.native.platform && O.native.platform !== 'web', w = null;
    if (!app) { try { w = window.open('', '_blank'); if (w) w.opener = null; } catch (e) { w = null; } }
    return X.url(f).then(function (u) {
      if (!u) throw new Error('The file could not be opened. Please try again.');
      if (/^data:/.test(u)) return fetch(u).then(function (r) { return r.blob(); }).then(function (b) { return URL.createObjectURL(b); });
      return u;
    }).then(function (u) {
      if (app && O.native.browser(u)) return;
      if (w) w.location.href = u; else location.assign(u);
    }).catch(function (e) { if (w) try { w.close(); } catch (x) {} O.ui.toast(e.message, 'bad'); });
  };
  /* before the workspace is reset (app/server/auth.js): the files of every expense */
  X.purge = function () {
    var all = []; (O.raw('expenses') || []).forEach(function (e) { all = all.concat(e && e.files || []); });
    var chunks = []; for (var i = 0; i < all.length; i += 100) chunks.push(all.slice(i, i + 100));
    return chunks.reduce(function (p, c) { return p.then(function () { return X.remove(c); }); }, Promise.resolve());
  };
})();
