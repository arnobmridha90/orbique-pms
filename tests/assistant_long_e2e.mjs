#!/usr/bin/env node
// Long requests to the assistant, the whole way: the real page, the real api/assistant.js over HTTP with the real reader of
// the model's stream, and a made-up model. Not part of CI (needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/assistant_long_e2e.mjs /tmp/me/orbique.html [shot.png]
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { createAssistantHandler } from '../api/assistant.js';
import { plan as realPlan } from '../api/_lib/command.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const file = process.argv[2], shot = process.argv[3];
if (!file) { console.error('usage: node tests/assistant_long_e2e.mjs <orbique.html> [screenshot.png]'); process.exit(2); }
const fails = [], check = (c, what) => { console.log((c ? 'ok  ' : 'FAIL ') + what); if (!c) fails.push(what); };
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

/* the made-up model: answers[i] = {tool, input} or {status}; asked = the requests it got */
let answers = [], asked = [], gap = 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const model = async (url, init) => {
  const a = answers[asked.length] || answers.at(-1); asked.push(JSON.parse(init.body));
  if (a.status) return { ok: false, status: a.status, headers: { get: () => null }, text: async () => '{}' };
  const ev = [{ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', name: a.tool, input: {} } }], j = JSON.stringify(a.input);
  for (let i = 0; i < j.length; i += 400) ev.push({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: j.slice(i, i + 400) } });
  ev.push({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' });
  return { ok: true, status: 200, body: (async function* () { for (const e of ev) { await sleep(gap); if (init.signal.aborted) throw new Error('aborted'); yield Buffer.from('data: ' + JSON.stringify(e) + '\n\n'); } })() };
};
const api = createAssistantHandler({ admin: () => ({}), caller: async () => ({ id: 'u' }), owner: async () => {}, config: { key: 'k', model: 'claude-opus-5-5', configured: true }, plan: (c, i, o) => realPlan(c, i, { ...o, fetch: model, pause: 1 }) });
const srv = http.createServer((req, res) => { if (req.url === '/api/assistant') return api(req, res); res.setHeader('Content-Type', 'text/html'); res.end(fs.readFileSync(file)); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));

const auth = read('app/server/auth.js'), fn = auth.slice(auth.indexOf('  A.assistant = function'), auth.indexOf('  /* live changes to the open workspace'));
const boot = `var A = O.auth, S = { org: { id: 'org' } }, apiBase = function () { return ''; }, sb = function () { return { auth: { getSession: function () { return Promise.resolve({ data: { session: { access_token: 't' } } }); } } }; };\n` + fn;
const browser = await chromium.launch(), errs = [];
async function open(opts) {
  const ctx = await browser.newContext(opts); await ctx.addInitScript('window.ORBIQUE_NOW = "2026-11-27T10:30";');
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto('http://127.0.0.1:' + srv.address().port + '/'); await pg.waitForFunction(() => window.O && O._started);
  await pg.addStyleTag({ content: read('app/server/server.css') });
  await pg.evaluate(([b, code]) => {
    let on = true; O.auth = { enabled: () => on, role: () => 'owner', orgId: () => 'org', readOnly: () => false, isPreviewing: () => false }; O.notify = { add() {}, active: () => false };
    (0, eval)('(function () {' + b + '})()'); (0, eval)(code); on = false; O.emit('workspace');
  }, [boot, read('app/server/command.js')]);
  await pg.waitForSelector('#ask-btn'); return pg;
}
const pg = await open({ viewport: { width: 1300, height: 900 } });
const last = () => pg.evaluate(() => { const b = O.$('.as-bot:last-child'); return { text: b.textContent, ok: O.$$('li.ok', b).length, bad: O.$$('li.bad', b).length, confirm: !!O.$('[data-as=confirm]', b) }; });
async function ask(text, list, wait = true) {
  answers = list; asked = [];
  if (!(await pg.$('.as-modal textarea'))) { await pg.click('#ask-btn'); await pg.waitForSelector('.as-modal textarea'); }
  await pg.fill('.as-modal textarea', text); await pg.keyboard.press('Enter');
  if (wait) { await pg.waitForFunction(() => { const b = O.$('.as-bot:last-child'); return b && !O.$('[data-as=stop]', b); }, null, { timeout: 15000 }); return last(); }
}
const planned = (steps, more) => ({ tool: 'plan', input: { reply: 'Here is the plan.', steps, ...more } });
const snap = () => pg.evaluate(() => JSON.stringify(['tasks', 'expenses', 'bookings', 'invMoves'].map((k) => O.data[k].slice().sort((a, b) => (a.id < b.id ? -1 : 1)))));
const f = await pg.evaluate(() => { const D = O.data, u = D.properties.find((p) => !p.archived), bks = D.bookings.filter((b) => b.status === 'confirmed' && b.checkIn > D.TODAY && b.propertyId); return { u: u.id, etype: D.expenseTypes[0], bks: bks.slice(0, 12).map((b) => b.id), old: D.bookings[0].guest.name, day: O.d.add(D.TODAY, 300), day2: O.d.add(D.TODAY, 303) }; });

// 1. a long mixed list: 52 steps, with a booking that later steps use; counted while it is written, confirmed once, undone once
const steps = [{ action: 'create_booking', unit: f.u, check_in: f.day, check_out: f.day2, guest_name: 'Long List', price: 250, ref: 'new1' }, { action: 'record_payment', booking: 'new1', method: 'Cash' }, { action: 'edit_booking', booking: 'new1', note: 'from the list' }]
  .concat(Array.from({ length: 30 }, (_, i) => ({ action: 'create_task', title: 'List task ' + (i + 1), unit: f.u, due: f.day + 'T09:00' })), Array.from({ length: 10 }, (_, i) => ({ action: 'add_expense', amount: 100 + i, expense_type: f.etype, note: 'bill ' + i })), f.bks.slice(0, 9).map((b, i) => ({ action: 'edit_booking', booking: b, note: 'list note ' + i })));
const text = 'Please do all of this:\n' + steps.map((s, i) => (i + 1) + '. ' + (s.title || s.note || 'booking') + ' and some more words so that the message is long').join('\n');
const before = await snap(); gap = 30; /* slow enough for the counter to be seen on a busy computer */
await ask(text, [planned(steps, { questions: ['Which cleaner for task 4?'] })], false);
await pg.waitForFunction(() => /\d+ steps so far/.test((O.$('.as-now') || {}).textContent || ''), null, { timeout: 5000 }).then(() => check(true, 'the steps are counted while the plan is written'), () => check(false, 'the steps are counted while the plan is written'));
if (shot) await pg.screenshot({ path: shot.replace(/\.png$/, '-busy.png') });
await pg.waitForSelector('[data-as=confirm]', { timeout: 15000 }); gap = 1; let r = await last();
check(text.length > 1500 && asked[0].messages[0].content.some((c) => c.text.includes(text.slice(-200))), 'a request of ' + text.length + ' characters arrives whole');
check(r.ok === steps.length && r.confirm && /Which cleaner/.test(r.text) && await snap() === before, r.ok + ' steps wait for Confirm, with the open question');
if (shot) { await pg.evaluate(() => { O.$('.as-log').scrollTop = 1e6; }); await pg.screenshot({ path: shot }); }
await pg.uncheck('.as-bot:last-child [data-as-step="3"]'); await pg.click('[data-as=confirm]'); await pg.waitForSelector('.as-bot:last-child .as-state.ok');
check(await pg.evaluate(() => { const b = O.data.bookings.find((x) => x.guest.name === 'Long List'), t = O.data.tasks.filter((x) => /^List task/.test(x.title)); return b && b.paidAt && b.payMethod === 'Cash' && b.notes === 'from the list' && t.length === 29 && !t.some((x) => x.title === 'List task 1') && O.data.expenses.filter((e) => /^bill \d/.test(e.note)).length === 10; }), 'all of it is done, the payment on the new booking too, without the unticked step');
await pg.click('.as-bot:last-child [data-as-undo]'); await pg.waitForTimeout(600); check(await snap() === before, 'one Undo puts all of it back');

// 2. look things up first
r = await ask('When did ' + f.old + ' stay?', [{ tool: 'look_up', input: { queries: [{ what: 'bookings', text: f.old }, { what: 'free_units', from: f.day, to: f.day2 }] } }, { tool: 'plan', input: { reply: 'Line one\n- point', steps: [] } }]);
check(asked.length === 2 && asked[1].messages.at(-1).content.some((c) => /<round>/.test(c.text) && c.text.includes(f.old) && /Free nights/.test(c.text)) && /Line one/.test(r.text), 'it looks up an old guest, gets the answer and goes on');
check(JSON.stringify(asked[0].messages[0].content[0]) === JSON.stringify(asked[1].messages[0].content[0]), 'the workspace is the same text in both rounds');

// 3. a wrong step is corrected by itself, and the corrected plan waits for a tap
r = await ask('note on two', [planned([{ action: 'edit_booking', booking: 'BK-WRONG', note: 'x1' }, { action: 'edit_booking', booking: f.bks[1], note: 'x2' }]), planned([{ action: 'edit_booking', booking: f.bks[0], note: 'x1' }, { action: 'edit_booking', booking: f.bks[1], note: 'x2' }])]);
check(asked.length === 2 && asked[1].messages.at(-1).content.some((c) => /BK-WRONG was not found/.test(c.text)) && r.ok === 2 && r.confirm, 'a wrong step is sent back, corrected and waits for Confirm');
await pg.click('[data-as=drop]');

// 4. it stays wrong: nothing is done, but the good steps can be
const still = planned([{ action: 'edit_booking', booking: 'BK-WRONG', note: 'x1' }, { action: 'edit_booking', booking: f.bks[1], note: 'only this' }]);
r = await ask('two again', [still, { status: 529 }]); check(r.bad === 1 && !r.confirm, 'when the correction does not arrive the plan is still shown');
r = await ask('two again', [still]); check(asked.length === 3 && r.bad === 1 && !r.confirm && await snap() === before, 'after two corrections it stops, nothing changed');
if (shot) await pg.screenshot({ path: shot.replace(/\.png$/, '-partly.png') });
await pg.click('[data-as=good]'); await pg.click('[data-as=confirm]'); check(await pg.evaluate((id) => O.data.booking(id).notes === 'only this', f.bks[1]), 'the step that is fine can go on alone');
await pg.click('.as-bot:last-child [data-as-undo]');

// 5. busy, failed, try again, stop, closed window
r = await ask('hello', [{ status: 529 }]); check(/busy/.test(r.text) && asked.length === 3, 'a busy model is tried three times');
answers = [{ tool: 'plan', input: { reply: 'Here now.', steps: [] } }]; asked = []; await pg.click('[data-as=again]'); await pg.waitForFunction(() => /Here now/.test(O.$('.as-bot:last-child').textContent)); check(!asked[0].messages.some((m) => JSON.stringify(m).includes('is busy')), 'Try again sends it again, without the failed turn');
gap = 300; await ask('slow one', [planned(steps)], false); await pg.click('[data-as=stop]'); await pg.waitForFunction(() => /Stopped/.test(O.$('.as-bot:last-child').textContent)); check(await snap() === before, 'Stop stops it and changes nothing'); gap = 20;
await ask('in the background', [planned(steps)], false); await pg.keyboard.press('Escape'); await pg.waitForFunction(() => !O.$('.as-modal')); await pg.waitForFunction(() => /plan ready/.test(document.body.textContent), null, { timeout: 15000 }); await pg.click('#ask-btn'); check(!!(await pg.waitForSelector('[data-as=confirm]')), 'the window can be closed meanwhile; the plan waits'); await pg.click('[data-as=drop]'); gap = 1;
await pg.fill('.as-modal textarea', 'half a request'); await pg.keyboard.press('Escape'); await pg.waitForFunction(() => !O.$('.as-modal')); await pg.click('#ask-btn'); check(await pg.inputValue('.as-modal textarea') === 'half a request', 'what was typed is still there after closing');
await pg.fill('.as-modal textarea', 'x'.repeat(20001)); await pg.keyboard.press('Enter'); check((await pg.inputValue('.as-modal textarea')).length === 20001, 'a request that is too long is not cut or lost');

// 6. a list on the screen and a picture
r = await ask('unpaid', [planned([{ action: 'show_list', list: 'bookings', filter: 'unpaid' }])]); check(!r.confirm && r.bad === 0 && !!(await pg.$('.as-bot:last-child .as-table')), 'a list is shown as a table');
const png = Buffer.from(await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = 3000; c.height = 1000; c.getContext('2d').fillRect(0, 0, 900, 900); return c.toDataURL().split(',')[1]; }), 'base64');
await pg.setInputFiles('.as-form input[type=file]', { name: 'r.png', mimeType: 'image/png', buffer: png }); await pg.waitForSelector('.as-new img');
r = await ask('add this receipt', [planned([{ action: 'add_expense', amount: 5, expense_type: f.etype }])]);
check(asked[0].messages.at(-1).content.some((c) => c.type === 'image' && c.source.media_type === 'image/jpeg') && r.confirm && !(await pg.$('.as-new img')), 'a photo goes along, and what was read from it waits for Confirm'); await pg.click('[data-as=drop]');

// 6b. swapping with a whole unit, done and undone
const sw = await pg.evaluate(() => { const D = O.data, live = (b) => b.status === 'confirmed' && b.checkIn > D.TODAY && b.propertyId; for (const b of D.bookings.filter(live)) for (const u of D.properties) { if (u.archived || u.id === b.propertyId) continue; const p = O.assign.swapPlan({ booking: b, unitId: u.id, bookings: D.bookings, blocks: D.blocks || [], today: D.TODAY }); if (p.others && !p.problem && p.moves.every((m) => live(m.booking))) return { b: b.id, u: u.id, from: b.propertyId, other: p.moves[1].booking.id }; } });
const s0 = await snap(); r = await ask('swap', [planned([{ action: 'swap_with_unit', booking: sw.b, unit: sw.u }])]); if (r.confirm) await pg.click('[data-as=confirm]');
check(await pg.evaluate((x) => O.data.booking(x.b).propertyId === x.u && O.data.booking(x.other).propertyId === x.from, sw), 'a booking changes places with who is in the other unit');
await pg.click('.as-bot:last-child [data-as-undo]'); await pg.waitForTimeout(600); check(await snap() === s0, 'Undo swaps them back');

// 7. a phone
const ph = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ph.click('#ask-btn'); await ph.fill('.as-modal textarea', 'one'); await ph.focus('.as-modal textarea'); await ph.keyboard.press('End'); await ph.keyboard.press('Enter'); check(await ph.inputValue('.as-modal textarea') === 'one\n', 'on a phone Enter starts a new line');
answers = [planned(steps, { questions: ['Which cleaner?'] })]; asked = []; await ph.fill('.as-modal textarea', text); if (shot) await ph.screenshot({ path: shot.replace(/\.png$/, '-phone-typing.png') }); await ph.click('[data-as=send]'); await ph.waitForSelector('[data-as=confirm]', { timeout: 15000 });
check(await ph.evaluate(() => { const m = O.$('.as-modal').getBoundingClientRect(), t = O.$('.as-modal textarea').getBoundingClientRect(); return document.documentElement.scrollWidth <= 390 && m.right <= 390 && t.bottom <= 844 && t.width > 150; }), 'a long plan fits a phone');
if (shot) await ph.screenshot({ path: shot.replace(/\.png$/, '-phone.png') });

check(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close(); srv.close(); srv.closeAllConnections();
process.exit(fails.length ? 1 : 0);
