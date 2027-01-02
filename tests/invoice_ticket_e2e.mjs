#!/usr/bin/env node
// The stay ticket invoice (app/pages/invoicedoc.js): rows add up, part payments, refundable deposit, bank details and QR,
// booking-site stays, the A4 PDF (fonts, page breaks, non-Latin names) and the phone layout. Needs a browser, not part of CI:
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/invoice_ticket_e2e.mjs file:///tmp/me/orbique.html [folder for screenshots and PDFs]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2], out = process.argv[3];
if (!url) { console.error('usage: node tests/invoice_ticket_e2e.mjs <app url> [out folder]'); process.exit(2); }
const fails = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };

const P = { id: 'P-T1', name: 'Suite 1-1', short: 'Suite 1-1', unitNo: '1-1', unitTypeId: 'UT-T1', buildingId: 'BD-T1', maxGuests: 4, beds: 2, base: 300, city: 'Kuala Lumpur', area: 'KL', checkInTime: '15:00', checkOutTime: '12:00' };
const fx = {
  buildings: [{ id: 'BD-T1', name: 'Kozi @ Test Tower', city: 'Kuala Lumpur', country: 'MY', currency: 'MYR', checkInTime: '15:00', checkOutTime: '12:00' }],
  unitTypes: [{ id: 'UT-T1', name: 'Deluxe 2-Bedroom Suite', order: 1, beds: 2, maxGuests: 4, buildingId: 'BD-T1' }], properties: [P]
};
const g = (name, foreign) => ({ name, phone: '+60120000000', email: 'guest@example.com', country: foreign ? 'SG' : 'MY', foreign: !!foreign, countryName: foreign ? 'Singapore' : 'Malaysia' });
const B = (o) => Object.assign({ notes: '', paidAt: null, status: 'confirmed', guests: 3, checkInTime: '15:00', checkOutTime: '12:00', tourismTax: 0, cleaningFee: 0, platformFee: 0, codeStatus: 'held', unitTypeId: 'UT-T1', propertyId: 'P-T1', assignment: { how: 'manual', locked: true }, invoiceDate: '2027-01-02', createdAt: '2027-01-02' }, o);
fx.bookings = [
  B({ id: 'BK-DIR', guest: g('Hannah Lim', true), channel: 'direct', checkIn: '2027-02-01', checkOut: '2027-03-03', nights: 30, nightly: 175, accommodation: 5250, cleaningFee: 200, tourismTax: 300, total: 5750, payout: 5750, invoiceNo: 'INV-2027-1184' }),
  B({ id: 'BK-AIR', guest: g('王小明 Wang', true), channel: 'airbnb', paymentCollect: 'ota', paidAt: '2027-01-02', payMethod: 'Paid via Airbnb', checkIn: '2027-01-12', checkOut: '2027-01-16', nights: 4, nightly: 346.73, accommodation: 1386.9, cleaningFee: 70, tourismTax: 40, total: 1456.9, payout: 1200, invoiceNo: 'INV-2027-1185', receiptNo: 'RCP-2027-1' }),
  B({ id: 'BK-BCM', guest: g('Site Guest', true), channel: 'booking', paymentCollect: 'ota', checkIn: '2027-01-20', checkOut: '2027-01-22', nights: 2, nightly: 178, accommodation: 355.98, tourismTax: 20, total: 384.46, payout: 300, invoiceNo: 'INV-2027-1186' }),
  B({ id: 'BK-MON', guest: g('Month Guest'), channel: 'direct', checkIn: '2027-02-01', checkOut: '2027-03-06', nights: 33, nightly: 166.67, monthlyPrice: 5000, accommodation: 5500, cleaningFee: 150, charges: [{ id: 'c1', label: 'Laundry', qty: 2, price: 25.5 }], total: 5701, payout: 5701, invoiceNo: 'INV-2027-1188' }),
  B({ id: 'BK-LATE', guest: g('Late Guest'), channel: 'direct', checkIn: '2027-01-04', checkOut: '2027-01-05', nights: 1, nightly: 300, accommodation: 300, total: 300, payout: 300, invoiceNo: 'INV-2027-1187' })
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 2 });
await ctx.addInitScript('window.ORBIQUE_NOW = "2027-01-02T10:15";');
const pg = await ctx.newPage(); const errs = [];
pg.on('pageerror', (e) => errs.push(e.message));
pg.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errs.push(m.text()); });
await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => /jspdf/.test(r.request().url()) ? r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, 'node_modules/jspdf/dist/jspdf.umd.min.js')) }) : r.abort());
await pg.route('https://fonts.test/**', (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'font/ttf', body: fs.readFileSync(path.join(ROOT, 'public/fonts', path.basename(r.request().url()))) }));
await pg.goto(url);
await pg.waitForFunction(() => window.O && O._started && window.jspdf, null, { timeout: 20000 });
await pg.evaluate((fx) => {
  const D = O.data; ['bookings', 'properties', 'unitTypes', 'buildings'].forEach((k) => { D[k].length = 0; fx[k].forEach((x) => D[k].push(x)); });
  ['tasks', 'blocks', 'expenses'].forEach((k) => { (D[k] || []).length = 0; }); O.reindex();
  O.FONT_BASE = 'https://fonts.test/'; O.theme.apply({ primary: '#C8862E', accent: '#E3C499', dark: '#2B2622', sideStyle: 'deep' });
  window.saved = []; O.download = (n, data) => { window.saved.push([n, btoa(Array.from(new Uint8Array(data), (c) => String.fromCharCode(c)).join(''))]); return Promise.resolve(true); };
  const f = new FontFace('Figtree', 'url(https://fonts.test/figtree-regular.ttf)'), f2 = new FontFace('Figtree', 'url(https://fonts.test/figtree-bold.ttf)', { weight: 700 });
  return Promise.all([f.load(), f2.load()]).then((l) => l.forEach((x) => document.fonts.add(x)));
}, fx);
const model = (id, k) => pg.evaluate(([id, k]) => O.invoice.model(O.data.booking(id), k), [id, k]);
const n = (s) => +String(s).replace('−', '-').replace(/[^\d.-]/g, '');
const addsUp = (m) => Math.abs(m.rows.reduce((s, r) => s + n(r[2]), 0) - n(m.sums[0][1])) < 0.011;
const shot = async (name) => { if (out) { fs.mkdirSync(out, { recursive: true }); await pg.screenshot({ path: path.join(out, name + '.png') }); } };
const pdf = async (id, name) => { const r = await pg.evaluate(async (id) => { const ok = await O.invoice.pdf(O.data.booking(id), 'invoice'); return ok ? window.saved.pop() : null; }, id); const buf = r && Buffer.from(r[1], 'base64'); if (out && buf) fs.writeFileSync(path.join(out, name + '.pdf'), buf); return buf; };

let m = await model('BK-DIR');
check(addsUp(m) && m.band[0] === 'Balance due' && n(m.band[2]) === 5750 && /25 Jan 2027/.test(m.band[1]), 'direct: rows add up, balance and due date');
check(/Contact us/.test(m.pay.lines[0]) && m.sums.length === 1, 'no bank details or deposit until they are set');
m = await model('BK-LATE'); check(/2 Jan 2027/.test(m.band[1]), 'a late booking is due today, never in the past (' + m.band[1] + ')');
m = await model('BK-AIR'); check(addsUp(m) && /collected separately/.test(m.note) && m.band[0] === 'Paid in full' && !m.pay, 'Airbnb: tax left out of the site total is explained, paid');
check(m.rows[0][1] === '4 nights, average RM 346.73', 'a rate with sen is shown as an average, not a rounded rate (' + m.rows[0][1] + ')');
m = await model('BK-MON'); check(addsUp(m) && /^1 month × RM 5,000/.test(m.rows[0][1]) && m.rows.some((r) => r[0] === 'Laundry' && r[2] === '51.00'), 'priced by the month, with extra days and laundry (' + JSON.stringify(m.rows) + ')');
m = await model('BK-BCM'); check(addsUp(m) && m.rows.some((r) => /Taxes and charges on Booking\.com/.test(r[0])) && /Collected by Booking\.com/.test(m.band[1]) && !m.pay, 'Booking.com: site taxes get their own row');

/* settings */
await pg.evaluate(() => O.go('invoices')); await pg.waitForSelector('#pay-bank');
for (const [id, v] of [['pay-bank', 'Sample Bank'], ['pay-acct', '0000 1111 2222'], ['pay-dep', '300']]) { await pg.fill('#' + id, v); await pg.press('#' + id, 'Tab'); await pg.waitForTimeout(150); }
const qr = await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 600); x.fillStyle = '#000'; for (let i = 0; i < 29; i++) for (let j = 0; j < 29; j++) if ((i * 7 + j * 13 + i * j) % 3 === 0) x.fillRect(10 + i * 20, 10 + j * 20, 20, 20); return c.toDataURL('image/png').split(',')[1]; });
await pg.setInputFiles('#pay-qr', { name: 'qr.png', mimeType: 'image/png', buffer: Buffer.from(qr, 'base64') }); await pg.waitForSelector('.pay-qr img');
const S = await pg.evaluate(() => O.data.invoiceSettings);
check(S.pay.bank === 'Sample Bank' && S.pay.qr.length < 110000 && S.deposit === 300 && S.depositFrom === '2027-01-02', 'bank details, QR and deposit are saved');
await pg.locator('#pay-bank').scrollIntoViewIfNeeded(); await shot('settings');
m = await model('BK-DIR'); check(n(m.band[2]) === 6050 && m.pay.qr && m.pay.lines.join().includes('0000 1111 2222'), 'deposit joins the balance, bank details are printed');
m = await model('BK-AIR'); check(!m.sums.some((s) => /deposit/i.test(s[0])), 'no deposit on a booking-site stay');

/* payments */
const pay = async (v) => { await pg.evaluate(() => O.invoice.record(O.data.booking('BK-DIR'))); await pg.fill('#inv-pa', String(v)); };
const save = async () => { await pg.locator('.modal button', { hasText: 'Record payment' }).last().click(); await pg.waitForTimeout(200); };
await pay(7000); await save(); check(/more than/.test(await pg.locator('.pay-err').textContent()), 'more than the balance is refused');
await pg.fill('#inv-pa', '2000'); await shot('record'); await save();
m = await model('BK-DIR'); check(n(m.band[2]) === 4050 && m.facts[3][1] === 'Part paid', 'RM2,000 received: RM4,050 left');
check(await pg.evaluate(() => { const b = O.data.booking('BK-DIR'); return !b.paidAt && !b.receiptNo && b.total === 5750; }), 'a part payment makes no receipt and leaves the total');
const pdf1 = await pdf('BK-DIR', 'direct'); check(pdf1 && /Figtree/.test(pdf1.toString('latin1')) && pdf1.toString('latin1').match(/\/Type \/Page\b/g).length === 1, 'PDF: one page, in Figtree');
await pg.evaluate(() => O.invoice.preview(O.data.booking('BK-DIR'), 'invoice')); await pg.waitForTimeout(300); await shot('preview-desktop');
await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(300); await shot('preview-phone');
const over = await pg.evaluate(() => { const e = [...document.querySelectorAll('.tdoc')].pop(); return e.scrollWidth - e.clientWidth; }); check(over <= 1, 'phone: nothing wider than the page (' + over + ')');
await pg.evaluate(() => { const e = [...document.querySelectorAll('.tdoc')].pop(); e.scrollIntoView({ block: 'end' }); }); await shot('preview-phone-end');
await pg.setViewportSize({ width: 1300, height: 900 }); await pg.evaluate(() => document.querySelectorAll('.modal-back').forEach((x) => x.remove()));
await pay(4050); await save();
m = await model('BK-DIR'); const b = await pg.evaluate(() => { const b = O.data.booking('BK-DIR'); return { paid: b.paidAt, dep: b.depositPaid, total: b.total, no: b.receiptNo }; });
check(b.paid && b.dep === 300 && b.total === 5750 && b.no && m.band[0] === 'Paid in full' && m.sums.length === 4, 'the rest: paid in full, deposit kept out of the total');
m = await model('BK-DIR', 'receipt'); check(n(m.band[2]) === 6050, 'receipt shows all the money received');
await pdf('BK-AIR', 'airbnb-chinese'); await pdf('BK-MON', 'monthly');
await pg.evaluate(() => { const o = O.invoice.lines; O.invoice.lines = (b) => o(b).concat(b.id === 'BK-LATE' ? Array.from({ length: 26 }, (_, i) => ['Extra service number ' + (i + 1) + (i % 5 ? '' : ' with a much longer description that has to wrap over lines'), (i + 1) + ' × RM 10', 10 * (i + 1)]) : []); const b = O.data.booking('BK-LATE'); b.total = 300 + 10 * 26 * 27 / 2; });
const long = await pdf('BK-LATE', 'long'); check(long.toString('latin1').match(/\/Type \/Page\b/g).length === 2, 'a long invoice goes on to a second page');
check(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? fails.length + ' failed' : 'all passed'); process.exit(fails.length ? 1 : 0);
