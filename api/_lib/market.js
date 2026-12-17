/* Live competitor prices for the Pricing page (server only): AirROI (Airbnb) and Google Hotels via DataForSEO.
 * Private module: Vercel does not expose files under api/_lib as endpoints. Shared rules: api/_lib/shared/market.cjs.
 *
 *   marketConfig(env)                    {configured, airbnb, google}: which keys are set in Vercel (never the keys)
 *   PROVIDERS                            {airbnb, google}: each {find(cfg, where, g), prices(cfg, listing, ctx, g)}; a
 *                                        provider can be replaced here without touching the page or the stored data
 *   findComps(sb, cfg, orgId, key, opts) candidates near a unit group, from every configured source (nothing saved)
 *   refreshPrices(sb, cfg, orgId, opts)  fetch the prices that are due (or the listings asked for), within the month's cap
 *   syncDue(sb, cfg, opts)               the worker: every workspace with a competitor set, until the deadline
 *   statusOf(sb, cfg, orgId)             {configured, airbnb, google, usage, at, errors} for the page
 *
 * Env (Vercel): AIRROI_API_KEY; DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD. Without them nothing is fetched and the page
 * keeps its sample figures. g = {fetch} so tests can stand in for both services.
 */
import { must, records, blob, todayMY } from './channex-db.js';
import MARKET from './shared/market.cjs';

const AIRROI = 'https://api.airroi.com';
const DFS = 'https://api.dataforseo.com/v3/business_data/google';
const CALL_MS = 12000;      // DataForSEO live answers in about 11 s
const FAST_MS = 4000;       // AirROI answers in well under a second
const PARALLEL = 6;
const MAX_ERRORS = 10;
const RETRY_MS = 6 * 3600000;
const GONE_MS = 7 * 86400000;  // a listing Airbnb took offline (AirROI 404) is not asked for again for a week
const HEAL_MS = 86400000;      // saved ids rounded by the old parser are put right at most once a day per set
const SHARED_FRESH_MS = 6 * 3600000; // "Refresh prices" takes another subscriber's fetch only when it is this recent // a listing whose fetch failed is tried again after this

export class MarketError extends Error {
  constructor(status, message, src) { super(message); this.status = status; this.src = src || ''; }
}

/** {login, password} when v is a Base64 "login:password" string, else null. */
export function dfsBase64Pair(v) {
  if (!v || v.length < 12 || !/^[A-Za-z0-9+/]+={0,2}$/.test(v) || v.length % 4) return null;
  let d = '';
  try { d = Buffer.from(v, 'base64').toString('utf8'); } catch (e) { return null; }
  const i = d.indexOf(':');
  // the API login is not always an email, so only ask for a clean, printable "login:password" pair
  if (i < 3 || d.length - i - 1 < 6 || !/^[\x21-\x7e]+$/.test(d) || d.indexOf(':', i + 1) >= 0) return null;
  return { login: d.slice(0, i).trim(), password: d.slice(i + 1).trim() };
}

export function marketConfig(env = process.env) {
  const airroiKey = String(env.AIRROI_API_KEY || '').trim();
  let dfsLogin = String(env.DATAFORSEO_LOGIN || '').trim(), dfsPassword = String(env.DATAFORSEO_PASSWORD || '').trim();
  // DataForSEO's dashboard also shows a Base64 "login:password" string; a subscriber who pastes that as the password
  // (or the login) still gets a working feed: decode it when it is clearly one
  const pair = dfsBase64Pair(dfsPassword) || dfsBase64Pair(dfsLogin);
  if (pair) { dfsLogin = pair.login; dfsPassword = pair.password; }
  return { airroiKey, dfsLogin, dfsPassword, airbnb: !!airroiKey, google: !!(dfsLogin && dfsPassword), configured: !!airroiKey || !!(dfsLogin && dfsPassword) };
}

const num = (v) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isFinite(n) ? n : null; };

/* JSON with long ids kept exact: Airbnb's newer listing (and host) ids have 18-19 digits, more than a JavaScript
   number holds, so JSON.parse would round them and AirROI would then answer 404 for the rounded id. Any "..._id"
   number of 16 or more digits is read as a string. */
export function parseJson(text) {
  if (!text) return null;
  return JSON.parse(String(text).replace(/("[A-Za-z_]*_id"\s*:\s*)(\d{16,})(?=\s*[,}\]])/g, '$1"$2"'));
}

async function call(g, src, url, init) {
  const f = (g && g.fetch) || fetch;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), (g && g.timeoutMs) || CALL_MS);
  let res;
  try { res = await f(url, Object.assign({}, init, { signal: ctl.signal })); } catch (e) {
    throw new MarketError(0, (src === 'airbnb' ? 'AirROI' : 'DataForSEO') + ' could not be reached' + (e && e.name === 'AbortError' ? ' in time.' : '.'), src);
  } finally { clearTimeout(t); }
  let body = null;
  try { body = typeof res.text === 'function' ? parseJson(await res.text()) : await res.json(); } catch (e) { body = null; }
  if (!res.ok) {
    const why = res.status === 401 || res.status === 403 ? 'the key was refused (check it in Vercel)' : res.status === 402 ? 'the account has no credit left' : res.status === 429 ? 'too many requests' : 'error ' + res.status;
    // the provider's own words (never the key) say why, e.g. a wrong password, an unverified account or an IP allow-list
    const said = body && typeof body === 'object' ? String(body.status_message || body.message || body.error || '').replace(/\s+/g, ' ').trim().slice(0, 140) : '';
    console.warn('market', src, res.status, said);
    throw new MarketError(res.status, (src === 'airbnb' ? 'AirROI: ' : 'DataForSEO: ') + why + ' [' + res.status + (said ? ': ' + said : '') + ']', src);
  }
  return body;
}

/* ---------- AirROI (Airbnb) ---------- */
function airroiListing(x) {
  const li = (x && x.listing_info) || {}, lo = x.location_info || {}, pd = x.property_details || {}, ra = x.ratings || {}, pm = x.performance_metrics || {}, ho = x.host_info || {};
  const lid = li.listing_id === undefined || li.listing_id === null ? '' : String(li.listing_id);
  if (!/^\d{1,20}$/.test(lid) || !num(lid)) return null;
  const occ = num(pm.ttm_occupancy), host = ho.host_profile_id || (num(ho.host_id) ? String(ho.host_id) : null);
  return { id: 'ab:' + lid, src: 'airbnb', name: li.listing_name, beds: num(pd.bedrooms), guests: num(pd.guests), lat: num(lo.latitude), lng: num(lo.longitude), rating: num(ra.rating_overall), reviews: num(ra.num_reviews), occ: occ === null ? null : occ <= 1 ? occ * 100 : occ, host: host ? String(host) : null, hostName: ho.host_name || null };
}
const airroi = {
  /** One listing by its Airbnb id (a pasted link). */
  async one(cfg, id, g) {
    const body = await call(g, 'airbnb', AIRROI + '/listings?' + new URLSearchParams({ listing_id: id, currency: 'native' }), { headers: { 'x-api-key': cfg.airroiKey, accept: 'application/json' } });
    const l = airroiListing(body);
    return { usd: MARKET.COST.airbnbListing, calls: 1, list: l ? [l] : [] };
  },
  async find(cfg, w, g) {
    const q = new URLSearchParams({ bedrooms: String(w.beds), baths: String(w.baths), guests: String(w.guests), room_type: 'entire_home', radius: String(Math.max(1, Math.min(10, Math.round((w.radiusKm || 3) / 1.609 * 10) / 10))), currency: 'native' });
    if (w.lat !== null && w.lng !== null) { q.set('latitude', String(w.lat)); q.set('longitude', String(w.lng)); } else q.set('address', w.address);
    const body = await call(g, 'airbnb', AIRROI + '/listings/comparables?' + q, { headers: { 'x-api-key': cfg.airroiKey, accept: 'application/json' } });
    return { usd: MARKET.COST.airbnbComps, calls: 1, list: (body && Array.isArray(body.listings) ? body.listings : []).map(airroiListing).filter(Boolean) };
  },
  async prices(cfg, l, ctx, g) {
    const body = await call(g, 'airbnb', AIRROI + '/listings/live/rates?' + new URLSearchParams({ listing_id: l.id.slice(3), currency: 'native' }), { headers: { 'x-api-key': cfg.airroiKey, accept: 'application/json' } });
    return { usd: MARKET.COST.airbnbRates, calls: 1, cur: String((body && body.currency) || '').toUpperCase() || null, rows: (body && Array.isArray(body.results) ? body.results : []).map((r) => ({ date: r.date, rate: r.rate })) };
  }
};

/* ---------- Google Hotels through DataForSEO (live mode) ---------- */
function dfsInit(cfg, task) {
  return { method: 'POST', headers: { authorization: 'Basic ' + Buffer.from(cfg.dfsLogin + ':' + cfg.dfsPassword).toString('base64'), 'content-type': 'application/json' }, body: JSON.stringify([task]) };
}
function dfsResult(body) {
  const t = body && Array.isArray(body.tasks) ? body.tasks[0] : null;
  if (!t) throw new MarketError(502, 'DataForSEO sent an empty answer.', 'google');
  if (t.status_code && t.status_code !== 20000) throw new MarketError(t.status_code === 40200 ? 402 : 502, 'DataForSEO: ' + String(t.status_message || 'error ' + t.status_code).slice(0, 160), 'google');
  return { cost: num(t.cost), result: Array.isArray(t.result) ? t.result[0] || null : null };
}
const google = {
  async find(cfg, w, g) {
    if (w.lat === null || w.lng === null) return { usd: 0, calls: 0, list: [] };
    const checkIn = MARKET.addDays(w.today, 14), out = [], seen = {};
    let usd = 0, calls = 0;
    for (const rentals of [false, true]) {
      const body = await call(g, 'google', DFS + '/hotel_searches/live', dfsInit(cfg, { keyword: w.q || undefined, location_coordinate: w.lat.toFixed(7) + ',' + w.lng.toFixed(7), language_code: 'en', check_in: checkIn, check_out: MARKET.addDays(checkIn, 1), currency: w.currency, adults: Math.min(6, w.guests), is_vacation_rentals: rentals, depth: 18 }));
      const r = dfsResult(body);
      usd += r.cost !== null ? r.cost : MARKET.COST.googleSearch; calls++;
      ((r.result && r.result.items) || []).forEach((x) => {
        if (!x || x.is_paid || !x.hotel_identifier || seen[x.hotel_identifier]) return;
        seen[x.hotel_identifier] = 1;
        out.push({ id: 'gh:' + x.hotel_identifier, src: 'google', name: x.title, beds: null, guests: null, lat: num(x.location && x.location.latitude), lng: num(x.location && x.location.longitude), rating: num(x.reviews && x.reviews.value), reviews: num(x.reviews && x.reviews.votes_count), occ: null });
      });
    }
    return { usd, calls, list: out };
  },
  async prices(cfg, l, ctx, g) {
    const checkIn = MARKET.addDays(ctx.today, 1);
    const body = await call(g, 'google', DFS + '/hotel_info/live/advanced', dfsInit(cfg, { hotel_identifier: l.id.slice(3), language_code: 'en', location_coordinate: ctx.lat !== null && ctx.lng !== null ? ctx.lat.toFixed(7) + ',' + ctx.lng.toFixed(7) : undefined, location_name: ctx.lat !== null && ctx.lng !== null ? undefined : 'Malaysia', check_in: checkIn, check_out: MARKET.addDays(checkIn, 1), currency: ctx.currency, adults: Math.min(6, ctx.guests || 2), load_prices_by_dates: true, prices_start_date: checkIn, prices_date_range: 'six_months' }));
    const r = dfsResult(body), res = r.result || {};
    // DataForSEO puts the calendar inside the prices object (result[0].prices.prices_by_dates); older shapes kept too
    const pr = res.prices && typeof res.prices === 'object' ? res.prices : {};
    const byDate = Array.isArray(pr.prices_by_dates) ? pr.prices_by_dates : Array.isArray(res.prices_by_dates) ? res.prices_by_dates : res.items && res.items[0] && Array.isArray(res.items[0].prices_by_dates) ? res.items[0].prices_by_dates : [];
    const rows = byDate.map((x) => ({ date: String((x && (x.check_in_date || x.date)) || '').slice(0, 10), rate: x && x.price }));
    // no calendar: at least tonight's price from the hotel's own price box
    if (!rows.some((x) => num(x.rate)) && num(pr.price)) rows.push({ date: String(pr.check_in || checkIn).slice(0, 10), rate: pr.price });
    const cur = (byDate[0] && byDate[0].currency) || pr.currency || ctx.currency;
    return { usd: r.cost !== null ? r.cost : MARKET.COST.googleCalendar, calls: 1, cur: String(cur || '').toUpperCase() || null, rows };
  }
};

export const PROVIDERS = { airbnb: airroi, google };
const on = (cfg, src) => (src === 'airbnb' ? cfg.airbnb : cfg.google);

/* ---------- workspace data ---------- */
async function unitGroups(sb, orgId) {
  const [units, buildings] = await Promise.all([records(sb, orgId, 'properties'), records(sb, orgId, 'buildings')]);
  return MARKET.groups(units, buildings);
}

async function savePrices(sb, orgId, v) {
  must(await sb.from('blobs').upsert({ org_id: orgId, key: 'marketPrices', data: { v } }, { onConflict: 'org_id,key' }), 'save market prices');
}

/* ---------- the shared cache (supabase 0035 market_cache): one fetch serves every subscriber watching a listing ---------- */
async function readCache(sb, keys) {
  const out = {};
  if (!keys.length) return out;
  try {
    for (let i = 0; i < keys.length; i += 100) {
      const r = await sb.from('market_cache').select('key, src, cur, from_day, p, at').in('key', keys.slice(i, i + 100));
      if (r.error) throw r.error;
      (r.data || []).forEach((row) => { if (row && Array.isArray(row.p) && row.at) out[row.key] = Object.assign({}, row, { from_day: String(row.from_day).slice(0, 10) }); });
    }
  } catch (e) { console.error('[market] cache read:', e && e.message ? e.message : String(e)); }
  return out;
}
async function writeCache(sb, rows) {
  if (!rows.length) return;
  try { const r = await sb.from('market_cache').upsert(rows, { onConflict: 'key' }); if (r && r.error) throw r.error; } catch (e) { console.error('[market] cache write:', e && e.message ? e.message : String(e)); }
}
/** Shared prices older than KEEP_DAYS go (AirROI: data kept at most 30 days). */
async function pruneCache(sb, nowMs) {
  try { const r = await sb.from('market_cache').delete().lt('at', new Date(nowMs - MARKET.KEEP_DAYS * 86400000).toISOString()); if (r && r.error) throw r.error; } catch (e) { console.error('[market] cache prune:', e && e.message ? e.message : String(e)); }
}

/** Candidates for one group, nearest first, from every configured source. Charges this month's usage. */
export async function findComps(sb, cfg, orgId, key, opts = {}) {
  if (!cfg.configured) throw new MarketError(503, 'The market feed is not set up yet: add AIRROI_API_KEY and/or DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD in Vercel.');
  const grp = (await unitGroups(sb, orgId)).find((x) => x.key === key);
  if (!grp) throw new MarketError(404, 'These units are no longer there. Refresh the page.');
  const sets = MARKET.cleanSets(await blob(sb, orgId, 'compSets'));
  const prices = (await blob(sb, orgId, 'marketPrices')) || {};
  const nowMs = opts.now || Date.now(), today = todayMY(nowMs), month = today.slice(0, 7);
  const used = prices.usage && prices.usage.month === month ? num(prices.usage.usd) || 0 : 0;
  if (used + 0.2 > sets.capUsd) throw new MarketError(402, 'This month\'s market data budget (US$' + sets.capUsd + ') is used up. Raise it in Pricing → Competitor set → Settings.');
  const saved = sets.sets[key] || {};
  const w = { lat: num(saved.lat) !== null ? num(saved.lat) : grp.lat, lng: num(saved.lng) !== null ? num(saved.lng) : grp.lng, address: grp.address, beds: grp.beds, baths: grp.baths, guests: grp.guests, currency: grp.currency, radiusKm: Math.max(MARKET.MIN_RADIUS_KM, Math.min(MARKET.MAX_RADIUS_KM, num(opts.radiusKm) || 3)), today };
  const q = typeof opts.q === 'string' ? opts.q.trim().slice(0, 120) : '', abId = q ? MARKET.airbnbIdOf(q) : null;
  if (q && !abId) w.q = q.replace(/[\u0000-\u001f]/g, ' ');
  if (abId && !cfg.airbnb) throw new MarketError(400, 'Airbnb links need the AirROI key (AIRROI_API_KEY in Vercel).');
  if (w.q && !cfg.google) throw new MarketError(400, 'Searching by name needs Google Hotels (DataForSEO keys in Vercel). For an Airbnb listing, paste its link instead.');
  if (w.lat === null && !w.address) throw new MarketError(400, 'Add the building\'s address (Buildings) so nearby listings can be found.');
  let usd = 0, calls = 0, list = [];
  const problems = [];
  if (abId) {
    const r = await PROVIDERS.airbnb.one(cfg, abId, opts.g); usd += r.usd; calls += r.calls; list = list.concat(r.list);
  } else if (cfg.airbnb && (!w.q || w.lat === null)) { // a name search runs this only to find where the building is
    try { const r = await PROVIDERS.airbnb.find(cfg, w, opts.g); usd += r.usd; calls += r.calls; list = list.concat(r.list); } catch (e) { problems.push(e.message); }
  }
  // no coordinates of our own: the middle of the Airbnb comparables (they sit around the address AirROI looked up)
  if (w.lat === null && list.length) {
    const ll = list.filter((x) => x.lat !== null && x.lng !== null);
    if (ll.length) { const mid = (a) => { a.sort((x, y) => x - y); return a[(a.length - 1) >> 1]; }; w.lat = mid(ll.map((x) => x.lat)); w.lng = mid(ll.map((x) => x.lng)); }
  }
  if (cfg.google && !abId) {
    try { const r = await PROVIDERS.google.find(cfg, w, opts.g); usd += r.usd; calls += r.calls; list = list.concat(r.list); } catch (e) { problems.push(e.message); }
  }
  prices.usage = MARKET.addUsage(prices.usage, month, usd, calls);
  await savePrices(sb, orgId, prices);
  if (w.q) list = list.filter((x) => x.src !== 'airbnb' || MARKET.nameMatches(x.name, w.q));
  const out = list.map((x) => { const c = MARKET.cleanListing(x); if (c) c.distanceKm = MARKET.distanceKm(w.lat, w.lng, c.lat, c.lng); return c; })
    // a name search or a pasted link keeps what it found wherever it is; nearby searches keep the chosen distance
    // (plus a little: map pins, Airbnb's especially, sit a little off the real spot)
    .filter((c) => c && (q || MARKET.withinKm(c.distanceKm, w.radiusKm)));
  out.sort((a, b) => (a.distanceKm === null ? 99 : a.distanceKm) - (b.distanceKm === null ? 99 : b.distanceKm));
  if (!out.length && problems.length) throw new MarketError(502, problems.join(' '));
  if (abId && !out.length) throw new MarketError(404, 'AirROI does not know that Airbnb listing yet.');
  return { group: { key, name: grp.name, lat: w.lat, lng: w.lng }, candidates: out.slice(0, 60), problems, usage: prices.usage, q: q || null };
}

/** true when a stored (or shared) entry holds at least one night's price */
const hasPrices = (e) => !!(e && Array.isArray(e.p) && e.p.some((v) => v !== null && v > 0));

/**
 * Saved Airbnb ids that the old parser rounded (MARKET.looksRounded) put right: one AirROI comparables search per set
 * (at most once a day, within the month's budget) finds the same listings with their real ids, and compSets is saved
 * with them. Ids it does not find (a pasted link, a name search) stay until the owner searches again. -> ids fixed.
 */
async function healRounded(sb, cfg, orgId, sets, prices, nowMs, month, g) {
  if (!cfg.airbnb) return 0;
  const keys = Object.keys(sets.sets).filter((k) => sets.sets[k].listings.some((l) => MARKET.looksRounded(l.id)));
  if (!keys.length) return 0;
  prices.heal = prices.heal && typeof prices.heal === 'object' ? prices.heal : {};
  const todo = keys.filter((k) => !(prices.heal[k] && nowMs - Date.parse(prices.heal[k]) < HEAL_MS));
  if (!todo.length) return 0;
  const grps = await unitGroups(sb, orgId), today = todayMY(nowMs);
  let cands = [];
  for (const k of todo) {
    const used = prices.usage && prices.usage.month === month ? num(prices.usage.usd) || 0 : 0;
    if (used + MARKET.COST.airbnbComps > sets.capUsd) break;
    const s = sets.sets[k], grp = grps.find((x) => x.key === k);
    prices.heal[k] = new Date(nowMs).toISOString();
    if (!grp) continue;
    const w = { lat: num(s.lat) !== null ? num(s.lat) : grp.lat, lng: num(s.lng) !== null ? num(s.lng) : grp.lng, address: grp.address, beds: grp.beds, baths: grp.baths, guests: grp.guests, radiusKm: s.radiusKm || 3, today };
    if (w.lat === null && !w.address) continue;
    try {
      const r = await PROVIDERS.airbnb.find(cfg, w, g);
      prices.usage = MARKET.addUsage(prices.usage, month, r.usd, r.calls);
      cands = cands.concat(r.list);
    } catch (e) {
      prices.usage = MARKET.addUsage(prices.usage, month, 0, 1);
      console.warn('[market] heal', k, e && e.message);
    }
  }
  Object.keys(prices.heal).forEach((k) => { if (!keys.includes(k)) delete prices.heal[k]; });
  if (!cands.length) return 0;
  const raw = await blob(sb, orgId, 'compSets');
  if (!raw || typeof raw !== 'object' || !raw.sets || typeof raw.sets !== 'object') return 0;
  const r = MARKET.healIds(raw, cands);
  if (r.n) must(await sb.from('blobs').upsert({ org_id: orgId, key: 'compSets', data: { v: r.sets } }, { onConflict: 'org_id,key' }), 'save competitor sets');
  return r.n;
}

/**
 * Fetch the prices that are due. opts {now, deadline (ms), ids (only these listings, even if not due), g}.
 * -> {fetched, failed, skipped ('cap' | 'not-configured' | null), usage}
 */
export async function refreshPrices(sb, cfg, orgId, opts = {}) {
  const out = { fetched: 0, failed: 0, skipped: null, usage: null };
  if (!cfg.configured) { out.skipped = 'not-configured'; return out; }
  const nowMs = opts.now || Date.now(), today = todayMY(nowMs), month = today.slice(0, 7);
  let prices = (await blob(sb, orgId, 'marketPrices')) || {};
  prices.l = prices.l && typeof prices.l === 'object' ? prices.l : {};
  prices.fail = prices.fail && typeof prices.fail === 'object' ? prices.fail : {};
  prices.gone = prices.gone && typeof prices.gone === 'object' ? prices.gone : {};
  let sets = MARKET.cleanSets(await blob(sb, orgId, 'compSets'));
  const healed = await healRounded(sb, cfg, orgId, sets, prices, nowMs, month, opts.g);
  if (healed) { sets = MARKET.cleanSets(await blob(sb, orgId, 'compSets')); out.healed = healed; }
  const all = MARKET.watched(sets);
  const only = Array.isArray(opts.ids) ? opts.ids.map(MARKET.idKey) : null;
  const failedLately = (id) => prices.fail[id] && nowMs - Date.parse(prices.fail[id]) < RETRY_MS;
  const goneLately = (id) => prices.gone[id] && nowMs - Date.parse(prices.gone[id]) < GONE_MS;
  // never asked for: a listing Airbnb took offline this week, and an id still rounded (AirROI would only answer 404)
  let due = all.filter((l) => on(cfg, l.src) && !goneLately(l.id) && !MARKET.looksRounded(l.id) &&
    (only ? only.includes(MARKET.idKey(l.id)) : (MARKET.isDue(prices.l[l.id], sets.every, nowMs) || !hasPrices(prices.l[l.id])) && !failedLately(l.id)));
  let shared = 0;
  if (due.length) {
    // where each listing is priced from: the first group that watches it (its coordinates, currency and guests)
    const grps = await unitGroups(sb, orgId), ctxOf = {};
    Object.keys(sets.sets).forEach((k) => {
      const s = sets.sets[k], grp = grps.find((x) => x.key === k) || {};
      s.listings.forEach((l) => { if (!ctxOf[l.id]) ctxOf[l.id] = { today, lat: num(s.lat) !== null ? num(s.lat) : num(grp.lat), lng: num(s.lng) !== null ? num(s.lng) : num(grp.lng), currency: grp.currency || 'MYR', guests: grp.guests || 2 }; });
    });
    /* another subscriber (or this one) fetched it recently enough: take its prices from the shared cache, at no cost */
    const ctxFor = (l) => ctxOf[l.id] || { today, lat: null, lng: null, currency: 'MYR', guests: 2 };
    const cached = await readCache(sb, due.map((l) => MARKET.cacheKey(l, ctxFor(l))));
    due = due.filter((l) => {
      const row = cached[MARKET.cacheKey(l, ctxFor(l))];
      if (!row || !hasPrices(row) || MARKET.isDue({ at: row.at }, sets.every, nowMs) || (only && nowMs - Date.parse(row.at) > SHARED_FRESH_MS)) return true;
      prices.l[l.id] = { at: row.at, src: l.src, cur: row.cur, from: row.from_day, p: row.p, shared: true };
      delete prices.fail[l.id];
      shared++;
      return false;
    });
    let usage = prices.usage && prices.usage.month === month ? prices.usage : { month, usd: 0, calls: 0 };
    const errors = Array.isArray(prices.errors) ? prices.errors.slice(0, MAX_ERRORS) : [];
    let i = 0;
    const fresh = [];
    const deadline = opts.deadline || nowMs + 15000;
    async function worker() {
      while (i < due.length) {
        if (Date.now() + (due[i].src === 'google' ? CALL_MS : FAST_MS) > deadline) return;
        const l = due[i++], each = l.src === 'airbnb' ? MARKET.COST.airbnbRates : MARKET.COST.googleCalendar;
        if (usage.usd + each > sets.capUsd) { out.skipped = 'cap'; return; }
        usage = MARKET.addUsage(usage, month, each, 0); // reserve before the call, settled below
        try {
          const r = await PROVIDERS[l.src].prices(cfg, l, ctxFor(l), opts.g);
          usage = MARKET.addUsage(usage, month, r.usd - each, r.calls);
          const e = MARKET.toEntry(r.rows, today);
          if (!e.p.length) throw new MarketError(204, (l.src === 'airbnb' ? 'AirROI' : 'Google Hotels') + ' had no prices for ' + String(l.name || l.id).slice(0, 60) + ' (tried again in a few hours).', l.src);
          delete prices.fail[l.id]; delete prices.gone[l.id];
          prices.l[l.id] = { at: new Date(nowMs).toISOString(), src: l.src, cur: r.cur, from: e.from, p: e.p };
          fresh.push({ key: MARKET.cacheKey(l, ctxFor(l)), src: l.src, cur: r.cur, from_day: e.from, p: e.p, at: prices.l[l.id].at });
          out.fetched++;
        } catch (e) {
          usage = MARKET.addUsage(usage, month, e.status && e.status >= 400 && e.status < 500 ? -each : 0, e.status === 204 ? 0 : 1);
          prices.fail[l.id] = new Date(nowMs).toISOString();
          out.failed++;
          if (e.status === 404 && l.src === 'airbnb') {
            // Airbnb took the listing offline (or it no longer exists): marked Offline on the page, left out of the
            // averages, its old prices dropped, and not asked for (or paid for) again for a week
            prices.gone[l.id] = new Date(nowMs).toISOString();
            delete prices.l[l.id];
            out.gone = (out.gone || 0) + 1;
            continue;
          }
          errors.unshift({ at: new Date(nowMs).toISOString(), src: l.src, id: l.id, msg: String(e.message || e).slice(0, 200) });
          errors.length = Math.min(errors.length, MAX_ERRORS);
          // a failed listing waits RETRY_MS before it is tried again (a bad key or a removed listing does not spend)
        }
      }
    }
    if (due.length) await Promise.all(Array.from({ length: Math.min(PARALLEL, due.length) }, worker));
    await writeCache(sb, fresh);
    prices.usage = usage;
    prices.errors = errors;
  }
  const before = Object.keys(prices.l).length + Object.keys(prices.fail).length;
  prices = MARKET.prune(prices, all.map((l) => l.id), nowMs);
  Object.keys(prices.fail).forEach((id) => { if (!all.some((l) => l.id === id) || nowMs - Date.parse(prices.fail[id]) > RETRY_MS) delete prices.fail[id]; });
  Object.keys(prices.gone).forEach((id) => { if (!all.some((l) => l.id === id) || nowMs - Date.parse(prices.gone[id]) > GONE_MS) delete prices.gone[id]; });
  if (due.length || shared) prices.at = new Date(nowMs).toISOString();
  if (due.length || shared || healed || Object.keys(prices.l).length + Object.keys(prices.fail).length !== before) await savePrices(sb, orgId, prices);
  out.usage = prices.usage || null;
  out.shared = shared;
  return out;
}

/** The worker: workspaces with a competitor set, oldest fetch first, until the deadline. */
export async function syncDue(sb, cfg, opts = {}) {
  if (!cfg.configured) return { skipped: 'not-configured' };
  const rows = must(await sb.from('blobs').select('org_id, updated_at').eq('key', 'compSets'), 'load competitor sets') || [];
  const out = { workspaces: 0, fetched: 0, failed: 0, shared: 0 };
  await pruneCache(sb, opts.now || Date.now());
  const deadline = opts.deadline || Date.now() + 8000;
  for (const r of rows) {
    if (Date.now() + FAST_MS > deadline) break;
    try {
      const x = await refreshPrices(sb, cfg, r.org_id, { now: opts.now, deadline, g: opts.g });
      out.workspaces++; out.fetched += x.fetched; out.failed += x.failed; out.shared += x.shared || 0;
    } catch (e) { console.error('[market]', r.org_id + ':', e && e.message ? e.message : String(e)); }
  }
  return out;
}

export async function statusOf(sb, cfg, orgId) {
  const p = (await blob(sb, orgId, 'marketPrices')) || {};
  const month = todayMY().slice(0, 7);
  return { configured: cfg.configured, airbnb: cfg.airbnb, google: cfg.google, at: p.at || null, usage: p.usage && p.usage.month === month ? p.usage : { month, usd: 0, calls: 0 }, errors: Array.isArray(p.errors) ? p.errors.slice(0, 5) : [] };
}
