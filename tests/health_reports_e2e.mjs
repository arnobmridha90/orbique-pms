#!/usr/bin/env node
// The business health reports: every report opens on a computer and a phone, the figures agree with Financials, the forms
// save, the models react, and the CSVs and PDFs are made. Not part of CI (it needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/health_reports_e2e.mjs file:///tmp/me/orbique.html [folder for screenshots and PDFs]
//
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2], shots = process.argv[3];
if (!url) { console.error('usage: node tests/health_reports_e2e.mjs <app url> [folder]'); process.exit(2); }
const fails = [], errs = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };
const jspdf = new URL('./vendor/jspdf.umd.min.js', import.meta.url).pathname;
const IDS = ['health', 'invested', 'profit', 'cash', 'owed', 'payouts', 'budget', 'alerts', 'units', 'leases', 'repeat', 'demand', 'sites', 'market', 'whatif', 'growth', 'pack'];
const browser = await chromium.launch();
async function open(viewport, mobile) {
  const ctx = await browser.newContext({ viewport, hasTouch: !!mobile, isMobile: !!mobile, reducedMotion: 'reduce' });
  await ctx.addInitScript('window.ORBIQUE_NOW = "2026-10-06T10:15";');
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(e.message + ' ' + String(e.stack).split('\n')[1]));
  pg.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto(url); await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  await pg.evaluate(() => O.go('reports')); await pg.waitForSelector('.hr-hero');
  return pg;
}
const shot = async (pg, n) => { if (shots) await pg.screenshot({ path: `${shots}/${n}.png`, fullPage: true }); };
const wide = (pg) => pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const text = (pg, s) => pg.locator(s).first().innerText();

for (const [name, vp, mob] of [['web', { width: 1280, height: 860 }, false], ['phone', { width: 390, height: 844 }, true]]) {
  const pg = await open(vp, mob);
  check(await pg.locator('.hr-tile').count() === 16, name + ': the sixteen report cards and the score are on top');
  check(!(await pg.locator('[data-lib-list]').isVisible()), name + ': the other reports are folded');
  check(await wide(pg) <= 0, name + ': the first screen does not scroll sideways'); await shot(pg, name + '-hub');
  for (const id of IDS) {
    await pg.evaluate((id) => O.go('reports', { report: id }), id); await pg.waitForSelector('.hr-bar [data-hr-switch]'); await pg.waitForTimeout(120);
    const t = await text(pg, '.hr'), bad = /NaN|undefined|\[object|Infinity|\{[a-z]+\}/.exec(t);
    check(!bad && await wide(pg) <= 0 && await pg.locator('[data-hr-chart]:empty').count() === 0, `${name}: ${id} opens, with no broken figure or sideways scroll${bad ? ' (' + bad[0] + ')' : ''} ${await wide(pg)}`);
    await shot(pg, name + '-' + id);
  }
  await pg.context().close();
}

const pg = await open({ width: 1280, height: 860 });
/* the same money as Financials */
const same = await pg.evaluate(() => { const E = O.healthReports.engine(), out = []; for (const m of E.months.slice(-4)) { const a = E.pl(m, O.d.monthEnd(m)), b = O.finance.pnl(m, O.d.monthEnd(m)); out.push([m, a.net, a.opex, a.capex, b]); } return out; });
check(same.every(([, net, opex, capex, b]) => { return Math.abs(net - (b.revenue - b.feeTotal)) < 0.01 && Math.abs(opex - b.expTotal) < 0.01 && Math.abs(capex - b.capTotal) < 0.01; }), 'income, running costs and purchases equal Financials for four months');
/* others open and search */
await pg.click('[data-others]'); check(await pg.locator('[data-lib-list] .rl-item').first().isVisible(), 'the other reports open');
await pg.locator('[data-lib-list] .rl-item').first().click(); check(await pg.locator('.rp-head').isVisible(), 'an older report still opens'); await pg.click('[data-lib]'); await pg.waitForSelector('.hr-hero');
/* a balance changes the forecast */
await pg.evaluate(() => O.go('reports', { report: 'cash' })); await pg.waitForSelector('[data-hr-sitepay]');
check(!/bank/i.test(await text(pg, '.hr')), 'the cash report does not ask for a bank balance'); await pg.click('[data-hr-sitepay]'); await pg.click('[data-bal]'); await pg.waitForFunction(() => document.querySelectorAll('.modal').length === 1); await pg.waitForSelector('.modal'); await shot(pg, 'web-form');
const amount = pg.locator('.modal input[type=number], .modal input[inputmode=decimal]').first(); await amount.fill('43210'); await pg.locator('.modal .btn-primary').click();
await pg.waitForFunction(() => /43,210/.test(document.querySelector('.hr .kpis').innerText)); check(true, 'a new bank balance shows in the forecast at once');
await pg.click('[data-hr-sitepay]'); await pg.fill('#hr-payday', '7'); await pg.locator('.modal .btn-primary').click(); await pg.waitForFunction(() => O.healthReports.engine().payDay === 7); check(true, 'the payment day is saved');
/* what-if and one more unit react */
await pg.evaluate(() => O.go('reports', { report: 'whatif' })); await pg.waitForSelector('[data-wi="price"]');
const w0 = await text(pg, '[data-wi-out] .kpis'); await pg.locator('[data-wi="price"]').evaluate((e) => { e.value = 10; e.dispatchEvent(new Event('input', { bubbles: true })); }); check(await text(pg, '[data-wi-out] .kpis') !== w0, 'the what-if sliders change the result');
await pg.evaluate(() => O.go('reports', { report: 'growth' })); await pg.waitForSelector('[data-af="rent"]');
for (const [k, v] of [['rent', '1200'], ['bills', '200'], ['clean', '50'], ['setup', '3000'], ['occ', '70'], ['each', '200']]) await pg.fill(`[data-af="${k}"]`, v);
await pg.selectOption('[data-af="allowed"]', 'no'); check(/Do not add/.test(await text(pg, '.hr-verd')), 'no written permission means do not add');
await pg.selectOption('[data-af="allowed"]', 'yes'); check(!/Do not add on/.test(await text(pg, '.hr-verd')) && await pg.locator('[data-add-out] [data-hr-chart]').count() >= 1, 'the cases are drawn'); await shot(pg, 'web-growth-filled');
await pg.click('[data-hr-asave]'); await pg.waitForFunction(() => (O.finItems.settings().addUnit || {}).rent === 1200); check(true, 'the figures for the new unit are saved');
const keepOffer = async (name) => { await pg.click('[data-hr-onew]'); await pg.fill('#hr-oname', name); await pg.locator('.modal .btn-primary').click(); await pg.waitForFunction((n) => O.healthReports.engine().offers().some((x) => x.name === n), name); await pg.waitForSelector('.modal', { state: 'detached' }); };
await keepOffer('Tower B'); await pg.fill('[data-af="rent"]', '3900'); await keepOffer('Tower C');
const off = await pg.locator('.card', { hasText: 'Your offers side by side' }).innerText(); check(off.indexOf('Tower B') > 0 && off.indexOf('Tower B') < off.indexOf('Tower C'), 'two offers stand side by side, the better one first'); await shot(pg, 'web-growth-offers');
await pg.locator('tr', { hasText: 'Tower B' }).locator('[data-hr-go]').click(); await pg.waitForFunction(() => document.querySelector('[data-af="rent"]').value === '1200'); check(true, 'opening an offer brings its figures back');
await pg.fill('[data-af="rent"]', '1300'); await pg.click('[data-hr-osave]'); await pg.waitForFunction(() => O.healthReports.engine().offers().find((x) => x.name === 'Tower B').in.rent === 1300); check(true, 'an offer can be changed');
await pg.evaluate(() => O.go('reports', { report: 'leases' })); await pg.locator('[data-hr-go^="lease:"]').first().click(); await pg.waitForSelector('#hr-letter');
check(/short stays remain allowed|deposit will be returned/.test(await pg.inputValue('#hr-letter')), 'a message to the landlord is ready to copy'); await shot(pg, 'web-lease-letter'); await pg.locator('.modal .btn', { hasText: 'Close' }).click(); await pg.waitForSelector('.modal', { state: 'detached' });
await pg.evaluate(() => { const e = O.data.expenses.filter((x) => x.costClass !== 'capex' && x.type !== 'Rent' && x.amount > 60)[0], a = { ...e, id: 'T-DUP1', date: '2026-10-03' }, b = { ...e, id: 'T-DUP2', date: '2026-10-05' }; O.data.expenses.push(a, b); O.emit('data'); O.go('reports', { report: 'alerts' }); });
await pg.waitForSelector('[data-hr-seen^="dup:"]'); await shot(pg, 'web-alerts'); await pg.click('[data-hr-seen^="dup:"]'); await pg.waitForFunction(() => O.healthReports.engine().alerts().away.length === 1); check(true, 'a double entry is found and can be put away');
await pg.click('[data-hr-alset]'); await pg.fill('#al-pct', '40'); await pg.locator('.modal .btn-primary').click(); await pg.waitForFunction(() => O.healthReports.engine().alerts().pct === 0.4); check(true, 'the limits of the alerts can be changed');
await pg.evaluate(() => O.healthReports.warmBell()); await pg.waitForFunction(() => O.healthReports.bellReady);
const bell = await pg.evaluate(() => { const hit = () => O.notifiers.map((f) => f()).flat().filter((x) => x && x.go && x.go[1] && x.go[1].report === 'alerts').length, was = O.can, on = hit(); O.can = (k) => k !== 'reports.finance' && was.call(O, k); const off = hit(); O.can = was; return [on, off]; });
check(bell[0] > 0 && bell[1] === 0, 'the bell shows cost alerts only to people who may see the finance reports ' + JSON.stringify(bell));
await pg.evaluate(() => { const l = O.healthReports.engine().alerts().open.filter((x) => x.type)[0]; document.querySelector('[data-hr-go="cost:' + l.id + '"]').click(); });
await pg.waitForFunction(() => O.state.page === 'expenses' && document.querySelector('.table tbody tr')); check((await pg.locator('.table tbody tr').count()) > 0, 'an alert opens the expenses it speaks of');
await pg.evaluate(() => { const b = O.data.bookings.filter((x) => x.status === 'checked_out' && x.checkOut < '2026-09-20')[0]; b.guest.name = 'Test Visitor'; b.guest.phone = '+60 11-9999 0000'; b.guest.email = ''; O.emit('data'); O.go('reports', { report: 'repeat' }); }); await pg.locator('[data-hr-go^="invite:"]').first().click(); await pg.waitForSelector('#hr-letter');
check(/Thank you for staying/.test(await pg.inputValue('#hr-letter')), 'a message to an earlier guest is ready to copy'); await shot(pg, 'web-guest-letter'); await pg.locator('.modal .btn', { hasText: 'Close' }).click(); await pg.waitForSelector('.modal', { state: 'detached' });
await pg.addScriptTag({ path: jspdf });
/* the accountant pack: agrees with the profit report, holds the receipts, names those it could not read */
const pk = await pg.evaluate(async () => {
  const E = O.healthReports.engine(), p = { from: E.focus, to: E.focus }, e = O.data.expenses.filter((x) => x.date.slice(0, 7) === E.focus.slice(0, 7));
  e[0].receiptImg = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; e[1].files = [{ id: 'gone', path: 'x/y', name: 'gone.pdf', mime: 'application/pdf' }]; O.emit('data');
  const x = O.accountPack.data(O.healthReports.engine(), p), m = O.healthReports.engine().month(E.focus), r = await O.accountPack.make(O.healthReports.engine(), p, { label: 'Test', texts: O.healthReports.packTexts(p), receipts: true });
  return { inc: x.totals.income - m.gross, fee: x.totals.fees - m.fees, cost: x.totals.opex - m.opex, name: r.name, sig: String.fromCharCode(r.data[0], r.data[1]), lost: r.lost.length, dep: [E.owed.deposits.filter((q) => q.file).length, x.owed.filter((q) => q[2] === 'Landlord').length], count: r.count, zip: Array.from(r.data) };
});
check(Math.abs(pk.inc) < 0.01 && Math.abs(pk.fee) < 0.01 && Math.abs(pk.cost) < 0.01, 'the pack has the same income, fees and costs as the profit report ' + [pk.inc, pk.fee, pk.cost]);
check(pk.dep[0] === pk.dep[1], 'the deposits in the unit files are in the pack ' + pk.dep); check(/-accountant-\d{4}-\d{2}\.zip$/.test(pk.name) && pk.sig === 'PK' && pk.lost >= 1 && pk.count >= 7, 'the pack is a ZIP with the receipts, and names those it could not read ' + [pk.name, pk.lost, pk.count]); fs.writeFileSync(`${process.argv[3] || '/tmp'}/pack.zip`, Buffer.from(pk.zip));
await pg.evaluate(() => O.go('reports', { report: 'pack' })); await pg.waitForSelector('[data-hr-pack]'); await shot(pg, 'web-pack');
const [pdl] = await Promise.all([pg.waitForEvent('download'), pg.click('[data-hr-pack]')]); check(/\.zip$/.test(pdl.suggestedFilename()), 'the button downloads the pack');
/* payout matching: by hand, then from a statement */
const wait = await pg.evaluate(() => { const E = O.healthReports.engine(), s = E.payouts.open.filter((x) => x.site === 'airbnb' && x.out < O.data.TODAY)[0]; return s && { id: s.id, amount: s.amount, out: s.out, ref: (O.data.bookings.find((b) => b.id === s.id) || {}).reservationCode || null }; });
await pg.evaluate(() => O.go('reports', { report: 'payouts' })); await pg.waitForSelector('[data-hr-add="payout"]');
await pg.click('[data-hr-add="payout"]'); await pg.selectOption('#po-site', 'airbnb'); await pg.fill('#po-amount', wait.amount.toFixed(2)); await pg.locator('#po-amount').blur();
check(await pg.locator('[data-st]:checked').count() >= 1, 'the stay behind an amount is found'); await shot(pg, 'web-payout-form');
await pg.locator('.modal [data-st]:checked').evaluateAll((l) => l.forEach((x) => x.click())); await pg.locator(`.modal [data-st="${wait.id}"]`).check(); await pg.locator('.modal .btn-primary').click();
await pg.waitForFunction((id) => !O.healthReports.engine().payouts.open.some((x) => x.id === id), wait.id); check(true, 'a matched stay is no longer waiting for money');
const two = await pg.evaluate(() => { O.data.bookings.forEach((b, i) => { if (b.channel !== 'direct') b.reservationCode = 'HMTEST' + (1000 + i); }); const o = O.healthReports.engine().payouts.open.filter((x) => x.site === 'booking').slice(0, 2); return o.map((x) => [O.data.bookings.find((b) => b.id === x.id).reservationCode, x.amount.toFixed(2), x.id]); });
await pg.click('[data-hr-read]'); await pg.fill('.po-box textarea', 'Reference,Payout date,Commission,Net amount\n' + two.map((x) => x[0] + ',2026-10-05,10.00,' + x[1]).join('\n') + '\n,2026-10-04,,55.00'); await pg.waitForSelector('.po-row');
check(await pg.locator('.po-row').count() === 1 && /Matched by booking number/.test(await text(pg, '.po-row')), 'a site file is read: two stays, one payout'); await shot(pg, 'web-statement');
await pg.locator('.modal .btn-primary').click(); await pg.waitForFunction((ids) => ids.every((id) => !O.healthReports.engine().payouts.open.some((x) => x.id === id)), two.map((x) => x[2])); check(true, 'its stays are matched');
await pg.click('[data-hr-read]'); await pg.fill('.po-box textarea', 'Date,Description,Debit,Credit\n05/10/2026,BOOKING.COM BV,,' + (+two[0][1] + +two[1][1]).toFixed(2) + '\n05/10/2026,OFFICE RENT,900.00,'); await pg.waitForSelector('.po-row');
check(/Already saved/.test(await text(pg, '.po-row')) && await pg.locator('.po-row input:checked').count() === 0, 'the same payout is not saved twice'); await shot(pg, 'web-statement-again'); await pg.locator('.modal .modal-x').click();
/* a budget */
await pg.evaluate(() => O.go('reports', { report: 'budget' })); await pg.waitForSelector('[data-hr-budget]'); check(await pg.locator('.hr .kpi').count() === 0 && /no budget/i.test(await text(pg, '.hr-view')), 'without a budget it says so');
await pg.click('[data-hr-budget]'); await pg.waitForSelector('#bu-income'); check(+(await pg.inputValue('#bu-income')) > 0 && await pg.locator('[data-ct]').count() > 0, 'a new budget starts from the records'); await shot(pg, 'web-budget-form');
await pg.fill('#bu-income', '50000'); await pg.locator('[data-ct]').first().fill('1000'); await pg.selectOption('#bu-for', 'y'); await pg.locator('.modal .btn-primary').click(); await pg.waitForFunction(() => Object.keys(O.healthReports.engine().budgets).length === 3); check(true, 'it is saved for the rest of the year');
await pg.evaluate(() => { O.data.expenses.unshift({ id: 'EX-T1', date: O.data.TODAY, type: 'Cleaning', costClass: 'opex', amount: 9999, propertyId: null, paidBy: O.state.viewer, note: '' }); O.emit('data', {}); O.go('reports', { report: 'budget' }); }); await pg.waitForFunction(() => /9,999/.test(document.querySelector('.hr').innerText)); check(await pg.evaluate(() => O.healthReports.engine().actions.some((a) => /^over:/.test(a.id))), 'a cost over the budget becomes advice'); await shot(pg, 'web-budget');
/* files */
await pg.addScriptTag({ path: jspdf });
for (const id of IDS.concat('master')) {
  const r = await pg.evaluate(async (id) => { const x = await O.healthReports.makePDF(id); return { name: x.name, pages: x.doc.getNumberOfPages(), data: x.doc.output('datauristring').split(',')[1], rows: id === 'master' ? 1 : O.healthReports.csvRows(id).length }; }, id);
  if (shots) fs.writeFileSync(`${shots}/${id}.pdf`, Buffer.from(r.data, 'base64')); check(r.pages >= (id === 'master' ? 16 : 1) && r.rows > 0, `${id}: PDF of ${r.pages} pages (${r.name}), CSV of ${r.rows} lines`);
}
/* without the permission nothing of it shows */
await pg.evaluate(() => { const c = O.can; O.can = (a) => a === 'reports.finance' ? false : c(a); O.go('dashboard'); O.go('reports'); }); await pg.waitForSelector('.rl-body');
check(await pg.locator('.hr-hero').count() === 0 && await pg.locator('.rl-item').first().isVisible(), 'without the permission only the other reports show');
await browser.close();
errs.forEach((e) => console.log('PAGE ERROR ' + e)); console.log(fails.length || errs.length ? `${fails.length} failed, ${errs.length} page errors` : 'all passed'); process.exit(fails.length || errs.length ? 1 : 0);
