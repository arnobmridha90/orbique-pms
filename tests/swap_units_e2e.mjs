#!/usr/bin/env node
// Swap units in the booking drawer (app/pages/bookings.js swapPicker, O.assign.swapPlan): one long stay against two short
// ones, tasks going along, swapping back, the Swap button in Change unit, and a swap that is blocked.
// Not part of CI (it needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/swap_units_e2e.mjs file:///tmp/me/orbique.html [screenshot folder]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2], shots = process.argv[3];
if (!url) { console.error('usage: node tests/swap_units_e2e.mjs <app url> [screenshot folder]'); process.exit(2); }
const fails = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };
const browser = await chromium.launch();

for (const [name, size] of [['web', { width: 1300, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, hasTouch: name === 'phone', isMobile: name === 'phone' });
  await ctx.addInitScript('window.ORBIQUE_NOW = "2026-10-06T10:15";');
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto(url);
  await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  const shot = (n) => (shots ? pg.screenshot({ path: shots + '/' + name + '-' + n + '.png' }) : null);

  // unit A: one stay of 6 nights; unit B (same type): two stays of 3 nights; unit C (another type): one stay
  const ids = await pg.evaluate(() => {
    const D = O.data, T = D.TODAY, add = O.d.add;
    const t = D.unitTypes.find((x) => O.unitsOfType(x.id).length >= 2), [ua, ub] = O.unitsOfType(t.id);
    const t2 = D.unitTypes.find((x) => x.id !== t.id && x.buildingId === t.buildingId), uc = O.unitsOfType(t2.id)[0];
    const pool = D.bookings.filter((b) => b.status === 'confirmed' && b.unitTypeId).slice(0, 4);
    const from = add(T, 1), to = add(T, 7);
    const set = (b, u, ci, co, nm) => { Object.assign(b, { propertyId: u.id, unitTypeId: u.unitTypeId, checkIn: ci, checkOut: co, nights: O.d.diff(ci, co), status: 'confirmed', guests: 2 }); delete b.assignment; delete b.codeStatus; b.guest.name = nm; };
    set(pool[0], ua, from, to, 'Long Stay'); set(pool[1], ub, from, add(T, 4), 'First Short'); set(pool[2], ub, add(T, 4), to, 'Second Short'); set(pool[3], uc, from, to, 'Other Type');
    D.bookings.forEach((b) => { if (!pool.includes(b) && [ua.id, ub.id, uc.id].includes(b.propertyId) && b.checkIn < to && from < b.checkOut) b.status = 'cancelled'; });
    D.blocks = D.blocks.filter((b) => ![ua.id, ub.id, uc.id].includes(b.propertyId));
    D.tasks = D.tasks.filter((x) => !pool.some((b) => b.id === x.bookingId));
    O.emit('data', { type: 'booking' });
    return { a: ua.id, b: ub.id, c: uc.id, long: pool[0].id, s1: pool[1].id, s2: pool[2].id, other: pool[3].id };
  });
  const units = () => pg.evaluate((i) => [i.long, i.s1, i.s2, i.other].map((x) => O.data.booking(x).propertyId), ids);
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  await pg.waitForTimeout(300);
  const openTasks = () => pg.evaluate((i) => O.data.tasks.filter((t) => [i.long, i.s1, i.s2].includes(t.bookingId)).map((t) => ({ b: t.bookingId, on: t.propertyId, should: O.data.booking(t.bookingId).propertyId })), ids);
  const tk = await openTasks();
  check(tk.length > 0 && tk.every((t) => t.on === t.should), name + ': the stays have tasks (' + tk.length + ')');

  await pg.evaluate((i) => O.bookingTools.open(i.long), ids);
  await pg.click('[data-unit=swap]');
  await pg.waitForSelector('[name=swap]');
  check(await pg.$$eval('[name=swap]', (x) => x.length) >= 2, name + ': units with guests on these nights are offered');
  await pg.click('.modal-foot .btn-primary');
  check(same(await units(), [ids.a, ids.b, ids.b, ids.c]), name + ': nothing happens before a unit is chosen');
  await pg.check('[name=swap][value="' + ids.c + '"]');
  check(/Booked .+, gets .+/.test(await pg.textContent('.bu-plan')), name + ': another room type is pointed out');
  await pg.check('[name=swap][value="' + ids.b + '"]');
  check(await pg.$$eval('.bu-plan .m', (x) => x.length) === 3, name + ': the plan lists all three guests');
  check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ': fits the screen');
  await pg.waitForTimeout(3500); await shot('swap');
  await pg.click('.modal-foot .btn-primary');
  check(same(await units(), [ids.b, ids.a, ids.a, ids.c]), name + ': the long stay swapped with both short ones');
  check(await pg.evaluate((i) => [i.long, i.s1, i.s2].every((x) => O.data.booking(x).assignment.locked), ids), name + ': they are held in the new units');
  await pg.waitForTimeout(300); await shot('after');
  const tk2 = await openTasks();
  check(tk2.length >= tk.length && tk2.every((t) => t.on === t.should), name + ': their cleaning and check-in tasks went with them');

  // back again, through Change unit
  await pg.click('[data-unit=pick]');
  await pg.waitForSelector('[data-swap="' + ids.a + '"]'); await shot('change-unit');
  await pg.click('[data-swap="' + ids.a + '"]');
  check(await pg.isChecked('[name=swap][value="' + ids.a + '"]'), name + ': Swap in Change unit opens with that unit chosen');
  await pg.click('.modal-foot .btn-primary');
  check(same(await units(), [ids.a, ids.b, ids.b, ids.c]), name + ': swapping again puts everybody back');

  // somebody else changes the booking while the window is open
  await pg.click('[data-unit=swap]'); await pg.check('[name=swap][value="' + ids.b + '"]');
  await pg.evaluate((i) => { O.data.booking(i.s2).status = 'cancelled'; }, ids);
  await pg.click('.modal-foot .btn-primary');
  check(same(await units(), [ids.a, ids.b, ids.b, ids.c]) && await pg.$$eval('.bu-plan .m', (x) => x.length) === 2, name + ': a plan that changed is shown again, not done');
  await pg.click('.modal-foot .btn-ghost');
  await pg.evaluate((i) => { const s = O.data.booking(i.s2); s.status = 'confirmed'; O.data.blocks.push({ id: 'BL-T', propertyId: i.a, start: s.checkIn, end: s.checkOut, type: 'maintenance' }); }, ids);
  await pg.click('[data-unit=swap]');
  check(await pg.isDisabled('[name=swap][value="' + ids.b + '"]') && /is blocked/.test(await pg.textContent('.modal')), name + ': a blocked unit cannot be swapped, and it says why');
  check(errs.length === 0, name + ': no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}
await browser.close();
process.exit(fails.length ? 1 : 0);
