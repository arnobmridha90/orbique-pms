/* The money tracker (api/_lib/shared/moneytrack.cjs), when payouts arrive (finhealth.cjs) and the owner's payout alert
 * (api/_lib/payout-alert.js). Expected figures are worked out by hand in the comments.
 *
 *   node --test tests/moneytrack.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import F from '../api/_lib/shared/finhealth.cjs';
import M from '../api/_lib/shared/moneytrack.cjs';
import { payoutAlerts, alertFor, KIND } from '../api/_lib/payout-alert.js';
import { pushText, wants } from '../api/_lib/notify-push.js';

const T = '2027-01-02'; /* a Saturday */
const S = (id, site, cin, out, net, o = {}) => ({ id, site, in: cin, out, gross: net, fee: 0, live: true, kept: 0, guest: id, ...o });

test('when a site pays: days, weekly, monthly, and working days at the bank', () => {
  assert.equal(F.payoutOn(['out', 14], '2027-01-01', '2027-01-03'), '2027-01-17');
  assert.equal(F.payoutOn(['in', 1, 5], '2026-12-30', '2027-01-03'), '2027-01-07'); /* sent Thu 31 Dec; 1, 4, 5, 6, 7 Jan */
  assert.equal(F.payoutOn(['week', 4], '2027-01-01', '2027-01-06'), '2027-01-07'); /* out on Wednesday: paid on Thursday */
  assert.equal(F.payoutOn(['week', 4], '2027-01-01', '2027-01-07'), '2027-01-14'); /* out on the Thursday itself: a week later */
  assert.equal(F.payoutOn(['month', 31], '2027-01-01', '2027-01-06'), '2027-02-28');
  assert.equal(F.payoutOn(['month', 15, 1], '2026-12-01', '2026-12-31'), '2027-01-18'); /* Friday 15 January, then Monday */
});

test('payouts still to come: coming, due already, on hold, paid and confirmed ones left out', () => {
  const b = [S('a', 'airbnb', '2026-12-30', '2027-01-03', 100), S('b', 'trip', '2026-12-10', '2026-12-12', 200), S('c', 'booking', '2026-12-20', '2026-12-22', 300), S('d', 'trip', '2026-11-20', '2026-11-22', 50), S('e', 'direct', '2027-01-01', '2027-01-02', 70), S('f', 'airbnb', '2026-12-28', '2026-12-30', 400), S('g', 'booking', '2027-01-20', '2027-01-22', 900), S('h', 'agoda', '2026-12-20', '2026-12-21', 80, { live: false, kept: 0.5 })];
  const items = [{ id: 'p', kind: 'payout', date: '2026-12-31', amount: 400, stays: [{ id: 'f', amount: null }] }];
  const l = F.arrivals(b, items, { payoutHold: { booking: true }, paidUpto: { trip: '2026-11-30' } }, T, 30), by = Object.fromEntries(l.map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(by).sort(), ['a', 'b', 'c', 'h']);
  assert.equal(by.a.state, 'coming'); assert.equal(by.a.due, '2027-01-07'); assert.equal(by.b.state, 'check'); assert.equal(by.c.state, 'hold'); assert.equal(by.h.amount, 40);
  assert.equal(by.a.est, true);
});

test('money left: what came in less what went out, each once', () => {
  const o = {
    today: T, from: '2027-01-01', opening: 500, until: '2027-01-31',
    items: [{ id: 'i1', kind: 'income', date: T, amount: 1000 }, { id: 'i2', kind: 'payout', date: T, amount: 300 }, { id: 'old', kind: 'income', date: '2026-12-31', amount: 9999 }, { id: 'o', kind: 'ownerout', date: T, amount: 100 }, { id: 'd', kind: 'deposit', date: '2026-12-01', amount: 600, parts: [{ date: T, amount: 250 }] }, { id: 'bal', kind: 'balance', date: T, amount: 77777 }, { id: 'bill', kind: 'payable', date: T, amount: 400, parts: [{ date: T, amount: 400 }] }],
    bookings: [{ id: 'x', site: 'direct', live: true, paidAt: T, total: 200 }, { id: 'y', site: 'airbnb', live: true, paidAt: T, total: 5000 }, { id: 'z', site: 'direct', live: false, kept: 0, paidAt: T, total: 800 }],
    expenses: [{ id: 'e1', date: T, paidOn: T, amount: 150 }, { id: 'e2', date: T, paidOn: T, amount: 60, claim: true }, { id: 'e3', date: T, paidOn: T, amount: 350, writeOff: true }, { id: 'e4', date: '2027-01-07', paidOn: T, amount: 400 }],
    dues: [{ date: '2027-01-05', amount: 1000 }, { date: '2027-01-07', amount: 2000 }, { date: '2027-02-05', amount: 5000 }],
    arrivals: [{ state: 'coming', due: '2027-01-06', amount: 500 }, { state: 'check', due: '2026-12-30', amount: 900 }, { state: 'coming', due: '2027-02-06', amount: 900 }]
  };
  const t = M.track(o);
  assert.equal(t.in, 1750); /* 1000 + 300 + 250 + 200 */ assert.equal(t.out, 650); /* 100 + 150 + 400 */
  assert.equal(t.left, 1600); assert.equal(t.need, 3000); assert.equal(t.arriving, 500);
  assert.ok(Math.abs(t.cover - 1600 / 3000) < 1e-9); assert.ok(Math.abs(t.coverWith - 0.7) < 1e-9);
  assert.deepEqual(t.short, { date: '2027-01-07', v: -900 }); /* 1600 - 1000 + 500 - 2000 */ assert.equal(t.gap, 900); assert.equal(t.perDay, 30);
  assert.deepEqual(t.costs.map((x) => x.ok), [true, false]); assert.equal(t.days[0].close, 1600);
  assert.equal(M.track({ ...o, dues: [] }).cover, null);
});

test('costs coming up, one by one: rent on file, a salary of last month, what was already paid', () => {
  const X = { today: T, filesRead: true, units: [{ id: 'a', key: 'A', name: 'A', short: 'A', from: '2026-12-01', to: null }], bookings: [S('b', 'airbnb', '2026-12-05', '2026-12-10', 1000, { unit: 'a', nights: 5 })], blocks: [], reviews: [], settings: {}, items: [{ id: 'p', kind: 'payable', title: 'Sofa', amount: 300, date: '2026-12-20', due: '2027-01-09' }],
    files: { a: { lease: { rent: 3000, dueDay: 5 }, bills: [] } },
    expenses: [{ id: 'r', date: '2026-12-05', unit: 'a', type: 'Rent', cls: 'opex', kind: 'fixed', amount: 3000 }, { id: 's', date: '2026-12-10', unit: null, type: 'Salaries', cls: 'opex', kind: 'fixed', amount: 2500 }, { id: 't', date: '2026-12-01', unit: null, type: 'Software', cls: 'opex', kind: 'fixed', amount: 90 }] };
  const kinds = (x) => F.engine(x).dues('2027-01-31').map((r) => [r.date, r.amount, !!r.guess]);
  assert.deepEqual(kinds(X), [['2027-01-01', 90, true], ['2027-01-05', 3000, false], ['2027-01-09', 300, false], ['2027-01-10', 2500, false]]);
  X.expenses.push({ id: 's2', date: '2027-01-02', unit: null, type: 'Salaries', cls: 'opex', kind: 'fixed', amount: 2500 }, { id: 'r2', date: '2027-01-02', unit: 'a', type: 'Rent', cls: 'opex', kind: 'fixed', amount: 3000 });
  assert.deepEqual(kinds(X), [['2027-01-01', 90, true], ['2027-01-09', 300, false]]);
});

const bk = (id, channel, checkIn, checkOut, net, o) => ({ id, channel, checkIn, checkOut, accommodation: net + 50, cleaningFee: 0, platformFee: 50, status: 'confirmed', guest: { name: id }, ...o });
test('the alert: the next 3 days by site and day, the chosen number of days, off', () => {
  const b = [bk('a', 'airbnb', '2026-12-24', '2026-12-26', 100), bk('b', 'airbnb', '2026-12-24', '2026-12-28', 60), bk('c', 'trip', '2026-12-20', '2026-12-22', 200), bk('d', 'trip', '2026-12-20', '2026-12-25', 500), bk('e', 'trip', '2026-12-20', '2026-12-22', 200, { status: 'cancelled' })];
  /* Airbnb: sent 25 Dec (Friday), 5 working days: 1 January. Trip.com: 14 days after check-out: 5 and 8 January */
  const a = alertFor(b, [], {}, '2027-01-01');
  assert.deepEqual(a, { days: 3, total: 160, list: [{ site: 'airbnb', date: '2027-01-01', amount: 160, stays: 2 }] });
  assert.equal(alertFor(b, [], {}, T).total, 200); assert.equal(alertFor(b, [], { payoutAlert: 7 }, T).total, 700); assert.equal(alertFor(b, [], { payoutAlert: 0 }, T), null); assert.equal(alertFor([], [], {}, T), null);
});

/* a stand-in for the database: filters that matter here are applied, the rest pass through */
function fake(db) {
  return { from(table) {
    const f = []; let up = null; const q = {
      select: () => q, order: () => q, gte: () => q, lte: () => q, eq: (k, v) => { f.push([k, v]); return q; }, range: (a) => { q.from = a; return q; }, upsert: (r) => { up = r; return q; },
      then: (ok, no) => Promise.resolve().then(() => { if (up) { if (!db[table].some((r) => r.org_id === up.org_id && r.key === up.key)) db[table].push(up); return { data: null, error: null }; } return { data: q.from ? [] : db[table].filter((r) => f.every(([k, v]) => !(k in r) || r[k] === v)), error: null }; }).then(ok, no)
    }; return q;
  } };
}
test('once a day, from 9 AM Malaysia time, to the owners only', async () => {
  const rec = (org_id, b) => ({ org_id, id: b.id, coll: 'bookings', deleted: false, data: b });
  const db = { members: [{ org_id: 'o1', staff_id: 'S1', role: 'owner', status: 'active' }, { org_id: 'o1', staff_id: 'S2', role: 'housekeeping', status: 'active' }, { org_id: 'o2', staff_id: 'S9', role: 'owner', status: 'active' }], notifications: [], finance_items: [{ org_id: 'o2', id: 'settings', data: { payoutAlert: 0 } }], records: [rec('o1', bk('c', 'trip', '2026-12-20', '2026-12-22', 200)), rec('o2', bk('c', 'trip', '2026-12-20', '2026-12-22', 200))] };
  const at = (h) => Date.parse('2027-01-02T' + h + ':10:00+08:00');
  await payoutAlerts(fake(db), { now: at('08') }); assert.equal(db.notifications.length, 0, 'not before 9');
  assert.deepEqual(await payoutAlerts(fake(db), { now: at('09') }), { orgs: 1, sent: 1 });
  await payoutAlerts(fake(db), { now: at('10') }); assert.equal(db.notifications.length, 1, 'once a day, and not to a workspace that switched it off');
  const row = db.notifications[0]; assert.equal(row.kind, KIND); assert.deepEqual(row.staff, ['S1']); assert.equal(row.org_id, 'o1');
  assert.deepEqual(pushText(row), { title: '🏦 Payouts coming up: RM200', body: 'Trip.com RM200 (5 Jan)' });
  const phone = (staff) => ({ user_id: 'u' + staff, notify: { kinds: [KIND], quiet: [], staff } }), who = new Map([['uS1', 'S1'], ['uS2', 'S2']]);
  assert.equal(wants(phone('S1'), { id: 1, ...row }, who), true); assert.equal(wants(phone('S2'), { id: 1, ...row }, who), false);
});
