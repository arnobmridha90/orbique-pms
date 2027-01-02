#!/usr/bin/env node
// Sending invoices and receipts (app/pages/invoicesend.js, the list on Invoices & Receipts): an email is marked as sent only
// when the server says it went, WhatsApp only when a person says so, and a payment opens the send window. The server is
// faked here: nothing leaves this browser. Needs a browser, not part of CI:
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/invoice_send_e2e.mjs file:///tmp/me/orbique.html [folder for screenshots]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2], out = process.argv[3];
if (!url) { console.error('usage: node tests/invoice_send_e2e.mjs <app url> [out folder]'); process.exit(2); }
const fails = [];
const check = (cond, what, got) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what + (got === undefined ? '' : ' ' + JSON.stringify(got))); fails.push(what); } };
const B = (id, name, email, phone, o) => Object.assign({ id, guest: { name, phone, email, country: 'MY', countryName: 'Malaysia' }, channel: 'direct', propertyId: 'P-T1', unitTypeId: 'UT-T1', status: 'confirmed', guests: 2, notes: '', paidAt: null, checkIn: '2027-01-10', checkOut: '2027-01-12', nights: 2, nightly: 300, accommodation: 600, cleaningFee: 0, tourismTax: 0, platformFee: 0, total: 600, payout: 600, invoiceNo: 'INV-' + id, invoiceDate: '2027-01-02', createdAt: '2027-01-02T08:00', checkInTime: '15:00', checkOutTime: '12:00', codeStatus: 'held', assignment: { how: 'manual', locked: true } }, o);
const fx = {
  buildings: [{ id: 'BD-T1', name: 'Kozi @ Test Tower', city: 'Kuala Lumpur', country: 'MY', currency: 'MYR' }],
  unitTypes: [{ id: 'UT-T1', name: 'Deluxe Suite', order: 1, beds: 2, maxGuests: 4, buildingId: 'BD-T1' }],
  properties: [{ id: 'P-T1', name: 'Suite 1-1', short: 'Suite 1-1', unitNo: '1-1', unitTypeId: 'UT-T1', buildingId: 'BD-T1', maxGuests: 4, beds: 2, base: 300, city: 'KL', area: 'KL' }],
  bookings: [
    B('1', 'Ana Silva', 'ana@example.com', '+60120000001'),
    B('2', 'Ben Tan', '', '012-000 0002'),
    B('3', 'Cara Air', '', '', { channel: 'airbnb' }),
    B('4', 'Dan Paid', 'dan@example.com', '+60120000004', { paidAt: '2027-01-02', receiptNo: 'RCP-4', payMethod: 'Cash' }),
    B('5', 'Eve Past', 'eve@example.com', '+60120000005', { checkIn: '2026-12-20', checkOut: '2026-12-22' }),
    B('6', 'Fay Support', 'lodgingsupport@trip.com', '', { channel: 'trip' })
  ]
};
const browser = await chromium.launch();
const errs = [];
async function open(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: viewport.width < 600, isMobile: viewport.width < 600 });
  await ctx.addInitScript('window.ORBIQUE_NOW = "2027-01-02T10:15";');
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(e.message));
  await pg.route(/^https:\/\//, (r) => /jspdf/.test(r.request().url()) ? r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(ROOT, 'node_modules/jspdf/dist/jspdf.umd.min.js')) }) : r.abort());
  await pg.goto(url);
  await pg.waitForFunction(() => window.O && O._started && window.jspdf, null, { timeout: 20000 });
  await pg.evaluate((fx) => {
    const D = O.data; ['bookings', 'properties', 'unitTypes', 'buildings'].forEach((k) => { D[k].length = 0; fx[k].forEach((x) => D[k].push(x)); });
    ['tasks', 'blocks', 'expenses'].forEach((k) => { (D[k] || []).length = 0; }); O.reindex();
    window.posts = []; window.saved = []; window.opened = []; window.failFor = null;
    O.download = (n) => { window.saved.push(n); return Promise.resolve(true); };
    window.open = (u) => { window.opened.push(u); return null; };
    window.goLive = () => {
      O.auth = O.auth || {}; O.auth.enabled = () => true; O.auth.orgId = () => 'org';
      O.auth.inbox = (action, b) => { window.posts.push(Object.assign({ action, pdf: b.docs.map((x) => atob(x.data.slice(0, 8)).slice(0, 5)) }, b, { docs: b.docs.map((x) => x.kind + ' ' + x.name) })); return new Promise((res, rej) => setTimeout(() => window.failFor === b.bookingId ? rej(new Error('The email service refused it: Bad address')) : res({ to: b.to || O.data.booking(b.bookingId).guest.email }), 150)); };
    };
  }, fx);
  return pg;
}
const shot = async (pg, name) => { if (out) { fs.mkdirSync(out, { recursive: true }); await pg.screenshot({ path: path.join(out, name + '.png') }); } };
const bk = (pg, id) => pg.evaluate((id) => { const b = O.data.booking(id); return { inv: b.invoiceSent, rcp: b.receiptSent, email: b.guest.email, paidAt: b.paidAt }; }, id);
const send = (pg, id, kinds) => pg.evaluate(([id, kinds]) => O.invoice.send(O.data.booking(id), kinds), [id, kinds]);
const gone = (pg) => pg.waitForFunction(() => !document.querySelector('.modal-back'));

let pg = await open({ width: 1300, height: 900 });
/* a copy with no server: marked, and it says no email went out */
await send(pg, '1', ['invoice']); await pg.click('#snd-go'); await gone(pg);
check((await bk(pg, '1')).inv.via === 'Email' && /no email went out/.test(await pg.evaluate(() => document.body.innerText)), 'sample workspace says no email went out');
await pg.evaluate(() => { delete O.data.booking('1').invoiceSent; window.goLive(); });

await send(pg, '1', ['invoice']); await shot(pg, 'send-email');
check(await pg.inputValue('#snd-to') === 'ana@example.com' && /Your invoice is attached/.test(await pg.inputValue('#snd-msg')), 'email is ready with the guest address and message');
await pg.click('#snd-go');
check((await bk(pg, '1')).inv === undefined && await pg.isDisabled('#snd-go'), 'not marked while it is going out, and no second press');
await gone(pg);
let p = (await pg.evaluate(() => window.posts)).pop(), b = await bk(pg, '1');
check(p.action === 'send-docs' && p.bookingId === '1' && p.pdf[0] === '%PDF-' && p.docs[0] === 'invoice Invoice-INV-1.pdf' && /^Invoice INV-1 for your stay at/.test(p.subject), 'the real PDF is sent', p);
check(b.inv && b.inv.via === 'Email' && b.inv.to === 'ana@example.com', 'marked as sent after the server says so', b);

await pg.evaluate(() => { window.failFor = '4'; }); await send(pg, '4', ['invoice', 'receipt']); await pg.click('#snd-go');
await pg.waitForSelector('.snd-err:not([hidden])'); await shot(pg, 'send-failed');
b = await bk(pg, '4');
check(!b.inv && !b.rcp && /Not sent\. The email service refused it/.test(await pg.textContent('.snd-err')) && !(await pg.isDisabled('#snd-go')), 'a refused email is not marked and can be tried again', b);
await pg.evaluate(() => { window.failFor = null; }); await pg.click('#snd-go'); await gone(pg);
b = await bk(pg, '4'); p = (await pg.evaluate(() => window.posts)).pop();
check(b.inv && b.rcp && p.docs.length === 2, 'invoice and receipt go in one email', p.docs);

/* phone number only: WhatsApp by hand */
await send(pg, '2', ['invoice']); await shot(pg, 'send-whatsapp');
check(await pg.isVisible('.snd-wa') && !(await pg.isVisible('#snd-to')) && await pg.textContent('#snd-go') === 'Mark as sent', 'a guest with only a phone number starts on WhatsApp');
await pg.click('[data-wa=pdf]'); await pg.click('[data-wa=chat]');
await pg.waitForFunction(() => window.saved.length);
check((await pg.evaluate(() => window.saved[0])) === 'Invoice-INV-2.pdf' && /^https:\/\/wa\.me\/60120000002\?text=Hi%20Ben/.test(await pg.evaluate(() => window.opened[0])) && !(await bk(pg, '2')).inv, 'PDF and chat open, nothing is marked yet');
await pg.click('#snd-go'); await gone(pg);
check((await bk(pg, '2')).inv.via === 'WhatsApp', 'marked when a person says it was sent');
/* an email typed for a guest without one is kept */
await send(pg, '2', ['invoice']); await pg.click('.snd-via [data-v=Email]'); await pg.click('#snd-go');
check(/Enter the guest/.test(await pg.textContent('.snd-err')), 'an empty address is refused');
await pg.fill('#snd-to', 'ben@example.com'); await pg.click('#snd-go'); await gone(pg);
check((await bk(pg, '2')).email === 'ben@example.com', 'the typed address is saved on the booking');
await send(pg, '3', ['invoice']); check(/Airbnb gave no email/.test(await pg.textContent('.snd-hint')) && await pg.inputValue('#snd-to') === '', 'Airbnb guest: says there is no address');
await pg.keyboard.press('Escape');
await send(pg, '6', ['invoice']); check(await pg.inputValue('#snd-to') === '', 'the booking site\'s support address is not offered'); await pg.keyboard.press('Escape');

/* a payment opens the send window and marks nothing by itself */
await pg.evaluate(() => { O.data.invoiceSettings = Object.assign({ autoInvoice: 'auto', autoReceipt: 'auto', invPattern: 'INV-{YYYY}-{seq}', rcpPattern: 'RCP-{YYYY}-{seq}' }, O.data.invoiceSettings); O.go('invoices'); });
await pg.waitForSelector('.pg-invoices'); await pg.evaluate(() => O.invoice.record(O.data.booking('1')));
await pg.click('.modal-foot .btn-primary'); await pg.waitForSelector('#snd-go');
b = await bk(pg, '1'); check(b.paidAt && !b.rcp && await pg.isChecked('[name=rcp]') && !(await pg.isChecked('[name=inv]')), 'a payment opens the send window with the receipt, not marked as sent', b);
await pg.keyboard.press('Escape');

/* many at once */
await pg.evaluate(() => { O.data.bookings.forEach((b) => { delete b.invoiceSent; delete b.receiptSent; }); window.posts = []; window.failFor = '2'; O.emit('data', { type: 'x' }); });
await pg.evaluate(() => { O.state.range = { from: '2026-12-01', to: '2027-01-31' }; });
await pg.click('[data-top=sendall]'); await pg.waitForSelector('.inv-bsend');
const rows = await pg.$$eval('.bs-row', (l) => Object.fromEntries(l.map((r) => [r.dataset.id, [r.querySelector('input').checked, r.querySelector('input').disabled, r.querySelector('.bs-docs').textContent]])));
check(rows['1'][0] && rows['4'][0] && rows['3'][1] && /No email/.test(rows['3'][2]) && rows['6'][1], 'guests with an address are ticked, the rest say why not', rows);
if (rows['5']) check(!rows['5'][0] && !rows['5'][1], 'a stay that ended is not ticked by itself');
await shot(pg, 'bulk');
await pg.click('#bs-go'); await pg.waitForFunction(() => window.posts.length === 3 && !/Sending/.test(document.querySelector('.inv-bsend').parentNode.parentNode.innerText)); await shot(pg, 'bulk-done');
const sentTo = (await pg.evaluate(() => window.posts.map((x) => x.bookingId))).sort();
const all = {}; for (const id of '123456') all[id] = await bk(pg, id);
check(sentTo.join() === '1,2,4' && all['1'].inv && all['1'].rcp && all['4'].inv && !all['2'].inv && !all['3'].inv && !all['5'].inv && !all['6'].inv, 'each one went separately, and only those that went are marked', { sentTo });
check(/Not sent\. The email service/.test(await pg.textContent('.bs-row[data-id="2"]')), 'the one that failed says why');

pg = await open({ width: 390, height: 844 }); await pg.evaluate(() => window.goLive());
for (const [id, name] of [['1', 'phone-email'], ['2', 'phone-whatsapp']]) {
  await send(pg, id, ['invoice']); await shot(pg, name);
  check(await pg.evaluate(() => { const m = document.querySelector('.modal-back .modal'), b = document.querySelector('.modal-back .modal-body'); return m.getBoundingClientRect().right <= innerWidth + 1 && b.scrollWidth <= b.clientWidth + 1; }), name + ' fits the phone');
  await pg.click('.modal-x');
}
check(!errs.length, 'no page errors', errs);
await browser.close();
console.log(fails.length ? '\n' + fails.length + ' failed' : '\nall passed');
process.exit(fails.length ? 1 : 0);
