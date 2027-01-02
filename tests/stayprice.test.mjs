/* Monthly prices and extra charges of a direct booking (api/_lib/shared/stayprice.cjs). node --test tests/stayprice.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import S from '../api/_lib/shared/stayprice.cjs';

test('whole months run from the check-in day, whatever their length', () => {
  assert.deepEqual(S.split('2027-01-05', '2027-02-05'), { months: 1, days: 0 });
  assert.deepEqual(S.split('2027-02-01', '2027-03-01'), { months: 1, days: 0 });
  assert.deepEqual(S.split('2027-01-31', '2027-02-28'), { months: 1, days: 0 });
  assert.deepEqual(S.split('2027-01-31', '2027-03-31'), { months: 2, days: 0 });
  assert.deepEqual(S.split('2027-12-15', '2028-12-15'), { months: 12, days: 0 });
  assert.deepEqual(S.split('2027-01-05', '2027-02-10'), { months: 1, days: 5 });
  assert.deepEqual(S.split('2027-01-05', '2027-01-25'), { months: 0, days: 20 });
  assert.deepEqual(S.split('2027-01-05', '2027-01-05'), { months: 0, days: 0 });
});
test('days left over cost a thirtieth of the month', () => {
  assert.deepEqual(S.monthly('2027-01-05', '2027-03-10', 5000), { months: 2, days: 5, monthsAmount: 10000, daysAmount: 833.33, total: 10833.33 });
  assert.equal(S.monthly('2027-01-05', '2027-01-25', 3000).total, 2000);
});
test('charges add up with the website extra bed; anything missing counts as nothing', () => {
  assert.equal(S.extras({ extraBed: 120, charges: [{ label: 'Laundry', qty: 4, price: 40 }, { label: 'Parking', qty: 1, price: 19.9 }] }), 299.9);
  assert.equal(S.extras({}), 0); assert.equal(S.extras(null), 0); assert.equal(S.extras({ charges: [null, { label: 'x', qty: 'a', price: 5 }] }), 0);
});
