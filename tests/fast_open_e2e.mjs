#!/usr/bin/env node
// Opening the app fast (app/server/auth.js, the server adapter): the first load leaves out the units' photos and the old
// backups, loads its pages side by side, brings the photos right after, and never saves a unit without its photos.
// Runs the real adapter code in the local test page with a stubbed Supabase client. Not part of CI (needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/fast_open_e2e.mjs file:///tmp/me/orbique.html
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2];
if (!url) { console.error('usage: node tests/fast_open_e2e.mjs <app url>'); process.exit(2); }
const fails = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };
const auth = fs.readFileSync(new URL('../app/server/auth.js', import.meta.url), 'utf8');
const a = auth.indexOf('  function serverAdapter(org) {'), b = auth.indexOf('  /* the owner reset the workspace');
if (a < 0 || b < 0) { console.error('serverAdapter not found in app/server/auth.js'); process.exit(2); }
const adapterSrc = auth.slice(a, b);

const browser = await chromium.launch();
const pg = await (await browser.newContext()).newPage(); const errs = [];
pg.on('pageerror', (e) => errs.push(e.message));
await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
await pg.goto(url);
await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });

const setup = `(function () {
  var O = window.O, D = O.data;
  var BIG = 'data:image/jpeg;base64,' + 'A'.repeat(50000);
  var T = window.__T = { records: [], blobs: [], log: [], upserts: [], gate: null };
  function rec(coll, id, data) { T.records.push({ org_id: 'o1', coll: coll, id: id, data: data, deleted: false, updated_at: '2026-12-03T00:00:00Z' }); }
  rec('properties', 'p1', { id: 'p1', name: 'Unit 1', photos: [BIG, BIG] });
  rec('properties', 'p2', { id: 'p2', name: 'Unit 2' });
  rec('bookings', 'b1', { id: 'b1', propertyId: 'p1', guest: 'Test', checkIn: '2026-12-10', checkOut: '2026-12-12', status: 'confirmed' });
  for (var i = 0; i < 2350; i++) rec('channelRates', 'r' + String(i).padStart(5, '0'), { id: 'r' + String(i).padStart(5, '0'), v: i });
  rec('zzBackupChannelRates', 'z1', { id: 'z1', old: true });
  rec('staff', 'me', { id: 'me', name: 'Me', role: 'owner' });
  T.blobs.push({ org_id: 'o1', key: 'priceOverrides', data: { v: { x: 1 } }, updated_at: '2026-12-03T00:00:00Z' });
  T.blobs.push({ org_id: 'o1', key: 'backup_unitPhotos_2026-11-16', data: { v: [BIG] }, updated_at: '2026-12-03T00:00:00Z' });
  function q(table) {
    var st = { table: table, sel: '', f: [], from: 0, to: 1e9, count: false };
    var api = {
      select: function (s, o) { st.sel = s; st.count = !!(o && o.count); return api; },
      eq: function (k, v) { st.f.push(function (r) { return String(r[k]) === String(v); }); st.desc = (st.desc || '') + ' ' + k + '=' + v; return api; },
      in: function (k, list) { st.f.push(function (r) { return list.indexOf(r[k]) >= 0; }); st.inList = list; return api; },
      gte: function (k, v) { st.f.push(function (r) { return r[k] >= v; }); return api; },
      order: function () { return api; },
      range: function (f, t) { st.from = f; st.to = t; return api; },
      upsert: function (rows) { T.upserts.push(JSON.parse(JSON.stringify(rows))); return Promise.resolve({ error: null }); },
      maybeSingle: function () { return api.then(function (r) { return { data: r.data[0] || null, error: null }; }); },
      then: function (res, rej) {
        var all = (table === 'records' ? T.records : T.blobs).filter(function (r) { return st.f.every(function (f) { return f(r); }); });
        all.sort(function (x, y) { var a = (x.coll || '') + '\\u0001' + (x.id || x.key), b = (y.coll || '') + '\\u0001' + (y.id || y.key); return a < b ? -1 : a > b ? 1 : 0; });
        var page = all.slice(st.from, st.to + 1).map(function (r) {
          var out = {};
          st.sel.split(',').forEach(function (part) {
            var m = part.split(':'), name = m[0], src = m[1] || m[0];
            if (src === 'data_lite') out[name] = (function (d) { var c = Object.assign({}, d); delete c.photos; return c; })(r.data);
            else if (src === 'data->photos') out[name] = r.data && r.data.photos !== undefined ? r.data.photos : null;
            else out[name] = r[src];
          });
          return out;
        });
        T.log.push({ table: table, sel: st.sel, from: st.from, inList: st.inList, desc: st.desc, count: st.count, at: Date.now() });
        var wait = st.sel.indexOf('data->photos') >= 0 && T.gate ? T.gate : Promise.resolve();
        return wait.then(function () { return { data: page, error: null, count: st.count ? all.length : null }; }).then(res, rej);
      }
    };
    return api;
  }
  window.__sb = { from: q, channel: function () { var ch = { on: function () { return ch; }, subscribe: function (cb) { setTimeout(function () { cb('SUBSCRIBED'); }, 0); return ch; } }; return ch; }, removeChannel: function () {} };
})();`;

const make = `(function (src) {
  var O = window.O, D = O.data;
  var S = { readOnly: false, user: { id: 'u1' } }, ROLE_LABEL = { owner: 'Owner' };
  function sb() { return window.__sb; }
  function canon(v) { return O.sync.canon(v); }
  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function errMsg(e, f) { return (e && e.message) || f; }
  function isPerm() { return false; }
  function userName() { return 'Me'; } function userEmail() { return 'me@x.test'; }
  function paintBanners() {} function metaChanged() {}
  eval(src);
  window.__mk = function () { return serverAdapter({ id: 'o1', staffId: 'me', role: 'owner', memberStatus: 'active' }); };
})`;

await pg.evaluate(setup);
await pg.evaluate(`${make}(${JSON.stringify(adapterSrc)})`);

// 1) open: no photos, no backups, pages side by side
await pg.evaluate(() => { window.__T.gate = new Promise((r) => { window.__open = r; }); if (O.sync._unsub) O.sync._unsub(); O.sync.use(window.__mk()); return O.sync.start(); });
let st = await pg.evaluate(() => {
  const T = window.__T, P = O.unscoped(() => O.data.properties.slice());
  const p1 = P.find((p) => p.id === 'p1');
  const rates = T.log.filter((l) => l.table === 'records' && l.sel === 'coll,id,data,updated_at');
  return {
    p1Photos: p1 ? Object.prototype.hasOwnProperty.call(p1, 'photos') : 'missing', nProps: P.length,
    rates: O.unscoped(() => O.data.channelRates.length), backupRec: T.log.some((l) => l.inList && l.inList.indexOf('zzBackupChannelRates') >= 0),
    backupBlob: T.log.some((l) => l.table === 'blobs' && l.inList && l.inList.some((k) => /^backup_/.test(k))), priceOverrides: O.data.priceOverrides && O.data.priceOverrides.x,
    liteSel: T.log.some((l) => l.sel === 'coll,id,data:data_lite,updated_at'), pages: rates.map((l) => l.from), spread: rates.length ? Math.max(...rates.map((l) => l.at)) - Math.min(...rates.map((l) => l.at)) : -1,
    pending: O.unitPhotos.pending('p1')
  };
});
check(st.nProps === 2 && st.p1Photos === false, 'the app opens with the units but without their photos');
check(st.rates === 2350 && JSON.stringify(st.pages) === JSON.stringify([0, 1000, 2000]), 'every page of a big collection loads, with no extra empty page (' + st.pages + ')');
check(!st.backupRec && !st.backupBlob && st.priceOverrides === 1, 'old backups stay on the server, settings still load');
check(st.liteSel, 'units load without photos (data_lite)');
check(st.pending === true, 'the photos are marked as still coming');

// 2) a unit saved before its photos are here waits for them and goes up with them
await pg.evaluate(() => { O.unscoped(() => { O.data.propById.p1.name = 'Unit 1 renamed'; }); O.sync.flush(); });
await pg.waitForTimeout(300);
check(await pg.evaluate(() => window.__T.upserts.length) === 0, 'the save waits while the photos load');
await pg.evaluate(() => window.__open());
await pg.waitForFunction(() => window.__T.upserts.length > 0, null, { timeout: 5000 });
st = await pg.evaluate(() => { const u = window.__T.upserts.flat().find((r) => r.coll === 'properties' && r.id === 'p1'); return { name: u && u.data.name, photos: u && u.data.photos && u.data.photos.length }; });
check(st.name === 'Unit 1 renamed' && st.photos === 2, 'the renamed unit is saved with both its photos');
await pg.waitForTimeout(800);
st = await pg.evaluate(() => { const p1 = O.unscoped(() => O.data.propById.p1); return { photos: p1.photos && p1.photos.length, again: window.__T.upserts.flat().filter((r) => r.id === 'p1').length, p2: Object.prototype.hasOwnProperty.call(O.unscoped(() => O.data.propById.p2), 'photos') }; });
check(st.photos === 2 && st.again === 1, 'the photos show on the unit and it is not sent twice');
check(st.p2 === false, 'a unit without photos stays without');

// 3) a fresh open with no changes: the photos arrive and nothing is uploaded
await pg.evaluate(() => { window.__T.gate = null; window.__T.upserts.length = 0; window.__T.records.find((r) => r.id === 'p1').data.name = 'Unit 1 renamed'; if (O.sync._unsub) O.sync._unsub(); O.sync.use(window.__mk()); return O.sync.start(); });
await pg.waitForFunction(() => { const p = O.unscoped(() => O.data.propById.p1); return p && p.photos; }, null, { timeout: 5000 });
await pg.evaluate(() => O.sync.flush());
await pg.waitForTimeout(600);
check(await pg.evaluate(() => window.__T.upserts.length) === 0, 'photos arriving after open upload nothing');
check(await pg.evaluate(() => O.unitPhotos.pending('p1')) === false, 'photos are no longer pending');

check(errs.length === 0, 'no JavaScript errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
if (fails.length) { console.log(fails.length + ' failed'); process.exit(1); }
console.log('all passed');
