/* Empty-room price cut (api/_lib/shared/ratecut.cjs): which nights, plans and unit prices a cut changes, and Undo. */
import test from 'node:test';
import assert from 'node:assert/strict';
import C from '../api/_lib/shared/ratecut.cjs';
import A from '../api/_lib/shared/assign.cjs';

const types = [
  { id: 'UT-S', name: 'Superior' }, { id: 'UT-D', name: 'Deluxe' }, { id: 'UT-SN', name: 'Superior no-AC' },
  { id: 'UT-L411', name: 'Superior · 41-1', listingOf: 'P-411' }, { id: 'UT-OLD', name: 'Old', archived: true }
];
const units = [
  { id: 'P-411', unitNo: '41-1', unitTypeId: 'UT-S' }, { id: 'P-333', unitNo: '33A-3', unitTypeId: 'UT-SN' },
  { id: 'P-436', unitNo: '43-6', unitTypeId: 'UT-D' }, { id: 'P-481', unitNo: '48-1', unitTypeId: 'UT-D' }
];
const plans = [
  { id: 'RP-S', unitTypeId: 'UT-S', primary: true, name: 'Flexible' },
  { id: 'RP-S-BDC', unitTypeId: 'UT-S', name: 'Booking.com', follows: { planId: 'RP-S', type: 'percent', value: 44 } },
  { id: 'RP-S-TRIP', unitTypeId: 'UT-S', name: 'Trip.com' }, /* its own prices, follows nothing */
  { id: 'RP-S-AMT', unitTypeId: 'UT-S', name: 'Weekly', follows: { planId: 'RP-S', type: 'amount', value: -20 } },
  { id: 'RP-L411', unitTypeId: 'UT-L411', name: 'Airbnb', follows: { planId: 'RP-S', type: 'percent', value: 20 } },
  { id: 'RP-SN', unitTypeId: 'UT-SN', primary: true, name: 'Flexible', follows: { planId: 'RP-S', type: 'percent', value: -20 } },
  { id: 'RP-D', unitTypeId: 'UT-D', primary: true, name: 'Flexible' }
];
const NIGHTS = ['2026-12-12', '2026-12-13', '2026-12-14'];

function world(extra = {}) {
  const days = extra.days || {
    'RP-S': { '2026-12-12': { rate: 200, src: 'manual' }, '2026-12-13': { rate: 200, src: 'model' }, '2026-12-14': { rate: 200, src: 'model' } },
    'RP-S-TRIP': Object.fromEntries(NIGHTS.map((d) => [d, { rate: 260 }])),
    'RP-D': Object.fromEntries(NIGHTS.map((d) => [d, { rate: 255, src: 'model' }]))
  };
  const plan = (id) => plans.find((p) => p.id === id);
  const dayOf = (pid, iso) => (days[pid] && days[pid][iso]) || null;
  const rateOf = (pid, iso, depth = 0) => {
    const p = plan(pid), day = dayOf(pid, iso);
    if (day && day.rate != null) return day.rate;
    if (p.follows && depth < 5) { const r = rateOf(p.follows.planId, iso, depth + 1); if (r == null) return null; return Math.round((p.follows.type === 'amount' ? r + p.follows.value : r * (1 + p.follows.value / 100)) * 100) / 100; }
    return null;
  };
  const overrides = extra.overrides || { 'P-411': { '2026-12-12': 200 } };
  return Object.assign({
    today: '2026-12-12', lastDay: '2028-04-24', from: '2026-12-12', to: '2026-12-14', pct: 10, typeIds: null,
    types, units, plans, blocks: [],
    bookings: [
      /* Deluxe: both units booked on the 13th; 48-1 booked 12-14 */
      { id: 'B1', propertyId: 'P-436', unitTypeId: 'UT-D', checkIn: '2026-12-13', checkOut: '2026-12-14', status: 'confirmed' },
      { id: 'B2', propertyId: 'P-481', unitTypeId: 'UT-D', checkIn: '2026-12-12', checkOut: '2026-12-15', status: 'confirmed' },
      { id: 'B3', propertyId: 'P-411', unitTypeId: 'UT-S', checkIn: '2026-12-14', checkOut: '2026-12-15', status: 'confirmed' },
      { id: 'BX', propertyId: 'P-411', unitTypeId: 'UT-S', checkIn: '2026-12-12', checkOut: '2026-12-14', status: 'cancelled' }
    ],
    typeAvailability: A.typeAvailability, dayOf, rateOf,
    override: (u, iso) => (overrides[u] && overrides[u][iso] != null ? overrides[u][iso] : null),
    unitPrice: (u, iso) => (overrides[u] && overrides[u][iso] != null ? overrides[u][iso] : u === 'P-411' ? 200 : u === 'P-333' ? 160 : 255),
    lastMinute: (iso) => (iso === '2026-12-12' ? 0.9 : 1), id: 'RC1', at: '2026-12-12T10:00:00.000Z'
  }, extra);
}
const get = (res, pid, iso) => res.days.find((x) => x.planId === pid && x.iso === iso);

test('validate: range, percentage, categories', () => {
  assert.deepEqual(C.validate(world()), []);
  assert.match(C.validate(world({ pct: 0 })).join(' '), /between 1% and 50%/);
  assert.match(C.validate(world({ pct: 70 })).join(' '), /between/);
  assert.match(C.validate(world({ from: '2026-12-11' })).join(' '), /already passed/);
  assert.match(C.validate(world({ to: '2026-12-11' })).join(' '), /before the first/);
  assert.match(C.validate(world({ to: '2027-06-01' })).join(' '), /at most 92 nights/);
  assert.match(C.validate(world({ typeIds: ['UT-L411'] })).join(' '), /at least one room category/);
  assert.deepEqual(C.categories(types).map((t) => t.id), ['UT-S', 'UT-D', 'UT-SN']);
});

test('only nights with a free unit are cut; booked categories are left alone', () => {
  const res = C.compute(world());
  assert.equal(res.ok, true);
  const S = res.cats.find((c) => c.typeId === 'UT-S'), Dl = res.cats.find((c) => c.typeId === 'UT-D');
  assert.deepEqual(S.nights.map((n) => n.free), [true, true, false]); /* 41-1 booked on the 14th (a cancelled stay does not count) */
  assert.deepEqual(Dl.nights.map((n) => n.free), [true, false, true]);
  assert.equal(get(res, 'RP-S', '2026-12-14'), undefined);
  assert.equal(get(res, 'RP-D', '2026-12-13'), undefined);
  assert.equal(get(res, 'RP-D', '2026-12-12').day.rate, 229.5);
  /* the preview shows the take-home before and after, and the last-minute deal on top */
  assert.equal(S.nights[0].now, 200); assert.equal(S.nights[0].after, 180); assert.equal(S.nights[0].lm, 0.9);
  assert.equal(Dl.nights[1].after, null);
  assert.equal(res.nightsCut, 2 + 2 + 3);
});

test('every plan of the type, followers with their parent, own prices cut on their own', () => {
  const res = C.compute(world({ typeIds: ['UT-S'] }));
  const main = get(res, 'RP-S', '2026-12-13');
  assert.equal(main.day.rate, 180); assert.equal(main.day.src, 'manual');
  assert.deepEqual(main.day.rc, { id: 'RC1', at: '2026-12-12T10:00:00.000Z' });
  assert.deepEqual(main.day.sent, { at: '2026-12-12T10:00:00.000Z', f: ['rate'] });
  assert.equal(main.was.src, 'model');
  /* percentage follower: keeps following, at exactly the cut price */
  const bdc = get(res, 'RP-S-BDC', '2026-12-13');
  assert.equal(bdc.day.rate, 259.2); assert.equal(bdc.day.src, 'model'); assert.equal(bdc.was, null);
  /* a plan with its own prices */
  assert.equal(get(res, 'RP-S-TRIP', '2026-12-13').day.rate, 234);
  /* an amount rule cannot keep following and stay exact: its own cut price */
  const amt = get(res, 'RP-S-AMT', '2026-12-13');
  assert.equal(amt.day.rate, 162); assert.equal(amt.day.src, 'manual');
  /* the unit's own listing is cut with its type */
  assert.equal(get(res, 'RP-L411', '2026-12-13').day.rate, 216);
});

test('a plan outside the cut that follows a cut plan is held at today\'s price', () => {
  const res = C.compute(world({ typeIds: ['UT-S'] }));
  const sn = get(res, 'RP-SN', '2026-12-12');
  assert.equal(sn.held, true); assert.equal(sn.day.rate, 160); assert.equal(sn.day.src, 'manual');
  assert.ok(!res.cats.some((c) => c.typeId === 'UT-SN'));
  assert.ok(!res.units.some((u) => u.u === 'P-333'));
  /* with both chosen, the no-AC type keeps following its parent at the cut price */
  const both = C.compute(world({ typeIds: ['UT-S', 'UT-SN'] }));
  const sn2 = get(both, 'RP-SN', '2026-12-12');
  assert.equal(sn2.held, undefined); assert.equal(sn2.day.rate, 144); assert.equal(sn2.day.src, 'model');
});

test('unit prices: free units only, the old override kept for Undo', () => {
  const res = C.compute(world({ typeIds: ['UT-D'] }));
  assert.deepEqual(res.units, [
    { u: 'P-436', d: '2026-12-12', was: null, now: 229.5 },
    { u: 'P-436', d: '2026-12-14', was: null, now: 229.5 }
  ]);
  const s = C.compute(world({ typeIds: ['UT-S'] }));
  assert.deepEqual(s.units.find((x) => x.d === '2026-12-12'), { u: 'P-411', d: '2026-12-12', was: 200, now: 180 });
});

test('nothing free: a clear reason', () => {
  const res = C.compute(world({ typeIds: ['UT-D'], from: '2026-12-13', to: '2026-12-13' }));
  assert.equal(res.ok, false);
  assert.match(res.problems.join(' '), /Every unit is booked/);
});

test('undo puts back only the days and unit prices still as the cut left them', () => {
  const res = C.compute(world({ typeIds: ['UT-S'] }));
  const run = { id: 'RC1', days: res.days.map((x) => ({ p: x.planId, d: x.iso, rate: x.day.rate, was: x.was })), units: res.units.map((x) => [x.u, x.d, x.was, x.now]) };
  const days = {};
  res.days.forEach((x) => { (days[x.planId] = days[x.planId] || {})[x.iso] = x.day; });
  days['RP-S-TRIP']['2026-12-13'] = Object.assign({}, days['RP-S-TRIP']['2026-12-13'], { rate: 250 }); /* changed since */
  const overrides = { 'P-411': { '2026-12-12': 180, '2026-12-13': 175 } }; /* the 13th changed since */
  const u = C.undoPlan(run, { today: '2026-12-12', at: '2026-12-12T12:00:00.000Z', dayOf: (p, iso) => (days[p] && days[p][iso]) || null, override: (x, iso) => (overrides[x] && overrides[x][iso] != null ? overrides[x][iso] : null) });
  assert.equal(u.kept, 2);
  const main = u.days.find((x) => x.planId === 'RP-S' && x.iso === '2026-12-13');
  assert.equal(main.day.rate, 200); assert.equal(main.day.src, 'model');
  assert.deepEqual(main.day.rc, { id: 'RC1', at: '2026-12-12T12:00:00.000Z', undo: true });
  const bdc = u.days.find((x) => x.planId === 'RP-S-BDC' && x.iso === '2026-12-13');
  assert.equal('rate' in bdc.day, false); /* back to following its parent */
  assert.ok(!u.days.some((x) => x.planId === 'RP-S-TRIP' && x.iso === '2026-12-13'));
  assert.deepEqual(u.units, [{ u: 'P-411', d: '2026-12-12', value: 200 }]);
  /* past nights are left alone */
  assert.equal(C.undoPlan(run, { today: '2026-12-15', dayOf: () => null, override: () => null }).days.length, 0);
});
