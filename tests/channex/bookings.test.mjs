/* Bookings inbound, the pure parts (api/_lib/channex-bookings.js): revision -> bookings, merging a modification,
 * double-booking detection, card data stripped, ids and codes in the app's formats, webhook authentication.
 *
 *   node --test tests/channex/bookings.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  revisionToBookings, mergeBooking, detectConflicts, channelOf, stripRevision, revisionAttrs, newBookingFields,
  newBookingId, newDoorCode, newGuestToken, utcIso, myt, CHANNEL_KEYS, revisionNights, pinListing, keepOnListingUnit, bookingPaymentCharge
} from '../../api/_lib/channex-bookings.js';
import { authentic, eventRow } from '../../api/channex-webhook.js';
import { signature } from '../../api/_lib/channex.js';

const RT_T = '11111111-1111-4111-8111-111111111111';
const RT_D = '22222222-2222-4222-8222-222222222222';
const RP_T = '33333333-3333-4333-8333-333333333333';
const ctx = (extra) => Object.assign({
  roomTypes: new Map([[RT_T, 'UT-T'], [RT_D, 'UT-D']]),
  ratePlans: new Map([[RP_T, 'RP-TB']]),
  checkTimes: (t) => (t ? { checkInTime: '14:00', checkOutTime: '12:00' } : {}),
  newId: (i) => 'BK-NEW' + i,
  now: Date.parse('2026-10-15T04:00:00Z')
}, extra || {});

function rev(over) {
  return Object.assign({
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    booking_id: 'bbbbbbbb-0000-4000-8000-000000000001',
    property_id: 'cccccccc-0000-4000-8000-000000000001',
    unique_id: 'BDC-9996013801', ota_reservation_code: '9996013801', ota_name: 'Booking.com', status: 'new',
    arrival_date: '2026-11-20', departure_date: '2026-11-23', arrival_hour: '10:00',
    amount: '330.00', currency: 'MYR', ota_commission: '45.00', payment_collect: 'ota',
    inserted_at: '2026-10-14T23:30:00.123456', notes: 'Late arrival, high floor please',
    customer: { name: 'Anna', surname: 'Smith', mail: 'anna@example.com', phone: '+44 7700 900123', country: 'GB' },
    guarantee: { card_number: '411111******1111', card_type: 'VI', cardholder_name: 'ANNA SMITH', cvv: '***', expiration_date: '12/2029' },
    services: [{ name: 'Cleaning fee', type: 'cleaning', total_price: '30.00' }],
    rooms: [{
      checkin_date: '2026-11-20', checkout_date: '2026-11-23', room_type_id: RT_T, rate_plan_id: RP_T, amount: '300.00',
      days: { '2026-11-20': '100.00', '2026-11-21': '100.00', '2026-11-22': '100.00' },
      occupancy: { adults: 2, children: 1, infants: 0 },
      taxes: [{ name: 'Tourism tax', type: 'tourism_tax', total_price: '30.00' }, { name: 'VAT', total_price: '5.00' }]
    }]
  }, over || {});
}

test('revisionToBookings: one booking with the plan\'s field mapping', () => {
  const { bookings, problems } = revisionToBookings(rev(), ctx());
  assert.deepEqual(problems, []);
  assert.equal(bookings.length, 1);
  const b = bookings[0];
  assert.equal(b.id, 'BK-NEW0');
  assert.equal(b.unitTypeId, 'UT-T'); assert.equal(b.ratePlanId, 'RP-TB'); assert.equal(b.propertyId, null);
  assert.equal(b.channel, 'booking'); assert.equal(b.otaName, 'Booking.com'); assert.equal(b.reservationCode, '9996013801');
  assert.deepEqual(b.channex, { bookingId: rev().booking_id, revisionId: rev().id, uniqueId: 'BDC-9996013801', propertyId: rev().property_id, room: 0 });
  assert.deepEqual(b.guest, { name: 'Anna Smith', email: 'anna@example.com', phone: '+44 7700 900123', country: 'UK', countryName: 'United Kingdom', foreign: true });
  assert.equal(b.guests, 3);
  assert.equal(b.checkIn, '2026-11-20'); assert.equal(b.checkOut, '2026-11-23'); assert.equal(b.nights, 3);
  assert.equal(b.checkInTime, '14:00', 'the building time, not the OTA arrival estimate'); assert.equal(b.arrivalHour, '10:00');
  assert.equal(b.checkOutTime, '12:00');
  assert.equal(b.createdAt, '2026-10-15T07:30', 'first revision time in Malaysia');
  assert.equal(b.sameDay, false);
  assert.equal(b.accommodation, 300); assert.equal(b.nightly, 100);
  assert.equal(b.cleaningFee, 30); assert.equal(b.tourismTax, 30);
  assert.equal(b.total, 330); assert.equal(b.revenue, 330);
  assert.equal(b.platformFee, 45); assert.equal(b.feeEstimated, undefined);
  assert.equal(b.payout, 285); assert.equal(b.paidAt, '2026-10-15'); assert.equal(b.payMethod, 'Paid via Booking.com');
  assert.equal(b.status, 'confirmed'); assert.equal(b.otaNotes, 'Late arrival, high floor please');
  assert.equal(b.currency, undefined, 'MYR is not written');
  assert.equal(b.groupRef, undefined);
  assert.ok(!JSON.stringify(b).includes('4111'), 'no card data on the booking');
  assert.ok(!('notes' in b), 'staff notes are not channel data');
});

test('revisionToBookings: several rooms share a groupRef and split the amounts; unmapped room and rate are problems', () => {
  const r = rev({
    amount: '500.00', ota_commission: '50.00', currency: 'USD', payment_collect: 'property', services: [],
    rooms: [
      { checkin_date: '2026-11-20', checkout_date: '2026-11-22', room_type_id: RT_T, rate_plan_id: RP_T, amount: '200.00', occupancy: { adults: 1 } },
      { checkin_date: '2026-11-20', checkout_date: '2026-11-22', room_type_id: '99999999-9999-4999-8999-999999999999', rate_plan_id: null, amount: '300.00', occupancy: { adults: 2 } }
    ]
  });
  const { bookings, problems } = revisionToBookings(r, ctx({ recordIds: ['BK-OLD'] }));
  assert.deepEqual(bookings.map((b) => b.id), ['BK-OLD', 'BK-NEW1']);
  assert.equal(bookings[0].groupRef, bookings[1].groupRef);
  assert.match(bookings[0].groupRef, /^CX-BBBBBBBB$/);
  assert.deepEqual(bookings.map((b) => [b.total, b.platformFee, b.payout, b.currency, b.guests]), [[200, 20, 180, 'USD', 1], [300, 30, 270, 'USD', 2]]);
  assert.equal(bookings[0].paidAt, undefined, 'collected by the property: not paid yet');
  assert.equal(bookings[1].unitTypeId, null);
  assert.deepEqual(problems.map((p) => [p.kind, p.room]), [['unmapped_room', 1], ['unmapped_rate', 1]]);
});

test('revisionToBookings: Booking.com payment charge comes off the payout with the commission', () => {
  const room = Object.assign({}, rev().rooms[0], { amount: '363.20', days: { '2026-11-20': '168.15', '2026-11-21': '168.15' }, taxes: [{ name: 'VAT (8%)', total_price: '26.90' }] });
  const pay = (over) => rev(Object.assign({ amount: '363.20', ota_commission: '77.35', services: [], rooms: [room],
    notes: '** THIS RESERVATION HAS BEEN PRE-PAID **\nBOOKING NOTE : Payment charge is MYR 9.15264\nHello', meta: { payment_charge: '915' } }, over || {}));
  const one = (over) => revisionToBookings(pay(over), ctx()).bookings[0];
  const b = one();
  assert.equal(b.total, 363.2); assert.equal(b.platformFee, 86.5); assert.equal(b.payout, 276.7); assert.equal(b.feeEstimated, undefined);
  assert.equal(one({ notes: null }).platformFee, 86.5, 'from meta, in cents');
  assert.equal(one({ meta: {} }).platformFee, 86.5, 'from the note');
  // no charge: not in the booking, zero, the guest pays at the property, another site, or not a believable figure
  for (const over of [{ notes: null, meta: {} }, { notes: null, meta: { payment_charge: 0 } }, { payment_collect: 'property' }, { notes: null, meta: { payment_charge: '36320' } }]) {
    assert.equal(one(over).platformFee, 77.35); assert.equal(one(over).payout, 285.85);
  }
  assert.equal(one({ unique_id: 'EXP-1', ota_name: 'Expedia' }).platformFee, 77.35);
  assert.equal(bookingPaymentCharge({ amount: '5000', currency: 'MYR', notes: 'Payment charge is MYR 1,026.50' }), 0, 'over a fifth of the total');
  assert.equal(bookingPaymentCharge({ amount: '50000', currency: 'MYR', notes: 'Payment charge is MYR 1,026.50' }), 1026.5);
  // several rooms: split like the commission
  const half = (n) => Object.assign({}, room, { amount: n });
  const two = revisionToBookings(pay({ rooms: [half('90.80'), half('272.40')] }), ctx()).bookings;
  assert.deepEqual(two.map((x) => x.platformFee), [21.63, 64.87]);
  assert.equal(Math.round((two[0].platformFee + two[1].platformFee) * 100) / 100, 86.5);
});

test('revisionToBookings: cancelled status, estimated fee without ota_commission, channel from prefix or name', () => {
  const b = revisionToBookings(rev({ status: 'cancelled', ota_commission: null, unique_id: 'EXP-1', ota_name: 'Expedia' }), ctx()).bookings[0];
  assert.equal(b.status, 'cancelled'); assert.equal(b.cancelledAt, '2026-10-15');
  assert.equal(b.channel, 'expedia'); assert.equal(b.feeEstimated, true); assert.equal(b.platformFee, 54);
  assert.equal(channelOf({ unique_id: 'ABB-x' }), 'airbnb');
  assert.equal(channelOf({ unique_id: 'VRBO-x', ota_name: 'Vrbo' }), 'vrbo');
  assert.equal(channelOf({ ota_name: 'HomeAway' }), 'vrbo');
  assert.equal(channelOf({ ota_name: 'Hostelworld' }), 'other');
  assert.equal(channelOf({ unique_id: 'AGO-x' }), 'agoda');
  assert.equal(channelOf({ unique_id: 'CTP-x' }), 'trip');
  assert.equal(channelOf({ unique_id: 'XYZ-1', ota_name: 'Trip.com' }), 'trip');
  assert.equal(channelOf({ unique_id: 'OSA-1', ota_name: 'Hostelworld' }), 'other');
});

test('revisionToBookings: Agoda sends the net it pays, so the guest price comes from refsell_amt and the fee is the difference', () => {
  const room = { checkin_date: '2026-12-28', checkout_date: '2026-12-30', room_type_id: RT_T, rate_plan_id: RP_T, amount: '484.06',
    days: { '2026-12-28': '242.03', '2026-12-29': '242.03' }, occupancy: { adults: 1 },
    meta: { refsell_amt: 59292, net_inclusive_amt: 48406 } };
  const b = revisionToBookings(rev({ unique_id: 'AGO-1790172277', ota_name: 'Agoda', ota_commission: null, amount: '484.06', services: [], rooms: [room] }), ctx()).bookings[0];
  assert.equal(b.channel, 'agoda');
  assert.equal(b.payout, 484.06); assert.equal(b.total, 592.92); assert.equal(b.platformFee, 108.86);
  assert.equal(b.accommodation, 592.92); assert.equal(b.nightly, 296); assert.equal(b.feeEstimated, undefined);
  // without the Agoda price fields the fee is still an estimate on the amount
  const e = revisionToBookings(rev({ unique_id: 'AGO-2', ota_name: 'Agoda', ota_commission: null, amount: '484.06', services: [], rooms: [Object.assign({}, room, { meta: {} })] }), ctx()).bookings[0];
  assert.equal(e.total, 484.06); assert.equal(e.feeEstimated, true);
});

test('revisionToBookings: Trip.com prepaid sends its net rate, so the amount is the payout and the guest price and deductions are worked back', () => {
  const room = { checkin_date: '2026-12-08', checkout_date: '2026-12-09', room_type_id: RT_T, rate_plan_id: RP_T, amount: '157.16',
    days: { '2026-12-08': '157.16' }, occupancy: { adults: 4 } };
  const b = revisionToBookings(rev({ unique_id: 'CTP-1', ota_name: 'CTrip', ota_commission: null, payment_collect: 'ota', amount: '157.16', services: [], rooms: [room] }), ctx()).bookings[0];
  assert.equal(b.channel, 'trip');
  // usual Trip.com deductions: 13% commission, Traffic Boost 10% of the rest, 15.2% tax on the commission -> keeps 76.32%
  assert.equal(b.payout, 157.16); assert.equal(b.total, 205.91); assert.equal(b.platformFee, 48.75); assert.equal(b.accommodation, 205.91);
  assert.equal(b.netRate, true); assert.equal(b.feeEstimated, true);
  // the workspace's own Trip.com fees from Net Rates win
  const own = { sites: { trip: { commission: 15, tax: 0, discounts: [] } } };
  const o = revisionToBookings(rev({ unique_id: 'CTP-3', ota_name: 'CTrip', ota_commission: null, payment_collect: 'ota', amount: '157.16', services: [], rooms: [room] }), ctx({ netFees: own })).bookings[0];
  assert.equal(o.total, 184.89); assert.equal(o.platformFee, 27.73); assert.equal(o.payout, 157.16);
  // paid at the property: Trip.com invoices its deductions afterwards, so they still come off
  const p = revisionToBookings(rev({ unique_id: 'CTP-2', ota_name: 'CTrip', ota_commission: null, payment_collect: 'property', amount: '157.16', services: [], rooms: [room] }), ctx()).bookings[0];
  assert.equal(p.total, 157.16); assert.equal(p.platformFee, 37); assert.equal(p.payout, 120.16); assert.equal(p.netRate, undefined);
});

test('revisionToBookings: Airbnb sends the host earnings with its host fee as ota_commission, so the amount is the payout', () => {
  // A real Airbnb stay: 2 nights RM814 less a RM20.35 adjustment, RM45 cleaning, host fee RM140.39, host earns RM698.26
  const room = { checkin_date: '2026-11-06', checkout_date: '2026-11-08', room_type_id: RT_T, rate_plan_id: RP_T, amount: '698.26',
    days: { '2026-11-06': '326.63', '2026-11-07': '326.63' }, occupancy: { adults: 4 } };
  const b = revisionToBookings(rev({ unique_id: 'ABB-HM0000TEST', ota_name: 'AirBNB', ota_commission: '140.39', payment_collect: 'ota', amount: '698.26',
    services: [{ name: 'Cleaning fee', type: 'cleaning', total_price: '45.00' }], rooms: [room] }), ctx()).bookings[0];
  assert.equal(b.channel, 'airbnb');
  assert.equal(b.payout, 698.26); assert.equal(b.platformFee, 140.39); assert.equal(b.total, 838.65);
  assert.equal(b.accommodation, 793.65); assert.equal(b.revenue, 838.65); assert.equal(b.cleaningFee, 45);
  // collected at the property: unchanged
  const p = revisionToBookings(rev({ unique_id: 'ABB-X', ota_name: 'AirBNB', ota_commission: '140.39', payment_collect: 'property', amount: '698.26', services: [], rooms: [room] }), ctx()).bookings[0];
  assert.equal(p.total, 698.26); assert.equal(p.payout, 557.87);
});

test('stripRevision and revisionAttrs: no card data kept; API shape unwrapped', () => {
  const s = stripRevision(rev());
  assert.equal(s.guarantee, undefined);
  assert.ok(!JSON.stringify(s).includes('411111'));
  assert.equal(rev().guarantee.card_type, 'VI', 'the input is not changed');
  const a = revisionAttrs({ type: 'booking_revision', id: 'x1', attributes: { status: 'new' } });
  assert.deepEqual(a, { status: 'new', id: 'x1' });
});

test('newBookingFields: door code and guest token like O.bookingDefaults, held code, ID not verified', () => {
  const b = newBookingFields({ id: 'BK-1', status: 'confirmed' });
  assert.match(b.doorCode, /^[1-9]\d{3}$/);
  assert.match(b.guestToken, /^g[A-Za-z0-9_-]{22}$/);
  assert.equal(b.codeStatus, 'held'); assert.equal(b.idVerified, false); assert.equal(b.notes, '');
  assert.equal(newBookingFields({ status: 'cancelled' }).codeStatus, 'cancelled');
  assert.match(newBookingId(), /^BK-[0-9A-Z]{12,}$/);
  const codes = new Set(Array.from({ length: 200 }, newDoorCode));
  assert.ok(codes.size > 100 && [...codes].every((c) => +c >= 1000 && +c <= 9999));
  assert.notEqual(newGuestToken(), newGuestToken());
});

test('mergeBooking: a modification overwrites channel keys only and keeps unit, codes, staff notes and invoices', () => {
  const first = newBookingFields(revisionToBookings(rev(), ctx()).bookings[0]);
  const existing = Object.assign({}, first, {
    propertyId: 'T-03', assignment: { how: 'manual', by: 's1', at: '2026-10-15T09:00', locked: true }, notes: 'VIP', invoiceNo: 'INV-2026-1201',
    idVerified: true, codeStatus: 'scheduled', checkInTime: '12:00', guest: Object.assign({}, first.guest, { idNumber: 'P123' }), currency: 'USD'
  });
  const mod = revisionToBookings(rev({ id: 'aaaaaaaa-0000-4000-8000-000000000002', status: 'modified', rooms: [Object.assign({}, rev().rooms[0], { checkin_date: '2026-11-21', checkout_date: '2026-11-25', days: { '2026-11-21': '120', '2026-11-22': '120', '2026-11-23': '120', '2026-11-24': '120' } })], customer: { name: 'Anna', surname: 'Smith-Jones', phone: '' } }), ctx({ recordIds: [existing.id] })).bookings[0];
  const m = mergeBooking(existing, mod);
  assert.equal(m.id, existing.id);
  assert.equal(m.checkIn, '2026-11-21'); assert.equal(m.checkOut, '2026-11-25'); assert.equal(m.nights, 4); assert.equal(m.accommodation, 480);
  assert.equal(m.propertyId, 'T-03'); assert.deepEqual(m.assignment, existing.assignment);
  assert.equal(m.doorCode, existing.doorCode); assert.equal(m.guestToken, existing.guestToken);
  assert.equal(m.notes, 'VIP'); assert.equal(m.invoiceNo, 'INV-2026-1201'); assert.equal(m.idVerified, true); assert.equal(m.codeStatus, 'scheduled');
  assert.equal(m.checkInTime, '12:00', 'a time staff agreed stays');
  assert.equal(m.guest.name, 'Anna Smith-Jones'); assert.equal(m.guest.phone, '+44 7700 900123', 'empty values do not wipe'); assert.equal(m.guest.idNumber, 'P123');
  assert.equal(m.currency, undefined, 'back to MYR');
  assert.equal(m.channex.revisionId, 'aaaaaaaa-0000-4000-8000-000000000002');
  assert.equal(m.status, 'confirmed'); assert.equal(m._typeChanged, undefined);
  for (const k of CHANNEL_KEYS) assert.ok(!['propertyId', 'doorCode', 'guestToken', 'notes', 'assignment', 'invoiceNo', 'idVerified', 'codeStatus'].includes(k));
});

test('mergeBooking: status moves only between live and cancelled; a changed type asks for a fresh unit', () => {
  const base = { id: 'B1', status: 'checked_in', codeStatus: 'sent', unitTypeId: 'UT-T', propertyId: 'T-01', createdAt: '2026-10-01T10:00', checkIn: '2026-10-14' };
  assert.equal(mergeBooking(base, { status: 'confirmed', unitTypeId: 'UT-T', checkIn: '2026-10-14' }).status, 'checked_in');
  const c = mergeBooking(base, { status: 'cancelled', cancelledAt: '2026-10-15', unitTypeId: 'UT-T' });
  assert.equal(c.status, 'cancelled'); assert.equal(c.cancelledAt, '2026-10-15'); assert.equal(c.codeStatus, 'cancelled');
  const again = mergeBooking(c, { status: 'cancelled', cancelledAt: '2026-10-20', unitTypeId: 'UT-T' });
  assert.equal(again.cancelledAt, '2026-10-15', 'first cancellation date kept');
  const back = mergeBooking(c, { status: 'confirmed', unitTypeId: 'UT-T' });
  assert.equal(back.status, 'confirmed'); assert.equal(back.cancelledAt, undefined); assert.equal(back.codeStatus, 'held');
  assert.equal(mergeBooking({ id: 'B2', status: 'confirmed', unitTypeId: 'UT-T' }, { status: 'confirmed', unitTypeId: 'UT-D' })._typeChanged, true);
  assert.equal(mergeBooking({ id: 'B2', status: 'confirmed', unitTypeId: 'UT-T', assignment: { locked: true } }, { status: 'confirmed', unitTypeId: 'UT-D' })._typeChanged, undefined);
  assert.deepEqual(mergeBooking(null, { id: 'x', status: 'confirmed' }), { id: 'x', status: 'confirmed' });
});

test('detectConflicts: same unit, oversold type, cancelled bookings and blocks', () => {
  const units = [{ id: 'T-1', unitTypeId: 'UT-T' }, { id: 'T-2', unitTypeId: 'UT-T' }, { id: 'D-1', unitTypeId: 'UT-D' }];
  const bk = (id, propertyId, checkIn, checkOut, extra) => Object.assign({ id, unitTypeId: propertyId && propertyId.startsWith('D') ? 'UT-D' : 'UT-T', propertyId, checkIn, checkOut, status: 'confirmed' }, extra || {});
  const a = bk('A', 'T-1', '2026-11-20', '2026-11-23');
  const b = bk('B', 'T-2', '2026-11-21', '2026-11-22');
  const n = bk('N', null, '2026-11-21', '2026-11-24');
  // two units, three bookings on the 21st: oversold
  let r = detectConflicts(n, { units, bookings: [a, b, n] });
  assert.equal(r.double, true); assert.deepEqual(r.with, ['A', 'B']); assert.deepEqual(r.nights, ['2026-11-21']); assert.equal(r.sameUnit, false);
  // fits once B is cancelled
  r = detectConflicts(n, { units, bookings: [a, Object.assign({}, b, { status: 'cancelled' }), n] });
  assert.equal(r.double, false);
  // a locked booking left on a unit someone else holds
  const l = bk('L', 'T-1', '2026-11-22', '2026-11-24', { assignment: { locked: true } });
  r = detectConflicts(l, { units, bookings: [a, l] });
  assert.equal(r.double, true); assert.equal(r.sameUnit, true); assert.deepEqual(r.with, ['A']);
  // a block takes a unit away
  r = detectConflicts(bk('M', null, '2026-11-21', '2026-11-22'), { units, bookings: [a], blocks: [{ propertyId: 'T-2', start: '2026-11-21', end: '2026-11-22' }] });
  assert.equal(r.double, true); assert.deepEqual(r.with, ['A']);
  // other types and cancelled bookings never conflict
  assert.equal(detectConflicts(bk('D', 'D-1', '2026-11-20', '2026-11-23'), { units, bookings: [a, b] }).double, false);
  assert.equal(detectConflicts(Object.assign({}, n, { status: 'cancelled' }), { units, bookings: [a, b] }).double, false);
});

test('times: Channex UTC timestamps without a zone, Malaysia local time', () => {
  assert.equal(utcIso('2019-04-23T10:03:29.335485'), '2019-04-23T10:03:29.335Z');
  assert.equal(utcIso('2019-04-23T10:03:29Z'), '2019-04-23T10:03:29.000Z');
  assert.equal(utcIso('nonsense'), null);
  assert.equal(myt(Date.parse('2026-10-15T17:30:00Z')), '2026-10-16T01:30');
});

test('webhook: signature, token fallback, nothing configured', () => {
  const raw = Buffer.from(JSON.stringify({ event: 'booking', payload: { revision_id: rev().id } }));
  const now = Date.now();
  const ts = String(Math.floor(now / 1000));
  const req = (h) => ({ headers: h });
  const cfg = { webhookSecret: 'sekret', webhookToken: '' };
  assert.equal(authentic(req({ 'x-hmac-timestamp': ts, 'x-hmac-signature-256': signature('sekret', ts, raw) }), raw, cfg, now), true);
  assert.equal(authentic(req({ 'x-hmac-timestamp': ts, 'x-hmac-signature-256': signature('other', ts, raw) }), raw, cfg, now), false);
  assert.equal(authentic(req({ 'x-hmac-timestamp': String(+ts - 600), 'x-hmac-signature-256': signature('sekret', String(+ts - 600), raw) }), raw, cfg, now), false, 'old timestamp');
  assert.equal(authentic(req({ 'x-hmac-timestamp': ts, 'x-hmac-signature-256': signature('sekret', ts, raw) }), Buffer.concat([raw, Buffer.from(' ')]), cfg, now), false, 'body changed');
  const tok = { webhookSecret: '', webhookToken: 'tok-123456' };
  assert.equal(authentic(req({ 'x-orbique-webhook-token': 'tok-123456' }), raw, tok, now), true);
  assert.equal(authentic(req({ 'x-orbique-webhook-token': 'tok-12345' }), raw, tok, now), false);
  assert.equal(authentic(req({}), raw, { webhookSecret: '', webhookToken: '' }, now), false);
  const row = eventRow({ event: 'booking', property_id: 'not-a-uuid', payload: { revision_id: rev().id, booking_id: rev().booking_id, property_id: rev().property_id } }, 'h');
  assert.deepEqual([row.event, row.channex_property_id, row.revision_id, row.booking_id], ['booking', rev().property_id, rev().id, rev().booking_id]);
});

test('revisionNights: old and new nights of the type sold and the unit\'s type, mapped types only, merged', () => {
  const units = [{ id: 'T-01', unitTypeId: 'UT-T' }, { id: 'D-01', unitTypeId: 'UT-D' }, { id: 'X-01', unitTypeId: 'UT-X' }];
  const mapped = new Set(['UT-T', 'UT-D']);
  // a new booking: its nights (check-out exclusive)
  assert.deepEqual(revisionNights([], [{ unitTypeId: 'UT-T', propertyId: 'T-01', checkIn: '2026-11-21', checkOut: '2026-11-23' }], units, mapped),
    [{ target_id: 'UT-T', date_from: '2026-11-21', date_to: '2026-11-22' }]);
  // a modification that moves the stay: old and new nights, joined when they touch
  assert.deepEqual(revisionNights([{ unitTypeId: 'UT-T', checkIn: '2026-11-21', checkOut: '2026-11-23' }], [{ unitTypeId: 'UT-T', checkIn: '2026-11-23', checkOut: '2026-11-25' }], units, mapped),
    [{ target_id: 'UT-T', date_from: '2026-11-21', date_to: '2026-11-24' }]);
  // apart: two ranges; a cancellation still frees (and so invalidates) the old nights
  assert.deepEqual(revisionNights([{ unitTypeId: 'UT-T', checkIn: '2026-11-01', checkOut: '2026-11-02' }], [{ unitTypeId: 'UT-T', status: 'cancelled', checkIn: '2026-11-10', checkOut: '2026-11-11' }], units, mapped),
    [{ target_id: 'UT-T', date_from: '2026-11-01', date_to: '2026-11-01' }, { target_id: 'UT-T', date_from: '2026-11-10', date_to: '2026-11-10' }]);
  // a booking of one type placed on a unit of another counts for both; unmapped types and bad dates are left out
  assert.deepEqual(revisionNights([], [{ unitTypeId: 'UT-T', propertyId: 'D-01', checkIn: '2026-11-05', checkOut: '2026-11-06' }, { unitTypeId: 'UT-X', propertyId: 'X-01', checkIn: '2026-11-05', checkOut: '2026-11-06' }, { unitTypeId: 'UT-T', checkIn: '2026-11-06', checkOut: '2026-11-06' }], units, mapped),
    [{ target_id: 'UT-D', date_from: '2026-11-05', date_to: '2026-11-05' }, { target_id: 'UT-T', date_from: '2026-11-05', date_to: '2026-11-05' }]);
});

test('a booking on a single-unit listing is filed under the real type and pinned, locked, to that unit', () => {
  const ctx = {
    types: [{ id: 'UT-P', name: 'Premium' }, { id: 'LT-1', name: 'Premium · 26-3A', listingOf: 'P-1' }],
    units: [{ id: 'P-1', unitTypeId: 'UT-P' }, { id: 'P-2', unitTypeId: 'UT-P' }]
  };
  const inc = { id: 'B1', unitTypeId: 'LT-1', propertyId: null, status: 'confirmed', checkIn: '2026-11-10', checkOut: '2026-11-12' };
  assert.equal(pinListing(inc, ctx), true);
  assert.equal(inc.unitTypeId, 'UT-P');
  assert.equal(inc.listingTypeId, 'LT-1');
  const b = newBookingFields(inc);
  b.needsUnit = true;
  keepOnListingUnit(b, inc, '2026-11-01T10:00');
  assert.equal(b.propertyId, 'P-1');
  assert.deepEqual(b.assignment, { how: 'channel', by: 'system', at: '2026-11-01T10:00', locked: true });
  assert.equal(b.needsUnit, undefined);
  assert.equal(b.listingUnitId, undefined);

  // a modification: staff moved it meanwhile; the channel's unit wins again, and listingTypeId is a channel key
  const inc2 = { id: 'B1', unitTypeId: 'LT-1', propertyId: null, status: 'confirmed', checkIn: '2026-11-11', checkOut: '2026-11-13' };
  pinListing(inc2, ctx);
  const m = mergeBooking(Object.assign({}, b, { propertyId: 'P-2' }), inc2);
  keepOnListingUnit(m, inc2, '2026-11-02T09:00');
  assert.equal(m.propertyId, 'P-1');
  assert.equal(m.unitTypeId, 'UT-P');
  assert.equal(m.listingTypeId, 'LT-1');
  assert.equal(m._typeChanged, undefined);

  // an ordinary type is left alone
  const plain = { id: 'B2', unitTypeId: 'UT-P', propertyId: null };
  assert.equal(pinListing(plain, ctx), false);
  assert.deepEqual(plain, { id: 'B2', unitTypeId: 'UT-P', propertyId: null });
  const keep = { id: 'B2', unitTypeId: 'UT-P', propertyId: 'P-2', assignment: { how: 'auto', locked: false } };
  keepOnListingUnit(keep, plain, 'x');
  assert.equal(keep.propertyId, 'P-2');
});

test('revisionNights: a listing booking forgets the nights of its listing type too', () => {
  const units = [{ id: 'P-1', unitTypeId: 'UT-P' }];
  const out = revisionNights([], [{ unitTypeId: 'UT-P', listingTypeId: 'LT-1', propertyId: 'P-1', checkIn: '2026-11-10', checkOut: '2026-11-12' }], units, new Set(['UT-P', 'LT-1']));
  assert.deepEqual(out.map((r) => r.target_id).sort(), ['LT-1', 'UT-P']);
});

test('Vrbo USD booking: stay only, 12% fee, converted to RM with the original kept', async () => {
  const { revisionToBookings } = await import('../../api/_lib/channex-bookings.js');
  const rev = {
    id: 'r1', booking_id: 'b1', ota_name: 'VRBO', unique_id: 'VRB-HA-X', currency: 'USD', amount: '74.43', payment_collect: 'ota', ota_commission: null,
    arrival_date: '2026-11-24', departure_date: '2026-11-25',
    rooms: [{ days: { '2026-11-24': '60.00' }, amount: '74.43', checkin_date: '2026-11-24', checkout_date: '2026-11-25', occupancy: { adults: 2 },
      services: [{ name: 'Lodging taxes we remit', excluded: true, total_price: '2.43' }, { name: 'Guest service fee', excluded: true, total_price: '12.00' }] }]
  };
  const now = Date.parse('2026-11-21T12:00:00Z');
  const fx = { v: { base: 'MYR', rates: { USD: 0.25 }, at: '2026-11-20T19:00:00Z' } };
  const [b] = revisionToBookings(rev, { now, fx }).bookings;
  assert.equal(b.total, 240);
  assert.equal(b.platformFee, 28.8);
  assert.equal(b.payout, 211.2);
  assert.equal(b.currency, undefined);
  assert.equal(b.fxOriginal.total, 60);
  assert.equal(b.fxOriginal.payout, 52.8);
  assert.match(b.otaNotes, /USD 60\.00 booking, est\. payout USD 52\.80/);
  // no exchange rate: amounts stay as sent and are labelled
  const [c] = revisionToBookings(rev, { now }).bookings;
  assert.equal(c.total, 60);
  assert.equal(c.currency, 'USD');
});
