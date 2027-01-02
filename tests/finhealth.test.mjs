/* The business health engine (api/_lib/shared/finhealth.cjs, O.finhealth in the app). Every expected figure below is worked
 * out by hand in the comment next to it.
 *
 *   node --test tests/finhealth.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import F from '../api/_lib/shared/finhealth.cjs';

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m || ''} ${a} is not ${b}`);
let n = 0;
const B = (unit, site, cin, out, gross, fee, o = {}) => ({ id: 'B' + (++n), unit, site, in: cin, out, nights: Math.round((Date.parse(out) - Date.parse(cin)) / 864e5), gross, fee, tax: 0, total: gross, created: '2027-01-01', live: true, kept: 0, paid: true, guest: 'G', ...o });
const Ex = (date, unit, type, amount, o = {}) => ({ id: 'E' + (++n), date, unit, type, cls: 'opex', kind: type === 'Rent' ? 'fixed' : 'variable', amount, claim: false, ...o });
/* two units, today 28 Feb 2027. A: rent 1000 on file. B: rent 900 recorded, no file. */
function base(over = {}) {
  return {
    today: '2027-02-28',
    units: [{ id: 'a', key: 'A', name: 'Unit A', short: 'A', from: '2027-01-01', to: null }, { id: 'b', key: 'B', name: 'Unit B', short: 'B', from: '2027-01-01', to: null }],
    bookings: [
      B('a', 'airbnb', '2027-02-01', '2027-02-11', 3000, 500),           /* 10 nights, net 2500 */
      B('b', 'trip', '2027-02-05', '2027-02-10', 1000, 200),             /* 5 nights, net 800 */
      B('a', 'airbnb', '2027-01-29', '2027-02-01', 600, 0),              /* January: 3 nights, net 600 */
      B('b', 'direct', '2027-02-20', '2027-02-25', 500, 0, { paid: false, total: 550 }) /* 5 nights, net 500, unpaid 550 */
    ],
    blocks: [], items: [], reviews: [], settings: {}, filesRead: true,
    expenses: [Ex('2027-02-01', 'a', 'Rent', 1000), Ex('2027-02-01', 'b', 'Rent', 900), Ex('2027-02-10', 'a', 'Cleaning', 200), Ex('2027-02-12', null, 'Furniture', 5000, { cls: 'capex' })],
    files: { a: { lease: { rent: 1000, dueDay: 1, deposit: 2000, utilityDeposit: 500, end: '2028-01-31' }, bills: [] } },
    ...over
  };
}

test('a month: revenue by nights, fees, running costs, purchases apart', () => {
  const E = F.engine(base()), m = E.month('2027-02-01');
  near(m.gross, 4500); near(m.fees, 700); near(m.net, 3800); assert.equal(m.nights, 20);
  near(m.opex, 2100); near(m.capex, 5000); near(m.profit, 1700); /* 3800 - 2100: the furniture is not a cost */
  assert.equal(m.avail, 56); near(m.missing.total, 0);
  near(m.perNight, 190); /* 3800 / 20 */
  assert.equal(E.focus, '2027-02-01');
});

test('a stay across two months is split by its nights; a kept cancellation brings money but no nights', () => {
  const X = base(); X.bookings.push(B('b', 'agoda', '2027-01-30', '2027-02-03', 400, 40)); X.bookings.push(B('a', 'trip', '2027-02-15', '2027-02-17', 200, 0, { live: false, kept: 0.5 }));
  const E = F.engine(X), m = E.month('2027-02-01');
  near(m.net, 3800 + 180 + 100); /* half of 360; half of 200 */
  assert.equal(m.nights, 22); near(m.keptNet, 100); near(m.perNight, 3980 / 22);
});

test('break-even: fixed costs / (take-home per night - cost per night)', () => {
  const b = F.engine(base()).breakEven('2027-02-01');
  near(b.fixed, 1900); near(b.varPerNight, 10); /* 200 / 20 */ near(b.need, 1900 / 180); near(b.cushion, 1 - 1900 / 180 / 20); near(b.occ, 1900 / 180 / 56);
  near(b.rate, 105); /* 1900 / 20 + 10 */
});

test('rent on file that nobody recorded is added as an estimate; an equal rent without a unit counts as that unit', () => {
  const X = base(); X.expenses = X.expenses.filter((e) => !(e.type === 'Rent' && e.unit === 'a'));
  let E = F.engine(X), m = E.month('2027-02-01');
  near(m.missing.rent, 1000); near(m.cost, 2100); near(m.profit, 2700); near(m.adj, 1700);
  assert.ok(E.gaps.some((g) => g.id === 'missing'));
  X.expenses.push(Ex('2027-02-02', null, 'Rent', 1000));
  E = F.engine(X); m = E.month('2027-02-01');
  near(m.missing.rent, 0); near(m.adj, 1700);
  const u = E.units('2027-02-01', '2027-02-01');
  near(u.rows.find((r) => r.unit === 'A').rent, 1000); near(u.general, 0); near(u.sum, 1700);
  near(E.run.fixed, 1900); /* 1000 on file + 900 recorded; the loose rent is not counted twice */
});

test('months without any cost say so and are left out of the pace', () => {
  const E = F.engine(base());
  assert.equal(E.month('2027-01-01').recorded, false);
  near(E.month('2027-01-01').missing.rent, 1000); /* A's rent is known from its file */
  assert.deepEqual(E.invest.noCosts, ['2027-01-01']); assert.deepEqual(E.run.months, ['2027-02-01']);
  assert.ok(E.gaps.some((g) => g.id === 'costs:2027-01-01'));
});

test('money invested, earned back and payback', () => {
  const i = F.engine(base()).invest;
  near(i.capex, 5000); near(i.opex, 2100); near(i.missing, 1000); near(i.deposits, 2500);
  near(i.put, 10600); near(i.net, 4400); near(i.left, 6200); near(i.pace, 1700); near(i.payback, 6200 / 1700);
});

test('two records of one unit count its nights once', () => {
  const X = base(); X.units.push({ id: 'b2', key: 'B', name: 'Unit B (temporary)', short: 'B2', from: '2027-02-01', to: null });
  X.bookings.push(B('b2', 'trip', '2027-02-26', '2027-02-28', 200, 0));
  const E = F.engine(X), m = E.month('2027-02-01');
  assert.equal(m.avail, 56); assert.equal(m.nights, 22); assert.equal(E.active.length, 2);
  near(E.units('2027-02-01', '2027-02-01').rows.find((r) => r.unit === 'B').net, 1500);
});

test('archived units keep their history and stop being on sale; blocked nights are not available', () => {
  const X = base(); X.units[1].to = '2027-02-14'; X.blocks = [{ unit: 'a', start: '2027-02-15', end: '2027-02-18' }];
  const E = F.engine(X); assert.equal(E.month('2027-02-01').avail, 28 - 3 + 14 + 5); /* B: 14 days + the 5 nights sold after */
  assert.deepEqual(E.active, ['A']);
});

test('owed: unpaid direct stays, deposits from the unit file, records with part payments', () => {
  const X = base({ items: [
    { id: 'i1', kind: 'receivable', title: 'Refund', amount: 300, date: '2027-01-01', due: '2027-01-10', parts: [{ amount: 100, date: '2027-01-20' }] },
    { id: 'i2', kind: 'payable', title: 'Sofa', amount: 800, date: '2027-02-01', due: '2027-03-05' },
    { id: 'i3', kind: 'deposit', title: 'Internet deposit', amount: 150, date: '2027-01-01', status: 'done' },
    { id: 'i4', kind: 'loan', title: 'Bank loan', amount: 1000, date: '2027-01-01', parts: [{ amount: 250 }], monthly: 250, day: 5 },
    { id: 'i5', kind: 'held', title: 'Guest deposit', amount: 300, date: '2027-02-20' }] });
  const o = F.engine(X).owed;
  near(o.staysTotal, 550); near(o.otherTotal, 200); near(o.depositsTotal, 2500); /* i3 came back */
  near(o.payTotal, 800); near(o.loanTotal, 750); near(o.heldTotal, 300); near(o.outTotal, 1850);
  near(o.age.d30, 550); near(o.age.d60, 200); near(o.receivable, 750 + o.soon + o.late);
});

test('site payouts: not confirmed until a date is set, then late or on the way', () => {
  let o = F.engine(base()).owed;
  near(o.late, 0); near(o.unconfirmed, 2500 + 800 + 600); /* every finished stay on Airbnb and Trip */ near(o.receivable, 550);
  o = F.engine(base({ settings: { paidUpto: { airbnb: '2027-02-01', trip: '2027-02-28' } } })).owed;
  near(o.late, 2500); near(o.unconfirmed, 0); assert.equal(o.sites.trip.late, 0);
  o = F.engine(base({ settings: { paidUpto: { airbnb: '2027-02-28', trip: '2027-02-28' }, unpaid: {} } })).owed;
  near(o.late, 0);
});

test('13 weeks of cash: starts from the newest balance, rent on its day, nothing unsold in the cautious case', () => {
  const X = base({ items: [{ id: 'x', kind: 'balance', amount: 100, date: '2027-02-01' }, { id: 'y', kind: 'balance', amount: 4000, date: '2027-02-27' }] });
  X.bookings.push(B('a', 'airbnb', '2027-03-10', '2027-03-12', 400, 100)); /* sent 11 March, 5 working days at the bank: 18 March, week 3 */
  const c = F.engine(X).cash;
  near(c.start, 4000); assert.equal(c.stale, false);
  near(c.weeks[0].rent, 1900); /* 1 March: A's 1000 and B's 900 */
  near(c.weeks[2].booked, 300); near(sum(c.weeks.map((w) => w.rent)), 5700); /* March, April, May */
  assert.ok(c.cases.cautious.end < c.cases.expected.end && c.cases.expected.end < c.cases.strong.end);
  near(c.cases.cautious.line[0].close, 4000 - 1900);
});
const sum = (a) => a.reduce((s, x) => s + x, 0);

test('the score leaves out what is not known and says so', () => {
  const E = F.engine(base()), s = E.score('2027-02-01'), by = Object.fromEntries(s.parts.map((p) => [p.id, p]));
  near(by.profit.value, 1700 / 3800); assert.equal(by.profit.score, 100); /* 45% against a 25% target */
  assert.equal(by.cash, undefined, 'without a bank balance there is no cash part, and nothing asks for one'); assert.equal(by.rating.score, null);
  assert.equal(s.parts.reduce((n, p) => n + p.weight, 0), 100); assert.ok(!E.gaps.some((g) => g.id === 'balance'));
  near(by.spread.value, -2500 / 3800); assert.equal(by.spread.score, Math.round((0.8 - 2500 / 3800) / 0.4 * 100));
  assert.ok(s.total > 0 && s.total <= 100); assert.equal(s.weight, 95);
  const empty = F.engine({ today: '2027-02-28', units: [], bookings: [], blocks: [], expenses: [], files: {}, items: [], settings: {}, reviews: [] });
  assert.equal(empty.score('2027-02-01').total, null); assert.equal(empty.run.known, false);
});

test('sites: net per night, fee share, cancellations, lead time', () => {
  const X = base(); X.bookings.push(B('a', 'trip', '2027-02-20', '2027-02-22', 300, 0, { live: false }));
  const s = F.engine(X).sites('2027-02-01', '2027-02-01'), t = s.rows.find((r) => r.site === 'trip');
  assert.equal(s.top.site, 'airbnb'); near(s.top.perNight, 250); near(t.feePct, 0.2); near(t.cancel, 0.5); assert.equal(t.leadMed, 35);
});

test('market: weighted by open nights, never per listing', () => {
  const E = F.engine(base({ market: { state: 'live', days: [{ date: '2027-03-01', open: 2, ours: 200, med: 300 }, { date: '2027-03-05', open: 1, ours: 400, med: 300 }] } }));
  near(E.market.ours, 800 / 3); near(E.market.med, 300); assert.equal(E.market.low, 2); assert.equal(E.market.high, 1); near(E.market.gapRM, (285 - 200) * 2);
});

test('advice is ranked by its money effect and checked again the next month', () => {
  const E = F.engine(base()); assert.ok(E.actions.length >= 2);
  for (let i = 1; i < E.actions.length; i++) assert.ok(E.actions[i - 1].rm >= E.actions[i].rm);
  assert.ok(E.actions.some((a) => a.id === 'stays' && a.rm === 550));
  const X = base({ settings: { advice: { '2027-01': { at: '2027-01-20', items: [{ id: 'stays', title: F.T('x'), rm: 900, metric: 'unpaidStays', value: 900, better: 'down' }, { id: 'unit:Z', title: F.T('y'), rm: 1 }] } } } });
  const r = F.engine(X).review; assert.equal(r.month, '2027-01-01'); assert.equal(r.rows[0].state, 'better'); near(r.rows[0].now, 550); assert.equal(r.rows[1].state, 'done');
});

test('what-if: no change gives the month back; a higher price moves profit by the nights sold', () => {
  const E = F.engine(base()), a = E.whatif({}), b = E.whatif({ price: 0.1 }), base0 = E.whatifBase;
  near(a.nights, 2 * 30.44 * 20 / 56); near(a.each, 190); near(a.profit, a.nights * 180 - 1900);
  near(b.profit - a.profit, a.nights * base0.gross * 0.1 * (1 - base0.fee));
});

test('every report has a view with sentences whose values are all given', () => {
  const E = F.engine(base({ items: [{ id: 'b', kind: 'balance', amount: 500, date: '2027-02-27' }] }));
  for (const id of ['health', 'invested', 'profit', 'cash', 'owed', 'units', 'leases', 'repeat', 'alerts', 'demand', 'sites', 'market']) {
    const v = E.view(id); assert.ok(v.what.length, id); assert.ok(v.sure, id);
    for (const s of [...v.what, ...v.why, ...v.means, ...v.act.flatMap((a) => [a.title, a.why])]) for (const m of s.t.matchAll(/\{(\w+)\}/g)) {
      const x = s.v[m[1]]; assert.ok(x !== undefined && x !== null, id + ': ' + s.t);
      if (typeof x === 'object') for (const k of ['m', 'p', 'n']) if (k in x) assert.ok(Number.isFinite(x[k]), id + ': ' + s.t + ' ' + JSON.stringify(x));
    }
  }
});

test('one more unit: cases, the money at risk and the verdict, worked by hand', () => {
  const E = F.engine(base()), stay = 23 / 4; /* finished stays: 10 + 5 + 3 + 5 nights */
  near(E.add.stay, stay);
  const c = { rent: 1000, bills: 200, clean: 10 * stay, setup: 3000, occ: 0.5, each: 110, deposit: 2, advance: 1, exit: 3, lost: true, owed: 0, allowed: 'yes', ratio: 2, reserve: 0.5 };
  let o = E.addUnit(c); const d = 365 / 12;
  near(o.v, 10); near(o.cases.expected.month, d * 0.5 * 100 - 1200);              /* 320.83 */
  near(o.cases.good.year, 12 * (d * 0.65 * (130.9 - 10) - 1200)); near(o.cases.bad.month, d * 0.35 * (96.8 - 10) - 1200);
  near(o.cash, 2000 + 1000 + 3000); near(o.loss, 3 * (1200 - d * 0.35 * 86.8) + 2000 + 3000);
  near(o.ratio, o.cases.good.year / o.loss); near(o.need, 12); near(o.maxRent, d * 0.5 * 100 - 200);
  near(o.pace, 1700); near(o.startMonths, 6000 / 1700); assert.equal(o.tests.find((t) => t.id === 'start').state, 'fail'); /* 3.5 months of profit, the guide is 3 */
  assert.equal(o.verdict, 'wait'); assert.equal(E.addUnit({ ...c, setup: 1000 }).tests.find((t) => t.id === 'start').state, 'pass');
  const X = base(); X.items = [{ id: 'x', kind: 'balance', amount: 50000, date: '2027-02-28' }];
  o = F.engine(X).addUnit(c); assert.equal(o.verdict, o.ratio >= 2 ? 'yes' : 'wait'); near(o.reserve, (50000 - 6000) / (1900 + 1200));
  assert.equal(F.engine(X).addUnit({ ...c, allowed: 'no' }).verdict, 'no');
  assert.equal(F.engine(X).addUnit({ ...c, bills: null }).verdict, 'wait');
  const at = F.engine(X).addUnit({ ...c, rent: o.fairRent }); assert.ok(at.cases.expected.month > 0 && at.ratio >= 2, 'the fair rent passes both tests');
  const over = F.engine(X).addUnit({ ...c, rent: o.fairRent + 20 }); assert.ok(over.cases.expected.month <= 0 || over.ratio < 2, 'and a higher one does not');
});

test('a payment day moves the monthly payments in the forecast to that date', () => {
  const X = base({ settings: { payDay: 7 } }); const E = F.engine(X); /* today 28 Feb: 7 March is in the second week */
  near(E.cash.weeks[1].rent, 1900); near(E.cash.weeks[0].rent, 0);
});

test('matched payouts: shared by what was expected, short ones stay owed, accepted ones do not', () => {
  const X = base(), [a, t, j] = X.bookings; X.settings = { paidUpto: { airbnb: '2027-01-01', trip: '2027-01-01' } };
  X.items = [{ id: 'p1', kind: 'payout', site: 'airbnb', date: '2027-02-12', amount: 3038, stays: [{ id: a.id }, { id: j.id }] }, { id: 'p2', kind: 'payout', site: 'trip', date: '2027-02-24', amount: 500, stays: [{ id: t.id, amount: 500 }] }, { id: 'p3', kind: 'payout', site: 'agoda', date: '2027-02-20', amount: 70, stays: [] }];
  let E = F.engine(X), p = E.payouts; /* airbnb expected 2500 + 600 = 3100: 62 less, 2% */
  assert.equal(p.list.find((x) => x.id === 'p1').state, 'less'); near(p.list.find((x) => x.id === 'p1').diff, -62); near(p.spare, 70); near(p.recent, 3608);
  assert.deepEqual(p.open.map((x) => x.id), [t.id]); near(p.open[0].amount, 300); /* 800 - 500 */ near(E.owed.sites.trip.late + E.owed.sites.trip.soon, 300);
  assert.equal(E.owed.sites.airbnb.late, 0); const s = p.sites.find((x) => x.site === 'airbnb'); assert.equal(s.stays, 2); near(s.realFee, 1 - 3038 / 3600); near(s.fee, 500 / 3600);
  X.items[1].ok = true; E = F.engine(X); assert.equal(E.payouts.open.length, 0); assert.ok(E.actions.some((x) => x.id === 'short:trip'));
  assert.ok(E.view('payouts').what.length);
});

test('budget: plan against what happened, cost by cost, and a start from the records', () => {
  const X = base(); X.items = [{ id: 'BUD-2027-02', kind: 'budget', month: '2027-02-01', nights: 22, income: 4000, costs: { Rent: 1900, Cleaning: 100 }, capex: 4000 }];
  const E = F.engine(X), b = E.budget('2027-02-01'); /* today is the last day: nothing left to sell but tonight */
  near(b.planProfit, 2000); near(b.income, 3800); near(b.cost, 2100); near(b.short, 200); near(b.lines.find((l) => l.type === 'Cleaning').diff, 100); assert.deepEqual(b.overs.map((l) => l.type), ['Cleaning']);
  assert.ok(E.actions.some((a) => a.id === 'over:2027-02-01:Cleaning' && Math.abs(a.rm - 100) < 0.01)); assert.ok(E.view('budget', '2027-02-01', '2027-02-01').what.length);
  const s = E.budgetStart('2027-03-01'); near(s.costs.Rent, 1900); near(s.costs.Cleaning, 200); assert.equal(s.nights, Math.round(62 * E.recent.occ)); assert.equal(E.budget('2027-03-01').plan, null);
});

test('kept offers: judged by the same guides, best first, and an incomplete one last', () => {
  const X = base(), g = { bills: 200, clean: 10 * 23 / 4, setup: 3000, occ: 0.5, each: 110, deposit: 2, advance: 1, exit: 3, lost: true, owed: 0, allowed: 'yes' };
  X.items = [{ id: 'b', kind: 'balance', amount: 50000, date: '2027-02-28' }, { id: 'o1', kind: 'offer', name: 'Dear', in: { ...g, rent: 1600, ratio: 99 } }, { id: 'o2', kind: 'offer', name: 'Cheap', in: { ...g, rent: 700 } }, { id: 'o3', kind: 'offer', name: 'No bills yet', in: { ...g, rent: 600, bills: null } }, { id: 'o4', kind: 'offer', name: 'Not allowed', in: { ...g, rent: 500, allowed: 'no' } }];
  const E = F.engine(X), l = E.offers(); assert.deepEqual(l.map((x) => x.id), ['o2', 'o1', 'o3', 'o4']);
  near(l[0].o.cases.expected.month, 365 / 12 * 0.5 * 100 - 900); assert.equal(l[1].o.in.ratio, E.add.start.ratio, 'an offer cannot bring its own guides');
  const two = E.addUnit({ ...g, rent: 700, units: 2 }); near(two.cash, 2 * l[0].o.cash); near(two.cases.expected.year, 2 * l[0].o.cases.expected.year);
});

test('leases: the day to decide, the rent a unit can carry and the advice, worked by hand', () => {
  const X = base(); X.files = { a: { lease: { rent: 1000, end: '2027-05-31', noticeMonths: 2 }, bills: [] }, b: { lease: { rent: 900, end: '2027-03-15' }, bills: [] } };
  X.expenses.push(Ex('2027-02-15', null, 'Software & subscriptions', 100)); X.settings = { targets: { rentShare: 0.35 } };
  const E = F.engine(X), l = E.leases(), a = l.rows.find((r) => r.unit === 'A'), b = l.rows.find((r) => r.unit === 'B');
  assert.deepEqual(l.months, ['2027-02-01']); assert.deepEqual(l.rows.map((r) => r.unit), ['B', 'A']);
  assert.equal(a.decide, '2027-03-31', 'two months before the end, on the last day of a shorter month'); assert.equal(b.decide, '2027-01-15'); assert.equal(b.noticeKnown, false);
  const n = 28 / (365 / 12); near(a.carry, 2500 / n - 200 / n - 50); near(a.left, a.carry - 1000); /* half of the 100 shared cost each */
  assert.equal(a.advice, 'lower'); assert.equal(a.ask, Math.floor(Math.max(0.35 * 2500 / n, 850) / 10) * 10); near(l.save, 1000 - a.ask + (b.save || 0));
  near(b.carry, 1300 / n - 50); assert.equal(b.advice, 'lower'); assert.equal(b.ask, 760); /* 15% off 900 is 765 */
  assert.ok(E.actions.some((x) => x.id === 'lease:B' && x.go === 'leases'));
  X.files.b.lease.rent = 1700; assert.equal(F.engine(X).leases().rows.find((r) => r.unit === 'B').advice, 'leave');
  X.settings = { targets: { rentShare: 0.9 } }; X.files.b.lease.rent = 900; assert.equal(F.engine(X).leases().rows.find((r) => r.unit === 'B').advice, 'keep');
});

test('cash without a bank balance: money in against money out, the weakest week, what is left', () => {
  const c = F.engine(base()).cash, w = c.cases.cautious; assert.equal(c.start, null);
  near(w.end, w.in - w.out); near(w.worst.v, Math.min(...w.line.map((x) => x.in - x.out))); assert.equal(w.worst.date, c.weeks[w.worst.i].from);
});

test('repeat guests: phone, e-mail or full name; a longer stay is one visit; two units at once are one visit', () => {
  const X = base(), G = (id, name, a, b, o = {}) => ({ ...B('a', o.site || 'airbnb', a, b, 1000, 100), id, guest: name, phone: o.phone, email: o.email, live: o.live !== false });
  X.bookings = [
    G('1', 'Ana Lim', '2027-01-02', '2027-01-04', { phone: '+60 12-345 6789' }), G('2', 'A. Lim', '2027-02-01', '2027-02-03', { phone: '0123456789', site: 'direct' }),
    G('3', 'Bo Tan Hui', '2027-01-05', '2027-01-07'), G('4', 'Tan  Hui BO', '2027-03-05', '2027-03-06'),
    G('5', 'Cy Roe', '2027-01-08', '2027-01-10'), G('6', 'Cy Roe', '2027-01-10', '2027-01-12'), G('7', 'Cy Roe', '2027-01-09', '2027-01-11'),
    G('8', 'John', '2027-01-01', '2027-01-02'), G('9', 'John', '2027-02-10', '2027-02-11'), G('10', 'Ana Lim', '2027-02-15', '2027-02-16', { live: false }),
    G('11', '王小明', '2027-01-20', '2027-01-21', { email: 'w@mail.com' }), G('12', 'Wang', '2027-02-20', '2027-02-21', { email: 'W@mail.com' })
  ];
  const g = F.engine(X).guests(), of = (n) => g.back.find((x) => x.stays.some((b) => b.id === n));
  assert.equal(g.all, 6); assert.equal(g.back.length, 3); assert.equal(of('1').sure, true); assert.equal(of('3').sure, false, 'a name alone is only likely'); assert.equal(of('11').sure, true);
  assert.equal(of('5'), undefined, 'touching stays are one visit'); assert.equal(of('8'), undefined, 'one first name is not enough');
  near(g.net, 900 * 3); near(g.fees, 300); near(of('1').net, 1800); assert.equal(of('3').next.in, '2027-03-05');
  assert.deepEqual(g.invite.map((x) => x.id), ['2', '6', '8', '9'], 'not 4, who has a booking ahead, and not 12, who left a week ago');
});

test('cost alerts: above the usual, entered twice, rent against the lease, not recorded, put away', () => {
  const X = base({ today: '2027-05-20' }), m = (ms, c, o = 100) => [Ex(ms + '-01', 'a', 'Rent', 1000), Ex(ms + '-01', 'b', 'Rent', 900), Ex(ms + '-10', 'a', 'Cleaning', c), Ex(ms + '-11', null, 'Software & subscriptions', o, { kind: 'fixed' })];
  X.expenses = [...m('2027-01', 200), ...m('2027-02', 200), ...m('2027-03', 200), ...m('2027-04', 800)]; X.bookings = ['01', '02', '03', '04'].map((q) => B('a', 'airbnb', `2027-${q}-02`, `2027-${q}-14`, 3000, 300));
  X.files.a.lease.dueDay = 1;
  let l = F.engine(X).alerts(), of = (p) => l.open.find((x) => x.id.startsWith(p));
  near(of('up:2027-04-01:Cleaning').rm, 600); assert.equal(of('up:2027-04-01:Cleaning').level, 'high'); assert.equal(of('up:2027-04-01:Software'), undefined);
  near(of('night:2027-04').rm, 2800 - 2200); assert.ok(of('miss:2027-05'), 'May rent of unit A is late'); near(of('miss:2027-05').rm, 1000);
  assert.equal(l.open[0].level, 'high');
  X.bookings[3] = B('a', 'airbnb', '2027-04-02', '2027-04-26', 6000, 600); l = F.engine(X).alerts(); near(of('up:2027-04-01:Cleaning').rm, 400, 'twice the nights: 400 is usual');
  X.expenses.push(Ex('2027-05-03', 'b', 'Repairs', 300), Ex('2027-05-06', 'b', 'Repairs', 300), Ex('2027-05-06', 'a', 'Repairs', 300)); l = F.engine(X).alerts();
  const dups = l.open.filter((x) => x.id.startsWith('dup:')); assert.equal(dups.length, 1); near(dups[0].rm, 300);
  const Y = { ...X, expenses: ['05-01', '05-04', '05-07', '05-10', '05-10'].map((q) => Ex('2027-' + q, 'a', 'Cleaning', 80)) }; assert.equal(F.engine(Y).alerts().open.filter((x) => x.id.startsWith('dup:')).length, 1, 'a standing price only counts twice on one day');
  X.settings = { costSeen: { [dups[0].id]: '2027-05-07' }, costAlerts: { pct: 1.2, min: 50 } }; l = F.engine(X).alerts(); assert.equal(of('dup:'), undefined); assert.equal(l.away.length, 1); assert.equal(of('up:2027-04-01:Cleaning'), undefined, '100% above is under the 120% now asked');
  X.expenses.push(Ex('2027-05-01', 'a', 'Rent', 1200)); l = F.engine(X).alerts(); near(of('rent:2027-05-01:A').rm, 200); assert.equal(of('miss:2027-05'), undefined);
});
