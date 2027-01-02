/* The daily night by night check (api/_lib/nightcheck.js): what counts as a difference, the second look, when it runs,
 * what the Health page says, and what "Send these nights again" queues.
 *   node --test tests/channex/nightcheck.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareNights, hiddenNights, confirm, isDue, nightItems, nightView, nightsText, siteOf, checkNow, resendNights, CONFIRM_MS } from '../../api/_lib/nightcheck.js';
import { dateRange } from '../../api/_lib/channex-db.js';
import { fakeSb, op } from '../inbox/fake-sb.mjs';

const dates = dateRange('2027-01-02', '2027-01-06');
const line = (vals) => Object.fromEntries(dates.map((d, i) => [d, vals[i]]));
const NOW = Date.parse('2027-01-02T01:00:00Z'); // 9 AM in Malaysia
const F = false, T = true;

const base = () => ({
  dates,
  types: [
    { id: 'DLX', name: 'Deluxe', listing: false, ours: line([1, 2, 0, 1, 1]), theirs: line([1, 2, 0, 1, 1]) },
    { id: 'L1', name: 'Deluxe · 43-6', listing: true, unit: 'U1', ours: line([1, 1, 0, 0, 1]), theirs: line([1, 1, 0, 0, 1]) }
  ],
  plans: [
    { id: 'P1', typeId: 'DLX', name: 'Booking.com', ours: line([F, F, F, F, F]), theirs: line([F, F, F, F, F]) },
    { id: 'P2', typeId: 'DLX', name: 'Trip.com Non-refundable', ours: line([F, F, F, T, T]), theirs: line([F, F, F, T, T]) },
    { id: 'P3', typeId: 'DLX', name: 'Airbnb', ours: line([F, F, F, F, F]), theirs: line([F, F, F, F, F]) },
    { id: 'P4', typeId: 'L1', name: 'Airbnb', ours: line([F, F, F, F, F]), theirs: line([F, F, F, F, F]) }
  ]
});

test('everything equal: no issue, and the table counts the nights each site can sell', () => {
  const r = compareNights(base());
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.sites, ['airbnb', 'booking', 'trip']);
  assert.deepEqual(r.types[0], { id: 'DLX', name: 'Deluxe', listing: false, free: 4, sites: { booking: 4, trip: 2 } }, 'Airbnb sells through its own listing, not the whole type');
  assert.deepEqual(r.types[1].sites, { airbnb: 3 });
  assert.deepEqual(r.closed, [{ type: 'Deluxe', site: 'trip', nights: ['2027-01-05', '2027-01-06'] }]);
});

test('each kind of difference is named with its nights; nights still waiting to be sent are left out', () => {
  const i = base();
  i.types[0].theirs = line([1, 1, 1, 1, 1]);           // 3 Jan too few, 4 Jan too many
  i.plans[0].theirs = line([T, F, F, F, F]);           // closed there on 2 Jan
  i.plans[1].theirs = line([F, F, F, F, T]);           // on sale there on 5 Jan
  i.types[1].theirs = null;                            // the listing is not there at all
  const r = compareNights(i);
  const of = (k, t) => r.issues.find((x) => x.kind === k && x.target === t);
  assert.deepEqual(of('oversell', 'DLX').nights, ['2027-01-04']);
  assert.deepEqual(of('hidden', 'DLX').nights, ['2027-01-03']);
  assert.deepEqual(of('shut', 'P1').nights, ['2027-01-02']);
  assert.deepEqual(of('open', 'P2').nights, ['2027-01-05']);
  assert.equal(of('missing', 'L1').nights.length, 5);
  i.waiting = new Set(['DLX|2027-01-03', 'DLX|2027-01-04', 'P1|2027-01-02']);
  assert.deepEqual(compareNights(i).issues.map((x) => x.kind).sort(), ['missing', 'open']);
});

test('a full night that the channel manager reports as closed on every rate is not a difference', () => {
  const i = base();
  for (const p of i.plans.filter((x) => x.typeId === 'DLX')) p.theirs = Object.assign({}, p.theirs, { '2027-01-04': true }); // 0 units that night
  assert.deepEqual(compareNights(i).issues, []);
  i.plans[0].theirs['2027-01-05'] = true;              // a night with a free unit still counts
  assert.deepEqual(compareNights(i).issues.map((x) => [x.kind, x.target, x.nights]), [['shut', 'P1', ['2027-01-05']]]);
});

test('a site that is not connected is not counted', () => {
  const r = compareNights(Object.assign(base(), { active: new Set(['booking']) }));
  assert.deepEqual(r.sites, ['booking']);
});

test('hidden nights: the unit is free but the guest who booked its listing sits elsewhere', () => {
  const listings = [{ id: 'L1', name: '43-6', unit: 'U1', ours: line([0, 1, 1, 1, 0]) }];
  const b = { listingTypeId: 'L1', propertyId: 'U2', checkIn: '2027-01-01', checkOut: '2027-01-04' };
  assert.deepEqual(hiddenNights({ dates, listings, bookings: [b] }), [{ type: '43-6', nights: ['2027-01-03'] }]);
  assert.deepEqual(hiddenNights({ dates, listings, bookings: [Object.assign({}, b, { propertyId: 'U1' })] }), []);
});

test('a difference counts only when a second look, 10 minutes later, still finds it', () => {
  const issue = (nights) => ({ id: 'X', types: [], issues: [{ kind: 'oversell', target: 'DLX', type: 'Deluxe', nights }] });
  const one = confirm(null, [issue(['2027-01-02', '2027-01-03'])], NOW);
  assert.deepEqual([one.props[0].issues, one.open], [[], 2]);
  const prev = { look: new Date(NOW).toISOString(), props: one.props };
  assert.equal(confirm(prev, [issue(['2027-01-02'])], NOW + 60000).props[0].issues.length, 0, 'too soon');
  const two = confirm(prev, [issue(['2027-01-02', '2027-01-05'])], NOW + CONFIRM_MS);
  assert.deepEqual(two.props[0].issues[0].nights, ['2027-01-02']);
  assert.equal(two.open, 1);
});

test('once a day after 6 AM, again for a second look, and an hour after a failed try', () => {
  const early = Date.parse('2027-01-01T20:00:00Z'); // 4 AM
  assert.equal(isDue(null, early), false);
  assert.equal(isDue(null, NOW), true);
  const at = new Date(NOW).toISOString();
  assert.equal(isDue({ at, look: at, day: '2027-01-02' }, NOW + 5 * 3600000), false);
  assert.equal(isDue({ at, look: at, day: '2027-01-02', again: true }, NOW + CONFIRM_MS), true);
  assert.equal(isDue({ at, look: at, day: '2027-01-02' }, NOW + 24 * 3600000), true);
  assert.equal(isDue({ failedAt: at }, NOW + 60000), false);
});

test('texts: nights in runs, sites by name', () => {
  assert.equal(nightsText(['2027-01-02', '2027-01-03', '2027-01-07']), '2-3 Jan, 7 Jan');
  assert.equal(nightsText(['2027-01-31', '2027-02-01']), '31 Jan - 1 Feb');
  assert.equal(siteOf('Booking.com Non-refundable'), 'booking');
  assert.equal(siteOf('BookingCom'), 'booking');
  assert.equal(siteOf('CTrip'), 'trip');
  assert.equal(siteOf('Flexible'), null);
});

/* the whole check against stand-ins for the database and Channex */
function world(channexAvail, channexStop) {
  const blobs = {}, rpcs = [];
  const sb = fakeSb({
    handler: (t, ops) => {
      const coll = op(ops, 'eq', 'coll'), up = ops.find((x) => x[0] === 'upsert');
      if (t === 'blobs') {
        if (up) { blobs[up[1].key] = up[1].data; return { data: null, error: null }; }
        const v = blobs[op(ops, 'eq', 'key')]; return { data: v ? { data: v } : null, error: null };
      }
      if (t === 'channex_properties') return { data: [{ org_id: 'O', channex_property_id: 'PR', currency: 'MYR', channels: [{ channel: 'BookingCom', isActive: true }] }], error: null };
      if (t === 'channex_room_types') return { data: [{ unit_type_id: 'DLX', room_type_id: 'rt1', retired: false }], error: null };
      if (t === 'channex_rate_plans') return { data: [{ plan_id: 'P1', unit_type_id: 'DLX', rate_plan_id: 'rp1', retired: false }], error: null };
      if (t === 'records' && coll === 'unitTypes') return { data: [{ id: 'DLX', data: { name: 'Deluxe' } }], error: null };
      if (t === 'records' && coll === 'ratePlans') return { data: [{ id: 'P1', data: { name: 'Booking.com', unitTypeId: 'DLX', defaultRate: 200 } }], error: null };
      return { data: [], error: null };
    },
    rpc: (n, a) => {
      rpcs.push([n, a]);
      if (n === 'channex_type_availability') return { data: dateRange(a.p_from, a.p_to).map((date) => ({ date, availability: 1, raw: 1 })), error: null };
      return { data: 1, error: null };
    }
  });
  const request = async (m, path, _b, o) => {
    const all = dateRange(o.query['filter[date][gte]'], o.query['filter[date][lte]']);
    return { status: 200, data: path === '/availability' ? { rt1: Object.fromEntries(all.map((d) => [d, channexAvail(d)])) } : { rp1: Object.fromEntries(all.map((d) => [d, { stop_sell: channexStop(d) }])) } };
  };
  return { sb, blobs, rpcs, opts: { config: { key: 'k', env: 'production' }, request } };
}

test('checkNow: a match is green; a night the sites still sell turns red after the second look and can be sent again', async () => {
  const good = world(() => 1, () => false);
  const v = await checkNow(good.sb, 'O', Object.assign({ now: NOW }, good.opts));
  assert.equal(v.again, false);
  assert.equal(nightItems(v, NOW)[0].status, 'ok');
  assert.match(nightItems(v, NOW)[0].detail, /next 90 nights match/);
  assert.deepEqual(nightView(v).props[0].types[0].sites, { booking: 90 });

  const off = world((d) => (d === '2027-01-05' ? 2 : 1), () => false);
  const first = await checkNow(off.sb, 'O', Object.assign({ now: NOW }, off.opts));
  assert.equal(nightItems(first, NOW)[0].status, 'ok', 'one look is not enough');
  const second = await checkNow(off.sb, 'O', Object.assign({ now: NOW + CONFIRM_MS }, off.opts));
  const it = nightItems(second, NOW + CONFIRM_MS)[0];
  assert.deepEqual([it.status, it.fix], ['bad', 'resend-nights']);
  assert.match(it.detail, /Deluxe: more rooms on sale than are free on 5 Jan/);
  assert.equal(await resendNights(off.sb, 'O'), 1);
  const sent = off.rpcs.find((x) => x[0] === 'channex_invalidate')[1];
  assert.deepEqual([sent.p_kind, sent.p_target, sent.p_from, sent.p_to], ['availability', 'DLX', '2027-01-05', '2027-01-05']);
});

test('the channel manager not answering keeps the last result and is not an alarm until two days have passed', async () => {
  const w = world(() => 1, () => false);
  await checkNow(w.sb, 'O', Object.assign({ now: NOW }, w.opts));
  const down = Object.assign({}, w.opts, { request: async () => { throw new Error('timeout'); } });
  const v = await checkNow(w.sb, 'O', Object.assign({ now: NOW + 86400000 }, down));
  assert.equal(nightItems(v, NOW + 86400000)[0].status, 'ok');
  assert.equal(nightItems(v, NOW + 3 * 86400000)[0].status, 'warn');
});
