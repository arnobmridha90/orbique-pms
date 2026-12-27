/* Competitor price feed: shared rules (api/_lib/shared/market.cjs) and the server fetch (api/_lib/market.js) against
   stand-ins for AirROI, DataForSEO and Supabase. Run: node --test tests/market.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import MK from '../api/_lib/shared/market.cjs';
import { refreshPrices, findComps, syncDue, marketConfig, parseJson } from '../api/_lib/market.js';

const ORG = '00000000-0000-0000-0000-000000000001';
const NOW = Date.parse('2026-12-18T02:00:00Z'); // 10:00 in Malaysia
const TODAY = '2026-12-18';

/* a tiny Supabase: records and blobs tables, enough for records(), blob(), upsert and the worker's blob list */
function fakeSb(state) {
  function q(table) {
    if (table === 'market_cache') {
      const c = state.cache || (state.cache = {});
      return {
        select() { return { in: (k, keys) => Promise.resolve({ data: keys.filter((x) => c[x]).map((x) => c[x]), error: null }) }; },
        upsert(rows) { rows.forEach((r) => { c[r.key] = r; }); return Promise.resolve({ error: null }); },
        delete() { return { lt: (k, iso) => { Object.keys(c).forEach((x) => { if (c[x].at < iso) delete c[x]; }); return Promise.resolve({ error: null }); } }; }
      };
    }
    const f = [];
    const api = {
      select() { return api; }, order() { return api; },
      eq(k, v) { f.push([k, v]); return api; },
      range() { return Promise.resolve({ data: rows(), error: null }); },
      maybeSingle() { return Promise.resolve({ data: rows()[0] || null, error: null }); },
      then(res, rej) { return Promise.resolve({ data: rows(), error: null }).then(res, rej); },
      upsert(row) { state.blobs[row.key] = row.data; state.writes = (state.writes || 0) + 1; return Promise.resolve({ error: null }); }
    };
    function rows() {
      if (table === 'blobs') {
        const key = (f.find((x) => x[0] === 'key') || [])[1];
        const org = (f.find((x) => x[0] === 'org_id') || [])[1];
        if (!org) return Object.keys(state.blobs).includes(key) ? [{ org_id: ORG, updated_at: 'x' }] : [];
        return state.blobs[key] !== undefined ? [{ data: state.blobs[key] }] : [];
      }
      const coll = (f.find((x) => x[0] === 'coll') || [])[1];
      return (state.records[coll] || []).map((d) => ({ id: d.id, data: d }));
    }
    return api;
  }
  return { from: q };
}

const UNITS = [
  { id: 'P1', name: 'Deluxe 43-6', beds: 2, maxGuests: 4, buildingId: 'BD1' },
  { id: 'P2', name: 'Deluxe 47-7', beds: 2, maxGuests: 4, buildingId: 'BD1' },
  { id: 'P3', name: 'Superior 33A-3', beds: 2, maxGuests: 6, buildingId: 'BD1' },
  { id: 'P4', name: 'Old unit', beds: 2, maxGuests: 4, buildingId: 'BD1', archived: true }
];
const BUILDINGS = [{ id: 'BD1', name: 'Vortex KLCC', address: '12 Jalan Sultan Ismail, Kuala Lumpur', currency: 'MYR' }];
const KEY = 'b:BD1:2:4';
const CFG = marketConfig({ AIRROI_API_KEY: 'k', DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' });

/* AirROI and DataForSEO stand-ins; calls are recorded */
function fakeFetch(log, opts = {}) {
  return async (url, init) => {
    log.push(url.replace(/\?.*$/, ''));
    const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (url.startsWith('https://api.airroi.com/listings/live/rates')) {
      if (opts.airbnbFail) return json(401, { message: 'bad key' });
      const id = new URL(url).searchParams.get('listing_id');
      return json(200, { currency: 'MYR', results: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ date: MK.addDays(TODAY, i), rate: i === 2 ? null : 200 + Number(id) % 7 + i })) });
    }
    if (url.startsWith('https://api.airroi.com/listings?')) {
      const id = new URL(url).searchParams.get('listing_id');
      if (id === '404404') return json(404, { message: 'not found' });
      return json(200, { listing_info: { listing_id: Number(id), listing_name: 'BlackNest Vortex 2BR' }, host_info: { host_id: 77, host_name: 'BlackNest' }, location_info: { latitude: 3.1521, longitude: 101.7051 }, property_details: { bedrooms: 2, guests: 4 }, ratings: {}, performance_metrics: {} });
    }
    if (url.startsWith('https://api.airroi.com/listings/comparables')) {
      return json(200, { listings: [
        { listing_info: { listing_id: 111, listing_name: 'Vortex 2BR Twin Towers' }, location_info: { latitude: 3.1520, longitude: 101.7050 }, property_details: { bedrooms: 2, guests: 4 }, ratings: { rating_overall: 4.8, num_reviews: 120 }, performance_metrics: { ttm_occupancy: 0.72 } },
        { listing_info: { listing_id: 333, listing_name: 'Kozi @ Vortex KLCC Deluxe' }, host_info: { host_id: 55, host_name: 'Arnob' }, location_info: { latitude: 3.1521, longitude: 101.7051 }, property_details: { bedrooms: 2, guests: 4 }, ratings: {}, performance_metrics: {} },
        { listing_info: { listing_id: 444, listing_name: 'Twin Towers view suite' }, host_info: { host_id: 55, host_name: 'Arnob' }, location_info: { latitude: 3.1560, longitude: 101.7090 }, property_details: { bedrooms: 2, guests: 4 }, ratings: {}, performance_metrics: {} },
        { listing_info: { listing_id: 222, listing_name: 'Far away loft' }, location_info: { latitude: 3.30, longitude: 101.90 }, property_details: { bedrooms: 2, guests: 4 }, ratings: {}, performance_metrics: {} }
      ] });
    }
    if (url.endsWith('/hotel_searches/live')) {
      const task = JSON.parse(init.body)[0];
      assert.equal(task.location_coordinate.split(',').length, 2);
      log.push('keyword:' + (task.keyword || ''));
      if (task.keyword) return json(200, { tasks: [{ status_code: 20000, cost: 0.004, result: [{ items: [
        { type: 'hotel_search_item', hotel_identifier: 'ChPnut00001', title: 'PNUT Vortex KLCC', is_paid: false, location: { latitude: 3.20, longitude: 101.75 }, reviews: { value: 4.5, votes_count: 80 } }
      ] }] }] });
      return json(200, { tasks: [{ status_code: 20000, cost: 0.004, result: [{ items: [
        { type: 'hotel_search_item', hotel_identifier: 'ChAbc123XYZ', title: 'Vortex Suites by BlackNest', is_paid: false, location: { latitude: 3.1522, longitude: 101.7052 }, reviews: { value: 4.1, votes_count: 300 } },
        { type: 'hotel_search_item', hotel_identifier: 'ChAdPaid999', title: 'An ad', is_paid: true, location: { latitude: 3.1522, longitude: 101.7052 } }
      ] }] }] });
    }
    if (url.endsWith('/hotel_info/live/advanced')) {
      const task = JSON.parse(init.body)[0];
      assert.equal(task.load_prices_by_dates, true);
      return json(200, { tasks: [{ status_code: 20000, cost: 0.008, result: [opts.googleEmpty ? { prices: { price: null, currency: 'MYR' } } : { prices: { price: 249, currency: 'MYR', prices_by_dates: [1, 2, 3].map((i) => ({ price: 250 + i, currency: 'MYR', check_in_date: MK.addDays(TODAY, i) + ' 12:00:00 +00:00' })) } }] }] });
    }
    return json(404, {});
  };
}

function setsWith(listings, extra) {
  return { v: Object.assign({ every: 1, capUsd: 30, sets: { [KEY]: { name: 'Vortex', lat: 3.152, lng: 101.705, listings } } }, extra || {}) };
}
const AB = (id) => ({ id: 'ab:' + id, name: 'Airbnb ' + id, beds: 2 });
const GH = (id) => ({ id: 'gh:' + id, name: 'Hotel ' + id });

test('units are grouped by building, bedrooms and guests; archived units are left out', () => {
  const g = MK.groups(UNITS, BUILDINGS);
  assert.deepEqual(g.map((x) => [x.key, x.unitIds]), [[KEY, ['P1', 'P2']], ['b:BD1:2:6', ['P3']]]);
  assert.equal(g[0].currency, 'MYR');
  assert.equal(MK.groupKey({ id: 'X', beds: 1 }), 'u:X:1:2');
});

test('saved sets are cleaned: bad ids, duplicates and too many listings are dropped; settings are bounded', () => {
  const many = Array.from({ length: 40 }, (_, i) => AB(1000 + i));
  const s = MK.cleanSets({ every: 2, capUsd: 9999, sets: { [KEY]: { listings: [AB(1), AB(1), { id: 'evil:1' }, { id: 'gh:<script>' }].concat(many) } } });
  assert.equal(s.every, MK.DEFAULT_EVERY);
  assert.equal(s.capUsd, MK.MAX_CAP_USD);
  assert.equal(s.sets[KEY].listings.length, MK.MAX_LISTINGS);
  assert.equal(s.sets[KEY].listings[0].id, 'ab:1');
  assert.equal(s.sets[KEY].listings[1].id, 'ab:1000');
});

test('prices by night, weekday medians and the 30-day limit', () => {
  const e = MK.toEntry([{ date: TODAY, rate: 210 }, { date: MK.addDays(TODAY, 7), rate: 230 }, { date: MK.addDays(TODAY, 1), rate: null }, { date: '2026-12-01', rate: 999 }], TODAY);
  assert.equal(MK.priceOn(e, TODAY), 210);
  assert.equal(MK.priceOn(e, MK.addDays(TODAY, 1)), null);
  assert.equal(MK.priceOn(e, MK.addDays(TODAY, 400)), null);
  const med = MK.weekdayMedians(e);
  assert.equal(med[new Date(TODAY + 'T00:00:00Z').getUTCDay()], 220); // 210 and 230, same weekday
  const pr = MK.prune({ l: { 'ab:1': { at: '2026-11-01T00:00:00Z', p: [1] }, 'ab:2': { at: '2026-12-17T00:00:00Z', p: [1] }, 'ab:3': { at: '2026-12-17T00:00:00Z', p: [1] } } }, ['ab:1', 'ab:2'], NOW);
  assert.deepEqual(Object.keys(pr.l), ['ab:2']);
});

test('the cost estimate (worked: 15 Airbnb x 10 fetches x $0.10 = $15; 15 Google x 10 x $0.008 = $1.20)', () => {
  const ls = Array.from({ length: 15 }, (_, i) => AB(i + 1)).concat(Array.from({ length: 15 }, (_, i) => GH('hotel' + i + 'xx')));
  const e = MK.estimate(MK.cleanSets(setsWith(ls, { every: 3 }).v));
  assert.equal(e.lines[0].usd, 15);
  assert.equal(e.lines[1].usd, 1.2);
  assert.equal(e.usd, 16.2);
});

test('refresh fetches each due listing once, stores MYR prices and counts the spend', async () => {
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([AB(101), AB(102), GH('ChAbc123XYZ')]), marketPrices: { v: {} } } };
  const log = [];
  const out = await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW, deadline: Date.now() + 30000, g: { fetch: fakeFetch(log) } });
  assert.equal(out.fetched, 3);
  const mp = state.blobs.marketPrices.v;
  assert.equal(mp.l['ab:101'].cur, 'MYR');
  assert.equal(mp.l['ab:101'].from, TODAY);
  assert.equal(MK.priceOn(mp.l['ab:101'], TODAY), 200 + 101 % 7);
  assert.equal(MK.priceOn(mp.l['ab:101'], MK.addDays(TODAY, 2)), null); // AirROI rate null: no price that night
  assert.equal(MK.priceOn(mp.l['gh:ChAbc123XYZ'], MK.addDays(TODAY, 2)), 252);
  assert.equal(mp.usage.month, '2026-12');
  assert.equal(mp.usage.usd, 0.21); // 2 x 0.10 + 1 x 0.008, rounded
  assert.equal(mp.usage.calls, 3);
  // nothing is due again the same day
  log.length = 0;
  const again = await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW + 3600000, g: { fetch: fakeFetch(log) } });
  assert.equal(again.fetched, 0);
  assert.equal(log.length, 0);
});

test('the monthly budget stops fetching', async () => {
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([AB(1), AB(2), AB(3)], { capUsd: 0.15 }), marketPrices: { v: {} } } };
  const out = await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW, deadline: Date.now() + 30000, g: { fetch: fakeFetch([]) } });
  assert.equal(out.fetched, 1);
  assert.equal(out.skipped, 'cap');
  assert.ok(state.blobs.marketPrices.v.usage.usd <= 0.15);
});

test('a refused key is reported, not charged, and not retried for hours', async () => {
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([AB(7)]), marketPrices: { v: {} } } };
  const log = [];
  const out = await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW, deadline: Date.now() + 30000, g: { fetch: fakeFetch(log, { airbnbFail: true }) } });
  assert.equal(out.failed, 1);
  const mp = state.blobs.marketPrices.v;
  assert.equal(mp.usage.usd, 0);
  assert.match(mp.errors[0].msg, /refused/);
  log.length = 0;
  await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW + 3600000, g: { fetch: fakeFetch(log, { airbnbFail: true }) } });
  assert.equal(log.length, 0);
});

test('without keys nothing is fetched', async () => {
  const state = { records: {}, blobs: { compSets: setsWith([AB(1)]) } };
  const out = await refreshPrices(fakeSb(state), marketConfig({}), ORG, { now: NOW });
  assert.equal(out.skipped, 'not-configured');
  assert.deepEqual(await syncDue(fakeSb(state), marketConfig({}), {}), { skipped: 'not-configured' });
});

test('finding competitors: Airbnb comparables and Google Hotels nearby, nearest first, ads and far listings left out', async () => {
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: {} };
  const log = [];
  const r = await findComps(fakeSb(state), CFG, ORG, KEY, { now: NOW, radiusKm: 3, g: { fetch: fakeFetch(log) } });
  // centre = the middle of the comparables (here listing 333's spot), so 333 comes first
  assert.deepEqual(r.candidates.map((c) => c.id), ['ab:333', 'ab:111', 'gh:ChAbc123XYZ', 'ab:444']);
  assert.equal(r.candidates[0].host, '55');
  assert.equal(r.candidates[1].occ, 72);
  assert.ok(r.group.lat > 3.1 && r.group.lat < 3.3); // from the comparables: the building has no coordinates
  assert.equal(log.filter((u) => u.endsWith('/hotel_searches/live')).length, 2);
  assert.deepEqual(log.filter((u) => u.startsWith('keyword:')), ['keyword:', 'keyword:']); // hotels and vacation rentals
  assert.equal(state.blobs.marketPrices.v.usage.usd, 0.11); // 0.10 + 2 x 0.004, rounded
});

test('two subscribers watching the same rivals: the second takes the first one\'s fetch from the shared cache, free', async () => {
  const cache = {};
  const a = { cache, records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([AB(101), GH('ChAbc123XYZ')]), marketPrices: { v: {} } } };
  const b = { cache, records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([AB(101), GH('ChAbc123XYZ'), AB(303)], { every: 3 }), marketPrices: { v: {} } } };
  const logA = [], logB = [];
  await refreshPrices(fakeSb(a), CFG, ORG, { now: NOW, deadline: Date.now() + 30000, g: { fetch: fakeFetch(logA) } });
  assert.equal(logA.length, 2);
  assert.ok(cache['ab:101'] && cache['gh:ChAbc123XYZ|MYR|4']);
  const out = await refreshPrices(fakeSb(b), CFG, ORG, { now: NOW + 3600000, deadline: Date.now() + 30000, g: { fetch: fakeFetch(logB) } });
  assert.equal(out.shared, 2);
  assert.equal(out.fetched, 1); // only its own extra rival
  assert.deepEqual(logB, ['https://api.airroi.com/listings/live/rates']);
  const mp = b.blobs.marketPrices.v;
  assert.equal(mp.usage.usd, 0.1); // charged for its own fetch only
  assert.equal(MK.priceOn(mp.l['ab:101'], TODAY), MK.priceOn(a.blobs.marketPrices.v.l['ab:101'], TODAY));
  assert.equal(mp.l['ab:101'].shared, true);
  // a shared price older than the subscriber's refresh period is fetched again (B refreshes every 3 days)
  logB.length = 0;
  await refreshPrices(fakeSb(b), CFG, ORG, { now: NOW + 3 * 86400000, deadline: Date.now() + 30000, g: { fetch: fakeFetch(logB) } });
  assert.equal(logB.length, 3);
  // shared prices older than 30 days are removed
  await syncDue(fakeSb(Object.assign({}, b, { blobs: {} })), CFG, { now: NOW + 40 * 86400000 });
  assert.deepEqual(Object.keys(cache), []);
});

test('the shared cache key: Airbnb by listing, Google Hotels by listing, currency and guests', () => {
  assert.equal(MK.cacheKey({ id: 'ab:9', src: 'airbnb' }, { currency: 'SGD', guests: 6 }), 'ab:9');
  assert.equal(MK.cacheKey({ id: 'gh:Abc123', src: 'google' }, { currency: 'myr', guests: 9 }), 'gh:Abc123|MYR|6');
});

test('the subscriber\'s own listings: by brand name, then every listing of the same Airbnb host; marks win', () => {
  const names = MK.ownNames({ name: 'Kozi', domain: 'www.staykozi.my' });
  assert.deepEqual(names, ['kozi', 'staykozi']);
  const L = [
    { id: 'ab:1', name: 'Kozi @ Vortex 2BR', host: '9' }, { id: 'ab:2', name: 'Twin towers view', host: '9' },
    { id: 'ab:3', name: 'Kozie loft', host: '5' }, { id: 'gh:Kozi000001', name: 'KOZI @ Vortex KLCC' },
    { id: 'ab:4', name: 'Studio', hostName: 'Kozi Stays', host: '6' }, { id: 'ab:5', name: 'Rival', host: '6' }
  ];
  assert.deepEqual(MK.ownOf(L, names, {}), { 'ab:1': 'name', 'gh:Kozi000001': 'name', 'ab:4': 'name', 'ab:2': 'host', 'ab:5': 'host' });
  // "Not mine" on one listing keeps it in; "Mine" on another (and its host) leaves it out
  assert.deepEqual(MK.ownOf(L, names, { not: ['ab:5'], ids: ['ab:3'], hosts: ['5'] }), { 'ab:1': 'name', 'gh:Kozi000001': 'name', 'ab:4': 'name', 'ab:3': 'marked', 'ab:2': 'host' });
  assert.deepEqual(MK.ownOf(L, [], {}), {});
  // saved with the sets, cleaned
  const sets = MK.cleanSets({ mine: { ids: ['ab:3', 'bad', 'ab:3'], hosts: ['5', 'x'], not: ['ab:5'] } });
  assert.deepEqual(sets.mine, { ids: ['ab:3'], hosts: ['5'], not: ['ab:5'] });
  assert.equal(MK.cleanSets({}).mine, undefined);
  assert.equal(MK.cleanListing({ id: 'ab:1', name: 'x', host: '123', hostName: 'Kozi' }).host, '123');
});

test('names, links and small distances', () => {
  assert.equal(MK.nameMatches('BlackNest @ Vortex KLCC', 'vortex black'), true);
  assert.equal(MK.nameMatches('PNUT Suites', 'blacknest'), false);
  assert.equal(MK.airbnbIdOf('https://www.airbnb.com.my/rooms/12345678?adults=2'), '12345678');
  assert.equal(MK.airbnbIdOf('airbnb.com/rooms/plus/987654'), '987654');
  assert.equal(MK.airbnbIdOf('  55555 '), '55555');
  assert.equal(MK.airbnbIdOf('BlackNest'), null);
  assert.deepEqual(MK.RADII, [0.2, 0.5, 1, 2, 3, 5]);
  // 0.2 km keeps up to 0.3 km (0.1 slack); 3 km keeps up to 3.5 km
  assert.equal(MK.withinKm(0.3, 0.2), true);
  assert.equal(MK.withinKm(0.31, 0.2), false);
  assert.equal(MK.withinKm(3.5, 3), true);
  assert.equal(MK.withinKm(null, 0.2), true);
});

test('a 0.2 km search keeps only the listings in the building', async () => {
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([]) } };
  const r = await findComps(fakeSb(state), CFG, ORG, KEY, { now: NOW, radiusKm: 0.2, g: { fetch: fakeFetch([]) } });
  // centre 3.152,101.705 (saved); 111 is 0 m away, 333 about 16 m, BlackNest about 31 m; 444 (about 0.63 km) is left out
  assert.deepEqual(r.candidates.map((c) => c.id), ['ab:111', 'ab:333', 'gh:ChAbc123XYZ']);
});

test('searching by name asks Google Hotels for it; a pasted Airbnb link fetches that one listing', async () => {
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([]) } };
  let log = [];
  const r = await findComps(fakeSb(state), CFG, ORG, KEY, { now: NOW, radiusKm: 0.2, q: 'PNUT', g: { fetch: fakeFetch(log) } });
  assert.deepEqual(r.candidates.map((c) => c.id), ['gh:ChPnut00001']); // 6 km away, kept: it was asked for by name
  assert.ok(!log.some((u) => u.includes('airroi'))); // the building's place is known, so no Airbnb call
  assert.deepEqual(log.filter((u) => u.startsWith('keyword:')), ['keyword:PNUT', 'keyword:PNUT']);
  assert.equal(state.blobs.marketPrices.v.usage.usd, 0.01); // 2 x 0.004 = 0.008, shown rounded to the cent

  log = [];
  const r2 = await findComps(fakeSb(state), CFG, ORG, KEY, { now: NOW, q: 'https://www.airbnb.com/rooms/98765432?check_in=x', g: { fetch: fakeFetch(log) } });
  assert.deepEqual(r2.candidates.map((c) => c.id), ['ab:98765432']);
  assert.equal(r2.candidates[0].host, '77');
  assert.deepEqual(log, ['https://api.airroi.com/listings']);
  await assert.rejects(findComps(fakeSb(state), CFG, ORG, KEY, { now: NOW, q: 'airbnb.com/rooms/404404', g: { fetch: fakeFetch([]) } }), /404/);

  // a name search without Google Hotels keys says what to do instead
  const abOnly = marketConfig({ AIRROI_API_KEY: 'k' });
  await assert.rejects(findComps(fakeSb(state), abOnly, ORG, KEY, { now: NOW, q: 'PNUT', g: { fetch: fakeFetch([]) } }), /paste its link/);
});

test('same building or nearby: the unit\'s own building word in the name, or within 50 m; the owner\'s choice wins', () => {
  assert.equal(MK.buildingWord('Vortex KLCC'), 'vortex');
  assert.equal(MK.buildingWord('The Residences KLCC'), null);
  assert.equal(MK.buildingWord('Platinum Suites'), 'platinum');
  assert.equal(MK.ringOf({ name: 'Vortex Suites by BlackNest', distanceKm: 0.4 }, 'Vortex KLCC'), 'b');
  assert.equal(MK.ringOf({ name: 'Twin Towers view 2BR', distanceKm: 0.04 }, 'Vortex KLCC'), 'b');
  assert.equal(MK.ringOf({ name: 'Twin Towers view 2BR', distanceKm: 0.08 }, 'Vortex KLCC'), 'n');
  // another subscriber's building: its own name decides, nothing is tied to one building
  assert.equal(MK.ringOf({ name: 'Platinum Suites KLCC 2BR' }, 'Platinum Suites'), 'b');
  assert.equal(MK.ringOf({ name: 'Vortex Suites by BlackNest' }, 'Platinum Suites'), 'n');
  assert.equal(MK.ringOf({ name: 'Twin Towers view 2BR', ring: 'b' }, 'Vortex KLCC'), 'b');
  assert.equal(MK.ringOf({ name: 'Loft', distanceKm: 0.05 }, 'The Residences KLCC'), 'b');
  assert.equal(MK.ringOf({ name: 'Loft', distanceKm: 0.08 }, 'The Residences KLCC'), 'n');
  assert.equal(MK.ringOf({ name: 'Loft', distanceKm: 0.3 }, ''), 'n');
  assert.equal(MK.cleanListing({ id: 'ab:1', name: 'x', ring: 'b' }).ring, 'b');
  assert.equal(MK.cleanListing({ id: 'ab:1', name: 'x', ring: 'zz' }).ring, undefined);
});

test('the chosen search radius is kept with the set', () => {
  const sets = MK.cleanSets({ sets: { [KEY]: { name: 'x', radiusKm: 0.2, listings: [] }, 'b:BD2:1:2': { name: 'y', radiusKm: 7, listings: [] } } });
  assert.equal(sets.sets[KEY].radiusKm, 0.2);
  assert.equal(sets.sets['b:BD2:1:2'].radiusKm, null);
});

test('a Base64 DataForSEO "login:password" pasted as the password still works', async () => {
  const { marketConfig } = await import('../api/_lib/market.js');
  const b64 = Buffer.from('owner@example.com:abc123secret').toString('base64');
  const c = marketConfig({ DATAFORSEO_LOGIN: 'owner@example.com', DATAFORSEO_PASSWORD: b64 });
  assert.equal(c.dfsLogin, 'owner@example.com');
  assert.equal(c.dfsPassword, 'abc123secret');
  const plain = marketConfig({ DATAFORSEO_LOGIN: 'owner@example.com', DATAFORSEO_PASSWORD: 'abcd1234efgh5678' });
  assert.equal(plain.dfsPassword, 'abcd1234efgh5678');
  assert.equal(c.google, true);
});

test('a Base64 pair with a non-email API login is decoded too', () => {
  const b64 = Buffer.from('api_login_42:Xy9pass77').toString('base64');
  const c = marketConfig({ DATAFORSEO_LOGIN: 'someone@example.com', DATAFORSEO_PASSWORD: b64 });
  assert.equal(c.dfsLogin, 'api_login_42');
  assert.equal(c.dfsPassword, 'Xy9pass77');
});

/* Airbnb's 18-19 digit listing ids: AirROI's raw JSON text, as the real service sends it */
const BIG = '1254972019238759712';            // more digits than a JavaScript number holds exactly
const ROUNDED = String(Number(BIG));          // what the old reader saved: '1254972019238759700'
function bigFetch(log, opts = {}) {
  return async (url) => {
    log.push(url);
    const text = (status, t) => ({ ok: status < 300, status, text: async () => t });
    const id = url.includes('listing_id=') ? new URL(url).searchParams.get('listing_id') : null;
    if (url.startsWith('https://api.airroi.com/listings/comparables')) {
      return text(200, '{"listings":[{"listing_info":{"listing_id":' + BIG + ',"listing_name":"Vortex 2BR"},"host_info":{"host_id":5099000000000000123,"host_name":"X"},"location_info":{"latitude":3.1520,"longitude":101.7050},"property_details":{"bedrooms":2,"guests":4},"ratings":{},"performance_metrics":{}}]}');
    }
    if (url.startsWith('https://api.airroi.com/listings/live/rates')) {
      if (id !== BIG && id !== '101') return text(404, '{"message":"The listing ID does not exist or the listing has been taken offline by the platform."}');
      return text(200, JSON.stringify({ currency: 'MYR', results: [0, 1, 2].map((i) => ({ date: MK.addDays(TODAY, i), rate: 300 + i })) }));
    }
    return text(500, '{}');
  };
}

test('long Airbnb ids are read exactly (JSON numbers past 2^53 kept as text)', async () => {
  assert.equal(parseJson('{"listing_id":' + BIG + ',"rate":1.5,"x":[{"host_id": 5099000000000000123}]}').listing_id, BIG);
  assert.equal(parseJson('{"x":[{"host_id": 5099000000000000123}]}').x[0].host_id, '5099000000000000123');
  assert.equal(parseJson('{"listing_id":42238142,"price":12345678901234567}').listing_id, 42238142); // short ids and other numbers untouched
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: {} };
  const r = await findComps(fakeSb(state), marketConfig({ AIRROI_API_KEY: 'k' }), ORG, KEY, { now: NOW, radiusKm: 3, g: { fetch: bigFetch([]) } });
  assert.equal(r.candidates[0].id, 'ab:' + BIG);
  assert.equal(r.candidates[0].host, '5099000000000000123');
  assert.equal(MK.idKey('ab:' + BIG), 'ab:' + ROUNDED);
  assert.ok(MK.looksRounded('ab:' + ROUNDED));
  assert.ok(!MK.looksRounded('ab:' + BIG) && !MK.looksRounded('ab:42238142'));
});

test('a listing Airbnb took offline (AirROI 404) is marked, not charged, dropped from prices and not asked for for a week', async () => {
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([AB(101), AB(42238142)]), marketPrices: { v: { l: { 'ab:42238142': { at: new Date(NOW - 86400000 * 2).toISOString(), src: 'airbnb', cur: 'MYR', from: TODAY, p: [250] } } } } } };
  const log = [];
  const out = await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW, deadline: Date.now() + 30000, g: { fetch: bigFetch(log) } });
  assert.equal(out.fetched, 1);
  assert.equal(out.gone, 1);
  const mp = state.blobs.marketPrices.v;
  assert.ok(mp.gone['ab:42238142']);
  assert.equal(mp.l['ab:42238142'], undefined); // old prices no longer count in the averages
  assert.equal(mp.usage.usd, 0.1);              // worked: 1 fetched x $0.10 + the 404 refunded ($0.10 - $0.10) = $0.10
  assert.equal((mp.errors || []).length, 0);    // shown as Offline, not as a problem
  log.length = 0;                                // the owner presses Refresh prices 3 days later: still not asked for
  await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW + 3 * 86400000, ids: ['ab:101', 'ab:42238142'], deadline: Date.now() + 30000, g: { fetch: bigFetch(log) } });
  assert.ok(!log.some((u) => u.includes('42238142')));
  log.length = 0;                                // after a week it is tried again
  await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW + 8 * 86400000, deadline: Date.now() + 30000, g: { fetch: bigFetch(log) } });
  assert.ok(log.some((u) => u.includes('42238142')));
});

test('ids saved rounded by the old reader are put right by one comparables search, then priced with the real id', async () => {
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([AB(101), AB(ROUNDED), AB('726534912058913700')], { mine: { ids: ['ab:' + ROUNDED], hosts: [], not: [] } }), marketPrices: { v: {} } } };
  const log = [];
  const out = await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW, deadline: Date.now() + 30000, ids: ['ab:101', 'ab:' + ROUNDED], g: { fetch: bigFetch(log) } });
  assert.equal(out.healed, 2); // the listing and its "Mine" mark
  const saved = state.blobs.compSets.v;
  assert.deepEqual(saved.sets[KEY].listings.map((l) => l.id), ['ab:101', 'ab:' + BIG, 'ab:726534912058913700']);
  assert.deepEqual(saved.mine.ids, ['ab:' + BIG]);
  assert.equal(saved.sets[KEY].listings[1].name, 'Airbnb ' + ROUNDED); // the saved listing kept, only its id put right
  // never asked for a rounded id: the healed one with its real id, the one comparables did not return not at all
  assert.ok(log.some((u) => u.includes('rates') && u.includes(BIG)));
  assert.ok(!log.some((u) => u.includes('rates') && (u.includes(ROUNDED) || u.includes('726534912058913700'))));
  assert.ok(state.blobs.marketPrices.v.l['ab:' + BIG]);
  // the comparables search is not repeated within a day for the id it could not find
  log.length = 0;
  await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW + 3600000, g: { fetch: bigFetch(log) } });
  assert.ok(!log.some((u) => u.includes('comparables')));
});

test('Google Hotels with no dated prices: not stored as fetched, retried in a few hours; an empty old entry is due again', async () => {
  const state = { records: { properties: UNITS, buildings: BUILDINGS }, blobs: { compSets: setsWith([GH('ChEmpty0001')]), marketPrices: { v: { l: { 'gh:ChOld00001': { at: new Date(NOW - 3600000).toISOString(), src: 'google', cur: 'MYR', from: TODAY, p: [] } } } } } };
  const log = [];
  const out = await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW, deadline: Date.now() + 30000, g: { fetch: fakeFetch(log, { googleEmpty: true }) } });
  assert.equal(out.fetched, 0);
  assert.equal(out.failed, 1);
  const mp = state.blobs.marketPrices.v;
  assert.equal(mp.l['gh:ChEmpty0001'], undefined);
  assert.match(mp.errors[0].msg, /no prices/);
  assert.equal(mp.usage.calls, 1); // worked: one paid call ($0.008), counted once
  assert.equal(Object.keys(state.cache || {}).length, 0); // nothing empty shared with other subscribers
  // an entry stored empty by the old reader is fetched again now, not in 3 days
  state.blobs.compSets = setsWith([GH('ChOld00001')]);
  log.length = 0;
  await refreshPrices(fakeSb(state), CFG, ORG, { now: NOW + 60000, deadline: Date.now() + 30000, g: { fetch: fakeFetch(log) } });
  assert.ok(log.some((u) => u.endsWith('/hotel_info/live/advanced')));
  assert.equal(MK.priceOn(state.blobs.marketPrices.v.l['gh:ChOld00001'], MK.addDays(TODAY, 1)), 251);
});

test('Google Hotels nights far above the listing\'s usual price are ignored; Airbnb nights are kept', () => {
  const p = Array.from({ length: 20 }, (_, i) => (i === 5 ? 8895 : i === 6 ? 1210 : 484)); // worked: cap = 5 x median 484 = 2,420
  const g = { src: 'google', from: TODAY, p }, a = { src: 'airbnb', from: TODAY, p: p.slice() };
  assert.equal(MK.spikeCap(g), 2420);
  assert.equal(MK.priceOn(g, MK.addDays(TODAY, 5)), null);  // 8,895 > 2,420: treated as no price
  assert.equal(MK.priceOn(g, MK.addDays(TODAY, 6)), 1210);  // a busy night (2.5x) stays
  assert.equal(MK.priceOn(a, MK.addDays(TODAY, 5)), 8895);  // Airbnb: the host's own price
  assert.ok(MK.weekdayMedians(g).every((v) => v === null || v < 2420));
});
