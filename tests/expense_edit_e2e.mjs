#!/usr/bin/env node
// Expenses: the account owner edits a saved expense; photos and PDFs are attached by choosing or pasting them, on the
// form, in the edit window and on a saved expense. Not part of CI (it needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/expense_edit_e2e.mjs file:///tmp/me/orbique.html [folder for screenshots]
//
// The signed-in paths (Storage) run against a stand-in for Supabase Storage. Exits 1 on a failed check or a page error.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2], shots = process.argv[3];
if (!url) { console.error('usage: node tests/expense_edit_e2e.mjs <app url> [screenshots]'); process.exit(2); }
const fails = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PDF = { name: 'TNB bill Nov.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') };

const browser = await chromium.launch(), errs = [];
async function open(opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1300, height: 950 } }, opts));
  await ctx.addInitScript('window.ORBIQUE_NOW = "2026-11-24T23:15";');
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push(e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|Failed to load resource|receipt upload/.test(m.text())) errs.push(m.text()); });
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto(url);
  await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  await pg.evaluate(() => {
    const D = O.data; D.expenses.length = 0;
    const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    D.expenses.push({ id: 'EX-A', date: '2026-11-20', propertyId: D.properties[0].id, type: 'Utilities', costClass: 'opex', amount: 200, paidBy: O.state.viewer, method: 'Company card', receipt: false, note: 'Electricity', recordedBy: O.state.viewer, createdAt: '2026-11-20T10:00' },
      { id: 'EX-OLD', date: '2026-11-19', propertyId: null, type: 'Transport', costClass: 'opex', amount: 30, paidBy: O.state.viewer, method: 'Company card', receipt: true, receiptImg: px, receiptName: 'old.png · 1 KB', note: '', recordedBy: O.state.viewer, createdAt: '2026-11-19T10:00' },
      { id: 'EX-RENT', date: '2026-12-01', propertyId: D.properties[0].id, type: 'Rent', costClass: 'opex', amount: 3000, paidBy: O.state.viewer, method: 'Bank transfer', receipt: false, note: '', recordedBy: O.state.viewer, sourceKey: 'k', createdAt: '2026-11-18T10:00' });
    O.go('expenses', { tab: 'expenses' });
  });
  await pg.waitForSelector('.pg-expenses .ex-form');
  return pg;
}
const top = '.modal-back:last-of-type';
const ex = (pg, id) => pg.evaluate((id) => JSON.parse(JSON.stringify(O.data.expenses.find((e) => e.id === id) || null)), id);
const paste = (pg, sel, withText) => pg.evaluate(([sel, withText, b64]) => {
  const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
  if (withText) dt.setData('text/plain', 'x');
  (sel ? document.querySelector(sel) : document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, [sel, withText, PNG.toString('base64')]);
const files = (pg, sel) => pg.locator(sel + ' .ex-file').count();
const shot = async (pg, name) => { if (shots) await pg.screenshot({ path: shots + '/' + name + '.png' }); };
const detail = async (pg, id) => { await pg.evaluate(() => document.querySelectorAll('.modal-back').forEach((m) => m.remove())); await pg.locator('.ex-table tr[data-eid="' + id + '"]').click(); await pg.waitForSelector(top + ' .ex-detail'); };

/* ---- record with a pasted photo and a PDF ---- */
let pg = await open();
await paste(pg, null); await pg.waitForSelector('.ex-form .ex-file');
await pg.setInputFiles('.ex-form input[data-xadd][multiple]', [PDF]);
await pg.waitForFunction(() => document.querySelectorAll('.ex-form .ex-file').length === 2);
check(true, 'the form takes a pasted photo and a chosen PDF');
await paste(pg, '#ex-note', true); await pg.waitForTimeout(150);
check(await files(pg, '.ex-form') === 2, 'text copied with a picture, pasted in a field, stays text');
await pg.setInputFiles('.ex-form input[data-xadd][multiple]', [{ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]); await pg.waitForTimeout(150);
check(await files(pg, '.ex-form') === 2, 'other kinds of file are refused');
await shot(pg, 'form');
await pg.fill('#ex-amt', '185.50'); await pg.selectOption('#ex-type', 'Utilities');
await pg.click('.ex-form [type=submit]');
await pg.waitForFunction(() => O.data.expenses.length === 4);
let e = await pg.evaluate(() => JSON.parse(JSON.stringify(O.data.expenses[0])));
check(e.amount === 185.5 && e.receipt === true && e.files.length === 2 && e.files[0].mime === 'image/png' && e.files[1].name === 'TNB bill Nov.pdf', 'saved with both files');
check(await files(pg, '.ex-form') === 0, 'the form is empty again');
check(/2 files/.test(await pg.locator('tr[data-eid="' + e.id + '"] .c-rc').textContent()), 'the list says 2 files');
await detail(pg, e.id); await pg.waitForFunction((t) => { const i = document.querySelector(t + ' .ex-big img'); return i && i.naturalWidth > 0; }, top);
check(await files(pg, top) === 1, 'the expense shows the photo and the PDF');
await shot(pg, 'detail');
const pop = pg.waitForEvent('popup'); await pg.click(top + ' .ex-file .op'); check(!!(await pop), 'the PDF opens in its own tab');

/* ---- edit ---- */
await detail(pg, 'EX-A');
await pg.locator(top + ' .modal-foot button', { hasText: 'Edit' }).click(); await pg.waitForSelector('#ee-amt');
check(await pg.inputValue('#ee-amt') === '200.00' && await pg.inputValue('#ee-type') === 'Utilities' && await pg.inputValue('#ee-date') === '2026-11-20', 'the edit window starts with the saved values');
await pg.fill('#ee-amt', ''); await pg.click('#ee-save');
check(await pg.locator(top + ' .ex-err').count() === 1 && (await ex(pg, 'EX-A')).amount === 200, 'an empty amount is refused');
await pg.fill('#ee-amt', '245.90'); await pg.selectOption('#ee-prop', ''); await pg.selectOption('#ee-type', 'Laundry');
await paste(pg, null); await pg.waitForSelector(top + ' .ex-file');
check(await files(pg, '.pg-expenses .ex-form') === 0, 'pasting goes to the open window, not the form behind it');
await shot(pg, 'edit');
await pg.evaluate(() => { O.data.expenses.find((x) => x.id === 'EX-A').note = 'Changed by someone else'; });
await pg.click('#ee-save'); await pg.waitForFunction(() => !document.querySelector('#ee-save'));
e = await ex(pg, 'EX-A');
check(e.amount === 245.9 && e.propertyId === null && e.type === 'Laundry' && e.files.length === 1 && e.receipt === true && !!e.editedAt, 'the changes are saved');
check(e.note === 'Changed by someone else', 'a field not touched in the window keeps what someone else saved');
check(await pg.evaluate(() => O.data.expenses.filter((x) => x.id === 'EX-A').length === 1 && /EX-A.*now/.test(O.data.auditLog[0].text)), 'edited in place, and written in the activity log');
check(/245\.90/.test(await pg.locator('tr[data-eid="EX-A"] .c-amt').textContent()), 'the list shows the new amount');
const edit = async (id) => { await detail(pg, id); await pg.locator(top + ' .modal-foot button', { hasText: 'Edit' }).click(); await pg.waitForSelector('#ee-amt'); };
await edit('EX-OLD'); check(await files(pg, top) === 1, 'a photo saved the old way is still there');
await pg.click(top + ' [data-xrm]'); await pg.click('#ee-save'); await pg.waitForFunction(() => !document.querySelector('#ee-save'));
e = await ex(pg, 'EX-OLD'); check(!e.receiptImg && e.receipt === false, 'and can be removed');
await pg.evaluate(() => { const D = O.data; D.expenses.find((x) => x.id === 'EX-RENT').date = '2026-11-23'; O.emit('data', {}); }); await pg.waitForTimeout(100);
await detail(pg, 'EX-RENT'); await pg.evaluate(() => { O.data.expenses.find((x) => x.id === 'EX-RENT').date = '2026-12-01'; });
await pg.locator(top + ' .modal-foot button', { hasText: 'Edit' }).click(); await pg.waitForSelector('#ee-amt');
await pg.fill('#ee-amt', '3100'); await pg.click('#ee-save'); await pg.waitForTimeout(200);
e = await ex(pg, 'EX-RENT'); check(e.amount === 3100 && e.date === '2026-12-01' && e.sourceKey === 'k', 'rent paid early keeps its due date when edited');
await edit('EX-A'); await pg.selectOption('#ee-method', 'Paid personally (claim)'); await pg.click('#ee-save'); await pg.waitForTimeout(200);
check((await ex(pg, 'EX-A')).claimStatus === 'approved', 'changed to a claim by the owner: approved');
await edit('EX-A'); await pg.selectOption('#ee-method', 'Company card'); await pg.click('#ee-save'); await pg.waitForTimeout(200);
check((await ex(pg, 'EX-A')).claimStatus === undefined, 'and back: no claim left');

/* ---- staff ---- */
await pg.evaluate(() => { document.querySelectorAll('.modal-back').forEach((m) => m.remove()); const s = O.data.staff.find((x) => x.role === 'ops'); O.state.viewer = s.id; O.render(true); });
await pg.waitForTimeout(200); await detail(pg, 'EX-A');
check(await pg.locator(top + ' .modal-foot button', { hasText: 'Edit' }).count() === 0, 'an ops manager sees the expense but cannot edit it');
await pg.context().close();

/* ---- signed in, against a stand-in for Storage ---- */
pg = await open();
await pg.evaluate(() => {
  const S = window.__st = { files: {}, fail: false };
  O.auth = Object.assign({}, O.auth, { enabled: () => true, orgId: () => 'org-1', supabase: () => ({ storage: { from: (b) => ({
    upload: async (p, f) => { if (S.fail) return { error: { message: 'network' } }; S.files[b + '|' + p] = f; return { data: { path: p } }; },
    remove: async (ps) => { ps.forEach((p) => delete S.files[b + '|' + p]); return { data: [] }; },
    createSignedUrl: async (p) => ({ data: { signedUrl: URL.createObjectURL(S.files[b + '|' + p]) } }) }) } }) });
});
const stored = () => pg.evaluate(() => Object.keys(__st.files));
await pg.setInputFiles('.ex-form input[data-xadd][multiple]', [PDF, { name: 'slip.png', mimeType: 'image/png', buffer: PNG }]);
await pg.waitForFunction(() => document.querySelectorAll('.ex-form .ex-file').length === 2);
await pg.fill('#ex-amt', '50'); await pg.selectOption('#ex-type', 'Laundry');
await pg.evaluate(() => { __st.fail = true; }); await pg.click('.ex-form [type=submit]'); await pg.waitForTimeout(300);
check(await pg.evaluate(() => O.data.expenses.length) === 3 && await files(pg, '.ex-form') === 2 && await pg.inputValue('#ex-amt') === '50', 'a failed upload saves nothing and keeps what was typed');
await pg.evaluate(() => { __st.fail = false; }); await pg.click('.ex-form [type=submit]'); await pg.waitForFunction(() => O.data.expenses.length === 4);
e = await pg.evaluate(() => JSON.parse(JSON.stringify(O.data.expenses[0])));
let st = await stored();
check(st.length === 2 && st.every((k) => k.indexOf('expense-files|org-1/' + e.id + '/') === 0) && !JSON.stringify(e).includes('data:'), 'files go to the private bucket under the workspace and expense; the record keeps only the list');
await detail(pg, 'EX-A'); await pg.setInputFiles(top + ' input[data-xadd][multiple]', [PDF]);
await pg.waitForFunction((t) => document.querySelectorAll(t + ' .ex-file').length === 1, top);
check((await ex(pg, 'EX-A')).receipt === true && (await stored()).length === 3, 'a PDF is added to a saved expense');
await edit('EX-A'); await pg.click(top + ' [data-xrm]'); await pg.click('#ee-save'); await pg.waitForFunction(() => !document.querySelector('#ee-save'));
check((await ex(pg, 'EX-A')).receipt === false && (await stored()).length === 2, 'a removed file is deleted from storage');
await detail(pg, e.id); await pg.locator(top + ' .modal-foot button', { hasText: 'Delete' }).click(); await pg.locator(top + ' button', { hasText: 'Delete' }).last().click(); await pg.waitForTimeout(200);
check(await ex(pg, e.id) === null && (await stored()).length === 0, 'deleting the expense deletes its files');
await pg.context().close();

/* ---- phone ---- */
pg = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
check(await pg.locator('.ex-form .photo-btn.cam').isVisible(), 'phone: Take photo is offered');
await pg.locator('.ex-form .ex-files').scrollIntoViewIfNeeded(); await shot(pg, 'phone-form');
await pg.setInputFiles('.ex-form input[data-xadd][multiple]', [PDF]); await pg.waitForSelector('.ex-form .ex-file');
await detail(pg, 'EX-A'); await shot(pg, 'phone-detail');
await pg.locator(top + ' .modal-foot button', { hasText: 'Edit' }).click(); await pg.waitForSelector('#ee-amt'); await shot(pg, 'phone-edit');
check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: nothing wider than the screen');

check(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
process.exit(fails.length ? 1 : 0);
