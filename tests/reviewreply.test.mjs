// The pool of 50 review replies and how one is picked (api/_lib/shared/reviewreply.cjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('../api/_lib/shared/reviewreply.cjs');

const KL = { city: 'Kuala Lumpur' };
const vars = { name: 'Aisha', brand: 'Kozi', city: 'Kuala Lumpur', issue: 'the hot water', problem: 'the trouble with the hot water' };
const byId = (id) => R.POOL.find((p) => p.id === id);
const pick = (text, stars = 5, ctx = {}) => R.order({ text, stars }, Object.assign({}, KL, ctx));
const topic = (id) => byId(id).topic;

test('the pool is 50 different replies with 50 different closing sentences', () => {
  assert.deepEqual(R.POOL.map((p) => p.id).sort((a, b) => a - b), Array.from({ length: 50 }, (_, i) => i + 1));
  assert.equal(new Set(R.POOL.map((p) => p.text)).size, 50);
  assert.equal(new Set(R.POOL.map((p) => p.text.match(/[^.!?]+[.!?]$/)[0].trim())).size, 50);
});

test('every reply reads cleanly with and without a name, and is recognised once posted', () => {
  for (const p of R.POOL) {
    for (const v of [vars, { ...vars, name: '' }]) {
      const s = R.fill(p.id, v);
      assert.doesNotMatch(s, /[{}—]|\s{2}|\s[,.!?]|,[.!?]/, `reply ${p.id}: ${s}`);
      assert.equal(R.usedIn(s), p.id);
    }
    assert.equal((p.text.match(/\{name\}/g) || []).length, (p.text.match(/, \{name\}[.!?]/g) || []).length, `reply ${p.id}: name only at the end of a sentence`);
    assert.doesNotMatch(p.text, /\b(have|has) (since )?(been )?(fixed|replaced|repaired|upgraded|resolved)\b/i);
  }
  assert.equal(R.usedIn('Thank you! You are welcome back any time.'), null);
});

test('the reply answers something the guest wrote', () => {
  assert.equal(topic(pick('The view from the apartment is great!')[0]), 'view');
  assert.ok(['clean', 'location'].includes(topic(pick('Public review:\r\nGreat location and clean space')[0])));
  assert.equal(topic(pick('Very nice and convenient place to stay with a family.')[0]), 'family');
  assert.equal(pick('We spent our honeymoon here')[0], 15);
  assert.equal(pick('Our kids loved it')[0], 13);
  assert.equal(pick('Lovely', 5, { returning: true })[0], 18);
  assert.equal(pick('Lovely', 5, { nights: 30 })[0], 16);
  assert.equal(pick('Lovely', 5, { nights: 1 })[0], 17);
});

test('"Public review:" is not praise for the view, and private feedback stays private', () => {
  const r = R.read('Public review:\r\nStaff were friendly\r\n\r\nPrivate feedback:\r\nThe shower was broken and the view is great', { stars: 5 });
  assert.deepEqual(r.topics, ['team']); assert.equal(r.issue, null); assert.equal(r.mood, 'good');
  assert.deepEqual(R.read('Public review:\nLovely spot', { stars: 5 }).topics, []);
});

test('who a place would suit, photos taken and future plans are not read as facts about the stay', () => {
  assert.deepEqual(R.read('Perfect for families. We took many photos. We will stay here a second time here.').topics, []);
});

test('praise with a "no" in it is still praise', () => {
  for (const t of ['No problems at all', "Couldn't ask for more", 'Could not have been better', "The kids didn't want to leave", 'Very convenient', "Can't wait to come back"]) assert.equal(R.read(t, { stars: 5 }).mood, 'good', t);
});

test('complaints: named, acknowledged, and never answered with a happy reply', () => {
  const r = R.read('Hot water stopped on the second day. The view is lovely though.', { stars: 2 });
  assert.equal(r.problem, 'the trouble with the hot water');
  for (const [t, s] of [['Hot water stopped on the second day', 2], ['', 1], ['It was ok', 3]]) for (const id of pick(t, s)) assert.equal(byId(id).mood, 'low');
  for (const id of pick('Location is excellent, but the towels were a bit thin', 4)) assert.match(byId(id).text, /\{issue\}/);
  assert.deepEqual(pick('can be cheaper', 5).map(topic).slice(0, 2), ['issue', 'issue']);
  assert.deepEqual(pick('', 2), [49]);
});

test('a reply that needs a detail is offered only when there is one', () => {
  for (const [t, s] of [['It was ok', 3], ['Clean and friendly', 4], ['Nice', 4], ['', 4], ['', 5]]) {
    const rd = R.read(t, { stars: s });
    for (const id of pick(t, s)) { assert.ok(rd.issue || !/\{(issue|problem)\}/.test(byId(id).text), `${t} ${s} -> ${id}`); if (!t) assert.doesNotMatch(byId(id).text, /\breview\b/); }
  }
  for (const id of R.order({ text: 'Great view and location', stars: 5 }, {})) assert.doesNotMatch(byId(id).text, /\{(city|kl)\}/); /* no city known */
  assert.match(R.fill(23, { city: 'Penang' }), /trip to Penang/);
  assert.match(R.fill(23, { city: 'Kuala Lumpur' }), /trip to KL/);
});

test('no two replies in a row end the same way, even for look-alike reviews', () => {
  for (const [t, s] of [['Great pool', 5], ['Exactly like the photos', 5], ['Hot water stopped', 2], ['Good, but noisy', 4], ['Good, but not what we wanted', 5], ['', 5], ['Clean', 5]]) {
    const used = [];
    for (let i = 0; i < 12; i++) { const id = pick(t, s, { used })[0]; assert.notEqual(id, used[0], `${t}: reply ${id} twice in a row`); used.unshift(id); }
  }
});

test('every one of the 50 can be reached', () => {
  const seen = new Set();
  const add = (t, s, c) => pick(t, s, c).forEach((id) => seen.add(id));
  add('Spotless, great location near the mall, lovely view, friendly staff, smooth check-in, comfy beds like home, exactly as in the photos, great pool, good kitchen, spacious, great value, stylish design, so relaxing, recommended', 5, { returning: true, nights: 30 });
  add('Honeymoon and a birthday with our friends and my family and our kids', 5, { nights: 1 });
  add('', 5); add('Good but noisy', 4); add('Nice', 4); add('Dirty', 1); add('', 1);
  assert.deepEqual(R.POOL.map((p) => p.id).filter((id) => !seen.has(id)), []);
});
