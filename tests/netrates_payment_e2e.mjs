#!/usr/bin/env node
// Net Rates page: the payment charge a site takes (Booking.com) comes off the take-home estimate. Not part of CI (needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/index.html
//   node tests/netrates_payment_e2e.mjs file:///tmp/me/index.html /tmp/me/shots
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const [url, outDir = '/tmp/netrates-shots'] = process.argv.slice(2);
if (!url) { console.error('usage: node tests/netrates_payment_e2e.mjs <app url> [screenshot folder]'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
let bad = 0;
const check = (c, what) => { console.log((c ? 'ok   ' : 'FAIL ') + what); if (!c) bad++; };
const browser = await chromium.launch();
for (const [tag, size] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: size, isMobile: tag === 'phone', hasTouch: tag === 'phone' });
  await ctx.addInitScript('window.ORBIQUE_NOW = "2026-10-06T10:15";');
  const pg = await ctx.newPage(), errors = [];
  pg.on('pageerror', (e) => errors.push(e.message));
  await pg.route(/^https:/, (r) => r.abort());
  await pg.goto(url);
  await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  // the row of a site in "What each site takes": payment charge and what is kept of 100
  const row = () => pg.evaluate(() => { const b = document.querySelector('[data-edit-site="booking"]'); const c = b && b.closest('tr').children; return c ? { pay: c[3].textContent, keep: parseFloat(c[5].textContent) } : null; });
  const plans = await pg.evaluate(() => { O.data.netFees = { sites: { booking: { commission: 23, tax: 0, discounts: [] } } }; const bb = O.data.ratePlans.find((x) => x.id === 'RP-deluxe-bb'); bb.name = 'Booking.com'; bb.channel = 'booking'; const before = JSON.stringify([O.data.ratePlans, O.data.channelRates, O.data.priceOverrides]); window.__before = before; O.go('netrates'); return before.length; });
  await pg.waitForTimeout(400);
  let r = await row();
  check(r && r.pay === '–' && r.keep === 77, `${tag}: no charge without bookings that have one ${JSON.stringify(r)}`);
  await pg.evaluate(() => {
    const own = O.data.bookings.filter((b) => b.channel === 'booking' && b.status !== 'cancelled' && !b.groupRef).slice(0, 3);
    const v = [[336.3, '9.15264'], [824.01, '22.426236'], [784.08, '25.68636']];
    own.forEach((b, i) => { b.accommodation = v[i][0]; b.otaNotes = 'Commission: 1.00\nPayment charge is MYR ' + v[i][1] + ' Meal Plan'; });
    O.go('dashboard'); O.go('netrates');
  });
  await pg.waitForTimeout(400);
  r = await row();
  check(r && /^2\.72%/.test(r.pay) && r.keep === 74.3, `${tag}: charge read from the bookings ${JSON.stringify(r)}`);
  const cell = await pg.evaluate(() => { const tr = [...document.querySelectorAll('table.nr tbody tr')].find((x) => /Booking\.com/.test(x.textContent)); const b = tr && tr.querySelector('[data-cell]'); if (!b) return null; b.click(); return true; });
  if (cell) {
    await pg.waitForTimeout(300);
    const n = await pg.$$eval('.nr-bd .r span:last-child', (a) => a.map((x) => +x.textContent.replace(/−/g, '-').replace(/[^\d.-]/g, '')));
    const t = await pg.textContent('.nr-bd');
    check(/Payment charge \(2\.72%\)/.test(t) && Math.abs(n.slice(0, -1).reduce((a, x) => a + x, 0) - n.at(-1)) < 0.03, `${tag}: breakdown shows it and adds up ${n}`);
    await pg.screenshot({ path: path.join(outDir, tag + '-cell.png') });
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
  } else check(false, `${tag}: a Booking.com row in the table`);
  const save = async (v) => {
    await pg.click('[data-edit-site="booking"]'); await pg.waitForTimeout(300);
    await pg.fill('#nr-pay', v); await pg.screenshot({ path: path.join(outDir, tag + '-edit' + (v || 'auto') + '.png') });
    await pg.locator('.nr-edit-m button', { hasText: /^Save$/ }).click(); await pg.waitForTimeout(400); return row();
  };
  r = await save('0'); check(r.pay === '–' && r.keep === 77, `${tag}: a typed 0 wins ${JSON.stringify(r)}`);
  r = await save(''); check(/^2\.72%/.test(r.pay) && r.keep === 74.3, `${tag}: emptied, it is automatic again`);
  await pg.locator('.nr-fees').scrollIntoViewIfNeeded(); await pg.screenshot({ path: path.join(outDir, tag + '-fees.png') });
  check(await pg.evaluate(() => window.__before === JSON.stringify([O.data.ratePlans, O.data.channelRates, O.data.priceOverrides])), `${tag}: plans, rates and prices untouched`);
  check(!errors.length, `${tag}: no page errors ${errors}`);
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
