/* The accountant pack (api/_lib/shared/accountpack.cjs). node --test tests/accountpack.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import A from '../api/_lib/shared/accountpack.cjs';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} is not ${b}`);
const B = (id, cin, out, nights, acc, o = {}) => ({ id, unit: 'a', site: 'airbnb', in: cin, out, nights, acc, cln: 0, fee: 0, tax: 0, live: true, kept: 0, ...o });
const X = (o = {}) => ({ from: '2027-02-01', to: '2027-02-01', today: '2027-03-05', cur: 'RM', unit: (u) => 'Unit ' + u, site: (s) => s, missing: 0, items: [],
  bookings: [
    B('B1', '2027-01-30', '2027-02-03', 4, 800, { cln: 100, fee: 90, est: true, tax: 40 }),   /* 2 of 4 nights: 400 + 50, fee 45, tax 20 */
    B('B2', '2027-02-27', '2027-03-02', 3, 600, { fee: 60 }),                                  /* 2 of 3 nights: 400, fee 40 */
    B('B3', '2027-02-10', '2027-02-12', 2, 500, { live: false, kept: 0.5, fee: 20, tax: 20 }), /* cancelled, half kept: 250, fee 10, no tax, no nights */
    B('B4', '2027-02-10', '2027-02-12', 2, 500, { live: false }), B('B5', '2027-03-01', '2027-03-03', 2, 500) ],
  expenses: [
    { id: 'E2', date: '2027-02-09', unit: null, type: 'Sofa / bed', cls: 'capex', amount: 900, files: [] },
    { id: 'E1', date: '2027-02-01', unit: 'a', type: 'Rent', cls: 'opex', amount: 300, by: 'Owner', files: [{ name: 'x.PDF', mime: 'application/pdf' }, { name: 'y', mime: 'image/jpeg' }] },
    { id: 'E3', date: '2027-02-20', unit: 'a', type: 'Cleaning', cls: 'opex', amount: 50.5, claim: 'pending', files: [] },
    { id: 'E4', date: '2027-02-21', unit: 'a', type: 'Cleaning', cls: 'opex', amount: 70, claim: 'rejected', files: [] }, { id: 'E5', date: '2027-03-01', type: 'Rent', cls: 'opex', amount: 300 } ], ...o });

test('income by nights in the month, costs, profit and receipts', () => {
  const p = A.build(X()), t = p.totals;
  near(t.income, 1100); near(t.fees, 95); near(t.tax, 20); assert.equal(t.nights, 4); assert.equal(t.stays, 3); near(t.opex, 350.5); near(t.capex, 900); near(t.profit, 1100 - 95 - 350.5);
  assert.equal(p.end, '2027-02-28'); assert.equal(p.income.length, 5); assert.equal(p.income[4][10], '1100.00'); assert.equal(p.income.find((r) => r[0] === 'B3')[15], 'Cancelled, still charged');
  assert.deepEqual(p.receipts.map((r) => r.name), ['Receipts/001a 2027-02-01 Rent 300.00.pdf', 'Receipts/001b 2027-02-01 Rent 300.00.jpg']);
  assert.equal(p.costs[2][11], 'No receipt'); assert.equal(p.costs.length, 1 + 3 + 2);
  assert.deepEqual(p.checks.bare, { n: 2, sum: 950.5 }); assert.deepEqual(p.checks.claims, { n: 1, sum: 50.5 }); near(p.checks.est.sum, 45); assert.equal(p.checks.notOver, false); assert.equal(A.build(X({ today: '2027-02-28' })).checks.notOver, true);
  near(p.lines.find((l) => l[0] === 'Profit')[1], t.profit); near(p.lines.find((l) => l[0] === 'Purchase: Sofa / bed')[1], -900);
});
test('extra charges are income, on their own line', () => {
  const x = X(); x.bookings[1].ext = 90; const p = A.build(x); /* 2 of 3 nights: 60 */
  near(p.totals.income, 1160); near(p.lines.find((l) => l[0] === 'Extra charges')[1], 60); assert.equal(p.income.find((r) => r[0] === 'B2')[9], '60.00');
  assert.equal(A.build(X()).lines.some((l) => l[0] === 'Extra charges'), false);
});
test('what was open on the last day, owner money and payouts of the period', () => {
  const p = A.build(X({ items: [
    { kind: 'deposit', title: 'D', unit: 'a', amount: 1000, date: '2027-01-01', parts: [{ amount: 200, date: '2027-02-10' }, { amount: 800, date: '2027-03-02' }], status: 'done' },
    { kind: 'payable', title: 'settled', amount: 100, date: '2027-01-01', status: 'done' }, { kind: 'payable', title: 'later', amount: 100, date: '2027-03-01' },
    { kind: 'ownerin', title: 'in', amount: 5000, date: '2027-02-02' }, { kind: 'ownerin', title: 'old', amount: 5000, date: '2027-01-02' }, { kind: 'budget', amount: 1 }, { kind: 'offer', name: 'n' },
    { kind: 'payout', site: 'airbnb', amount: 700, date: '2027-02-04', stays: [{ id: 'B1' }] }, { kind: 'payout', site: 'airbnb', amount: 9, date: '2027-03-04' } ] }));
  assert.deepEqual(p.owed.slice(1).map((r) => [r[1], r[8]]), [['D', '800.00'], ['in', '']]); assert.deepEqual(p.payouts.slice(1), [['2027-02-04', 'airbnb', '700.00', 'B1', '']]); near(p.totals.payouts, 700);
});
test('the ZIP opens in other programs, keeps its bytes and names files once', () => {
  assert.equal(A.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  const bytes = new Uint8Array(5000).map((_, i) => (i * 7) % 256), z = A.zip([{ name: '1 Résumé.csv', data: 'a,b\né' }, { name: 'Receipts/x.pdf', data: bytes }, { name: 'Receipts/X.pdf', data: 'two' }], '2027-02-28');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-')), f = path.join(dir, 'p.zip'); fs.writeFileSync(f, z);
  const out = execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps([[i.filename,i.file_size,list(i.date_time)[:3]] for i in z.infolist()]))\nassert z.read("Receipts/x.pdf")==bytes((i*7)%256 for i in range(5000))', f], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out), [['1 Résumé.csv', 6, [2027, 2, 28]], ['Receipts/x.pdf', 5000, [2027, 2, 28]], ['Receipts/X (2).pdf', 3, [2027, 2, 28]]]); fs.rmSync(dir, { recursive: true });
});
