#!/usr/bin/env node
// A cancelled booking that was still paid (a non-refundable stay the guest called off, or a late-cancellation fee):
// Edit booking -> "Still charged (%)" saves keptPct, the list says so, and Financials counts that share of the money and
// fees but no nights. Not part of CI (it needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/cancel_kept_e2e.mjs file:///tmp/me/orbique.html
//
// Exits 1 on a failed check or a page error.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2];
if (!url) { console.error('usage: node tests/cancel_kept_e2e.mjs <app url>'); process.exit(2); }
const fails = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };

const BD = 'BD-T1', UT = 'UT-T1';
const P = (id, no) => ({ id, name: 'Suite ' + no, short: 'Suite ' + no, unitNo: no, unitTypeId: UT, buildingId: BD, maxGuests: 4, beds: 2, base: 300, type: '2BR apartment', city: 'Kuala Lumpur', area: 'KL', state: 'Kuala Lumpur', checkInTime: '15:00', checkOutTime: '12:00', assignPriority: 1 });
const fx = {
  buildings: [{ id: BD, name: 'Test Tower', city: 'Kuala Lumpur', state: 'Kuala Lumpur', country: 'MY', currency: 'MYR', checkInTime: '15:00', checkOutTime: '12:00' }],
  unitTypes: [{ id: UT, name: 'Deluxe 2-Bedroom Suite', order: 1, beds: 2, maxGuests: 4, buildingId: BD }],
  properties: [P('P-T1', '1-1')],
};
const g = (name) => ({ name, phone: '+60120000000', email: '', country: 'MY', foreign: false, countryName: 'Malaysia' });
const B = (o) => Object.assign({ notes: '', paidAt: '2026-11-01', status: 'confirmed', guests: 2, checkInTime: '15:00', checkOutTime: '12:00', tourismTax: 0, codeStatus: 'held', idVerified: false, invoiceNo: 'INV-T', unitTypeId: UT, assignment: { how: 'manual', locked: true }, propertyId: 'P-T1' }, o);
fx.bookings = [
  B({ id: 'BK-STAY', guest: g('Stay Guest'), channel: 'direct', status: 'checked_out', codeStatus: 'expired', checkIn: '2026-11-10', checkOut: '2026-11-12', nights: 2, nightly: 300, accommodation: 600, cleaningFee: 0, total: 600, payout: 600, revenue: 600, platformFee: 0 }),
  B({ id: 'BK-NREF', guest: g('Nref Guest'), channel: 'booking', channex: { bookingId: 'x' }, otaName: 'BookingCom', paymentCollect: 'ota', status: 'cancelled', codeStatus: 'cancelled', cancelledAt: '2026-11-14', checkIn: '2026-11-15', checkOut: '2026-11-18', nights: 3, nightly: 300, accommodation: 900, cleaningFee: 0, total: 900, payout: 765, revenue: 900, platformFee: 135 }),
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript('window.ORBIQUE_NOW = "2026-11-24T23:15";');
const pg = await ctx.newPage(); const errs = [];
pg.on('pageerror', (e) => errs.push(e.message));
pg.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errs.push(m.text()); });
await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
await pg.goto(url);
await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
await pg.evaluate((fx) => { const D = O.data; ['bookings', 'properties', 'unitTypes', 'buildings'].forEach((k) => { D[k].length = 0; fx[k].forEach((x) => D[k].push(x)); }); (D.tasks || []).length = 0; (D.blocks || []).length = 0; (D.expenses || []).length = 0; O.reindex(); }, fx);

// the "Total revenue" and "Total platform fees" rows of the P&L, this month
async function pnl() {
  await pg.evaluate(() => { document.querySelectorAll('.modal-back').forEach((m) => m.remove()); O.go('dashboard'); });
  await pg.waitForTimeout(200);
  await pg.evaluate(() => O.go('financials'));
  await pg.waitForTimeout(500);
  return pg.evaluate(() => {
    const row = (label) => { const tr = [...document.querySelectorAll('tr')].find((r) => r.cells[0] && r.cells[0].textContent.trim() === label); return tr ? tr.cells[1].textContent.replace(/[^\d.\-−]/g, '').replace('−', '-') : null; };
    return { rev: row('Total revenue'), fees: row('Total platform fees') };
  });
}
const before = await pnl();
check(before.rev === '600', 'before: Financials counts only the stay (' + JSON.stringify(before) + ')');

check(await pg.evaluate(() => O.metrics.kept(O.data.booking('BK-NREF')) === 0), 'a cancelled booking keeps nothing until told');
await pg.evaluate(() => { O.go('bookings'); O.bookingTools.edit(O.data.booking('BK-NREF')); });
const modal = '.modal:last-of-type';
await pg.waitForSelector(modal + ' [name=kept]', { timeout: 3000 });
await pg.fill(modal + ' [name=kept]', '150');
await pg.locator(modal + ' button', { hasText: 'Save changes' }).last().click();
await pg.waitForTimeout(300);
check(/between 0 and 100/.test(await pg.locator(modal + ' .nb-err').textContent()), 'more than 100% is refused');
await pg.fill(modal + ' [name=kept]', '100');
await pg.locator(modal + ' button', { hasText: 'Save changes' }).last().click();
await pg.waitForTimeout(300);
const b = await pg.evaluate(() => { const b = O.data.booking('BK-NREF'); return { kept: b.keptPct, status: b.status, total: b.total }; });
check(b.kept === 1 && b.status === 'cancelled' && b.total === 900, 'saved: 100% kept, still cancelled, amounts unchanged');

const after = await pnl();
check(after.rev === '1500' && after.fees === '-135', 'after: Financials counts the kept booking\'s money and fees (' + JSON.stringify(after) + ')');
check(await pg.evaluate(() => O.metrics.nightsSold('2026-11-01', '2026-11-30') === 2), 'the kept booking adds no nights sold');

await pg.evaluate(() => O.bookingTools.edit(O.data.booking('BK-NREF')));
await pg.waitForSelector(modal + ' [name=kept]', { timeout: 3000 });
await pg.fill(modal + ' [name=kept]', '0');
await pg.locator(modal + ' button', { hasText: 'Save changes' }).last().click();
await pg.waitForTimeout(300);
check(await pg.evaluate(() => O.data.booking('BK-NREF').keptPct === undefined), '0 removes it again');
check((await pnl()).rev === '600', 'and Financials is back to the stay only');

check(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
process.exit(fails.length ? 1 : 0);
