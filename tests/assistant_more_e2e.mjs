#!/usr/bin/env node
// The assistant's newer steps (tasks, unit requests, expenses, payments, booking prices, prices up/down, stock, numbers,
// opening pages) in the real page, each done and then undone, with the server stubbed. Not part of CI (needs a browser):
//
//   node scripts/build.mjs --local --out /tmp/me/orbique.html
//   node tests/assistant_more_e2e.mjs file:///tmp/me/orbique.html [shot.png]
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2], shot = process.argv[3];
if (!url) { console.error('usage: node tests/assistant_more_e2e.mjs <app url> [screenshot.png]'); process.exit(2); }
const fails = [];
const check = (cond, what) => { console.log((cond ? 'ok  ' : 'FAIL ') + what); if (!cond) fails.push(what); };
const src = fs.readFileSync(new URL('../app/server/command.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../app/server/server.css', import.meta.url), 'utf8');

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript('window.ORBIQUE_NOW = "2026-11-27T10:30";');
const pg = await ctx.newPage(); const errs = [];
pg.on('pageerror', (e) => errs.push(e.message));
await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
await pg.goto(url);
await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
await pg.addStyleTag({ content: css });
await pg.evaluate((code) => {
  let on = true; window.__notes = [];
  O.auth = { enabled: () => on, role: () => 'owner', orgId: () => 'org', readOnly: () => false, isPreviewing: () => false, assistant: () => Promise.resolve(window.__next) };
  O.notify = { add: (key, kind, vars) => window.__notes.push(vars.text), active: () => false };
  (0, eval)(code); on = false; O.emit('workspace');
}, src);
await pg.waitForSelector('#ask-btn');

const COLL = ['tasks', 'unitRequests', 'expenses', 'invMoves', 'bookings'];
const snap = () => pg.evaluate((c) => Object.fromEntries(c.map((k) => [k, JSON.stringify((O.data[k] || []).slice().sort((a, b) => (a.id < b.id ? -1 : 1)))])), COLL);
async function ask(steps, reply) {
  await pg.evaluate((n) => { window.__next = n; }, { reply: reply || 'Here is the plan.', steps, cannot: [] });
  if (!(await pg.$('.as-modal textarea'))) { await pg.click('#ask-btn'); await pg.waitForSelector('.as-modal textarea'); }
  await pg.fill('.as-modal textarea', 'please'); await pg.keyboard.press('Enter');
  await pg.waitForFunction(() => { const b = O.$('.as-bot:last-child'); return !b || !/Working on it/.test(b.textContent); });
  await pg.waitForTimeout(30);
  return pg.evaluate(() => { const b = O.$('.as-bot:last-child'); return b ? { text: b.textContent, confirm: !!O.$('[data-as=confirm]', b), bad: !!O.$('.as-state.bad', b) } : null; });
}
/* do it, look at the result, undo it, and everything must be as before */
async function doAndUndo(name, steps, risky, look, arg) {
  const before = await snap(), r = await ask(steps);
  check(!r.bad && r.confirm === risky, name + (risky ? ' waits for Confirm' : ' is done at once') + (r.bad ? ': ' + r.text : ''));
  if (risky && r.confirm) await pg.click('.as-bot:last-child [data-as=confirm]');
  await pg.waitForSelector('.as-bot:last-child .as-state.ok', { timeout: 5000 });
  check(await pg.evaluate(look, arg), name + ' changes the data');
  await pg.waitForTimeout(600); // the background jobs (requests follow their tasks) run after a change
  check(await pg.evaluate(look, arg), name + ' is still there after the background jobs');
  await pg.click('.as-bot:last-child [data-as-undo]');
  await pg.waitForTimeout(600);
  const after = await snap(), diff = COLL.filter((k) => before[k] !== after[k]);
  check(!diff.length, 'Undo puts ' + name + ' back' + (diff.length ? ' (differs: ' + diff.join() + ')' : ''));
}

const f = await pg.evaluate(() => {
  const D = O.data, live = (b) => b.status === 'confirmed' && b.checkIn > D.TODAY && b.propertyId;
  D.unitRequests = D.unitRequests || [];
  const u = D.properties.find((p) => !p.archived), hand = D.bookings.find((b) => live(b) && b.channel === 'agoda');
  if (hand) delete hand.channex;
  const direct = D.bookings.find((b) => live(b) && b.channel === 'direct' && !b.extraBed); direct.paidAt = null; direct.receiptNo = null; direct.receiptSent = null;
  const t = D.tasks.find((x) => x.status === 'todo' && !x.requestId), ty = D.unitTypes.find((x) => O.channel.mainPlan(x.id));
  const it = D.invItems.find((x) => !O.inventory.sized(x));
  return { u: u.id, hand: hand.id, direct: direct.id, gone: D.bookings.find((b) => b.status === 'cancelled').id, t: t.id, staff: O.activeStaff().find((s) => O.can('tasks', 'edit', s.id)).id, ty: ty.id, mp: O.channel.mainPlan(ty.id).id,
    d1: O.d.add(D.TODAY, 5), d2: O.d.add(D.TODAY, 9), today: D.TODAY, it: it.id, have: O.inventory.onHandBy()[it.id] || 0, ex: D.expenses[0].id, amt: D.expenses[0].amount, etype: D.expenseTypes[0] };
});

await doAndUndo('a new task', [{ action: 'create_task', title: 'Check the pump', task_type: 'Inspection', unit: f.u, due: f.d1 + 'T09:00', assignees: [f.staff] }], false, (a) => O.data.tasks.some((t) => t.title === 'Check the pump' && t.assigneeIds[0] === a.staff && t.status === 'todo'), f);
await doAndUndo('a finished task', [{ action: 'edit_task', task: f.t, status: 'done', priority: 'low' }], false, (a) => { const t = O.data.tasks.find((x) => x.id === a.t); return t.status === 'done' && !!t.doneAt && t.priority === 'low'; }, f);
await doAndUndo('a deleted task', [{ action: 'delete_task', task: f.t }], true, (a) => !O.data.tasks.some((x) => x.id === a.t), f);
await doAndUndo('a unit request', [{ action: 'create_request', unit: f.u, kind: 'repair', item: 'Aircon', location: 'Living room', priority: 'high' }], false, () => { const r = O.data.unitRequests.find((x) => x.item === 'Aircon' && x.status === 'open'); return !!r && O.data.tasks.some((t) => t.id === r.taskId && /Aircon/.test(t.title)); });
const rq = await pg.evaluate((a) => { const r = O.unitreq.make({ propertyId: a.u, kind: 'replace', item: 'Sofa' }, { id: 'RQ-T', by: O.state.viewer, now: O.data.NOW }); O.unitReq.addTask(r); O.data.unitRequests.push(r); O.unitReq.sync(); return r.id; }, f);
await doAndUndo('a cancelled request', [{ action: 'cancel_request', request: rq }], true, () => O.data.unitRequests.find((x) => x.id === 'RQ-T').status === 'cancelled' && !O.data.tasks.some((t) => t.requestId === 'RQ-T'));
const notes = await pg.evaluate(() => window.__notes.length);
await doAndUndo('an expense', [{ action: 'add_expense', amount: 240.5, expense_type: f.etype, unit: f.u, note: 'e2e bill' }], false, (a) => { const e = O.data.expenses.find((x) => x.note === 'e2e bill'); return e && e.amount === 240.5 && e.propertyId === a.u && e.date === a.today && (e.costClass === 'opex' || e.costClass === 'capex'); }, f);
await doAndUndo('a changed expense', [{ action: 'edit_expense', expense: f.ex, amount: f.amt + 7 }], true, (a) => O.data.expenses.find((x) => x.id === a.ex).amount === a.amt + 7, f);
await doAndUndo('a deleted expense', [{ action: 'delete_expense', expense: f.ex }], true, (a) => !O.data.expenses.some((x) => x.id === a.ex), f);
await doAndUndo('a payment', [{ action: 'record_payment', booking: f.direct, method: 'Cash' }], false, (a) => { const b = O.data.booking(a.direct); return b.paidAt === a.today && !!b.receiptNo && b.payMethod === 'Cash' && !b.receiptSent; }, f);
await doAndUndo('a new nightly price', [{ action: 'set_booking_price', booking: f.direct, price: 311 }], true, (a) => { const b = O.data.booking(a.direct); return b.nightly === 311 && b.accommodation === 311 * b.nights && b.total === b.accommodation + b.cleaningFee + b.tourismTax; }, f);
await doAndUndo('a new agreed total', [{ action: 'set_booking_price', booking: f.direct, total: 1234 }], true, (a) => { const b = O.data.booking(a.direct); return b.total === 1234 && b.cleaningFee === 0 && Math.abs(b.accommodation + b.tourismTax - 1234) < 0.01; }, f);
await doAndUndo('the total of a hand-copied site booking', [{ action: 'set_booking_price', booking: f.hand, total: 1000, fee: 180 }], true, (a) => { const b = O.data.booking(a.hand); return b.total === 1000 && b.platformFee === 180 && b.payout === 820; }, f);
await doAndUndo('a cancelled booking still charged', [{ action: 'set_still_charged', booking: f.gone, charged_percent: 50 }], false, (a) => O.data.booking(a.gone).keptPct === 0.5, f);
check(await pg.evaluate((n) => window.__notes.length === n, notes), 'expenses, payments and booking prices are not in the bell');
await doAndUndo('stock used', [{ action: 'move_stock', item: f.it, move: 'used', quantity: 2, unit: f.u }], false, (a) => Math.abs((O.inventory.onHandBy()[a.it] || 0) - (a.have - 2)) < 0.01, f);
await doAndUndo('stock counted', [{ action: 'move_stock', item: f.it, move: 'count', quantity: f.have + 3 }], false, (a) => Math.abs(O.inventory.onHandBy()[a.it] - (a.have + 3)) < 0.01, f);

const rates = () => pg.evaluate((a) => O.d.range(a.d1, a.d2).map((x) => O.channel.planRate(a.mp, x)), f), r0 = await rates();
await doAndUndo('10% higher prices', [{ action: 'change_price', unit_types: [f.ty], from: f.d1, to: f.d2, percent: 10 }], true, (z) => O.d.range(z.a.d1, z.a.d2).every((x, i) => O.channel.planRate(z.a.mp, x) === Math.round(z.r0[i] * 1.1)), { a: f, r0 });
check(JSON.stringify(await rates()) === JSON.stringify(r0), 'Undo puts every price back');
if (shot) await pg.screenshot({ path: shot.replace(/\.png$/, '-price.png') });
const day = () => pg.evaluate((a) => JSON.stringify(['maxStay', 'cta', 'ctd'].map((k) => (O.channel.day(a.mp, a.d1) || {})[k] || null)), f), day0 = await day();
await doAndUndo('no check-in and a maximum stay', [{ action: 'set_restrictions', unit_type: f.ty, from: f.d1, max_stay: 7, closed_to_arrival: true }], false, (a) => { const x = O.channel.day(a.mp, a.d1); return x.maxStay === 7 && x.cta === true; }, f);
check(await day() === day0, 'Undo takes the restrictions off');

// numbers: the same as Financials, the parts add up, nothing saved
const log0 = await pg.evaluate(() => O.data.assistantLog.length);
const from = f.today.slice(0, 8) + '01';
const shown = await ask([{ action: 'show_numbers', from, to: f.today, by: 'unit' }], 'What each unit earned this month:');
check(!shown.confirm && await pg.$$eval('.as-bot:last-child .as-table tbody tr', (x) => x.length) > 1, 'numbers per unit are shown as a table');
if (shot) await pg.screenshot({ path: shot });
check(await pg.evaluate((n) => O.data.assistantLog.length === n, log0), 'a question saves nothing');
const sums = await pg.evaluate((q) => ['unit', 'room_type', 'month', 'site', 'expense_type', 'total'].map((by) => {
  const n = (s) => (s === '–' ? 0 : +String(s).replace(/−/g, '-').replace(/[^0-9.-]/g, '')), t = O.assistant.report({ from: q.from, to: q.to, by }), col = by === 'site' ? 3 : 1;
  const p = O.finance.pnl(q.from, q.to), want = by === 'expense_type' ? p.expTotal : p.revenue;
  return { by, rows: t.rows.length, sum: t.rows.reduce((s, r) => s + n(r[col]), 0), total: n(t.total[col]), want: Math.round(want) };
}), { from: '2026-09-15', to: '2026-12-10' });
sums.forEach((s) => check(s.total === s.want && (!s.rows || Math.abs(s.sum - s.total) <= s.rows), 'numbers by ' + s.by + ' add up to Financials (' + s.total + ')'));

// what the model reads
const c = await pg.evaluate(() => { const t = O.assistant.context(); return { n: t.length, t }; });
check(c.n < 120000, 'the workspace text fits (' + c.n + ' characters)');
check(['Free nights per unit', 'Tasks not done', 'Team (id', 'Expenses of the last 45 days', 'Money by month', 'Stock items', 'Pages that open_page', 'NOT PAID YET', 'Reviews of the last 90 days'].every((x) => c.t.includes(x)), 'it holds tasks, team, expenses, money, stock, reviews and pages');
check(!/undefined|NaN|\[object/.test(c.t), 'no broken values in it' + ((c.t.match(/.*(undefined|NaN|\[object).*/) || [''])[0]));
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, c.t);

// opening a page closes the assistant
await ask([{ action: 'open_page', page: 'expenses' }]);
await pg.waitForFunction(() => O.state.page === 'expenses' && !O.$('.as-modal'), null, { timeout: 3000 }).then(() => check(true, 'a page opens and the assistant closes'), () => check(false, 'a page opens and the assistant closes'));
await ask([{ action: 'open_page', booking: f.direct }]);
await pg.waitForFunction(() => !O.$('.as-modal') && O.$('.drawer, .modal'), null, { timeout: 3000 }).then(() => check(true, 'a booking opens'), () => check(false, 'a booking opens'));

// phone width
await pg.reload(); await pg.waitForFunction(() => window.O && O._started); await pg.addStyleTag({ content: css }); await pg.setViewportSize({ width: 390, height: 844 });
await pg.evaluate((code) => { let on = true; O.auth = { enabled: () => on, role: () => 'owner', orgId: () => 'org', readOnly: () => false, isPreviewing: () => false, assistant: () => Promise.resolve(window.__next) }; (0, eval)(code); on = false; O.emit('workspace'); }, src);
await pg.waitForSelector('#ask-btn');
await ask([{ action: 'show_numbers', from: '2026-10-01', to: '2026-11-27', by: 'month' }], 'By month:');
check(await pg.evaluate(() => document.documentElement.scrollWidth <= 390 && O.$('.as-modal').getBoundingClientRect().width <= 390), 'the numbers fit a phone screen');
if (shot) await pg.screenshot({ path: shot.replace(/\.png$/, '-phone.png') });

check(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
process.exit(fails.length ? 1 : 0);
