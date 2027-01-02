#!/usr/bin/env node
// The assistant makes new bookings (Arnob, 2026-12-17: "Book 43-1 for Camille ... RM 4800 per month. You can make 3,
// monthly bookings"): one split step -> three bookings after Confirm -> Undo takes them away. Server stubbed, no API call.
// Not part of CI (it needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/assistant_booking_e2e.mjs file:///tmp/me/orbique.html [shot.png]
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2], shot = process.argv[3];
if (!url) { console.error('usage: node tests/assistant_booking_e2e.mjs <app url> [screenshot.png]'); process.exit(2); }
const fails = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };
const src = fs.readFileSync(new URL('../app/server/command.js', import.meta.url), 'utf8');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript('window.ORBIQUE_NOW = "2026-12-17T20:30";');
const pg = await ctx.newPage(); const errs = [];
pg.on('pageerror', (e) => errs.push(e.message));
await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
await pg.goto(url);
await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });

const ids = await pg.evaluate((code) => {
  const D = O.data, T = D.TODAY, d = O.d;
  // a typed unit kept free from 9 Jan to 8 Apr, and an earlier stay of the guest in another unit
  const unit = D.properties.find((p) => !p.archived && p.unitTypeId);
  const other = D.properties.find((p) => !p.archived && p !== unit);
  D.bookings.forEach((x) => { if (x.propertyId === unit.id && x.checkIn < '2027-04-08' && '2027-01-09' < x.checkOut) x.status = 'cancelled'; });
  D.blocks = (D.blocks || []).filter((x) => !(x.propertyId === unit.id && x.start < '2027-04-08' && '2027-01-09' < x.end));
  const old = { id: 'BK-CAMILLE', guest: { name: 'Camille Test', phone: '+33600000001', email: 'camille@example.com', country: 'FR', countryName: 'France', foreign: true }, propertyId: other.id, unitTypeId: other.unitTypeId, checkIn: d.add(T, -15), checkOut: d.add(T, -2), nights: 13, guests: 2, status: 'checked_out', channel: 'airbnb', channex: true };
  D.bookings.unshift(old);
  window.__calls = [];
  let on = true;
  O.auth = { enabled: () => on, role: () => 'owner', orgId: () => 'org', readOnly: () => false, isPreviewing: () => false,
    assistant: (body) => { window.__calls.push({ action: "command", body }); return Promise.resolve({ reply: 'Booking 43-1 for Camille as three monthly stays.', steps: [{ action: 'create_booking', unit: unit.id, check_in: '2027-01-09', check_out: '2027-04-08', copy_guest_from: 'BK-CAMILLE', total: 4800, split: 'monthly' }], cannot: [] }); } };
  O.notify = { add: () => {} };
  (0, eval)(code); on = false;
  O.emit('workspace');
  return { unit: unit.id, n0: D.bookings.length };
}, src);

await pg.waitForSelector('#ask-btn', { timeout: 5000 });
await pg.click('#ask-btn');
await pg.waitForSelector('.as-modal textarea');
await pg.fill('.as-modal textarea', 'Book 43-1 for Camille the guest who was at 48-1, 9 Jan to 8 Apr, RM 4800 per month, 3 monthly bookings');
await pg.keyboard.press('Enter');
await pg.waitForSelector('[data-as=confirm]', { timeout: 5000 });
check(await pg.evaluate((i) => O.data.bookings.length === i.n0, ids), 'new bookings wait for Confirm');
check(await pg.$$eval('.as-steps li.ok', (x) => x.length) === 3, 'the plan shows three bookings');
check(await pg.evaluate(() => window.__calls[0].body.context.includes('BK-CAMILLE') && !window.__calls[0].body.context.includes('+33600000001')), 'the model sees the earlier stay but not the phone number');
if (shot) await pg.screenshot({ path: shot });
await pg.click('[data-as=confirm]');
await pg.waitForSelector('.as-state.ok', { timeout: 5000 });
const made = await pg.evaluate((i) => O.data.bookings.filter((b) => b.createdVia === 'assistant').map((b) => ({ id: b.id, unit: b.propertyId, ci: b.checkIn, co: b.checkOut, nights: b.nights, total: b.total, tax: b.tourismTax, acc: b.accommodation, clean: b.cleaningFee, name: b.guest.name, phone: b.guest.phone, email: b.guest.email, part: b.stayPart, ch: b.channel, inv: b.invoiceNo, token: !!b.guestToken, note: b.notes, held: b.assignment && b.assignment.locked })), ids);
check(made.length === 3, 'three bookings were made');
check(JSON.stringify(made.map((b) => [b.ci, b.co, b.nights])) === JSON.stringify([['2027-01-09', '2027-02-09', 31], ['2027-02-09', '2027-03-09', 28], ['2027-03-09', '2027-04-08', 30]]), 'dates 9 Jan-9 Feb, 9 Feb-9 Mar, 9 Mar-8 Apr');
check(made.every((b) => b.total === 4800 && b.clean === 0 && Math.round((b.acc + b.tax) * 100) === 480000), 'each is RM4,800 all in (tourism tax inside, no cleaning fee on top)');
check(made.every((b) => b.unit === ids.unit && b.held), 'all three are held in the named unit');
check(made.every((b) => b.name === 'Camille Test' && b.phone === '+33600000001' && b.email === 'camille@example.com'), 'guest details copied from the earlier stay');
check(made.every((b) => b.ch === 'direct' && b.inv && b.token), 'direct bookings with an invoice number and a guest link');
check(made[1].part && made[1].part.n === 2 && made[1].part.of === 3 && /2 of 3/.test(made[1].note), 'each is marked as part n of 3');
await pg.click('.as-bot:last-child [data-as-undo]');
const left = await pg.evaluate((i) => ({ n: O.data.bookings.length, made: O.data.bookings.filter((b) => b.createdVia === 'assistant').length, tasks: (O.data.tasks || []).filter((t) => /^BK-/.test(t.bookingId || '') && !O.data.booking(t.bookingId)).length }), ids);
check(left.made === 0 && left.n === ids.n0, 'Undo takes the three bookings away');
check(left.tasks === 0, 'and the tasks made for them');
await pg.setViewportSize({ width: 390, height: 844 });
check(await pg.evaluate(() => document.documentElement.scrollWidth <= 390), 'fits a phone screen');
if (shot) await pg.screenshot({ path: shot.replace(/\.png$/, '-phone.png') });
check(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
process.exit(fails.length ? 1 : 0);
