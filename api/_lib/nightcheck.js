/* The daily night by night check (Health page): does every booking site's feed hold the same open and closed nights as
 * Orbique? Private module (api/_lib is not an endpoint).
 *
 * Once a day per workspace, after 6 AM, for the next NIGHTS nights of every connected building:
 *   1. Orbique's own numbers now: free units per room type (channex_type_availability) and closed nights per rate plan
 *   2. what the channel manager really holds and hands to the booking sites, asked from Channex itself
 *      (GET /availability and /restrictions), not from Orbique's memory of what it sent
 *   3. the two compared, night by night, room type by room type and site by site
 * Nights with a change still waiting to be sent are left out. A difference counts only when a second look, at least
 * CONFIRM_MS later, still finds it, so a booking landing during the check is never reported as a problem.
 *
 * It reads the channel manager, not the pages of Airbnb or Booking.com: a site that ignores its feed is not seen here.
 * One such case is known and listed (hidden): a guest moved to another unit in Orbique still blocks the listing they
 * booked on that site, so nights that are free in Orbique cannot be booked there.
 *
 *   compareNights(input)        pure: {types, issues, closed, sites}
 *   hiddenNights(input)         pure: [{type, nights}]
 *   runNights(sb, prop, opts)   one building: the comparison with the live numbers
 *   nightsDue(sb, opts)         the minute job: workspaces not checked today, or waiting for the second look
 *   checkNow(sb, orgId, opts)   the owner's "Compare nights now"
 *   resendNights(sb, orgId)     the owner's "Send these nights again": Orbique's own numbers, for the differing nights only
 *   nightItems(v, now)          the rows of the Health page; blob nightCheck {at, day, from, nights, props: [...]}
 */
import { records, blob, must, selectAll, tracked, todayMY, addDays, dateRange, archived } from './channex-db.js';
import { channexConfig } from './channex.js';
import { loadContext, computeAvailability, computeRestrictions, markDates } from './channex-sync.js';

export const NIGHTS = 90;
export const CONFIRM_MS = 9 * 60000; // the minute job comes by every 10 minutes, give or take a second
export const RETRY_MS = 60 * 60000;
const FROM_HOUR = 6;
const HOUR = 3600000;
const MAX_ISSUES = 40;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dm = (iso) => Number(iso.slice(8, 10)) + ' ' + MON[Number(iso.slice(5, 7)) - 1];
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');

/** ['2027-01-02','2027-01-03','2027-01-07'] -> "2-3 Jan, 7 Jan" (at most `max` runs, then "and N more"). */
export function nightsText(list, max = 6) {
  const runs = [];
  for (const d of [...new Set(list)].sort()) {
    const last = runs[runs.length - 1];
    if (last && addDays(last[1], 1) === d) last[1] = d; else runs.push([d, d]);
  }
  const text = runs.slice(0, max).map(([a, b]) => (a === b ? dm(a) : a.slice(0, 7) === b.slice(0, 7) ? Number(a.slice(8, 10)) + '-' + dm(b) : dm(a) + ' - ' + dm(b)));
  if (runs.length > max) text.push('and ' + (runs.length - max) + ' more');
  return text.join(', ');
}

/* The booking site a rate plan is for, by its name ("Booking.com Non-refundable"), and how Channex names that channel. */
const SITES = [
  ['airbnb', 'Airbnb', /air\s*bnb/i], ['booking', 'Booking.com', /booking\s*\.?\s*com/i], ['agoda', 'Agoda', /agoda/i],
  ['trip', 'Trip.com', /trip\s*\.?\s*com|ctrip/i], ['expedia', 'Expedia', /expedia/i], ['vrbo', 'Vrbo', /vrbo|homeaway/i]
];
export const siteOf = (name) => { const s = SITES.find((x) => x[2].test(String(name || ''))); return s ? s[0] : null; };
export const siteName = (key) => { const s = SITES.find((x) => x[0] === key); return s ? s[1] : key; };

/**
 * Compare. input:
 *   dates   [iso]
 *   types   [{id, name, listing: bool, ours: {iso: free units}, theirs: {iso: free units} | null}]
 *   plans   [{id, typeId, name, ours: {iso: closed}, theirs: {iso: closed} | null}]
 *   waiting Set of `${target}|${iso}` with a change not sent yet
 *   active  Set of connected site keys (null: every site)
 * -> {types: [{id, name, listing, free, sites: {key: nights on sale there}}], sites: [keys],
 *     issues: [{kind, target, type, site?, nights}], closed: [{type, site, nights}]}
 *   issue kinds: 'oversell' (the site feed shows more rooms than are free), 'hidden' (fewer rooms than are free),
 *                'open' (a plan Orbique closed is on sale), 'shut' (a plan Orbique opened is closed), 'missing' (not there)
 *   closed: nights one site has no rate open for a room that other sites are selling
 */
export function compareNights({ dates, types, plans, waiting = new Set(), active = null }) {
  const issues = [], out = [], closed = [], seen = new Set();
  const add = (kind, target, type, nights, site) => { if (nights.length) issues.push(Object.assign({ kind, target, type, nights }, site ? { site } : {})); };
  const listed = new Set(types.filter((t) => t.listing).flatMap((t) => plans.filter((p) => p.typeId === t.id).map((p) => siteOf(p.name))).filter(Boolean));
  for (const t of types) {
    const over = [], under = [], missing = [];
    for (const d of dates) {
      if (waiting.has(t.id + '|' + d)) continue;
      const a = Number(t.ours[d]) || 0, b = t.theirs && t.theirs[d];
      if (b === undefined || b === null) { missing.push(d); continue; }
      if (Number(b) > a) over.push(d); else if (Number(b) < a) under.push(d);
    }
    add('oversell', t.id, t.name, over); add('hidden', t.id, t.name, under); add('missing', t.id, t.name, missing);
    const row = { id: t.id, name: t.name, listing: !!t.listing, free: dates.filter((d) => t.ours[d] > 0).length, sites: {} };
    const onSale = {};
    for (const p of plans.filter((x) => x.typeId === t.id)) {
      const site = siteOf(p.name);
      if (site && active && !active.has(site)) continue;
      // a single-unit site (Airbnb, Vrbo) sells through its own listings: its plan on the whole room type is not in use
      if (site && !t.listing && listed.has(site)) continue;
      const open = [], shut = [], gone = [];
      for (const d of dates) {
        const b = p.theirs && p.theirs[d];
        const sold = !(t.theirs && t.theirs[d] > 0);
        if (site && b === false && !sold) { onSale[site] = onSale[site] || new Set(); onSale[site].add(d); }
        else if (site && !onSale[site]) onSale[site] = new Set();
        if (waiting.has(p.id + '|' + d)) continue;
        if (b === undefined || b === null) { gone.push(d); continue; }
        // Channex reports every rate as closed on a night with no free unit: that is a full room, not a difference
        if (p.ours[d] && !b) open.push(d); else if (!p.ours[d] && b && !sold) shut.push(d);
      }
      add('open', p.id, t.name, open, p.name); add('shut', p.id, t.name, shut, p.name); add('missing', p.id, t.name, gone, p.name);
    }
    const keys = Object.keys(onSale);
    for (const k of keys) {
      seen.add(k);
      row.sites[k] = onSale[k].size;
      const off = dates.filter((d) => !onSale[k].has(d) && keys.some((o) => o !== k && onSale[o].has(d)));
      if (off.length) closed.push({ type: t.name, site: k, nights: off });
    }
    out.push(row);
  }
  return { types: out, sites: SITES.map((s) => s[0]).filter((k) => seen.has(k)), issues, closed };
}

/**
 * Nights a listing is free in Orbique but blocked on its own site, because a guest who booked that listing sits in another unit.
 *   listings [{id, name, unit, ours: {iso: free}}]; bookings (live, not cancelled) with listingTypeId
 */
export function hiddenNights({ dates, listings, bookings }) {
  const out = [];
  for (const l of listings) {
    const nights = dates.filter((d) => l.ours[d] > 0 && bookings.some((b) => b.listingTypeId === l.id && b.propertyId && b.propertyId !== l.unit && b.checkIn <= d && d < b.checkOut));
    if (nights.length) out.push({ type: l.name, nights });
  }
  return out;
}

const byDate = (rows, field) => {
  const out = new Map();
  for (const r of rows) { const o = out.get(r.target_id) || {}; o[r.date] = r.value[field]; out.set(r.target_id, o); }
  return out;
};

export async function runNights(sb, prop, opts = {}) {
  const cfg = opts.config || channexConfig();
  const from = opts.today || todayMY(opts.now);
  const dates = dateRange(from, addDays(from, NIGHTS - 1));
  const to = dates[dates.length - 1];
  const pid = prop.channex_property_id, orgId = prop.org_id;
  const ask = (path, extra) => tracked(sb, cfg, {
    method: 'GET', path, query: Object.assign({ 'filter[property_id]': pid, 'filter[date][gte]': from, 'filter[date][lte]': to }, extra),
    orgId, propertyId: pid, source: 'feed', request: opts.request, timeoutMs: 8000
  });
  const [av, rs] = await Promise.all([ask('/availability'), ask('/restrictions', { 'filter[restrictions]': 'stop_sell' })]);
  if (!isObj(av.data) || !isObj(rs.data)) throw new Error('The channel manager gave an answer Orbique could not read.');

  const ctx = await loadContext(sb, prop, cfg);
  const live = [...ctx.roomTypes.values()].filter((m) => { const t = ctx.unitTypes.get(m.unit_type_id); return !m.retired && t && !archived(t); });
  const plansIn = [...ctx.ratePlans.values()].filter((m) => { const p = ctx.plans.get(m.plan_id); return !m.retired && p && !archived(p) && live.some((t) => t.unit_type_id === m.unit_type_id); });
  const all = new Set(dates);
  const ours = byDate((await computeAvailability(sb, prop, new Map(live.map((m) => [m.unit_type_id, all])), ctx)).rows, 'availability');
  const shut = byDate((await computeRestrictions(sb, prop, new Map(plansIn.map((m) => [m.plan_id, all])), ctx)).rows, 'stop_sell');
  // read last: a change made while this ran is in here, and its nights are left out
  const marks = await selectAll(() => sb.from('channex_outbox').select('id, target_id, date_from, date_to').eq('channex_property_id', pid).order('id'), 'load waiting changes');
  const waiting = new Set();
  for (const [id, set] of markDates(marks, from, to)) for (const d of set) waiting.add(id + '|' + d);

  const types = live.map((m) => {
    const t = ctx.unitTypes.get(m.unit_type_id);
    return { id: m.unit_type_id, name: String(t.name || m.unit_type_id), listing: !!t.listingOf, unit: t.listingOf || null, ours: ours.get(m.unit_type_id) || {}, theirs: isObj(av.data[m.room_type_id]) ? av.data[m.room_type_id] : null };
  });
  const plans = plansIn.map((m) => {
    const raw = rs.data[m.rate_plan_id];
    const theirs = isObj(raw) ? Object.fromEntries(Object.entries(raw).filter(([, v]) => isObj(v) && v.stop_sell !== undefined && v.stop_sell !== null).map(([d, v]) => [d, v.stop_sell === true || v.stop_sell === 1 || v.stop_sell === 'true'])) : null;
    return { id: m.plan_id, typeId: m.unit_type_id, name: String(ctx.plans.get(m.plan_id).name || ''), ours: shut.get(m.plan_id) || {}, theirs };
  });
  const channels = (Array.isArray(prop.channels) ? prop.channels : []).filter((c) => isObj(c) && c.isActive !== false);
  const active = channels.length ? new Set(channels.map((c) => siteOf(c.channel) || siteOf(c.title)).filter(Boolean)) : null;
  const r = compareNights({ dates, types, plans, waiting, active });
  const listings = types.filter((t) => t.listing);
  const bookings = listings.length ? (await records(sb, orgId, 'bookings', (q) => q.gte('data->>checkOut', from).in('data->>listingTypeId', listings.map((t) => t.id)))).filter((b) => !['cancelled', 'deleted', 'no_show'].includes(b.status)) : [];
  return Object.assign({ id: pid, from, nights: dates.length, checked: types.length * dates.length, hidden: hiddenNights({ dates, listings, bookings }) }, r);
}

/* ---------- saving, the second look, the schedule ---------- */

const keysOf = (p) => new Set((p.issues || []).flatMap((i) => i.nights.map((d) => i.kind + '|' + i.target + '|' + d)));

/** Keep the differences both looks found (confirmed); the rest wait for the next look. */
export function confirm(prev, next, now) {
  const before = prev && prev.look && now - Date.parse(prev.look) >= CONFIRM_MS && now - Date.parse(prev.look) < 3 * HOUR ? new Map((prev.props || []).map((p) => [p.id, new Set(p.seen || [])])) : new Map();
  let open = 0;
  const props = next.map((p) => {
    const was = before.get(p.id) || new Set(), now_ = keysOf(p);
    const issues = p.issues.map((i) => Object.assign({}, i, { nights: i.nights.filter((d) => was.has(i.kind + '|' + i.target + '|' + d)) })).filter((i) => i.nights.length);
    const sure = issues.reduce((a, i) => a + i.nights.length, 0);
    open += now_.size - sure;
    return Object.assign({}, p, { issues: issues.slice(0, MAX_ISSUES), seen: [...now_].slice(0, 5000) });
  });
  return { props, open };
}

const save = async (sb, orgId, v) => must(await sb.from('blobs').upsert({ org_id: orgId, key: 'nightCheck', data: { v } }, { onConflict: 'org_id,key' }), 'save night check');

/** One look at every connected building of a workspace, saved. */
export async function checkNow(sb, orgId, opts = {}) {
  const now = opts.now || Date.now(), cfg = opts.config || channexConfig();
  const props = opts.props || must(await sb.from('channex_properties').select('org_id, channex_property_id, currency, channels').eq('env', cfg.env).eq('org_id', orgId).eq('status', 'live'), 'load properties') || [];
  const prev = (await blob(sb, orgId, 'nightCheck').catch(() => null)) || {};
  if (!props.length) return null;
  const iso = new Date(now).toISOString();
  try {
    const got = [];
    for (const p of props) got.push(await runNights(sb, p, Object.assign({}, opts, { config: cfg, now })));
    const c = confirm(prev, got, now);
    const v = { at: iso, look: iso, day: todayMY(now), again: c.open > 0, waiting: c.open, props: c.props };
    await save(sb, orgId, v);
    return v;
  } catch (e) {
    // keep the last good result; say when the last try failed, and try again in an hour
    const v = Object.assign({}, prev, { failedAt: iso, error: String((e && e.message) || e).slice(0, 160) });
    await save(sb, orgId, v);
    if (opts.throws) throw e;
    return v;
  }
}

export function isDue(v, now) {
  const hour = new Date(now + 8 * HOUR).getUTCHours();
  if (!v) return hour >= FROM_HOUR;
  if (v.failedAt && now - Date.parse(v.failedAt) < RETRY_MS) return false;
  if (v.again && v.look && now - Date.parse(v.look) >= CONFIRM_MS) return true;
  return v.day !== todayMY(now) && hour >= FROM_HOUR;
}

export async function nightsDue(sb, opts = {}) {
  const now = opts.now || Date.now(), cfg = opts.config || channexConfig();
  const props = must(await sb.from('channex_properties').select('org_id, channex_property_id, currency, channels').eq('env', cfg.env).eq('status', 'live'), 'load properties') || [];
  const out = { orgs: 0, checked: 0 };
  for (const orgId of [...new Set(props.map((p) => p.org_id))]) {
    out.orgs++;
    if (opts.deadline && Date.now() > opts.deadline - 8000) break;
    if (!isDue(await blob(sb, orgId, 'nightCheck'), now)) continue;
    await checkNow(sb, orgId, { config: cfg, now, request: opts.request, props: props.filter((p) => p.org_id === orgId) });
    out.checked++;
  }
  return out;
}

/** Send Orbique's own numbers again for the nights that differ. Resolves how many nights were queued. */
export async function resendNights(sb, orgId) {
  const v = await blob(sb, orgId, 'nightCheck');
  let n = 0;
  for (const p of (v && v.props) || []) {
    for (const i of p.issues || []) {
      const kind = ['oversell', 'hidden'].includes(i.kind) || (i.kind === 'missing' && !i.site) ? 'availability' : 'restrictions';
      const runs = [];
      for (const d of i.nights) { const last = runs[runs.length - 1]; if (last && addDays(last[1], 1) === d) last[1] = d; else runs.push([d, d]); }
      for (const [a, b] of runs) n += Number(must(await sb.rpc('channex_invalidate', { p_org: orgId, p_prop: p.id, p_kind: kind, p_target: i.target, p_from: a, p_to: b, p_reason: 'night check' }), 'send again')) || 0;
    }
  }
  if (n) await save(sb, orgId, Object.assign({}, v, { again: true })); // and look again once they have gone out
  return n;
}

/* ---------- the Health page ---------- */

const SAY = {
  oversell: (i) => i.type + ': more rooms on sale than are free on ' + nightsText(i.nights) + ' (risk of a double booking)',
  hidden: (i) => i.type + ': free in Orbique but not on sale on ' + nightsText(i.nights),
  open: (i) => i.type + ', ' + i.site + ': on sale although you closed it on ' + nightsText(i.nights),
  shut: (i) => i.type + ', ' + i.site + ': closed although you opened it on ' + nightsText(i.nights),
  missing: (i) => i.type + (i.site ? ', ' + i.site : '') + ': nothing saved at the channel manager for ' + nightsText(i.nights)
};
export const issueText = (i) => (SAY[i.kind] ? SAY[i.kind](i) : '');

/** [{id, status, detail, fix?}] for healthcheck.js, and the table for the page. */
export function nightItems(v, now) {
  if (!v || (!v.at && !v.failedAt)) return [{ id: 'nights', status: 'off', detail: 'The first comparison runs by itself after 6 AM.' }];
  const age = v.at ? now - Date.parse(v.at) : NaN;
  if (!(age < 50 * HOUR)) return [{ id: 'nights', status: 'warn', detail: 'Not compared ' + (v.at ? 'for more than 2 days' : 'yet') + '. Last problem: ' + (v.error || 'unknown') }];
  const props = v.props || [], issues = props.flatMap((p) => p.issues || []);
  const nights = props.length ? props[0].nights : 0;
  const risky = issues.some((i) => i.kind === 'oversell' || i.kind === 'open');
  const waiting = v.waiting && v.again ? ' ' + plural(v.waiting, 'difference') + ' seen once; Orbique looks again in 10 minutes before calling it a problem.' : '';
  const out = [{
    id: 'nights', status: risky ? 'bad' : issues.length ? 'warn' : 'ok',
    detail: issues.length ? issues.slice(0, 4).map(issueText).join('. ') + (issues.length > 4 ? '. And ' + (issues.length - 4) + ' more.' : '.')
      : 'The next ' + nights + ' nights match for ' + plural(props.reduce((a, p) => a + p.types.length, 0), 'room type and listing', 'room types and listings') + '.' + waiting
  }];
  if (issues.length) out[0].fix = 'resend-nights';
  const hidden = props.flatMap((p) => p.hidden || []);
  if (hidden.length) out.push({ id: 'nights-moved', status: 'ok', detail: 'A guest who booked these listings stays in another unit, so the listing stays blocked on its own site while the unit is free: ' + hidden.slice(0, 5).map((h) => h.type + ' ' + nightsText(h.nights)).join('; ') + '. Other sites can still sell them.' });
  const closed = props.flatMap((p) => p.closed || []);
  if (closed.length) out.push({ id: 'nights-closed', status: 'ok', detail: 'Closed in Orbique on one site while another sells the same room: ' + closed.slice(0, 5).map((c) => c.type + ', ' + siteName(c.site) + ' ' + nightsText(c.nights, 3)).join('; ') + (closed.length > 5 ? '; and ' + (closed.length - 5) + ' more' : '') + '.' });
  return out;
}

/** What the page's table needs, without the working lists. */
export function nightView(v) {
  if (!v || !v.at) return null;
  return { at: v.at, props: (v.props || []).map((p) => ({ id: p.id, from: p.from, nights: p.nights, sites: p.sites.map((k) => ({ key: k, name: siteName(k) })), types: p.types, bad: [...new Set((p.issues || []).map((i) => i.type))] })) };
}
