#!/usr/bin/env node
// Live competitor prices on the Pricing page (app/pages/pricing.js + O.market) in the built app, desktop and phone.
// The server is stood in for: O.auth answers market-status / market-find / market-refresh. Not part of CI (needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/market_e2e.mjs file:///tmp/me/orbique.html /tmp/me/shots
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [url, outDir = '/tmp/market-shots'] = process.argv.slice(2);
if (!url) { console.error('usage: node tests/market_e2e.mjs <app url> [screenshot folder]'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
const fails = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };

async function run(browser, size, tag) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, hasTouch: size.width <= 600, isMobile: size.width <= 600 });
  await ctx.addInitScript('window.ORBIQUE_NOW = "2026-10-06T10:15";');
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errors.push('console.error: ' + m.text()); });
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto(url);
  await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  const shot = async (name) => { await pg.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await pg.screenshot({ path: path.join(outDir, tag + '-' + name + '.png'), fullPage: false }); };

  await pg.evaluate(() => O.go('pricing'));
  await pg.waitForSelector('.pg-pricing');
  const sample = await pg.evaluate(() => document.querySelector('.pg-pricing').innerText);
  check(/sample figures/.test(sample), tag + ': without a feed the competitor card says the figures are samples');

  // a unit taken off sale (archived) keeps its history but leaves the Pricing unit list and the portfolio table
  const offSale = await pg.evaluate(async () => {
    const A = O.data.properties[O.data.properties.length - 1]; A.archived = true; O.emit('data', { type: 'test' });
    await new Promise((r) => setTimeout(r, 200));
    const opts = [...document.querySelectorAll('.pg-pricing [data-prop-sel] option')].map((o) => o.value);
    const rows = [...document.querySelectorAll('.pg-pricing [data-prop]')].map((r) => r.dataset.prop);
    delete A.archived; O.emit('data', { type: 'test' });
    await new Promise((r) => setTimeout(r, 200));
    return { id: A.id, opts, rows, n: O.data.properties.length };
  });
  check(offSale.opts.length === offSale.n - 1 && !offSale.opts.includes(offSale.id) && !offSale.rows.includes(offSale.id), tag + ': an archived unit is not in the Pricing unit list (' + offSale.opts.length + ' of ' + offSale.n + ')');

  // stand in for the server: an owner of a live workspace
  const info = await pg.evaluate(() => {
    const P = O.data.properties[0], key = O.market.groupKey(P), today = O.data.TODAY;
    window.__calls = [];
    const cands = [
      { id: 'ab:5001', src: 'airbnb', name: 'Twin Tower View 2BR', beds: P.beds, lat: 3.15, lng: 101.7, distanceKm: 0.2, rating: 4.8, reviews: 140, occ: 74 },
      { id: 'ab:5002', src: 'airbnb', name: 'City Loft with Twin Towers and KL Tower view, rooftop infinity pool, 5 min walk to KLCC Park', beds: P.beds, distanceKm: 0.6, rating: 4.6, reviews: 80, occ: 61 },
      { id: 'ab:5003', src: 'airbnb', name: 'Skyline Stay', beds: P.beds, distanceKm: 1.1, rating: 4.9, reviews: 33, occ: 80 },
      { id: 'gh:ChBlackNest01', src: 'google', name: 'Vortex Suites by BlackNest', distanceKm: 0.04, rating: 4.1, reviews: 300 },
      { id: 'gh:ChPnutVP6xx', src: 'google', name: 'Vortex Suites by PNUT', distanceKm: 0.05, rating: 4.3, reviews: 90 },
      // the subscriber's own: one by brand name, one by the same Airbnb host
      { id: 'ab:5004', src: 'airbnb', name: 'Kozi @ Vortex KLCC 2BR', beds: P.beds, distanceKm: 0.05, host: '9' },
      { id: 'ab:5005', src: 'airbnb', name: 'Cosy Suite', beds: P.beds, distanceKm: 0.15, host: '9' }
    ];
    O.data.workspaceBrand = Object.assign({}, O.data.workspaceBrand || {}, { name: 'Kozi' });
    const far = { id: 'gh:ChFarAway001', src: 'google', name: 'Far Away Residences', distanceKm: 5.2, rating: 4, reviews: 10 };
    // two rivals named after the unit's building count as "same building"
    const bld = P.buildingId ? (O.data.buildings || []).find((b) => b.id === P.buildingId) : null;
    const word = bld && O.market.buildingWord(bld.name);
    window.__bword = word || null;
    if (word) { cands[3].name = word[0].toUpperCase() + word.slice(1) + ' Suites by BlackNest'; cands[0].name = 'Twin Tower View 2BR ' + word; }
    const prices = {};
    cands.forEach((c, i) => { prices[c.id] = { at: new Date().toISOString(), src: c.src, cur: O.curOf(P), from: today, p: Array.from({ length: 120 }, (_, d) => (d % 9 === 4 ? null : 180 + i * 25 + (d % 7 >= 5 ? 40 : 0))) }; });
    O.auth = Object.assign(O.auth || {}, {
      enabled: () => true, orgId: () => 'org-test', role: () => 'owner',
      channex: (action, body) => {
        window.__calls.push(action);
        if (action === 'market-status') return Promise.resolve({ configured: true, airbnb: true, google: true, usage: { usd: 0.11 }, errors: [] });
        if (action === 'market-find') return Promise.resolve({ group: { key, name: 'x', lat: 3.15, lng: 101.7 }, candidates: body.q ? [far] : cands, problems: [] });
        if (action === 'market-refresh') { O.data.marketPrices = { at: new Date().toISOString(), l: prices }; O.emit('data', { type: 'market' }); return Promise.resolve({ fetched: 5, failed: 0 }); }
        return Promise.reject(new Error('unexpected ' + action));
      }
    });
    O.emit('data', { type: 'test' });
    return { key, name: P.name };
  });
  await pg.waitForSelector('[data-mk-find]');
  check(true, tag + ': an owner sees "Find real competitors"');
  await pg.click('[data-mk-find]');
  await pg.waitForSelector('.mk-find .mk-row');
  await pg.waitForTimeout(200);
  let picked = await pg.$$eval('.mk-find [data-mk-pick]', (xs) => xs.filter((x) => x.checked).length);
  check(picked === 5, tag + ': search found 5 nearby rivals and preselected them (' + picked + ')');
  const cut = await pg.$$eval('.mk-find .mk-row .grow', (xs) => xs.filter((x) => x.scrollWidth > x.clientWidth + 1).length);
  check(cut === 0, tag + ': listing names are shown in full (' + cut + ' cut off)');
  if (size.width > 600) {
    const oneLine = await pg.$$eval('.mk-find .mk-row', (xs) => xs.every((x) => x.getBoundingClientRect().height < 48));
    const w = await pg.$eval('.modal.mk-find', (x) => Math.round(x.getBoundingClientRect().width));
    check(oneLine && w > 900, tag + ': one row per listing in a wide box (' + w + ' px)');
  }
  let txt = await pg.textContent('.mk-find .mk-body');
  check(/2 of your own listings are left out/.test(txt) && !/Kozi @ Vortex KLCC 2BR|Cosy Suite/.test(txt), tag + ': own listings (brand name, same host) are left out');
  await pg.click('[data-mk-showown]');
  txt = await pg.textContent('.mk-find .mk-list');
  check(/Kozi @ Vortex KLCC 2BR/.test(txt) && /Yours/.test(txt), tag + ': "Show them" lists them marked Yours');
  await pg.click('[data-mk-showown]');
  await pg.fill('.mk-find [data-mk-q]', 'black');
  let rows = await pg.$$eval('.mk-find .mk-row', (xs) => xs.map((x) => x.innerText));
  check(rows.length === 1 && /BlackNest/.test(rows[0]), tag + ': typing a name narrows the list (' + rows.length + ')');
  await pg.fill('.mk-find [data-mk-q]', '');
  await pg.selectOption('.mk-find [data-mk-radius]', '0.2');
  picked = await pg.$$eval('.mk-find [data-mk-pick]', (xs) => xs.filter((x) => x.checked).length);
  rows = await pg.$$eval('.mk-find .mk-row', (xs) => xs.length);
  const label = await pg.textContent('.mk-find .mk-body');
  check(/3 listings found within 0\.2 km/.test(label), tag + ': the count line follows the radius (0.2 km, 3 listings)');
  check(picked === 3 && rows === 3, tag + ': 0.2 km keeps the 3 rivals within about 300 m (' + picked + ' ticked, ' + rows + ' shown)');
  await pg.fill('.mk-find [data-mk-q]', 'Far Away');
  await pg.press('.mk-find [data-mk-q]', 'Enter');
  await pg.waitForFunction(() => /Far Away Residences/.test(document.querySelector('.mk-find .mk-list') ? document.querySelector('.mk-find .mk-list').innerText : ''));
  picked = await pg.$$eval('.mk-find [data-mk-pick]', (xs) => xs.filter((x) => x.checked).length);
  check(picked === 4, tag + ': a name search adds and ticks the listing even 5 km away (' + picked + ')');
  await shot('finder-name');
  await pg.click('.mk-find [data-mk-mine="gh:ChFarAway001"]');
  picked = await pg.$$eval('.mk-find [data-mk-pick]', (xs) => xs.filter((x) => x.checked).length);
  check(picked === 3, tag + ': "Mine" unticks it and leaves it out (' + picked + ')');
  const est = await pg.textContent('.mk-find .mk-est');
  check(/US\$/.test(est), tag + ': the dialog shows the monthly cost');
  await shot('finder');
  await pg.click('.mk-find .modal-foot .btn-primary');
  await pg.waitForFunction(() => window.__calls.includes('market-refresh'));
  await pg.waitForTimeout(400);
  const saved = await pg.evaluate((k) => (O.data.compSets.sets[k] || {}).listings.length, info.key);
  check(saved === 3, tag + ': three competitors saved for the unit group (' + saved + ')');
  const mineSaved = await pg.evaluate(() => (O.data.compSets.mine || {}).ids || []);
  check(mineSaved.includes('gh:ChFarAway001'), tag + ': the "Mine" mark is saved');
  const live = await pg.evaluate(() => document.querySelector('.pg-pricing').innerText);
  check(/Live prices from Airbnb \(AirROI\) \+ Google Hotels \(DataForSEO\)/.test(live), tag + ': the card names the live sources');
  check(/Vortex Suites by BlackNest/.test(live), tag + ': Google Hotels listings show by name');
  check(!/Kozi @ Vortex KLCC 2BR|Far Away Residences/.test(live), tag + ': own listings are not in the competitor table');
  const hidden = await pg.$$eval('.pg-pricing .pr-tbl tbody tr', (rows) => rows.filter((r) => /Twin Tower View/.test(r.innerText)).map((r) => r.innerText)[0] || '');
  check(hidden && !/RM\s?\d/.test(hidden), tag + ": an Airbnb listing's own price is not shown");
  const kpi = await pg.evaluate(() => [...document.querySelectorAll('.kpi')].map((k) => k.innerText).join(' | '));
  check(/Competitor average[\s\S]*\d/.test(kpi), tag + ': the KPI strip shows a competitor average');
  const bword = await pg.evaluate(() => window.__bword);
  const chips = await pg.$$eval('.pg-pricing [data-ring]', (xs) => xs.map((x) => x.innerText.replace(/\s+/g, ' ')));
  check(chips.length === 3 && /All rivals/.test(chips[0]) && /Same building/.test(chips[1]) && /Nearby/.test(chips[2]), tag + ': three comparisons: all, same building, nearby (' + chips.join(' | ') + ')');
  {
    check(/\(2\)/.test(chips[1]) && /\(1(\/\d+)?\)/.test(chips[2]), tag + ': 2 rivals in the building, 1 nearby');
    await pg.click('.pg-pricing [data-ring="b"]');
    await pg.waitForTimeout(200);
    const foot = await pg.textContent('.pg-pricing .pr-rings + .table-wrap tfoot');
    const names = await pg.$$eval('.pg-pricing .pr-rings + .table-wrap tbody tr:not(.us)', (rows) => rows.map((r) => r.innerText));
    check(/Same building average/.test(foot) && names.length === 2, tag + ': "Same building" shows only those rivals and their average (' + names.length + ')');
    await pg.evaluate(() => { const c = document.querySelector('.pg-pricing .pr-rings'); if (c) c.scrollIntoView(); });
    await shot('building');
    await pg.click('.pg-pricing [data-ring="all"]');
    await pg.waitForTimeout(200);
    check(true, tag + ': building rule used: ' + (bword ? 'name has "' + bword + '"' : 'within 50 m (the unit has no building)'));
  }
  // Airbnb takes a rival offline (AirROI 404): it shows Offline, has no price and leaves the average
  const avgOf = () => pg.evaluate(() => [...document.querySelectorAll('.kpi')].map((k) => k.innerText).find((t) => /Competitor average/.test(t)) || '');
  const before = await avgOf();
  await pg.evaluate(() => { O.data.marketPrices = Object.assign({}, O.data.marketPrices, { gone: { 'gh:ChPnutVP6xx': new Date().toISOString() } }); O.emit('data', { type: 'market' }); });
  await pg.waitForTimeout(250);
  const goneRow = await pg.$$eval('.pg-pricing .pr-tbl tbody tr', (rows) => rows.filter((r) => /Vortex Suites by PNUT/.test(r.innerText)).map((r) => r.innerText)[0] || '');
  check(/Offline/.test(goneRow) && /offline/.test(goneRow) && !/RM\s?\d/.test(goneRow), tag + ': an offline listing is marked Offline and has no price (' + goneRow.replace(/\s+/g, ' ').slice(0, 90) + ')');
  const after = await avgOf();
  check(before && after && before !== after, tag + ': the competitor average leaves the offline listing out');
  await pg.evaluate(() => { const c = document.querySelector('.pg-pricing .pr-tbl [data-comp]'); if (c) c.scrollIntoView(); });
  await shot('live');
  check(!errors.length, tag + ': no page errors' + (errors.length ? ' (' + errors.slice(0, 3).join('; ') + ')' : ''));
  await ctx.close();
}

const browser = await chromium.launch();
try {
  await run(browser, { width: 1366, height: 900 }, 'desktop');
  await run(browser, { width: 390, height: 844 }, 'phone');
} finally { await browser.close(); }
if (fails.length) { console.log(fails.length + ' failed'); process.exit(1); }
console.log('all passed');
