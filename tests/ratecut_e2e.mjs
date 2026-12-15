#!/usr/bin/env node
// Cut empty-room prices (app/pages/ratecut.js) in the built app (the test copy: no fingerprint, practice mode), at desktop
// and phone size. Not part of CI (it needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/ratecut_e2e.mjs file:///tmp/me/orbique.html /tmp/me/shots
//
// Exits 1 on a failed check or a page error.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [url, outDir = '/tmp/ratecut-shots'] = process.argv.slice(2);
if (!url) { console.error('usage: node tests/ratecut_e2e.mjs <app url> [screenshot folder]'); process.exit(2); }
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
  const modal = '.modal:last-of-type';

  await pg.evaluate(() => O.go('calendar'));
  await pg.waitForSelector('.pg-calendar');
  await pg.click('[data-view=rates]');
  await pg.waitForSelector('[data-act=rr-cut]');
  check(true, tag + ': Rates & restrictions shows "Cut empty-room prices"');
  await pg.click('[data-act=rr-cut]');
  await pg.waitForSelector(modal + ' .rc-prev');
  const today = await pg.evaluate(() => O.data.TODAY);
  const info = await pg.evaluate(() => ({ cats: O.ratecut_core.categories(O.data.unitTypes).map((t) => t.id), plans: (O.data.ratePlans || []).length }));
  check(info.cats.length >= 1, tag + ': room categories listed (' + info.cats.join(', ') + ')');
  await pg.fill(modal + ' [data-rc=pct]', '15');
  await pg.waitForTimeout(150);
  const rows = await pg.$$eval(modal + ' .rc-tbl tbody tr', (rs) => rs.length);
  check(rows > 0, tag + ': preview shows nights (' + rows + ' rows)');
  const sumText = await pg.textContent(modal + ' .rc-sum');
  check(/15% off/.test(sumText), tag + ': summary names the percentage');
  await shot('preview');

  /* one category only */
  await pg.uncheck(modal + ' [data-rc=all]');
  const first = info.cats[0];
  for (const c of info.cats.slice(1)) await pg.uncheck(modal + ` [data-rc-cat="${c}"]`);
  await pg.waitForTimeout(150);
  const shown = await pg.$$eval(modal + ' .rc-cat h4', (hs) => hs.length);
  check(shown === 1, tag + ': one category picked, one shown');

  /* before: the main plan's rate on the first free night */
  const before = await pg.evaluate((tid) => {
    const mp = O.channel.mainPlan(tid); const n = O.ratecut.__last = null;
    return { plan: mp.id, rates: O.ratecut_core.range(O.data.TODAY, O.d.add(O.data.TODAY, 6)).map((iso) => O.channel.planRate(mp.id, iso)) };
  }, first);
  await pg.click('#rc-go');
  await pg.waitForSelector('.modal-back:nth-of-type(2) .modal, .modal-back + .modal-back .modal');
  await shot('confirm');
  await pg.locator('.modal-back').last().locator('.modal-foot .btn-primary').click();
  await pg.waitForTimeout(600);
  const after = await pg.evaluate((b) => {
    const res = O.data.rateCuts[0];
    return { run: res && { pct: res.pct, nights: res.nights, days: res.days.length, units: res.units.length }, rates: O.ratecut_core.range(O.data.TODAY, O.d.add(O.data.TODAY, 6)).map((iso) => O.channel.planRate(b.plan, iso)),
      log: (O.data.channelLog || []).slice(0, 3).map((x) => x.text) };
  }, before);
  check(after.run && after.run.pct === 15 && after.run.days > 0, tag + ': the cut is saved in the log (' + JSON.stringify(after.run) + ')');
  const changed = before.rates.map((r, i) => [r, after.rates[i]]).filter(([a, b]) => a !== b);
  check(changed.length > 0 && changed.every(([a, b]) => Math.abs(b - Math.round(a * 0.85 * 100) / 100) < 0.01), tag + ': main plan rates are 85% on the cut nights (' + JSON.stringify(changed.slice(0, 3)) + ')');
  check(!(await pg.isVisible('.rc-prev')), tag + ': the window closes after the cut');

  /* undo from the window */
  await pg.click('[data-act=rr-cut]');
  await pg.waitForSelector(modal + ' .rc-hist');
  await pg.click(modal + ' .rc-hist summary');
  await shot('history');
  await pg.click(modal + ' [data-rc-undo]');
  await pg.locator('.modal-back').last().locator('.modal-foot .btn-primary').click();
  await pg.waitForTimeout(800);
  const undone = await pg.evaluate((b) => ({ undone: !!O.data.rateCuts[0].undoneAt, rates: O.ratecut_core.range(O.data.TODAY, O.d.add(O.data.TODAY, 6)).map((iso) => O.channel.planRate(b.plan, iso)) }), before);
  check(undone.undone, tag + ': the cut is marked undone');
  check(JSON.stringify(undone.rates) === JSON.stringify(before.rates), tag + ': Undo puts the rates back (' + JSON.stringify(undone.rates) + ' vs ' + JSON.stringify(before.rates) + ')');
  await pg.keyboard.press('Escape');

  /* Pricing has the button too */
  await pg.evaluate(() => O.go('pricing'));
  await pg.waitForSelector('.pg-pricing');
  check(await pg.isVisible('[data-pr-cut]'), tag + ': Pricing shows the button');

  /* Bahasa Malaysia */
  await pg.evaluate(() => document.querySelector('#lang-btn').click());
  await pg.click('#lang-menu [data-lang="ms"]');
  await pg.waitForTimeout(400);
  await pg.evaluate(() => O.go('calendar'));
  await pg.waitForSelector('.pg-calendar');
  await pg.evaluate(() => O.ratecut.open());
  await pg.waitForSelector(modal + ' .rc-prev');
  await pg.waitForTimeout(300);
  const ms = await pg.textContent(modal);
  check(/Potong harga bilik kosong/.test(ms), tag + ': translated into Bahasa Malaysia');
  await shot('ms');
  check(!errors.length, tag + ': no page errors ' + errors.join(' | '));
  await ctx.close();
}

const browser = await chromium.launch();
try {
  await run(browser, { width: 1360, height: 900 }, 'desktop');
  await run(browser, { width: 390, height: 844 }, 'phone');
} finally { await browser.close(); }
if (fails.length) { console.log(fails.length + ' failed'); process.exit(1); }
console.log('all passed');
