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
const IDS = ['health', 'invested', 'profit', 'cash', 'owed', 'units', 'demand', 'sites', 'market', 'whatif', 'growth'];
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
  check(await pg.locator('.hr-tile').count() === 10, name + ': the ten report cards and the score are on top');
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
await pg.evaluate(() => O.go('reports', { report: 'cash' })); await pg.waitForSelector('[data-hr-add="balance"]');
await pg.click('[data-hr-add="balance"]'); await pg.waitForSelector('.modal'); await shot(pg, 'web-form');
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
/* files */
await pg.addScriptTag({ path: jspdf });
for (const id of IDS.concat('master')) {
  const r = await pg.evaluate(async (id) => { const x = await O.healthReports.makePDF(id); return { name: x.name, pages: x.doc.getNumberOfPages(), data: x.doc.output('datauristring').split(',')[1], rows: id === 'master' ? 1 : O.healthReports.csvRows(id).length }; }, id);
  if (shots) fs.writeFileSync(`${shots}/${id}.pdf`, Buffer.from(r.data, 'base64')); check(r.pages >= (id === 'master' ? 11 : 1) && r.rows > 0, `${id}: PDF of ${r.pages} pages (${r.name}), CSV of ${r.rows} lines`);
}
/* without the permission nothing of it shows */
await pg.evaluate(() => { const c = O.can; O.can = (a) => a === 'reports.finance' ? false : c(a); O.go('dashboard'); O.go('reports'); }); await pg.waitForSelector('.rl-body');
check(await pg.locator('.hr-hero').count() === 0 && await pg.locator('.rl-item').first().isVisible(), 'without the permission only the other reports show');
await browser.close();
errs.forEach((e) => console.log('PAGE ERROR ' + e)); console.log(fails.length || errs.length ? `${fails.length} failed, ${errs.length} page errors` : 'all passed'); process.exit(fails.length || errs.length ? 1 : 0);
