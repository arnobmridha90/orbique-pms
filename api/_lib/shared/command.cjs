/* The in-app assistant's plan checker (Arnob, 2026-11-27: "I can write inside the app what I want and it gets done").
 * Shared by the page (app/server/assistant.js, as O.command) and the server (api/_lib/command.js, which reads the model's
 * plan with normalize()).
 *
 * The model (Claude, api/_lib/command.js) turns what the owner typed into a list of steps. Nothing here trusts it: every
 * step is checked against the workspace's own data before anything changes, and a plan with one bad step is not applied
 * at all.
 *
 *   ACTIONS                      what a step may do
 *   normalize(raw)               the model's step -> a clean step (known fields, right types), or null
 *   check(step, w)               -> {ok, problems[], warn[], risky, text}: is the step possible, and in plain words what it does
 *   checkPlan(steps, w)          -> {ok, steps: [check results], risky, problems[]}; steps are checked in order, as if the
 *                                   earlier ones were already done (a swap then a move sees the swap)
 *
 * w (the workspace as the page holds it): {today, lastDay?, bookings, units, types, blocks, rateOf(typeId, iso)?, unitsOfType(typeId)?, hasPlan(typeId)?}
 *   booking {id, guest: {name}, propertyId, unitTypeId, checkIn, checkOut, status, channel, channex, guests, revealed?}
 *   cutPlan({from, to, pct, typeIds, bookings, blocks})? -> the empty-room price cut worked out by the page (ratecut.cjs compute)
 *   unit {id, unitNo, name, short, unitTypeId, archived}; type {id, name, maxGuests}; block {id, propertyId, start, end (exclusive), note}
 *
 * risky: the owner taps Confirm first (cancellations, date changes that move money, prices over more than 7 nights or
 * more than 30% away from today's price, cuts of the open nights, stopping sales). Everything else is applied straight away and can be undone.
 * Tasks, requests, expenses, payments, stock, percentage price changes and numbers are in command-more.cjs.
 * Guest messages are never part of a plan: the owner sends those by hand.
 */
'use strict';

/* tasks, requests, expenses, payments, stock, numbers: the second half of the steps, in its own file */
const MORE = (typeof window !== 'undefined' && window.O && window.O.command_more) ? window.O.command_more : require('./command-more.cjs');

const ACTIONS = ['move_booking', 'swap_units', 'swap_with_unit', 'edit_booking', 'cancel_booking', 'create_booking', 'set_price', 'reset_price', 'cut_open_nights', 'set_restrictions', 'block_dates', 'unblock_dates'].concat(MORE.ACTIONS);
const MAX_BOOKING_NIGHTS = 60;   /* one direct booking, as in the New booking form; longer stays are split (split: 'monthly') */
const MAX_SPLIT_NIGHTS = 366;
const MAX_STEPS = 100;            /* one request; the model is told to say so when there is more */
const MAX_NIGHTS = 366;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n || 200) : '');
const iso = (v) => { const d = typeof v === 'string' ? v.trim() : '', t = ISO.test(d) ? Date.parse(d + 'T00:00:00Z') : NaN; return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === d ? d : ''; }; /* a real day: not 31 February */
function toUTC(d) { const p = d.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function addDays(d, n) { return new Date(toUTC(d) + n * 864e5).toISOString().slice(0, 10); }
function diff(a, b) { return Math.round((toUTC(b) - toUTC(a)) / 864e5); }
function dow(d) { return new Date(toUTC(d)).getUTCDay(); }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmt(d) { return +d.slice(8, 10) + ' ' + MON[+d.slice(5, 7) - 1]; }
function fmtRange(a, b) { return a === b ? fmt(a) : (a.slice(0, 7) === b.slice(0, 7) ? +a.slice(8, 10) + '–' + fmt(b) : fmt(a) + ' – ' + fmt(b)); }
function fmtRangeY(a, b) { return a.slice(0, 4) === b.slice(0, 4) ? fmtRange(a, b) + ' ' + b.slice(0, 4) : fmt(a) + ' ' + a.slice(0, 4) + ' – ' + fmt(b) + ' ' + b.slice(0, 4); }
function money(n) { return 'RM' + (Math.round(n * 100) / 100).toLocaleString('en-US'); }
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function normalize(raw) {
  if (!isObj(raw) || ACTIONS.indexOf(raw.action) < 0) return null;
  const s = { action: raw.action };
  ['booking', 'booking_b', 'unit', 'unit_type', 'copy_guest_from'].forEach((k) => { const v = str(raw[k], 80); if (v) s[k] = v; });
  ['from', 'to', 'check_in', 'check_out'].forEach((k) => { const v = iso(raw[k]); if (v) s[k] = v; });
  if (Array.isArray(raw.units)) { const u = raw.units.map((x) => str(x, 80)).filter(Boolean).slice(0, 30); if (u.length) s.units = u; }
  if (Array.isArray(raw.unit_types)) { const u = raw.unit_types.map((x) => str(x, 80)).filter(Boolean).slice(0, 30); if (u.length) s.unit_types = Array.from(new Set(u)); }
  if (Array.isArray(raw.block_ids)) { const u = raw.block_ids.map((x) => str(x, 80)).filter(Boolean).slice(0, 60); if (u.length) s.block_ids = u; }
  if (Array.isArray(raw.weekdays)) { const w = raw.weekdays.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6); if (w.length && w.length < 7) s.weekdays = Array.from(new Set(w)).sort(); }
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() && isFinite(+v) ? +v : null);
  if (num(raw.price) !== null) s.price = Math.round(num(raw.price) * 100) / 100;
  if (num(raw.percent) !== null) s.percent = Math.round(num(raw.percent) * 100) / 100;
  if (num(raw.total) !== null) s.total = Math.round(num(raw.total) * 100) / 100;
  const cc = str(raw.country, 2).toUpperCase(); if (/^[A-Z]{2}$/.test(cc)) s.country = cc;
  const srcId = str(raw.source, 20); if (/^[a-z]+$/.test(srcId)) s.source = srcId; /* direct, website or a booking site's id */
  if (raw.split === 'monthly') s.split = 'monthly';
  const ref = str(raw.ref, 24); if (s.action === 'create_booking' && /^[a-z][\w.-]*$/i.test(ref)) s.ref = ref; /* what later steps call this new booking */
  if (isObj(raw.part) && Number.isInteger(raw.part.n) && Number.isInteger(raw.part.of) && raw.part.n >= 1 && raw.part.n <= raw.part.of && raw.part.of <= 24) s.part = { n: raw.part.n, of: raw.part.of, group: str(raw.part.group, 40) };
  if (num(raw.guests) !== null) s.guests = Math.round(num(raw.guests));
  if (num(raw.min_stay) !== null) s.min_stay = Math.round(num(raw.min_stay));
  if (num(raw.max_stay) !== null) s.max_stay = Math.round(num(raw.max_stay)); /* 0 = no maximum */
  ['stop_sell', 'closed_to_arrival', 'closed_to_departure'].forEach((k) => { if (typeof raw[k] === 'boolean') s[k] = raw[k]; });
  const gn = str(raw.guest_name, 120); if (gn) s.guest_name = gn;
  const ph = str(raw.phone, 40); if (ph) s.phone = ph;
  const em = str(raw.email, 120); if (em) s.email = em;
  if (typeof raw.note === 'string') s.note = raw.note.trim().slice(0, 1000);
  ['arrival_time', 'departure_time'].forEach((k) => { const v = str(raw[k], 5); if (TIME.test(v)) s[k] = v; });
  return MORE.normalize(raw, s);
}

/* ---------- lookups ---------- */
function unitLabel(u) { return u ? (u.unitNo ? u.unitNo : u.short || u.name || u.id) : 'no unit'; }
function findUnit(w, key) {
  if (!key) return null;
  const k = String(key).trim().toLowerCase().replace(/^unit\s+/, '');
  return w.units.find((u) => u.id === key) || w.units.find((u) => u.unitNo && String(u.unitNo).toLowerCase() === k) || null;
}
function findType(w, key) {
  if (!key) return null;
  const k = String(key).trim().toLowerCase();
  return w.types.find((t) => t.id === key) || w.types.find((t) => String(t.name).toLowerCase() === k) || w.types.find((t) => String(t.name).toLowerCase().indexOf(k) === 0) || null;
}
function findBooking(w, key) { return key ? w.bookings.find((b) => b.id === key) || w.bookings.find((b) => b.reservationCode && String(b.reservationCode) === String(key)) || w.bookings.find((b) => b.ref && b.ref === key) || null : null; }
const live = (b) => b && b.status !== 'cancelled' && b.status !== 'no_show';
const otaLocked = (b) => !!(b && b.channel && b.channel !== 'direct' && b.channex);
const gname = (b) => (b && b.guest && b.guest.name) || 'the guest';
function typeName(w, id) { const t = w.types.find((x) => x.id === id); return t ? t.name : ''; }

/* what else is at the unit on those nights, in the plan's working copy */
function clash(w, unitId, ci, co, skip) {
  const b = w.bookings.find((o) => skip.indexOf(o.id) < 0 && o.propertyId === unitId && live(o) && o.status !== 'checked_out' && o.checkIn < co && ci < o.checkOut);
  if (b) return gname(b) + ' ' + fmtRange(b.checkIn, addDays(b.checkOut, -1));
  const k = (w.blocks || []).find((x) => x.propertyId === unitId && x.start < co && ci < x.end);
  return k ? 'a block ' + fmtRange(k.start, addDays(k.end, -1)) : '';
}
function nightsIn(from, to, weekdays) {
  const out = []; let d = from;
  while (d <= to && out.length <= MAX_NIGHTS) { if (!weekdays || weekdays.indexOf(dow(d)) >= 0) out.push(d); d = addDays(d, 1); }
  return out;
}

/* a long stay as one booking per month: 9 Jan -> 8 Apr = 9 Jan-9 Feb, 9 Feb-9 Mar, 9 Mar-8 Apr. The day of the month
   stays the check-in day (the 31st becomes the month's last day); the last part ends on the real check-out. */
function addMonth(d, n, day) {
  const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + n, yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return yy + '-' + String(mm + 1).padStart(2, '0') + '-' + String(Math.min(day, last)).padStart(2, '0');
}
function monthlyParts(ci, co) {
  const out = []; const day = +ci.slice(8, 10); let a = ci;
  for (let i = 1; a < co && out.length < 24; i++) { let b = addMonth(ci, i, day); if (b >= co || diff(b, co) < 7) b = co; out.push([a, b]); a = b; }
  return out;
}
/* steps as the page carries them out: a create_booking with split 'monthly' becomes one create_booking per month,
   each at the agreed monthly amount (total) or the nightly price */
let groupSeq = 0;
function expand(steps) {
  const out = [];
  (Array.isArray(steps) ? steps : []).forEach((s) => {
    if (!s || s.action !== 'create_booking' || s.split !== 'monthly' || !s.check_in || !s.check_out || s.check_out <= s.check_in || diff(s.check_in, s.check_out) > MAX_SPLIT_NIGHTS) { out.push(s); return; }
    const parts = monthlyParts(s.check_in, s.check_out);
    if (parts.length < 2) { const one = Object.assign({}, s); delete one.split; out.push(one); return; }
    const group = 'SG' + Date.now().toString(36).toUpperCase() + (++groupSeq);
    parts.forEach((p, i) => { const x = Object.assign({}, s, { check_in: p[0], check_out: p[1], part: { n: i + 1, of: parts.length, group: group } }, s.ref ? { ref: s.ref + '.' + (i + 1) } : {}); delete x.split; out.push(x); });
  });
  return out;
}

/* what command-more.cjs uses from here */
const HELP = { fmt, fmtRange, fmtRangeY, money, DOW, addDays, diff, nightsIn, unitLabel, findUnit, findType, findBooking };

/* ---------- one step ---------- */
function check(step, w) {
  const r = { ok: true, problems: [], warn: [], risky: false, text: '', step: step };
  const no = (m) => { r.ok = false; r.problems.push(m); };
  if (!step || ACTIONS.indexOf(step.action) < 0) { no('Orbique cannot do this step.'); return r; }
  if (MORE.ACTIONS.indexOf(step.action) >= 0) return MORE.check(step, w, r, HELP);
  const today = w.today;
  const bookingFor = (key, label) => {
    const b = findBooking(w, key);
    if (!b) { no('Booking ' + (key || '(not named)') + ' was not found.'); return null; }
    if (label !== 'any' && !live(b)) no(gname(b) + "'s booking is " + (b.status === 'cancelled' ? 'cancelled' : 'not active') + '.');
    return b;
  };
  const shown = (b) => (b.revealed || b.codeStatus === 'sent' || b.status === 'checked_in');

  switch (step.action) {
    case 'move_booking': {
      const b = bookingFor(step.booking); const u = findUnit(w, step.unit);
      if (!u) no('Unit ' + (step.unit || '(not named)') + ' was not found.');
      if (!b || !u) break;
      r.text = 'Move ' + gname(b) + ' (' + fmtRange(b.checkIn, b.checkOut) + ') from ' + unitLabel(w.units.find((x) => x.id === b.propertyId)) + ' to ' + unitLabel(u);
      if (b.status === 'checked_out') no(gname(b) + ' has already checked out.');
      if (u.archived) no(unitLabel(u) + ' is archived.');
      if (u.id === b.propertyId) { no(gname(b) + ' is already in ' + unitLabel(u) + '.'); break; }
      const c = clash(w, u.id, b.checkIn, b.checkOut, [b.id]); if (c) no(unitLabel(u) + ' is taken: ' + c + '.');
      if (b.unitTypeId && u.unitTypeId && u.unitTypeId !== b.unitTypeId) r.warn.push(gname(b) + ' booked ' + (typeName(w, b.unitTypeId) || 'another type') + '; ' + unitLabel(u) + ' is ' + (typeName(w, u.unitTypeId) || 'another type') + '.');
      if (shown(b)) r.warn.push(gname(b) + ' may already have the old unit number: tell them.');
      if (r.ok) { b.propertyId = u.id; }
      break;
    }
    case 'swap_units': {
      const a = bookingFor(step.booking), b = bookingFor(step.booking_b);
      if (!a || !b) break;
      if (a.id === b.id) { no('Pick two different bookings to swap.'); break; }
      const ua = w.units.find((x) => x.id === a.propertyId), ub = w.units.find((x) => x.id === b.propertyId);
      if (!ua || !ub) { no((ua ? gname(b) : gname(a)) + ' has no unit yet, so there is nothing to swap.'); break; }
      r.text = 'Swap units: ' + gname(a) + ' ' + unitLabel(ua) + ' → ' + unitLabel(ub) + ', ' + gname(b) + ' ' + unitLabel(ub) + ' → ' + unitLabel(ua);
      if (a.status === 'checked_out' || b.status === 'checked_out') no('One of these guests has already checked out.');
      const c1 = clash(w, ub.id, a.checkIn, a.checkOut, [a.id, b.id]); if (c1) no(unitLabel(ub) + ' is taken for ' + gname(a) + "'s dates: " + c1 + '.');
      const c2 = clash(w, ua.id, b.checkIn, b.checkOut, [a.id, b.id]); if (c2) no(unitLabel(ua) + ' is taken for ' + gname(b) + "'s dates: " + c2 + '.');
      if (ua.unitTypeId !== ub.unitTypeId) r.warn.push(unitLabel(ua) + ' is ' + (typeName(w, ua.unitTypeId) || 'one type') + ' and ' + unitLabel(ub) + ' is ' + (typeName(w, ub.unitTypeId) || 'another') + ': each guest gets a different room type than they booked.');
      [a, b].forEach((x) => { if (shown(x)) r.warn.push(gname(x) + ' may already have the old unit number: tell them.'); });
      if (r.ok) { a.propertyId = ub.id; b.propertyId = ua.id; }
      break;
    }
    case 'swap_with_unit': {
      /* the booking changes places with everyone who is in that unit on its nights (assign.cjs swapPlan, as Swap units does) */
      const b = bookingFor(step.booking), u = findUnit(w, step.unit);
      if (!u) no('Unit ' + (step.unit || '(not named)') + ' was not found.'); else if (u.archived) no(unitLabel(u) + ' is archived.');
      if (!b || !u || !r.ok) break;
      const from = w.units.find((x) => x.id === b.propertyId);
      if (!from) { no(gname(b) + ' has no unit yet, so there is nothing to swap.'); break; }
      if (from.id === u.id) { no(gname(b) + ' is already in ' + unitLabel(u) + '.'); break; }
      if (b.status === 'checked_out') { no(gname(b) + ' has already checked out.'); break; }
      if (!w.swapPlan) { no('Swapping with a whole unit is not available here.'); break; }
      const p = w.swapPlan({ booking: b, unitId: u.id, bookings: w.bookings, blocks: w.blocks || [], today: today });
      r.text = 'Swap units: ' + p.moves.map((m) => gname(m.booking) + ' (' + fmtRange(m.booking.checkIn, m.booking.checkOut) + ') ' + unitLabel(w.units.find((x) => x.id === m.from)) + ' → ' + unitLabel(w.units.find((x) => x.id === m.to))).join(', ');
      if (p.problem) { no(p.problem.kind === 'block' ? unitLabel(w.units.find((x) => x.id === p.problem.unitId)) + ' is blocked ' + fmtRange(p.problem.block.start, addDays(p.problem.block.end, -1)) + '.' : gname(p.problem.booking) + ' has already checked out.'); break; }
      if (!p.others) { no('Nobody is in ' + unitLabel(u) + ' on those nights: move the booking instead.'); break; }
      if (p.others > 1) r.risky = true;
      p.moves.forEach((m) => {
        const to = w.units.find((x) => x.id === m.to);
        if (m.booking.unitTypeId && to.unitTypeId && to.unitTypeId !== m.booking.unitTypeId) r.warn.push(gname(m.booking) + ' booked ' + (typeName(w, m.booking.unitTypeId) || 'another type') + '; ' + unitLabel(to) + ' is ' + (typeName(w, to.unitTypeId) || 'another type') + '.');
        if (shown(m.booking)) r.warn.push(gname(m.booking) + ' may already have the old unit number: tell them.');
      });
      p.moves.forEach((m) => { m.booking.propertyId = m.to; });
      break;
    }
    case 'edit_booking': {
      const b = bookingFor(step.booking, 'any'); if (!b) break;
      const bits = [];
      const ci = step.check_in || b.checkIn, co = step.check_out || b.checkOut;
      const dates = ci !== b.checkIn || co !== b.checkOut;
      if (dates) {
        bits.push('dates ' + fmtRange(b.checkIn, b.checkOut) + ' → ' + fmtRange(ci, co));
        if (!live(b) || b.status === 'checked_out') no('Only an upcoming or current stay can change dates.');
        if (otaLocked(b)) no('Dates of a ' + (b.channel || 'booking site') + ' booking change on that site; the change then arrives here by itself.');
        if (co <= ci) no('Check-out must be after check-in.');
        else if (!(b.monthlyPrice > 0) && diff(ci, co) > 90) no('A booking can be at most 90 nights.');
        else if (diff(ci, co) > MAX_NIGHTS) no('A booking can be at most 12 months.');
        if (ci !== b.checkIn && (ci < today || b.status === 'checked_in')) no('The check-in date cannot change to the past or after the guest arrived.');
        if (co !== b.checkOut && co <= today) no('Check-out cannot be in the past.');
        if (b.propertyId && co > ci) { const c = clash(w, b.propertyId, ci, co, [b.id]); if (c) no(unitLabel(w.units.find((x) => x.id === b.propertyId)) + ' is taken: ' + c + '.'); }
        r.risky = true; /* the price follows the nights */
        r.warn.push('The price follows the new number of nights: check it, and settle any difference with the guest.');
      }
      if (step.guests !== undefined) {
        const t = w.types.find((x) => x.id === b.unitTypeId), max = t && +t.maxGuests > 0 ? +t.maxGuests : 8;
        if (step.guests < 1 || step.guests > max) no('Guests must be between 1 and ' + max + '.');
        else if (step.guests !== b.guests) bits.push('guests ' + (b.guests || '?') + ' → ' + step.guests);
      }
      if (step.guest_name && step.guest_name !== gname(b)) bits.push('name → ' + step.guest_name);
      if (step.phone !== undefined && step.phone !== ((b.guest || {}).phone || '')) bits.push('phone → ' + step.phone);
      if (step.email !== undefined) { if (step.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(step.email)) no('The email address does not look right.'); else bits.push('email → ' + step.email); }
      if (step.note !== undefined && step.note !== (b.notes || '')) bits.push(step.note ? 'note → "' + step.note.slice(0, 80) + '"' : 'note removed');
      if (step.arrival_time && step.arrival_time !== b.checkInTime) bits.push('arrival ' + step.arrival_time);
      if (step.departure_time && step.departure_time !== b.checkOutTime) bits.push('departure ' + step.departure_time);
      r.text = 'Edit ' + gname(b) + "'s booking: " + (bits.join(', ') || 'nothing to change');
      if (!bits.length) no('Nothing would change on ' + gname(b) + "'s booking.");
      if (r.ok && dates) { b.checkIn = ci; b.checkOut = co; }
      break;
    }
    case 'cancel_booking': {
      const b = bookingFor(step.booking, 'any'); if (!b) break;
      r.text = 'Cancel ' + gname(b) + "'s booking (" + fmtRange(b.checkIn, b.checkOut) + ')';
      r.risky = true;
      if (b.status !== 'confirmed' && b.status !== 'pending') no('Only an upcoming booking can be cancelled.');
      if (otaLocked(b)) no('Cancel this on ' + (b.channel || 'the booking site') + '; the cancellation then arrives here by itself.');
      if (b.paidAt) r.warn.push('The guest has paid: arrange any refund with them.');
      if (r.ok) b.status = 'cancelled';
      break;
    }
    case 'create_booking': {
      r.risky = true; /* a new booking closes the nights on every booking site: one tap first */
      const src = step.copy_guest_from ? findBooking(w, step.copy_guest_from) : null;
      if (step.copy_guest_from && !src) no('Booking ' + step.copy_guest_from + ' (to copy the guest from) was not found.');
      const g = src ? (src.guest || {}) : {};
      const name = step.guest_name || g.name || '';
      const ci = step.check_in, co = step.check_out;
      let u = step.unit ? findUnit(w, step.unit) : null, t = step.unit_type ? findType(w, step.unit_type) : null;
      if (step.unit && !u) no('Unit ' + step.unit + ' was not found.');
      if (step.unit_type && !t && !u) no('Room type ' + step.unit_type + ' was not found.');
      if (!step.unit && !step.unit_type) no('Say which unit or room type.');
      if (u && u.archived) no(unitLabel(u) + ' is archived.');
      if (u && !t) t = w.types.find((x) => x.id === u.unitTypeId) || null;
      if (!name) no("Say the guest's name.");
      if (!ci || !co) { no('Say the check-in and check-out dates.'); break; }
      if (co <= ci) { no('Check-out must be after check-in.'); break; }
      const nights = diff(ci, co);
      if (ci < today) no('A new booking must start today or later.');
      if (nights > MAX_BOOKING_NIGHTS) no('One booking can be at most ' + MAX_BOOKING_NIGHTS + ' nights: split a long stay into monthly bookings.');
      if (!u && t && w.unitsOfType) { /* any free unit of the type, as the New booking form's "Any free ... unit" */
        u = w.unitsOfType(t.id).filter((x) => !x.archived).find((x) => !clash(w, x.id, ci, co, [])) || null;
        if (!u) no('No ' + t.name + ' unit is free for all of ' + fmtRange(ci, co) + '.');
      } else if (u) { const c = clash(w, u.id, ci, co, []); if (c) no(unitLabel(u) + ' is taken: ' + c + '.'); }
      const max = t && +t.maxGuests > 0 ? +t.maxGuests : 8;
      const guests = step.guests !== undefined ? step.guests : (src && +src.guests > 0 ? +src.guests : 2);
      if (guests < 1 || guests > max) no('Guests must be between 1 and ' + max + '.');
      const email = step.email !== undefined ? step.email : (g.email || '');
      const phone = step.phone !== undefined ? step.phone : (g.phone || '');
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) no('The email address does not look right.');
      const src_ = step.source || 'direct', site = src_ !== 'direct' && src_ !== 'website' ? (w.channels && w.channels[src_]) || null : null;
      if (src_ !== 'direct' && src_ !== 'website' && !site) no('The booking site ' + src_ + ' was not found.');
      let fee = null;
      if (site) { /* copied by hand from a booking site: what the guest paid there, its commission included */
        if (step.total === undefined) no('Say the total the guest paid on ' + site.name + '.');
        else {
          fee = step.fee !== undefined ? step.fee : Math.round(step.total * (site.feePct || 0) * 100) / 100;
          if (fee < 0 || fee > step.total) no('The commission should be between 0 and what the guest paid.');
          else r.warn.push('Commission ' + money(fee) + (step.fee === undefined ? ' (estimated at ' + Math.round((site.feePct || 0) * 100) + '%)' : '') + ', so you get ' + money(step.total - fee) + '.');
        }
        r.warn.push('If ' + site.name + ' is connected to Orbique, its bookings arrive by themselves: add one by hand only when it did not.');
      }
      const hasTotal = step.total !== undefined, hasPrice = step.price !== undefined;
      if (hasTotal && hasPrice) no('Give the nightly price or the total, not both.');
      else if (hasTotal ? !(step.total > 0) : !(step.price > 0)) no('Say the price: a nightly price, or the total the guest pays for this booking.');
      const money_ = hasTotal ? money(step.total) + ' in total (' + money(Math.round(step.total / nights * 100) / 100) + ' a night)' : hasPrice ? money(step.price) + ' a night (' + money(step.price * nights) + ' before cleaning and tax)' : '';
      const part = step.part ? ' – part ' + step.part.n + ' of ' + step.part.of : '';
      r.text = 'New ' + (site ? site.name : src_ === 'website' ? 'website' : 'direct') + ' booking' + part + ': ' + (name || 'guest') + ', ' + (u ? unitLabel(u) : (t ? 'any ' + t.name : '')) + ', ' + fmtRange(ci, addDays(co, -1)) + ' (check-out ' + fmt(co) + ', ' + nights + (nights === 1 ? ' night' : ' nights') + '), ' + guests + (guests === 1 ? ' guest' : ' guests') + (money_ ? ', ' + money_ : '');
      if (hasPrice && step.price > 0 && (step.price < 50 || step.price > 5000)) r.warn.push('Check the amount: ' + money(step.price) + ' a night.');
      if (step.part && nights < 28) r.warn.push('This part is ' + nights + ' nights, shorter than a month, at the same amount.');
      if (!phone && !email) r.warn.push('No phone or email: add one so the invoice can be sent.');
      if (src) r.warn.push('Guest details copied from ' + gname(src) + "'s booking " + fmtRange(src.checkIn, src.checkOut) + '.');
      if (r.ok && u) w.bookings.push({ id: '_new' + w.bookings.length, guest: { name: name }, propertyId: u.id, unitTypeId: u.unitTypeId, checkIn: ci, checkOut: co, status: 'confirmed', channel: site ? src_ : 'direct', isNew: true, ref: step.ref || '', guests: guests, nights: nights, total: hasTotal ? step.total : step.price * nights });
      r.resolved = { unitId: step.unit && u ? u.id : null, typeId: !step.unit && t ? t.id : null, name: name, phone: phone, email: email, country: step.country || g.country || '', guests: guests, nights: nights, fee: fee };
      break;
    }
    case 'set_price': case 'reset_price': case 'set_restrictions': {
      const t = findType(w, step.unit_type);
      if (!t) { no('Room type ' + (step.unit_type || '(not named)') + ' was not found.'); break; }
      const from = step.from, to = step.to || step.from;
      if (!from) { no('Say which nights.'); break; }
      if (to < from) { no('The last night is before the first.'); break; }
      if (from < today) no('Prices can only change from today on.');
      if (w.lastDay && to > w.lastDay) no('Prices can be set up to ' + fmt(w.lastDay) + ' only.');
      const nights = nightsIn(from, to, step.weekdays);
      if (nights.length > MAX_NIGHTS) { no('That is more than a year of nights.'); break; }
      if (!nights.length) { no('No nights match.'); break; }
      if (w.hasPlan && !w.hasPlan(t.id)) no(t.name + ' has no main rate plan yet (Channels), so its price cannot be set here.');
      const when = fmtRange(from, to) + (step.weekdays ? ' (' + step.weekdays.map((d) => DOW[d]).join(', ') + ' only)' : '') + ', ' + nights.length + (nights.length === 1 ? ' night' : ' nights');
      const n = w.unitsOfType ? w.unitsOfType(t.id).length : 0, all = n > 1 ? ' (all ' + n + ' units, every booking site)' : ' (every booking site)';
      if (step.action !== 'set_restrictions') {
        if ((w.priced || []).some((p) => p.cut && p.typeId === t.id && p.from <= to && from <= p.to)) no('Another step already changes the price of ' + t.name + ' on some of these nights. Ask for one at a time.');
        w.priced = (w.priced || []).concat({ typeId: t.id, from: from, to: to });
      }
      if (step.action === 'set_price') {
        if (!(step.price > 0)) { no('Say the new price.'); break; }
        r.text = 'Set ' + t.name + ' to ' + money(step.price) + ' a night for ' + when + all;
        const now = w.rateOf ? nights.map((d) => w.rateOf(t.id, d)).filter((x) => x > 0) : [];
        const far = now.some((x) => Math.abs(step.price - x) / x > 0.3);
        if (nights.length > 7 || far) r.risky = true;
        if (far) r.warn.push('This is more than 30% away from the price now (' + money(Math.min.apply(null, now)) + (Math.min.apply(null, now) !== Math.max.apply(null, now) ? '–' + money(Math.max.apply(null, now)) : '') + ').');
        if (step.price < 100 || step.price > 5000) { r.risky = true; r.warn.push('Check the amount: ' + money(step.price) + ' a night.'); }
      } else if (step.action === 'reset_price') {
        r.text = 'Put ' + t.name + ' back on the normal price for ' + when + all;
        if (nights.length > 7) r.risky = true;
      } else {
        const bits = [];
        if (step.min_stay !== undefined) { if (step.min_stay < 1 || step.min_stay > 30) no('Minimum stay must be 1 to 30 nights.'); else bits.push('minimum stay ' + step.min_stay + (step.min_stay === 1 ? ' night' : ' nights')); }
        if (step.stop_sell !== undefined) { bits.push(step.stop_sell ? 'stop selling (closed on every site)' : 'open for sale again'); if (step.stop_sell) r.risky = true; }
        if (step.max_stay !== undefined) { if (step.max_stay < 0 || step.max_stay > 365 || (step.max_stay && step.min_stay > step.max_stay)) no('Maximum stay must be 0 (no maximum) to 365 nights, and not below the minimum stay.'); else bits.push(step.max_stay ? 'maximum stay ' + step.max_stay + (step.max_stay === 1 ? ' night' : ' nights') : 'no maximum stay'); }
        if (step.closed_to_arrival !== undefined) bits.push(step.closed_to_arrival ? 'no check-in on these days' : 'check-in allowed again');
        if (step.closed_to_departure !== undefined) bits.push(step.closed_to_departure ? 'no check-out on these days' : 'check-out allowed again');
        if (!bits.length) no('Say what to change: minimum or maximum stay, check-in or check-out days, or open / close for sale.');
        r.text = t.name + ': ' + bits.join(', ') + ' for ' + when;
      }
      break;
    }
    case 'cut_open_nights': {
      /* a percentage off the nights that still have a free unit: the same cut as Calendar -> Cut empty-room prices */
      const keys = step.unit_types || (step.unit_type ? [step.unit_type] : []);
      if (!keys.length) { no('Say which room types, or all of them.'); break; }
      const real = w.types.filter((t) => !t.listingOf && !t.archived && t.status !== 'archived');
      const every = keys.some((k) => /^all$/i.test(k));
      const ts = every ? real : keys.map((k) => findType({ types: real }, k));
      ts.forEach((t, i) => { if (!t) no('Room type ' + keys[i] + ' was not found.'); });
      if (!(step.percent > 0)) no('Say how many percent to take off.');
      if (step.weekdays) no('A cut covers every open night between two dates: ask for each weekend by its dates.');
      let from = step.from || today, to = step.to;
      if (!to) no('Say the last night of the cut.');
      if (!r.ok) break;
      /* "8/1/2026" typed at the end of December 2026 is next January, not eleven months ago */
      const later = (d) => { const n = d < today ? iso((+d.slice(0, 4) + 1) + d.slice(4)) : d; return n || d; };
      if (to < today) {
        const a = later(from), b = later(to);
        if (b >= today && b >= a && diff(today, b) < 92) { r.warn.push(fmt(to) + ' ' + to.slice(0, 4) + ' has passed, so this uses ' + fmt(b) + ' ' + b.slice(0, 4) + '.'); from = a; to = b; }
      }
      const ids = Array.from(new Set(ts.map((t) => t.id)));
      const hit = (w.priced || []).find((p) => ids.indexOf(p.typeId) >= 0 && p.from <= to && from <= p.to);
      if (hit) { no('Another step already changes the price of ' + typeName(w, hit.typeId) + ' on some of these nights. Ask for one at a time.'); break; }
      r.risky = true; /* always one tap, then the fingerprint */
      r.text = 'Take ' + step.percent + '% off the open nights of ' + (every ? 'every room type' : ts.map((t) => t.name).join(', ')) + ', ' + fmtRangeY(from, to) + ' (last night ' + fmt(to) + ', every booking site)';
      if (!w.cutPlan) { no('Open-night price cuts are not available here.'); break; }
      const q = { from: from, to: to, pct: step.percent, typeIds: every ? null : ids };
      const cut = w.cutPlan(Object.assign({ bookings: w.bookings, blocks: w.blocks }, q));
      if (!cut.ok) { cut.problems.forEach(no); break; }
      cut.cats.forEach((c) => {
        const main = cut.days.filter((x) => x.planId === c.mainPlanId && !x.held);
        const again = main.filter((x) => x.was && x.was.rc && !x.was.rc.undo).length;
        if (again) r.warn.push(c.name + ': ' + again + (again === 1 ? ' of these nights was' : ' of these nights were') + ' already cut before. This comes off the price now, on top of that.');
        const low = c.nights.filter((n) => n.free && n.after !== null && n.after < 100);
        if (low.length) r.warn.push(c.name + ' goes down to ' + money(Math.min.apply(null, low.map((n) => n.after))) + ' a night.');
      });
      w.priced = (w.priced || []).concat((every ? real.map((t) => t.id) : ids).map((id) => ({ typeId: id, from: from, to: to, cut: true })));
      r.resolved = q;
      r.cut = cut;
      break;
    }
    case 'block_dates': {
      const keys = step.units || (step.unit ? [step.unit] : []);
      const us = keys.map((k) => findUnit(w, k));
      if (!keys.length) no('Say which units.');
      keys.forEach((k, i) => { if (!us[i]) no('Unit ' + k + ' was not found.'); });
      const from = step.from, to = step.to || step.from;
      if (!from) { no('Say which nights.'); break; }
      if (to < from) { no('The last night is before the first.'); break; }
      if (to < today) no('Those nights are in the past.');
      if (diff(from, to) > MAX_NIGHTS) no('That is more than a year of nights.');
      const end = addDays(to, 1);
      us.filter(Boolean).forEach((u) => { const c = clash(w, u.id, from, end, []); if (c) no(unitLabel(u) + ' has ' + c + ' then. Move or cancel it first.'); });
      r.text = 'Block ' + us.filter(Boolean).map(unitLabel).join(', ') + ' for ' + fmtRange(from, to) + (step.note ? ' (' + step.note.slice(0, 60) + ')' : '');
      if (r.ok) us.forEach((u, i) => w.blocks.push({ id: '_new' + i + '_' + u.id, propertyId: u.id, start: from, end: end }));
      break;
    }
    case 'unblock_dates': {
      const ids = step.block_ids || [];
      if (!ids.length) { no('Say which blocks to open.'); break; }
      const found = ids.map((id) => (w.blocks || []).find((x) => x.id === id));
      ids.forEach((id, i) => { if (!found[i]) no('Block ' + id + ' was not found.'); });
      r.text = 'Open again: ' + found.filter(Boolean).map((k) => unitLabel(w.units.find((u) => u.id === k.propertyId)) + ' ' + fmtRange(k.start, addDays(k.end, -1))).join('; ');
      if (r.ok) w.blocks = w.blocks.filter((x) => ids.indexOf(x.id) < 0);
      break;
    }
  }
  return r;
}

/* the whole plan, in order, on a working copy (the page's data is not touched) */
function checkPlan(steps, w0) {
  const w = Object.assign({}, w0, {
    bookings: (w0.bookings || []).map((b) => Object.assign({}, b)),
    blocks: (w0.blocks || []).map((b) => Object.assign({}, b))
  }, MORE.copy(w0));
  const all = expand(steps), list = all.slice(0, MAX_STEPS);
  const out = list.map((s) => check(s, w));
  const problems = [];
  out.forEach((r) => r.problems.forEach((p) => problems.push(p)));
  const over = all.length - list.length;
  if (over) problems.push('One request can hold at most ' + MAX_STEPS + ' steps: ask for the last ' + over + ' in a new request.');
  return { ok: out.length > 0 && problems.length === 0, steps: out, risky: out.some((r) => r.risky), readOnly: out.length > 0 && out.every((r) => MORE.READ_ONLY.indexOf(r.step.action) >= 0), problems: problems, over: over };
}

/* the steps that can be done when others cannot: what is left is checked again until all of it holds (a step may have
   counted on one that fell away) */
function checkGood(steps, w0) {
  let c = checkPlan(steps, w0);
  for (let i = 0; i < MAX_STEPS && c.steps.some((r) => !r.ok); i++) c = checkPlan(c.steps.filter((r) => r.ok).map((r) => r.step), w0);
  return c;
}

/* what was wrong with a plan, for the model to put right */
function problemsText(c) {
  return c.steps.map((r, i) => (r.ok ? '' : 'Step ' + (i + 1) + ' (' + r.step.action + (r.text ? ': ' + r.text : '') + '): ' + r.problems.join(' '))).filter(Boolean)
    .concat(c.over ? [c.problems[c.problems.length - 1]] : []).join('\n');
}

module.exports = { ACTIONS, READ_ONLY: MORE.READ_ONLY, MAX_STEPS, MAX_BOOKING_NIGHTS, normalize, expand, monthlyParts, check, checkPlan, checkGood, problemsText, findUnit, findType, findBooking, nightsIn, otaLocked, addDays };
