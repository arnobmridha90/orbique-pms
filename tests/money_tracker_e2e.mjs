#!/usr/bin/env node
// Revenue & Expenses: entering money in and out, what should be left and how much of the coming costs it covers, payouts
// arriving, bank cards, and who sees it. Not part of CI (it needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/money_tracker_e2e.mjs file:///tmp/me/orbique.html [folder for screenshots]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2], shots = process.argv[3];
if (!url) { console.error('usage: node tests/money_tracker_e2e.mjs <app url> [screenshots]'); process.exit(2); }
const fails = [], errs = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };
const browser = await chromium.launch();
async function open(opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1300, height: 950 } }, opts));
  await ctx.addInitScript('window.ORBIQUE_NOW = "2026-11-24T10:15";');
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto(url);
  await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  await pg.evaluate(() => O.go('expenses')); await pg.waitForSelector('.mt-hero');
  return pg;
}
const shot = async (pg, name) => { if (shots) await pg.screenshot({ path: shots + '/' + name + '.png', fullPage: true }); };
const tab = async (pg, id) => { await pg.click('[data-mt-tab="' + id + '"]'); await pg.waitForTimeout(150); };
const left = (pg) => pg.evaluate(() => +document.querySelector('[data-left]').textContent.replace(/[−-]/, '-').replace(/[^\d.-]/g, ''));
const wide = (pg) => pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const pg = await open();
check(await pg.textContent('#tb-title') === 'Revenue & Expenses', 'the page is called Revenue & Expenses');
await shot(pg, 'money');
const l0 = await left(pg);
await pg.fill('#mt-amount', '1000'); await pg.selectOption('#mt-src', 'other'); await pg.fill('#mt-note', 'Laundry income'); await pg.click('.mt-form [type=submit]');
await pg.waitForFunction(() => O.finItems.list().some((x) => x.kind === 'income' && x.amount === 1000));
await pg.waitForTimeout(250); check(Math.abs(await left(pg) - l0 - 1000) < 0.011, 'money in raises what is left by 1000');
check(await pg.evaluate(() => O.finItems.settings().track.from) === '2026-11-01', 'the first entry fixes the starting day');
await pg.click('[data-dir=out]'); await pg.fill('#mt-amount', '250.50'); await pg.selectOption('#mt-type', 'Utilities'); await pg.click('.mt-form [type=submit]'); await pg.waitForTimeout(250);
check(Math.abs(await left(pg) - l0 - 749.5) < 0.011, 'money out lowers it by 250.50');
check(await pg.evaluate(() => O.data.expenses[0].amount === 250.5 && O.data.expenses[0].type === 'Utilities' && O.data.expenses[0].costClass === 'opex'), 'and is an ordinary expense');
const before = await pg.evaluate(() => O.data.expenses.length); await pg.fill('#mt-amount', '0'); await pg.click('.mt-form [type=submit]'); check(await pg.evaluate(() => O.data.expenses.length) === before, 'an empty amount is not saved');
/* a payout typed with the exact amount finds its stay */
await pg.click('[data-dir=in]');
const stay = await pg.evaluate(() => { const o = O.healthReports.engine().payouts.open, n = {}; o.forEach((s) => { const k = s.site + s.amount.toFixed(2); n[k] = (n[k] || 0) + 1; }); return o.find((s) => n[s.site + s.amount.toFixed(2)] === 1 && O.payoutread.suggest({ site: s.site, date: O.data.TODAY, amount: +s.amount.toFixed(2) }, o).how === 'fit'); });
check(!!stay, 'the sample has an unpaid stay'); const l1 = await left(pg);
await pg.fill('#mt-amount', stay.amount.toFixed(2)); await pg.selectOption('#mt-src', stay.site); await pg.click('.mt-form [type=submit]');
await pg.waitForFunction((id) => O.finItems.list().some((x) => x.kind === 'payout' && x.stays.some((s) => s.id === id)), stay.id); await pg.waitForTimeout(250);
check(Math.abs(await left(pg) - l1 - stay.amount) < 0.011, 'a payout is matched with its stay and counted');
check(!(await pg.evaluate((id) => O.healthReports.engine().payoutsAhead(90).some((x) => x.id === id), stay.id)), 'and the stay is no longer waiting');
const sums = await pg.evaluate(() => { const E = O.healthReports.engine(), to = O.d.add(O.data.TODAY, 29), due = E.dues(to).reduce((s, x) => s + x.amount, 0); return { due, pct: document.querySelector('[data-cover]').textContent }; });
check(sums.pct === Math.floor(Math.max(0, await left(pg)) / sums.due * 100) + '%', 'the share covered is money left over costs due (' + sums.pct + ')');
await pg.selectOption('#mt-hz', 'next'); await pg.waitForTimeout(150); check(/31 Dec/.test(await pg.textContent('.mt-hero')), 'another time span');
await shot(pg, 'money-after');

await tab(pg, 'payouts'); await shot(pg, 'payouts');
const got = pg.locator('[data-got]').first();
if (await got.count()) { const n = await pg.evaluate(() => O.finItems.list().filter((x) => x.kind === 'payout').length); await got.click(); await pg.waitForSelector('#po-amount'); await pg.locator('.modal-foot .btn-primary').click(); await pg.waitForFunction((n) => O.finItems.list().filter((x) => x.kind === 'payout').length === n + 1, n); check(true, '"It arrived" saves the payout with its stays'); } else check(false, 'something should have arrived in the sample');
await pg.click('.mt-site [data-mt=dates]'); await pg.waitForSelector('.hr-pd'); await shot(pg, 'dates');
await pg.selectOption('[data-sp=booking] [data-how]', 'week'); await pg.selectOption('[data-sp=booking] [data-n]', '4'); await pg.fill('[data-sp=booking] [data-b]', '2'); await pg.check('[data-sp=agoda] [data-hold]'); await pg.locator('.modal-foot .btn-primary').click(); await pg.waitForTimeout(250);
check(await pg.evaluate(() => { const s = O.finItems.settings(); return s.payoutDays.booking.join() === 'week,4,2' && s.payoutHold.agoda === true && !s.payoutDays.airbnb; }), 'payment dates: weekly on Thursday, a site on hold, untouched estimates stay estimates');
check(await pg.evaluate(() => O.healthReports.engine().payoutsAhead(90).every((x) => x.site !== 'agoda' || x.state === 'hold')), 'a site on hold promises no date');
await pg.selectOption('[data-alert]', '7'); await pg.waitForTimeout(200); check(await pg.evaluate(() => O.finItems.settings().payoutAlert) === 7, 'the alert can be changed');

await tab(pg, 'bank'); await shot(pg, 'bank');
const card = pg.locator('.mt-bank:has([data-b=show])').first();
check(/••••/.test(await card.textContent()), 'the account number is masked'); await card.locator('[data-b=show]').click(); await pg.waitForTimeout(150);
check(/XXXX-XXXX/.test(await pg.textContent('.mt-grid')), 'Show shows it');
const empty = pg.locator('.mt-bank:has(.none)').first(), pid = await empty.getAttribute('data-unit'); await empty.locator('[data-b=edit]').click();
await pg.fill('#mb-rent', '2500'); await pg.fill('#mb-day', '5'); await pg.fill('#mb-bank', 'Sample Bank'); await pg.fill('#mb-acc', 'XXXX-0000'); await pg.locator('.modal-foot .btn-primary').click(); await pg.waitForTimeout(250);
check(await pg.evaluate((p) => { const f = O.unitFile.get(p); return f.lease.rent === 2500 && f.lease.dueDay === 5 && f.owner.accountNo === 'XXXX-0000'; }, pid), 'bank details are saved in the unit file');
const pay = pg.locator('.mt-bank [data-b=paid]').first(), nEx = await pg.evaluate(() => O.data.expenses.length); await pay.click(); await pg.locator('.modal-foot .btn-primary').click(); await pg.waitForTimeout(300);
check(await pg.evaluate(() => O.data.expenses.length) === nEx + 1, 'Mark paid also records the rent as an expense');

await tab(pg, 'expenses'); await pg.waitForSelector('.pg-expenses .ex-form'); check(true, 'the Expenses page is the last tab'); await shot(pg, 'expenses');
await pg.evaluate(() => O.go('expenses', { person: O.data.staff[0].id })); check(await pg.locator('.pg-expenses').count() === 1, 'a link to expenses opens that tab');
/* somebody without the finance records */
await pg.evaluate(() => { const s = O.data.staff.find((x) => x.role === 'accountant') || O.data.staff.find((x) => x.role === 'ops'); O.setViewer ? O.setViewer(s.id) : (O.state.viewer = s.id, O.emit('viewer')); O.go('expenses'); }); await pg.waitForTimeout(300);
check(await pg.locator('.mt-tabs, .mt-hero').count() === 0 && await pg.locator('.pg-expenses').count() === 1, 'staff see only the Expenses page'); check(await pg.textContent('#tb-title') === 'Expenses', 'called Expenses');

const ph = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
for (const t of ['money', 'payouts', 'bank', 'expenses']) { await tab(ph, t); check(await wide(ph) <= 0, 'phone: ' + t + ' fits the screen'); await shot(ph, 'phone-' + t); }
await tab(ph, 'payouts'); await ph.locator('.mt-site [data-mt=dates]').first().click(); await ph.waitForSelector('.hr-pd'); if (shots) await ph.screenshot({ path: shots + '/phone-dates.png' });
await browser.close();
check(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
if (fails.length) { console.log('\n' + fails.length + ' failed'); process.exit(1); }
console.log('\nall passed');
