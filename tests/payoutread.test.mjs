/* Payout matching: reading pasted statements and finding the stays (api/_lib/shared/payoutread.cjs). Made-up lines.
 *
 *   node --test tests/payoutread.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import R from '../api/_lib/shared/payoutread.cjs';
const today = '2027-03-10', S = (id, site, cin, out, amount) => ({ id, site, in: cin, out, due: out, amount });
const refs = { HMABCDEF12: { id: 'a1', site: 'airbnb' }, HMABCDEF34: { id: 'a2', site: 'airbnb' }, 1234567890: { id: 'b1', site: 'booking' }, 1234567891: { id: 'b2', site: 'booking' } };

test('dates and amounts in the ways banks and sites write them', () => {
  const D = (s, o) => (R.dateAt(s, o || 'dmy', today) || {}).iso;
  assert.equal(D('2027-03-04'), '2027-03-04'); assert.equal(D('04/03/2027'), '2027-03-04'); assert.equal(D('03/04/2027', 'mdy'), '2027-03-04'); assert.equal(D('4 Mar 2027'), '2027-03-04'); assert.equal(D('Mar 4, 2027'), '2027-03-04');
  assert.equal(D('04MAR27'), '2027-03-04'); assert.equal(D('28 DEC'), '2026-12-28'); /* no year: not in the future */ assert.equal(D('31/02/2027'), undefined); assert.equal(D('Total 45'), undefined);
  assert.equal(R.amountOf('RM 1,234.50'), 1234.5); assert.equal(R.amountOf('(12.00)'), -12); assert.equal(R.amountOf('1,200.00 DR'), -1200); assert.equal(R.amountOf('1,200.00 CR'), 1200); assert.equal(R.amountOf('-RM5'), -5); assert.equal(R.amountOf('AB12'), null);
});

test('a bank CSV: only money in from booking sites, account numbers left out', () => {
  const r = R.read('Transaction Date,Description,Withdrawal,Deposit,Balance\n02/03/2027,"AIRBNB PAYMENTS 9988776655",,"1,500.00","5,000.00"\n03/03/2027,OFFICE RENT,1900.00,,3100.00\n04/03/2027,INWARD CTRIP.COM INTL,,820.40,3920.40\n05/03/2027,A CUSTOMER,,100.00,4020.40', { today, refs: {} });
  assert.deepEqual(r.rows.map((x) => [x.date, x.site, x.amount]), [['2027-03-02', 'airbnb', 1500], ['2027-03-04', 'trip', 820.4]]); assert.equal(r.other, 2); assert.ok(!/\d{5}/.test(r.rows[0].desc)); assert.equal(r.unsureOrder, true);
});

test('text copied from a bank PDF: money out is seen from the balance', () => {
  const r = R.read('Statement of account\n01 MAR Balance b/f 4,000.00\n02 MAR 02 MAR AGODA COMPANY PTE\n  inward transfer 600.00 4,600.00\n03 MAR BOOKING.COM COMMISSION 200.00 4,400.00\n05 MAR BOOKING.COM BV 350.00 4,750.00', { today, refs: {} });
  assert.deepEqual(r.rows.map((x) => [x.date, x.site, x.amount]), [['2027-03-02', 'agoda', 600], ['2027-03-05', 'booking', 350]]); assert.equal(r.minus, 1);
});

test('a site file: stays under the payout line above them, by booking number', () => {
  const r = R.read('Date,Type,Confirmation code,Nights,Currency,Amount,Paid out,Service fee,Gross earnings\n03/14/2026,Payout,,,MYR,,900.00,,\n03/14/2026,Reservation,HMABCDEF12,2,MYR,400.00,,60.00,460.00\n03/14/2026,Reservation,HMABCDEF34,3,MYR,500.00,,75.00,575.00', { today, refs, cur: 'MYR', site: 'airbnb' });
  assert.equal(r.order, 'mdy'); assert.equal(r.rows.length, 1); assert.equal(r.rows[0].amount, 900); assert.deepEqual(r.rows[0].stays, [{ id: 'a1', amount: 400 }, { id: 'a2', amount: 500 }]);
});

test('a site file without payout lines: stays paid on one day are one payout, adjustments included, other currencies left out', () => {
  const r = R.read('Reference number\tCheck-in\tCheck-out\tGross amount\tCommission\tNet amount\tCurrency\tPayout date\n1234567890\t2027-02-01\t2027-02-03\t500.00\t90.00\t410.00\tMYR\t2027-03-05\n1234567891\t2027-02-04\t2027-02-05\t200.00\t36.00\t164.00\tMYR\t2027-03-05\n1234567891\t2027-02-04\t2027-02-05\t0\t0\t-14.00\tMYR\t2027-03-05\n1234567890\t2027-02-01\t2027-02-03\t99.00\t9.00\t90.00\tUSD\t2027-03-06', { today, refs, cur: 'MYR' });
  assert.equal(r.rows.length, 1); assert.equal(r.rows[0].amount, 560); assert.equal(r.rows[0].date, '2027-03-05'); assert.deepEqual(r.rows[0].stays, [{ id: 'b1', amount: 410 }, { id: 'b2', amount: 150 }]); assert.equal(r.wrongCur, 1);
  assert.equal(R.read('Reference number,Payout date,Gross amount,Net amount\n1234567890,2027-03-05,500,410', { today, refs, col: 2 }).rows[0].amount, 500); /* the person picked another column */
});

test('finding the stays: one, several in a row, a few apart, and nothing', () => {
  const st = [S('x1', 'trip', '2027-02-01', '2027-02-03', 300), S('x2', 'trip', '2027-02-04', '2027-02-06', 412.5), S('x3', 'trip', '2027-02-08', '2027-02-09', 150.25), S('x4', 'trip', '2027-02-20', '2027-02-22', 611), S('y1', 'agoda', '2027-02-01', '2027-02-02', 300)];
  const G = (site, amount, date) => { const g = R.suggest({ site, date: date || '2027-03-01', amount }, st); return [g.ids.slice().sort().join(), g.how]; };
  assert.deepEqual(G('trip', 300), ['x1', 'fit']); assert.deepEqual(G('trip', 862.75), ['x1,x2,x3', 'fit']); assert.deepEqual(G('trip', 911), ['x1,x4', 'check']); assert.deepEqual(G('trip', 290), ['x1', 'check']); /* 3% less: ask */
  assert.deepEqual(G('trip', 1), ['', 'none']); assert.deepEqual(G('trip', 611, '2027-02-10'), ['', 'none']); /* the stay has not started */
  assert.equal(R.suggest({ site: 'trip', date: '2027-03-01', amount: 300 }, st.concat(S('x5', 'trip', '2027-02-25', '2027-02-26', 300))).how, 'check'); /* two stays with that amount */
});

test('a stay is not used for two payments', () => {
  const rows = R.matchAll([{ site: 'trip', date: '2027-03-01', amount: 300, stays: [] }, { site: 'trip', date: '2027-03-02', amount: 300, stays: [] }], [S('x1', 'trip', '2027-02-01', '2027-02-03', 300)]);
  assert.deepEqual(rows.map((r) => r.how), ['fit', 'none']);
});
