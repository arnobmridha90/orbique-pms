#!/usr/bin/env node
// A direct booking priced by the month, its cleaning fee and extra charges (app/pages/bookings.js, O.stayprice), in the built
// app at desktop and phone size. Not part of CI (it needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/booking_monthly_e2e.mjs file:///tmp/me/orbique.html /tmp/me/shots
//
// Exits 1 on a failed check or a page error.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [url, outDir = '/tmp/booking-monthly-shots'] = process.argv.slice(2);
if (!url) { console.error('usage: node tests/booking_monthly_e2e.mjs <app url> [screenshot folder]'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
const fails = [];
const check = (cond, what, got) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what + (got === undefined ? '' : '  got ' + JSON.stringify(got))); fails.push(what); } };

async function run(browser, size, tag) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, hasTouch: size.width <= 600, isMobile: size.width <= 600 });
  await ctx.addInitScript('window.ORBIQUE_NOW = "2026-10-06T10:15";');
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  const errors = [];
  pg.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto(url);
  await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  const modal = '.modal:last-of-type', m = (s) => modal + ' ' + s;
  const shot = async (name) => { await pg.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await pg.screenshot({ path: path.join(outDir, tag + '-' + name + '.png') }); };
  const press = async (label) => { await pg.locator(modal + ' button', { hasText: label }).last().click(); await pg.waitForTimeout(300); };
  const get = (name) => pg.evaluate((n) => { const b = O.data.bookings.filter((x) => x.guest.name === n)[0]; return b ? JSON.parse(JSON.stringify(b)) : null; }, name);
  const edit = async (id) => { await pg.evaluate((i) => O.bookingTools.edit(O.data.booking(i)), id); await pg.waitForSelector(m('[name=guests]')); };
  await pg.evaluate(() => O.go('bookings'));
  await pg.waitForSelector('.pg-bookings');

  /* ---- new monthly booking, far from the demo's other stays ---- */
  await pg.evaluate(() => O.newBooking({ checkIn: '2027-02-05', checkOut: '2027-02-07' }));
  await pg.waitForSelector(m('[name=src]'));
  check(!(await pg.isVisible(m('[name=mprice]'))) && await pg.isVisible(m('[name=price]')), tag + ': starts with a price per night');
  check(+(await pg.inputValue(m('[name=clean]'))) > 0, tag + ': cleaning fee starts at the usual fee');
  await pg.click(m('[data-rate=month]'));
  check(await pg.inputValue(m('[name=co]')) === '2027-03-05' && await pg.inputValue(m('[name=months]')) === '1', tag + ': per month makes the stay a month long');
  check(!(await pg.isVisible(m('[name=price]'))), tag + ': nightly price hidden');
  await pg.fill(m('[name=months]'), '3');
  check(await pg.inputValue(m('[name=co]')) === '2027-05-05', tag + ': months set the check-out');
  await pg.fill(m('[name=name]'), 'Monthly Guest'); await pg.fill(m('[name=phone]'), '+60 12-000 0000');
  await press('Create booking');
  check(/monthly price/.test(await pg.textContent(m('.nb-err'))), tag + ': asks for the monthly price');
  await pg.fill(m('[name=mprice]'), '5000');
  await pg.fill(m('[name=clean]'), '150');
  await pg.click(m('[data-chadd]'));
  await pg.fill(m('[data-ch="0"] [data-chf=qty]'), '4'); await pg.fill(m('[data-ch="0"] [data-chf=price]'), '40');
  await pg.click(m('[data-chadd]'));
  await pg.selectOption(m('[data-ch="1"] [data-chf=label]'), '__own');
  await press('Create booking');
  check(/each extra charge a name/.test(await pg.textContent(m('.nb-err'))), tag + ': asks for the name of an own charge');
  await pg.fill(m('[data-ch="1"] [data-chf=own]'), 'Baby cot'); await pg.fill(m('[data-ch="1"] [data-chf=price]'), '60.50');
  check(/15,370\.50/.test(await pg.textContent(m('.nb-sum'))), tag + ': the summary adds up', await pg.textContent(m('.nb-sum')));
  check(await pg.evaluate((s) => { const e = document.querySelector(s); return e.scrollWidth <= e.clientWidth + 1; }, m('.nb-wrap')), tag + ': the form fits');
  await pg.locator(m('.nb-charges')).scrollIntoViewIfNeeded();
  await shot('new-monthly');
  await press('Create booking');
  const b = await get('Monthly Guest');
  check(b && b.monthlyPrice === 5000 && b.nights === 89 && b.accommodation === 15000 && b.cleaningFee === 150 && b.total === 15370.5 && b.revenue === 15370.5 && b.payout === 15370.5 && b.tourismTax === 0, tag + ': saved with the right amounts', b);
  check(b && b.charges.length === 2 && b.charges[0].label === 'Laundry' && b.charges[1].label === 'Baby cot', tag + ': charges saved', b && b.charges);
  const inv = await pg.evaluate((id) => { const x = O.data.booking(id), l = O.invoice.lines(x); return { l, sum: l.reduce((s, r) => s + r[2], 0), total: x.total, html: O.invoice.html(x, 'invoice') }; }, b.id);
  check(Math.abs(inv.sum - inv.total) < 0.005 && inv.l.length === 4 && /3 months × RM 5,000/.test(inv.l[0][1]) && /Baby cot/.test(inv.html), tag + ': the invoice rows add up to its total', inv.l);
  const fin = await pg.evaluate(() => { const p = O.finance.pnl('2027-02-05', '2027-05-04'), q = O.finance.platData('2027-02-05', '2027-05-04').direct; return { rev: p.revenue, ext: p.ext, m: O.metrics.revenue('2027-02-05', '2027-05-04'), plat: q.revenue }; });
  check(Math.abs(fin.rev - 15370.5) < 0.01 && Math.abs(fin.rev - fin.m) < 0.01 && Math.abs(fin.plat - fin.rev) < 0.01 && Math.abs(fin.ext - 220.5) < 0.01, tag + ': Financials and the other figures agree', fin);

  /* ---- the drawer ---- */
  await pg.evaluate((id) => O.bookingTools.open(id), b.id); await pg.waitForTimeout(400);
  const txt = await pg.evaluate(() => [...document.querySelectorAll('.drawer, .modal')].map((x) => x.textContent).join(' '));
  check(/3 months × RM 5,000/.test(txt) && /Laundry \(4 × RM 40\)/.test(txt) && /15,370\.50/.test(txt), tag + ': the booking shows months and charges');
  await pg.evaluate(() => { const t = [...document.querySelectorAll('.drawer .section-title')].find((x) => x.textContent === 'Payment'); if (t) t.scrollIntoView(); });
  await shot('drawer');
  await pg.evaluate(() => O.ui.closeAll ? O.ui.closeAll() : 0); await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);

  /* ---- edit: a stay five days longer, one charge removed, no cleaning fee ---- */
  await edit(b.id);
  check(await pg.inputValue(m('[name=mprice]')) === '5000' && await pg.inputValue(m('[name=months]')) === '3' && await pg.inputValue(m('[name=clean]')) === '150', tag + ': the edit form opens with the saved price');
  await pg.fill(m('[name=co]'), '2027-05-10'); await pg.fill(m('[name=clean]'), '0');
  await pg.click(m('[data-ch="1"] [data-chdel]'));
  await shot('edit-monthly');
  await press('Save changes');
  const e1 = await get('Monthly Guest');
  check(e1.accommodation === 15833.33 && e1.cleaningFee === 0 && e1.charges.length === 1 && e1.total === 15993.33 && e1.nights === 94, tag + ': longer stay, charge removed, no cleaning fee', e1);
  const i2 = await pg.evaluate((id) => { const x = O.data.booking(id), l = O.invoice.lines(x); return { l, sum: l.reduce((s, r) => s + r[2], 0), total: x.total }; }, b.id);
  check(Math.abs(i2.sum - i2.total) < 0.005 && !i2.l.some((r) => r[0] === 'Cleaning fee'), tag + ': invoice still adds up, no cleaning row', i2);
  /* back to a price per night */
  await edit(b.id);
  await pg.click(m('[data-rate=night]')); await pg.fill(m('[name=co]'), '2027-03-07'); await pg.fill(m('[name=price]'), '200'); await press('Save changes');
  const e2 = await get('Monthly Guest');
  check(e2.monthlyPrice === undefined && e2.accommodation === 6000 && e2.total === 6160, tag + ': back to a nightly price', e2);

  /* ---- a booking with an agreed total keeps it when only the guest's name changes ---- */
  const ag = await pg.evaluate((id) => { const x = O.data.booking(id); delete x.charges; O.bookingTools.agree(x, 5000); return x.total; }, b.id);
  await edit(b.id); await pg.fill(m('[name=name]'), 'Agreed Guest'); await press('Save changes');
  const e3 = await get('Agreed Guest');
  check(ag === 5000 && e3.total === 5000 && e3.agreedTotal === 5000, tag + ': an agreed total is not changed by editing the name', e3);

  /* ---- a booking-site booking has none of this; the last price of a charge is remembered ---- */
  await pg.evaluate(() => O.newBooking({ channel: 'agoda' })); await pg.waitForSelector(m('[name=total]'));
  check(!(await pg.isVisible(m('[name=clean]'))) && !(await pg.isVisible(m('[data-chadd]'))) && !(await pg.isVisible(m('[data-rate=month]'))), tag + ': not offered on a booking-site booking');
  await pg.evaluate((id) => { O.data.booking(id).charges = [{ id: 'x', label: 'Laundry', qty: 1, price: 45 }]; }, b.id);
  await pg.selectOption(m('[name=src]'), 'direct'); await pg.click(m('[data-chadd]'));
  check(await pg.inputValue(m('[data-ch="0"] [data-chf=price]')) === '45', tag + ': suggests the price used last time');
  const ov = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(ov <= 0, tag + ': no sideways scroll'); check(!errors.length, tag + ': no page errors ' + errors.join(' | '));
  await ctx.close();
}

const browser = await chromium.launch();
try { await Promise.all([run(browser, { width: 1366, height: 900 }, 'desktop'), run(browser, { width: 390, height: 844 }, 'phone')]); } finally { await browser.close(); }
if (fails.length) { console.log('\n' + fails.length + ' failed'); process.exit(1); }
console.log('\nall passed');
