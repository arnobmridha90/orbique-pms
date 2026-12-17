/* Competitor prices from a live market feed (Arnob, 2026-12-17: "AirROI + Google Hotels").
 * Shared by the Pricing page (inlined as O.market), the server (api/_lib/market.js) and node tests (tests/market.test.mjs).
 *
 * Two sources, each behind its own provider in api/_lib/market.js so either can be swapped:
 *   airbnb  AirROI API: Airbnb listings near the building (comparables) and each one's nightly rates for 12 months
 *   google  Google Hotels through DataForSEO: hotels, serviced apartments and rentals on Google with the price the
 *           booking sites (Booking.com, Agoda, Trip.com ...) show, as a calendar of nightly prices
 *
 * A competitor set belongs to a GROUP of units that compete for the same guests: the same building (or the unit alone
 * when it has no building), the same bedrooms and the same guest count. All of Kozi's 2-bedroom units for 4 guests in
 * Vortex KLCC share one set, so a rival watched for six units is fetched (and paid for) once.
 *
 * Blobs:
 *   compSets      (the app writes it; owner / ops manager): {every: 1|3|7 days, capUsd, sets: {groupKey: {name, lat, lng,
 *                 listings: [listing], foundAt, by}}}
 *   marketPrices  (only the server writes it): {at, l: {listingId: {at, src, cur, from, p: [price|null, ...]}},
 *                 usage: {month: 'YYYY-MM', usd, calls}, errors: [{at, src, msg}]}
 * listing = {id: 'ab:<Airbnb id>' | 'gh:<Google hotel id>', src: 'airbnb' | 'google', name, beds, guests, lat, lng,
 *            distanceKm, rating (out of 5), reviews, occ (0-100, Airbnb only), off: true when left out}
 *
 * Shared cache (supabase 0035 market_cache): a fetch made for one subscriber is reused by every other subscriber that
 * watches the same listing while it is fresh for them; only the subscriber that fetched is charged.
 *
 * AirROI's terms (2026-12): what we show must be aggregated; a listing's own nightly prices are not shown for Airbnb
 * listings (the page shows their name and distance, and their prices only inside the average and range), and fetched
 * prices are kept at most 30 days (KEEP_DAYS).
 */
'use strict';

const HORIZON = 180;          // nights stored per listing, from the day of the fetch
const KEEP_DAYS = 30;         // a listing's prices are dropped when older than this (AirROI: cache at most 30 days)
const MAX_LISTINGS = 30;      // per set
const EVERY = [1, 3, 7];      // refresh choices, in days
const DEFAULT_EVERY = 3;
const DEFAULT_CAP_USD = 30;   // a month, per workspace
const MAX_CAP_USD = 500;
/* USD a call (2026-12-17: airroi.com/api/pricing, dataforseo.com/pricing/business-data/google-hotels-api, live mode;
   a calendar of prices by date costs double) */
const COST = { airbnbRates: 0.10, airbnbComps: 0.10, airbnbListing: 0.10, googleSearch: 0.004, googleCalendar: 0.008 };
/** Search radius in km the finder offers (AirROI's smallest is 1 mile; nearer ones are kept by distance). */
const RADII = [0.2, 0.5, 1, 2, 3, 5];
const MIN_RADIUS_KM = 0.2, MAX_RADIUS_KM = 15;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isFinite(n) ? n : null; };
const ISO = /^\d{4}-\d{2}-\d{2}$/;
function addDays(iso, n) { return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
function diffDays(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
function round2(n) { return Math.round(n * 100) / 100; }

/** The group a unit prices against: 'b:<buildingId>:<beds>:<guests>' or 'u:<unitId>:<beds>:<guests>'. */
function groupKey(p) {
  if (!p) return '';
  const beds = Math.max(0, Math.round(num(p.beds) || 0)), guests = Math.max(1, Math.round(num(p.maxGuests) || (beds ? beds * 2 : 2)));
  return (p.buildingId ? 'b:' + p.buildingId : 'u:' + p.id) + ':' + beds + ':' + guests;
}

/** Units -> [{key, name, buildingId, address, lat, lng, beds, guests, currency, unitIds}] (archived units left out). */
function groups(units, buildings) {
  const bById = {};
  (buildings || []).forEach((b) => { if (b && b.id) bById[b.id] = b; });
  const out = {}, list = [];
  (units || []).forEach((p) => {
    if (!p || !p.id || p.archived === true || p.status === 'archived') return;
    const k = groupKey(p), b = p.buildingId ? bById[p.buildingId] : null;
    let g = out[k];
    if (!g) {
      const beds = Math.max(0, Math.round(num(p.beds) || 0)), guests = Math.max(1, Math.round(num(p.maxGuests) || (beds ? beds * 2 : 2)));
      g = out[k] = {
        key: k, name: (b ? b.name : p.name) + ' · ' + (beds ? beds + ' BR' : 'Studio') + ' · ' + guests + ' guests',
        buildingId: b ? b.id : null, address: String((b && b.address) || p.address || p.area || '').trim(),
        lat: num(b ? b.lat : p.lat), lng: num(b ? b.lng : p.lng), beds, guests,
        baths: Math.max(1, num(p.baths) || num(p.bathrooms) || beds || 1),
        currency: String((b && b.currency) || p.currency || 'MYR').toUpperCase(), unitIds: []
      };
      list.push(g);
    }
    g.unitIds.push(p.id);
  });
  return list;
}

function distanceKm(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined || !Number.isFinite(v))) return null;
  const r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lng2 - lng1) * r / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(a)) * 100) / 100;
}

const ID = /^(ab:\d{1,20}|gh:[A-Za-z0-9_-]{6,120})$/;
const clip = (v, n) => String(v === undefined || v === null ? '' : v).trim().slice(0, n);

/** A listing as saved in compSets, cleaned; null when it cannot be used. */
function cleanListing(x) {
  if (!isObj(x) || typeof x.id !== 'string' || !ID.test(x.id)) return null;
  const src = x.id.slice(0, 3) === 'ab:' ? 'airbnb' : 'google';
  const rating = num(x.rating), occ = num(x.occ);
  const out = {
    id: x.id, src, name: clip(x.name, 120) || (src === 'airbnb' ? 'Airbnb listing' : 'Google Hotels listing'),
    beds: num(x.beds), guests: num(x.guests), lat: num(x.lat), lng: num(x.lng), distanceKm: num(x.distanceKm),
    rating: rating === null ? null : Math.max(0, Math.min(5, rating)), reviews: Math.max(0, Math.round(num(x.reviews) || 0)),
    occ: occ === null ? null : Math.max(0, Math.min(100, Math.round(occ)))
  };
  const host = clip(x.host, 25);
  if (/^\d{1,25}$/.test(host)) out.host = host;
  const hostName = clip(x.hostName, 60);
  if (hostName) out.hostName = hostName;
  if (x.ring === 'b' || x.ring === 'n') out.ring = x.ring;
  if (x.off === true) out.off = true;
  return out;
}

/** The subscriber's own listings to leave out: {ids, hosts, not} (ids/hosts marked "mine", ids marked "not mine"). */
function cleanMine(v) {
  const o = isObj(v) ? v : {};
  const list = (a, re, n) => [...new Set((Array.isArray(a) ? a : []).filter((x) => typeof x === 'string' && re.test(x)))].slice(0, n);
  return { ids: list(o.ids, ID, 300), hosts: list(o.hosts, /^\d{1,25}$/, 60), not: list(o.not, ID, 300) };
}

const norm = (v) => ' ' + String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u0080-\uffff]+/g, ' ').trim() + ' ';
/** Words that name the subscriber's own business: the brand name and the website's name ("www.staykozi.my" -> "staykozi"). */
function ownNames(brand) {
  const b = isObj(brand) ? brand : {}, out = [];
  const add = (v) => { const n = norm(v).trim(); if (n.length >= 3 && !out.includes(n)) out.push(n); };
  add(b.name);
  const dom = String(b.domain || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[./]/)[0];
  if (dom) add(dom);
  return out.slice(0, 6);
}
/**
 * Which listings are the subscriber's own: {id: 'marked' | 'name' | 'host'}.
 * marked = the owner said "mine"; name = the listing's or host's name has the brand name in it;
 * host = the same Airbnb host as one of those. A listing marked "not mine" never counts.
 */
function ownOf(list, names, mine) {
  const m = cleanMine(mine), out = {}, not = new Set(m.not), hosts = new Set(m.hosts), ids = new Set(m.ids);
  const words = (names || []).map((n) => norm(n)).filter((n) => n.trim().length >= 3);
  const hit = (v) => { const t = norm(v); return words.some((w) => t.includes(w)); };
  (list || []).forEach((l) => {
    if (!l || !l.id || not.has(l.id)) return;
    if (ids.has(l.id)) out[l.id] = 'marked';
    else if (hit(l.name) || (l.hostName && hit(l.hostName))) out[l.id] = 'name';
    else return;
    if (l.host) hosts.add(l.host);
  });
  (list || []).forEach((l) => { if (l && l.id && !out[l.id] && !not.has(l.id) && l.host && hosts.has(l.host)) out[l.id] = 'host'; });
  return out;
}
/* Same building or nearby. Words too common to name a building by themselves. */
const RING_STOP = new Set(['the', 'residence', 'residences', 'residency', 'tower', 'towers', 'suite', 'suites', 'apartment', 'apartments',
  'condo', 'condominium', 'hotel', 'hotels', 'klcc', 'city', 'view', 'views', 'home', 'homes', 'stay', 'stays', 'service', 'serviced',
  'kuala', 'lumpur', 'bukit', 'bintang', 'jalan', 'park', 'place', 'court', 'plaza', 'square', 'centre', 'center', 'heights', 'house',
  'villa', 'villas', 'garden', 'gardens', 'block', 'phase', 'with', 'near', 'by', 'and', 'luxury', 'studio', 'loft', 'room', 'rooms']);
const SAME_BUILDING_KM = 0.05;
/** The word that names a building ("Vortex KLCC" -> "vortex"): its longest uncommon word of 4+ letters; null if none. */
function buildingWord(name) {
  const w = norm(name).trim().split(' ').filter((x) => x.length >= 4 && !RING_STOP.has(x) && !/^\d+$/.test(x));
  return w.length ? w.sort((a, b) => b.length - a.length)[0] : null;
}
/**
 * 'b' (same building) or 'n' (nearby) for a competitor. The owner's choice wins (listing.ring); otherwise a listing
 * whose name has the unit's own building's word in it, or that sits within 50 m of the building, is in the building.
 */
function ringOf(l, buildingName) {
  if (!l) return 'n';
  if (l.ring === 'b' || l.ring === 'n') return l.ring;
  const w = buildingWord(buildingName);
  if (w && norm(l.name).includes(' ' + w + ' ')) return 'b';
  const dk = num(l.distanceKm);
  return dk !== null && dk <= SAME_BUILDING_KM ? 'b' : 'n';
}
/** Is a listing this far away inside a search radius? A little slack: map pins (Airbnb's especially) sit a bit off. */
function withinKm(distanceKm, radiusKm) {
  if (distanceKm === null || distanceKm === undefined || !Number.isFinite(distanceKm)) return true;
  return distanceKm <= radiusKm + Math.min(0.5, Math.max(0.1, radiusKm * 0.25));
}
/** Does a listing's name match what was typed (every word, any order, accents ignored)? */
function nameMatches(name, q) {
  const t = norm(name), w = norm(q).trim().split(' ').filter(Boolean);
  return w.every((x) => t.includes(x));
}
/** An Airbnb listing id from a pasted link (airbnb.com/rooms/123…, airbnb.com.my/…) or a bare number; else null. */
function airbnbIdOf(q) {
  const s = String(q || '').trim();
  const m = s.match(/airbnb\.[a-z.]{2,12}\/rooms\/(?:plus\/)?(\d{5,20})/i) || s.match(/^(\d{5,20})$/);
  return m ? m[1] : null;
}

/* Airbnb's newer listing ids have 18-19 digits, more than a JavaScript number holds exactly (2^53, 16 digits):
   before the fix of 2026-12-17 such an id was saved rounded (it ends in zeros), so AirROI answered 404 for it.
   idKey(id) is the same for the real id and its rounded copy; looksRounded(id) is true for an id that may be one. */
function idKey(id) {
  const s = String(id || ''), d = s.slice(0, 3) === 'ab:' ? s.slice(3) : '';
  return d.length >= 16 && /^\d+$/.test(d) ? 'ab:' + String(Number(d)) : s;
}
function looksRounded(id) {
  const s = String(id || ''), d = s.slice(0, 3) === 'ab:' ? s.slice(3) : '';
  return d.length >= 17 && /^\d+$/.test(d) && idKey(s) === s && Number(d) > Number.MAX_SAFE_INTEGER;
}
/** Saved sets with rounded Airbnb ids put right from fresh search results (cands: listings with their real ids).
    -> {sets, n}: n ids replaced (in the sets and in the "mine" marks). */
function healIds(sets, cands) {
  const real = {};
  (cands || []).forEach((c) => { if (c && typeof c.id === 'string' && c.id.slice(0, 3) === 'ab:') real[idKey(c.id)] = c.id; });
  let n = 0;
  const fix = (id) => { if (!looksRounded(id)) return id; const r = real[idKey(id)]; if (r && r !== id) { n++; return r; } return id; };
  Object.keys(sets.sets || {}).forEach((k) => {
    if (!isObj(sets.sets[k]) || !Array.isArray(sets.sets[k].listings)) return;
    sets.sets[k].listings = sets.sets[k].listings.map((l) => { const id = fix(l.id); return id === l.id ? l : Object.assign({}, l, { id }); });
  });
  if (isObj(sets.mine)) ['ids', 'not'].forEach((f) => { if (Array.isArray(sets.mine[f])) sets.mine[f] = sets.mine[f].map(fix); });
  return { sets, n };
}
/** compSets as saved, cleaned: {every, capUsd, sets}. */
function cleanSets(v) {
  const o = isObj(v) ? v : {};
  const every = EVERY.includes(num(o.every)) ? num(o.every) : DEFAULT_EVERY;
  const cap = num(o.capUsd);
  const out = { every, capUsd: cap === null ? DEFAULT_CAP_USD : Math.max(0, Math.min(MAX_CAP_USD, cap)), sets: {} };
  if (isObj(o.sets)) Object.keys(o.sets).slice(0, 200).forEach((k) => {
    const s = o.sets[k]; if (!isObj(s)) return;
    const seen = {}, listings = [];
    (Array.isArray(s.listings) ? s.listings : []).forEach((x) => { const c = cleanListing(x); if (c && !seen[c.id] && listings.length < MAX_LISTINGS) { seen[c.id] = 1; listings.push(c); } });
    out.sets[k] = { name: clip(s.name, 160), radiusKm: RADII.includes(num(s.radiusKm)) ? num(s.radiusKm) : null, lat: num(s.lat), lng: num(s.lng), listings, foundAt: typeof s.foundAt === 'string' ? s.foundAt : null, by: s.by || null };
  });
  const mine = cleanMine(o.mine);
  if (mine.ids.length || mine.hosts.length || mine.not.length) out.mine = mine;
  return out;
}

/** Every listing any set uses (left-out ones too, so including one again shows prices at once), de-duplicated. */
function watched(sets) {
  const m = {};
  Object.keys(sets.sets).forEach((k) => sets.sets[k].listings.forEach((l) => { if (!m[l.id]) m[l.id] = l; }));
  return Object.keys(m).map((id) => m[id]);
}

/** The shared-cache key (supabase 0035): AirROI prices are the listing's own; Google Hotels prices depend on the
    currency and guests asked for. ctx = {currency, guests}. */
function cacheKey(l, ctx) {
  if (l.src === 'airbnb' || String(l.id).slice(0, 3) === 'ab:') return l.id;
  return l.id + '|' + String((ctx && ctx.currency) || 'MYR').toUpperCase() + '|' + Math.min(6, Math.max(1, Math.round(num(ctx && ctx.guests) || 2)));
}

/** Is this listing's price due for a fetch? entry = marketPrices.l[id]. */
function isDue(entry, every, nowMs) {
  if (!entry || !entry.at) return true;
  const age = nowMs - Date.parse(entry.at);
  return !Number.isFinite(age) || age >= every * 86400000 - 2 * 3600000; // two hours early, so a daily fetch stays daily
}

/** One night's price from a stored entry, or null (no price: sold out, not offered, outside the stored nights). */
/* Google Hotels sometimes answers a sold-out night with one leftover suite's price, many times the usual (seen: RM8,895
   on nights a listing usually sells at RM484). A Google night above SPIKE x the listing's median counts as no price.
   Airbnb prices are the host's own calendar and are kept as they are (a real New Year's Eve can be 4-5x). */
const SPIKE = 5;
const capCache = typeof WeakMap === 'function' ? new WeakMap() : null;
function spikeCap(entry) {
  if (!entry || entry.src !== 'google' || !Array.isArray(entry.p)) return Infinity;
  if (capCache && capCache.has(entry)) return capCache.get(entry);
  const a = entry.p.map(num).filter((v) => v !== null && v > 0).sort((x, y) => x - y);
  const h = a.length >> 1, med = a.length ? (a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2) : 0;
  const cap = a.length >= 7 ? med * SPIKE : Infinity;
  if (capCache) capCache.set(entry, cap);
  return cap;
}
function priceOn(entry, iso) {
  if (!entry || !Array.isArray(entry.p) || typeof entry.from !== 'string' || !ISO.test(iso)) return null;
  const i = diffDays(entry.from, iso);
  if (i < 0 || i >= entry.p.length) return null;
  const v = num(entry.p[i]);
  return v !== null && v > 0 && v <= spikeCap(entry) ? v : null;
}

/** Day-of-week medians of a listing's stored prices ([Sun..Sat], null where none): fills a night it has no price for. */
function weekdayMedians(entry) {
  const by = [[], [], [], [], [], [], []];
  const cap = spikeCap(entry);
  if (entry && Array.isArray(entry.p) && typeof entry.from === 'string') entry.p.forEach((v, i) => {
    const n = num(v); if (n === null || n <= 0 || n > cap) return;
    by[new Date(Date.parse(addDays(entry.from, i) + 'T00:00:00Z')).getUTCDay()].push(n);
  });
  return by.map((a) => { if (!a.length) return null; a.sort((x, y) => x - y); const h = a.length >> 1; return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; });
}

/** Nightly prices -> {from, p} for HORIZON nights from `today`. rows = [{date, rate}]. */
function toEntry(rows, today) {
  const p = new Array(HORIZON).fill(null);
  (rows || []).forEach((r) => {
    if (!r || typeof r.date !== 'string') return;
    const i = diffDays(today, r.date.slice(0, 10)), v = num(r.rate);
    if (i >= 0 && i < HORIZON && v !== null && v > 0) p[i] = Math.round(v * 100) / 100;
  });
  while (p.length && p[p.length - 1] === null) p.pop();
  return { from: today, p };
}

/** marketPrices after a run: prices of listings no set uses any more, and prices older than KEEP_DAYS, dropped. */
function prune(prices, keepIds, nowMs) {
  const l = {}, keep = {};
  keepIds.forEach((id) => { keep[id] = 1; });
  Object.keys((prices && prices.l) || {}).forEach((id) => {
    const e = prices.l[id];
    if (!keep[id] || !e || !e.at) return;
    if (nowMs - Date.parse(e.at) > KEEP_DAYS * 86400000) return;
    l[id] = e;
  });
  return Object.assign({}, prices || {}, { l });
}

/** Spend this month: usage after adding usd. */
function addUsage(usage, month, usd, calls) {
  const u = usage && usage.month === month ? usage : { month, usd: 0, calls: 0 };
  return { month, usd: round2((num(u.usd) || 0) + usd), calls: (num(u.calls) || 0) + (calls || 0) };
}

/** The month's cost estimate for these sets: [{what, n, usd}] and total (shown before the owner saves). */
function estimate(sets) {
  const all = watched(sets), ab = all.filter((l) => l.src === 'airbnb').length, gh = all.length - ab;
  const runs = Math.round(30 / sets.every * 10) / 10;
  const lines = [
    { what: 'airbnb', listings: ab, runs, each: COST.airbnbRates, usd: round2(ab * runs * COST.airbnbRates) },
    { what: 'google', listings: gh, runs, each: COST.googleCalendar, usd: round2(gh * runs * COST.googleCalendar) }
  ];
  return { lines, usd: round2(lines[0].usd + lines[1].usd), cap: sets.capUsd };
}

module.exports = { SPIKE, spikeCap, idKey, looksRounded, healIds, buildingWord, ringOf, withinKm, RADII, MIN_RADIUS_KM, MAX_RADIUS_KM, cleanMine, ownNames, ownOf, nameMatches, airbnbIdOf, cacheKey, HORIZON, KEEP_DAYS, MAX_LISTINGS, EVERY, DEFAULT_EVERY, DEFAULT_CAP_USD, MAX_CAP_USD, COST, groupKey, groups, distanceKm, cleanListing, cleanSets, watched, isDue, priceOn, weekdayMedians, toEntry, prune, addUsage, estimate, addDays, diffDays };
