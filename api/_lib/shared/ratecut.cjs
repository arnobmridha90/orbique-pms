/* Empty-room price cut (Arnob, 2026-12-12: "reduce price of free rooms ... date picker, category or all free rooms,
 * reduce by %, show the net price after the cut for every category, confirm with my fingerprint, send it live to every
 * platform through Channex").
 * Shared by the page (app/pages/ratecut.js, inlined as O.ratecut_core) and node tests (tests/ratecut.test.mjs).
 *
 * It does what the hand-made cuts of Nov-Dec 2026 did, as one plan the page shows and then writes:
 *   - only nights on which a room type still has a free unit are cut (a sold-out type is closed on every site anyway)
 *   - on such a night every rate plan of the type is cut (Flexible, Non-refundable, Weekly, every site's own plan) and
 *     the plans of its units' own listings (Airbnb, Vrbo: unit types with listingOf), parents and followers together
 *   - a plan that follows another one (a site's plan = the Flexible price + a markup) keeps following when its parent is
 *     cut in the same run and the rule is a percentage: the follow rule then gives exactly the cut price. Otherwise
 *     (its own price set by hand, an amount rule, a parent outside the cut) it gets its own cut price.
 *   - a plan OUTSIDE the cut that follows a plan inside it (a no-AC type priced from another type's plan) is held at
 *     today's price on those nights, so a cut of one category never moves another
 *   - the unit prices (priceOverrides: website, walk-ins) are cut only for the units that are free on the night
 *   - the workspace's last-minute deal still comes on top when the rates are sent (it is applied at send time)
 * Every day it writes carries rc {id, at} (which cut, when): Undo puts back only days still as the cut left them, and the
 * database keeps a cut day when an app that had not seen the cut saves an older copy (supabase 0034).
 *
 *   validate(o)          -> problems[] (plain words)
 *   compute(o)           -> {ok, problems, factor, cats, days, units, plansCut, nightsCut}
 *   undoPlan(run, o)     -> {days: [{planId, iso, day}], units: [{u, d, value}], kept}
 *
 * o = {today, lastDay, from, to (both nights included), pct, typeIds (base types; null = every type),
 *      types, units, bookings, blocks, plans (ratePlans),
 *      typeAvailability (assign.cjs), rateOf(planId, iso), dayOf(planId, iso), override(unitId, iso), unitPrice(unitId, iso),
 *      lastMinute(iso) -> factor (1 = none), id, at}
 */
'use strict';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NIGHTS = 92;
const MIN_PCT = 1;
const MAX_PCT = 50;

function addDays(iso, n) { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function range(from, to) { const out = []; for (let d = from, k = 0; d <= to && k < 800; d = addDays(d, 1), k++) out.push(d); return out; }
function r2(n) { return Math.round(n * 100) / 100; }
function num(v) { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
function archived(x) { return !!(x && (x.archived === true || x.status === 'archived')); }
function clone(v) { return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); }
function same(a, b) { return a !== null && b !== null && Math.abs(a - b) < 0.005; }

/* the room types a person can pick: real types (not a unit's own listing), not archived */
function categories(types) { return (types || []).filter((t) => t && !t.listingOf && !archived(t)); }

function validate(o) {
  const p = [];
  const pct = num(o.pct);
  if (pct === null || pct < MIN_PCT || pct > MAX_PCT) p.push('Choose a cut between 1% and 50%.'); /* MIN_PCT, MAX_PCT */
  if (!ISO.test(o.from || '') || !ISO.test(o.to || '')) p.push('Choose the first and the last night.');
  else {
    if (o.to < o.from) p.push('The last night is before the first night.');
    if (o.from < o.today) p.push('The first night has already passed. Start today or later.');
    if (o.lastDay && o.to > o.lastDay) p.push('The last night is further ahead than prices are sent to the booking sites.');
    if (o.to >= o.from && range(o.from, o.to).length > MAX_NIGHTS) p.push('Choose at most 92 nights.'); /* MAX_NIGHTS */
  }
  const cats = categories(o.types);
  if (Array.isArray(o.typeIds) && !o.typeIds.filter((id) => cats.some((t) => t.id === id)).length) p.push('Choose at least one room category.');
  if (!cats.length) p.push('There are no room types to cut.');
  return p;
}

/* plans that follow come after the plan they follow */
function ordered(plans) {
  const byId = new Map(plans.map((p) => [p.id, p]));
  const out = [], seen = new Set();
  function visit(p, depth) {
    if (seen.has(p.id) || depth > 6) return;
    const f = p.follows && p.follows.planId ? byId.get(p.follows.planId) : null;
    if (f) visit(f, depth + 1);
    seen.add(p.id); out.push(p);
  }
  plans.forEach((p) => visit(p, 0));
  return out;
}

function compute(o) {
  const problems = validate(o);
  const res = { ok: false, problems, factor: 1, cats: [], days: [], units: [], plansCut: 0, nightsCut: 0 };
  if (problems.length) return res;
  const f = 1 - Number(o.pct) / 100;
  res.factor = f;
  const nights = range(o.from, o.to);
  const all = categories(o.types);
  const chosen = Array.isArray(o.typeIds) ? all.filter((t) => o.typeIds.includes(t.id)) : all;
  const plans = (o.plans || []).filter((p) => p && p.id && !archived(p));
  const units = (o.units || []).filter((u) => u && !archived(u));
  const avail = (q) => o.typeAvailability(Object.assign({ units: o.units || [], bookings: o.bookings || [], blocks: o.blocks || [], from: o.from, to: o.to }, q));
  const at = o.at || new Date().toISOString();
  const rc = { id: o.id || 'RC', at };

  /* which plans are cut on which night: planId -> Set of nights */
  const scope = new Map();
  const mainOf = (typeId) => plans.filter((p) => p.unitTypeId === typeId && p.primary)[0] || null;
  chosen.forEach((t) => {
    const tav = avail({ unitTypeId: t.id });
    const tUnits = units.filter((u) => u.unitTypeId === t.id);
    const listings = (o.types || []).filter((x) => x && x.listingOf && !archived(x) && tUnits.some((u) => u.id === x.listingOf));
    const typeIds = [t.id].concat(listings.map((x) => x.id));
    const freeOf = new Map(tUnits.map((u) => [u.id, avail({ listingOf: u.id })]));
    const main = mainOf(t.id);
    const cat = { typeId: t.id, name: t.name, units: tUnits.length, mainPlanId: main ? main.id : null, nights: [], freeNights: 0 };
    nights.forEach((iso, k) => {
      const a = tav[k] || { availability: 0 };
      const freeUnits = tUnits.filter((u) => { const x = freeOf.get(u.id); return x && x[k] && x[k].availability >= 1; }).map((u) => u.id);
      const row = { iso, free: a.availability >= 1, freeUnits, available: Math.max(0, a.availability || 0), now: null, after: null, lm: o.lastMinute ? o.lastMinute(iso) : 1 };
      if (main) { const r = num(o.rateOf(main.id, iso)); row.now = r !== null && r > 0 ? r : null; }
      cat.nights.push(row);
      if (!row.free) return;
      cat.freeNights++;
      res.nightsCut++;
      plans.filter((p) => typeIds.includes(p.unitTypeId)).forEach((p) => { if (!scope.has(p.id)) scope.set(p.id, new Set()); scope.get(p.id).add(iso); });
      /* the unit prices of the units that are free that night */
      freeUnits.forEach((uid) => {
        const cur = num(o.unitPrice(uid, iso));
        if (cur === null || cur <= 0) return;
        const was = num(o.override(uid, iso));
        res.units.push({ u: uid, d: iso, was: was !== null && was > 0 ? was : null, now: r2(cur * f) });
      });
    });
    res.cats.push(cat);
  });

  /* the new rate of every plan-night, parents first */
  const cut = new Map(); /* `${planId}|${iso}` -> new rate */
  ordered(plans).forEach((p) => {
    nights.forEach((iso) => {
      const key = p.id + '|' + iso;
      const day = o.dayOf(p.id, iso);
      const cur = num(o.rateOf(p.id, iso));
      const inCut = scope.has(p.id) && scope.get(p.id).has(iso);
      const fol = p.follows && p.follows.planId ? p.follows : null;
      const manual = !!(day && day.src === 'manual' && num(day.rate) !== null);
      if (!inCut) {
        /* outside the cut but following a plan that is cut: hold today's price */
        if (fol && cut.has(fol.planId + '|' + iso) && !manual && cur !== null && cur > 0) {
          res.days.push({ planId: p.id, iso, was: clone(day), day: Object.assign({}, clone(day) || {}, { rate: r2(cur), src: 'manual', rc, sent: { at, f: ['rate'] } }), held: true });
        }
        return;
      }
      if (cur === null || cur <= 0) return;
      let rate = r2(cur * f), src = 'manual';
      if (fol && !manual && fol.type !== 'amount' && cut.has(fol.planId + '|' + iso)) {
        rate = r2(cut.get(fol.planId + '|' + iso) * (1 + (num(fol.value) || 0) / 100));
        src = 'model';
      }
      cut.set(key, rate);
      res.days.push({ planId: p.id, iso, was: clone(day), day: Object.assign({}, clone(day) || {}, { rate, src, rc, sent: { at, f: ['rate'] } }), now: cur });
    });
  });
  res.plansCut = new Set(res.days.filter((x) => !x.held).map((x) => x.planId)).size;
  res.cats.forEach((c) => c.nights.forEach((n) => {
    if (n.free && c.mainPlanId && cut.has(c.mainPlanId + '|' + n.iso)) n.after = cut.get(c.mainPlanId + '|' + n.iso);
  }));
  res.ok = res.days.length > 0 || res.units.length > 0;
  if (!res.ok) problems.push(res.nightsCut ? 'Nothing to cut: those nights have no prices yet.' : 'Every unit is booked on those nights, so there is nothing to cut.');
  return res;
}

/* Undo: the days and unit prices still as the run left them go back to what they were before it.
 * run {id, days: [{p, d, rate}], units: [[u, d, was, now]]}; o {today, dayOf, override, at}
 * A day someone changed since (another price, another cut) is kept and counted in `kept`. */
function undoPlan(run, o) {
  const out = { days: [], units: [], kept: 0 };
  const at = o.at || new Date().toISOString();
  (run.days || []).forEach((x) => {
    if (x.d < o.today) return;
    const day = o.dayOf(x.p, x.d);
    if (!day || !day.rc || day.rc.id !== run.id || !same(num(day.rate), num(x.rate))) { out.kept++; return; }
    const back = Object.assign({}, clone(x.was) || {}, { rc: { id: run.id, at, undo: true }, sent: { at, f: ['rate'] } });
    if (!x.was || num(x.was.rate) === null) { delete back.rate; delete back.src; }
    out.days.push({ planId: x.p, iso: x.d, day: back });
  });
  (run.units || []).forEach((e) => {
    const [u, d, was, now] = e;
    if (d < o.today) return;
    const cur = num(o.override(u, d));
    if (!same(cur, num(now))) { out.kept++; return; }
    out.units.push({ u, d, value: num(was) });
  });
  return out;
}

module.exports = { MAX_NIGHTS, MIN_PCT, MAX_PCT, categories, validate, compute, undoPlan, range, addDays };
