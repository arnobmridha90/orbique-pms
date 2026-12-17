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

  // stand in for the server: an owner of a live workspace
  const info = await pg.evaluate(() => {
    const P = O.data.properties[0], key = O.market.groupKey(P), today = O.data.TODAY;
    window.__calls = [];
    const cands = [
      { id: 'ab:5001', src: 'airbnb', name: 'Twin Tower View 2BR', beds: P.beds, lat: 3.15, lng: 101.7, distanceKm: 0.2, rating: 4.8, reviews: 140, occ: 74 },
      { id: 'ab:5002', src: 'airbnb', name: 'City Loft', beds: P.beds, distanceKm: 0.6, rating: 4.6, reviews: 80, occ: 61 },
      { id: 'ab:5003', src: 'airbnb', name: 'Skyline Stay', beds: P.beds, distanceKm: 1.1, rating: 4.9, reviews: 33, occ: 80 },
      { id: 'gh:ChBlackNest01', src: 'google', name: 'Vortex Suites by BlackNest', distanceKm: 0.1, rating: 4.1, reviews: 300 },
      { id: 'gh:ChPnutVP6xx', src: 'google', name: 'Vortex Suites by PNUT', distanceKm: 0.1, rating: 4.3, reviews: 90 }
    ];
    const prices = {};
    cands.forEach((c, i) => { prices[c.id] = { at: new Date().toISOString(), src: c.src, cur: O.curOf(P), from: today, p: Array.from({ length: 120 }, (_, d) => (d % 9 === 4 ? null : 180 + i * 25 + (d % 7 >= 5 ? 40 : 0))) }; });
    O.auth = Object.assign(O.auth || {}, {
      enabled: () => true, orgId: () => 'org-test', role: () => 'owner',
      channex: (action, body) => {
        window.__calls.push(action);
        if (action === 'market-status') return Promise.resolve({ configured: true, airbnb: true, google: true, usage: { usd: 0.11 }, errors: [] });
        if (action === 'market-find') return Promise.resolve({ group: { key, name: 'x', lat: 3.15, lng: 101.7 }, candidates: cands, problems: [] });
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
  const picked = await pg.$$eval('.mk-find [data-mk-pick]', (xs) => xs.filter((x) => x.checked).length);
  check(picked === 5, tag + ': search found 5 nearby listings and preselected them (' + picked + ')');
  const est = await pg.textContent('.mk-find .mk-est');
  check(/US\$/.test(est), tag + ': the dialog shows the monthly cost');
  await shot('finder');
  await pg.click('.mk-find .modal-foot .btn-primary');
  await pg.waitForFunction(() => window.__calls.includes('market-refresh'));
  await pg.waitForTimeout(400);
  const saved = await pg.evaluate((k) => (O.data.compSets.sets[k] || {}).listings.length, info.key);
  check(saved === 5, tag + ': five competitors saved for the unit group');
  const live = await pg.evaluate(() => document.querySelector('.pg-pricing').innerText);
  check(/Live prices from Airbnb \(AirROI\) \+ Google Hotels \(DataForSEO\)/.test(live), tag + ': the card names the live sources');
  check(/Vortex Suites by BlackNest/.test(live), tag + ': Google Hotels listings show by name');
  const hidden = await pg.$$eval('.pg-pricing .pr-tbl tbody tr', (rows) => rows.filter((r) => /Twin Tower View/.test(r.innerText)).map((r) => r.innerText)[0] || '');
  check(hidden && !/RM\s?\d/.test(hidden), tag + ": an Airbnb listing's own price is not shown");
  const kpi = await pg.evaluate(() => [...document.querySelectorAll('.kpi')].map((k) => k.innerText).join(' | '));
  check(/Competitor average[\s\S]*\d/.test(kpi), tag + ': the KPI strip shows a competitor average');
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
