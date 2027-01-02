/* More steps for the in-app assistant (Arnob, 2026-12-27: "maximize the capabilities of the assistant"): tasks, unit
 * requests, expenses, payments, booking amounts, prices up or down by a percentage, stock, numbers and opening pages.
 * command.cjs holds the first steps and hands every action listed here to this file; the rules are the same: nothing
 * the model says is trusted, each step is checked against the workspace's own data before anything changes, and money is
 * worked out by code, never by the model.
 *
 *   ACTIONS                     what a step here may do
 *   READ_ONLY                   steps that only show something (no Confirm, nothing saved, nothing to undo)
 *   normalize(raw, s)           adds this file's fields to the clean step s
 *   check(step, w, r, H)        fills in r for one step (see command.cjs check()); H: command.cjs's lookups
 *   copy(w)                     the parts of the workspace these steps change, copied for a dry run
 *
 * w, next to what command.cjs lists: {now 'YYYY-MM-DDTHH:MM', viewer, tasks, staff [{id, name, assignable}], requests, expenses,
 *   expenseTypes [name], expenseClass(type), payMethods, bookingPayMethods, claimMethod, channels {id: {name, feePct}},
 *   items [{id, name, unit, sized, sizes}], onHand(itemId, size), pages {id: name}, report({from, to, by}) -> table}
 *
 * Shared by the page (inlined by scripts/build.mjs as O.command_more, before command.cjs) and the server.
 */
'use strict';

/* lists of bookings, free nights, expenses, tasks and reviews: show_list shows what the model can also look up */
const LOOK = (typeof window !== 'undefined' && window.O && window.O.command_look) ? window.O.command_look : require('./command-look.cjs');

const ACTIONS = ['create_task', 'edit_task', 'delete_task', 'create_request', 'cancel_request',
  'add_expense', 'edit_expense', 'delete_expense', 'record_payment', 'set_booking_price', 'set_still_charged',
  'change_price', 'move_stock', 'show_numbers', 'show_list', 'open_page'];
const READ_ONLY = ['show_numbers', 'show_list', 'open_page'];
const TASK_TYPES = ['Turnover', 'Housekeeping', 'Inspection', 'Maintenance', 'Restock'];
const PRIORITIES = ['high', 'medium', 'low'];
const TASK_STATUS = ['todo', 'in_progress', 'done'];
const STATUS_WORD = { todo: 'to do', in_progress: 'in progress', done: 'done' };
const REQUEST_KINDS = { repair: 'Repair', replace: 'Replacement', purchase: 'New item', service: 'Service', cleaning: 'Cleaning', other: 'Request' };
const STOCK_MOVES = ['in', 'used', 'count', 'write_off'];
const BY = ['total', 'month', 'unit', 'room_type', 'site', 'expense_type'];
const MAX_PRICE_NIGHTS = 120;
const MAX_AMOUNT = 100000;         /* one expense, as in the Expenses form */
const realDay = (x) => { const t = Date.parse(x + 'T00:00:00Z'); return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === x; }; /* not 31 February */
const DUE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() && isFinite(+v) ? +v : null);
const round2 = (x) => Math.round(x * 100) / 100;
const oneOf = (v, list) => (list.indexOf(v) >= 0 ? v : '');

function normalize(raw, s) {
  ['task', 'request', 'expense', 'item'].forEach((k) => { const v = str(raw[k], 80); if (v) s[k] = v; });
  [['title', 120], ['location', 40], ['expense_type', 60], ['other_type', 60], ['method', 60], ['size', 40], ['supplier', 80], ['paid_by', 80], ['page', 30]]
    .forEach((x) => { const v = str(raw[x[0]], x[1]); if (v) s[x[0]] = v; });
  const pick = { task_type: TASK_TYPES, priority: PRIORITIES, status: TASK_STATUS, kind: Object.keys(REQUEST_KINDS), move: STOCK_MOVES, by: BY, cost_class: ['opex', 'capex'] };
  Object.keys(pick).forEach((k) => { const v = oneOf(raw[k], pick[k]); if (v) s[k] = v; });
  const due = str(raw.due, 16); if (DUE.test(due) && realDay(due.slice(0, 10))) s.due = due;
  const day = str(raw.date, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(day) && realDay(day)) s.date = day;
  if (Array.isArray(raw.assignees)) s.assignees = Array.from(new Set(raw.assignees.map((x) => str(x, 80)).filter(Boolean))).slice(0, 10);
  ['amount', 'fee', 'cost', 'quantity', 'amount_change'].forEach((k) => { const v = num(raw[k]); if (v !== null) s[k] = round2(v); });
  if (s.action === 'show_list') { const q = LOOK.normalize(Object.assign({}, raw, { what: raw.list })); if (q) { delete q.what; Object.assign(s, q, { list: raw.list }); } }
  if (num(raw.charged_percent) !== null) s.charged_percent = Math.round(num(raw.charged_percent));
  return s;
}

const COPIED = ['tasks', 'requests', 'expenses'];
function copy(w0) {
  const out = { stockDelta: {} };
  COPIED.forEach((k) => { out[k] = (w0[k] || []).map((x) => Object.assign({}, x)); });
  return out;
}

function byId(list, id) { return (list || []).find((x) => x && x.id === id) || null; }
function person(w, key) {
  const k = String(key).toLowerCase(), all = w.staff || [];
  const hit = all.find((x) => x.id === key) || all.find((x) => String(x.name).toLowerCase() === k);
  if (hit) return hit;
  const part = all.filter((x) => String(x.name).toLowerCase().split(' ').indexOf(k) >= 0);
  return part.length === 1 ? part[0] : null;
}
function byName(list, key) { const k = String(key).toLowerCase(); return (list || []).find((x) => String(x).toLowerCase() === k) || ''; }

function check(step, w, r, H) {
  const no = (m) => { r.ok = false; r.problems.push(m); };
  const T = w.today, fmt = H.fmt, money = H.money;
  const unitOf = (key) => { const u = H.findUnit(w, key); if (!u) no('Unit ' + key + ' was not found.'); else if (u.archived) no(H.unitLabel(u) + ' is archived.'); return u; };
  const label = (pid) => { const u = pid && w.units.find((x) => x.id === pid); return u ? H.unitLabel(u) : ''; };
  const dueText = (x) => fmt(x.slice(0, 10)) + ' ' + x.slice(11, 16);
  const people = () => {
    const out = []; (step.assignees || []).forEach((k) => {
      const p = person(w, k);
      if (!p) no((byId(w.staff, k) || { name: k }).name + ' is not on the team.'); else if (p.assignable === false) no(p.name + ' cannot be given tasks (Staff Access).'); else out.push(p);
    });
    return out;
  };
  const names = (list) => list.map((p) => p.name).join(', ');
  const bookingFor = () => { const b = H.findBooking(w, step.booking); if (!b) no('Booking ' + (step.booking || '(not named)') + ' was not found.'); return b; };
  const guest = (b) => (b.guest && b.guest.name) || 'the guest';
  const siteName = (id) => (w.channels && w.channels[id] ? w.channels[id].name : id);

  switch (step.action) {
    /* ---------------------------------------------------------------- tasks */
    case 'create_task': {
      if (!step.title) no('Say what the task is.');
      if (!step.task_type) step.task_type = 'Maintenance';
      const u = step.unit ? unitOf(step.unit) : null, who = people();
      if (!step.due) no('Say when it is due.'); else if (step.due.slice(0, 10) < T) no('The due date is in the past.');
      r.resolved = { unitId: u ? u.id : null, assigneeIds: step.assignees ? who.map((p) => p.id) : null };
      r.text = 'New task: ' + (step.title || '?') + ' (' + step.task_type + ')' + (u ? ', ' + H.unitLabel(u) : '') + (step.due ? ', due ' + dueText(step.due) : '') + (who.length ? ', for ' + names(who) : '') + (step.priority && step.priority !== 'medium' ? ', ' + step.priority + ' priority' : '');
      break;
    }
    case 'edit_task': {
      const t = byId(w.tasks, step.task); if (!t) { no('Task ' + (step.task || '(not named)') + ' was not found.'); break; }
      const bits = [], u = step.unit ? unitOf(step.unit) : null, who = people();
      if (step.title && step.title !== t.title) bits.push('name → ' + step.title);
      if (step.task_type && step.task_type !== t.type) bits.push('type → ' + step.task_type);
      if (u && u.id !== t.propertyId) { if (t.auto) no('An automatic task stays with its unit.'); else bits.push('unit → ' + H.unitLabel(u)); }
      if (step.due && step.due !== t.due) { if (step.due.slice(0, 10) < T) no('The due date is in the past.'); bits.push('due ' + dueText(step.due)); }
      if (step.priority && step.priority !== t.priority) bits.push(step.priority + ' priority');
      if (step.assignees && who.map((p) => p.id).sort().join() !== (t.assigneeIds || (t.assigneeId ? [t.assigneeId] : [])).slice().sort().join()) bits.push(who.length ? 'for ' + names(who) : 'nobody assigned');
      if (step.note !== undefined && step.note !== (t.note || '')) bits.push(step.note ? 'note → "' + step.note.slice(0, 80) + '"' : 'note removed');
      if (step.status && step.status !== t.status) bits.push(step.status === 'done' ? 'mark done' : STATUS_WORD[step.status]);
      r.text = 'Task "' + t.title + '"' + (t.propertyId ? ' (' + label(t.propertyId) + ')' : '') + ': ' + (bits.join(', ') || 'nothing to change');
      if (!bits.length) no('Nothing would change on the task "' + t.title + '".');
      if (step.status === 'done' && t.status !== 'done' && t.openItems > 0) r.warn.push(t.openItems + (t.openItems === 1 ? ' checklist item is' : ' checklist items are') + ' not ticked.');
      r.resolved = { unitId: u ? u.id : null, assigneeIds: step.assignees ? who.map((p) => p.id) : null };
      if (r.ok && step.status) t.status = step.status;
      break;
    }
    case 'delete_task': {
      const t = byId(w.tasks, step.task); if (!t) { no('Task ' + (step.task || '(not named)') + ' was not found.'); break; }
      r.risky = true;
      r.text = 'Delete the task "' + t.title + '"' + (t.propertyId ? ' (' + label(t.propertyId) + ')' : '') + (t.due ? ', due ' + dueText(t.due) : '');
      if (t.requestId) no('This task belongs to a unit request: cancel the request instead.');
      if (r.ok) w.tasks = w.tasks.filter((x) => x !== t);
      break;
    }

    /* ---------------------------------------------------------------- unit requests */
    case 'create_request': {
      const kind = step.kind || 'other', who = people(); let u = null;
      if (!step.unit) no('Say which unit.'); else u = unitOf(step.unit);
      const what = step.item || step.title || '';
      if (!what && kind !== 'cleaning') no('Say what is needed.');
      if (step.item && w.items && byId(w.items, step.item)) step.item = byId(w.items, step.item).name;
      r.resolved = { unitId: u ? u.id : null, assigneeIds: step.assignees ? who.map((p) => p.id) : null, item: step.item || step.title || '', kind: kind };
      r.text = 'New unit request' + (u ? ' for ' + H.unitLabel(u) : '') + ': ' + REQUEST_KINDS[kind] + (r.resolved.item ? ' > ' + r.resolved.item : '') + (step.location ? ' > ' + step.location : '') + ', with a task' + (who.length ? ' for ' + names(who) : '') + (step.priority && step.priority !== 'medium' ? ', ' + step.priority + ' priority' : '');
      break;
    }
    case 'cancel_request': {
      const q = byId(w.requests, step.request); if (!q) { no('Request ' + (step.request || '(not named)') + ' was not found.'); break; }
      r.risky = true;
      r.text = 'Cancel the request ' + REQUEST_KINDS[q.kind in REQUEST_KINDS ? q.kind : 'other'] + (q.item ? ' > ' + q.item : '') + ' (' + label(q.propertyId) + ') and take its open task away';
      if (q.status === 'cancelled' || q.status === 'done') no('This request is already ' + q.status + '.');
      if (r.ok) q.status = 'cancelled';
      break;
    }

    /* ---------------------------------------------------------------- expenses */
    case 'add_expense': case 'edit_expense': {
      const old = step.action === 'edit_expense' ? byId(w.expenses, step.expense) : null;
      if (step.action === 'edit_expense' && !old) { no('Expense ' + (step.expense || '(not named)') + ' was not found.'); break; }
      r.private = true; /* company spend: not in the bell, which the whole team reads */
      if (step.amount !== undefined ? !(step.amount > 0) : !old) no('Say the amount.');
      if (step.amount > MAX_AMOUNT) no('That amount looks too large. Check it.');
      const type = step.expense_type ? byName(w.expenseTypes, step.expense_type) : old ? old.type : '';
      if (!type) no(step.expense_type ? 'The expense type ' + step.expense_type + ' was not found.' : 'Say what kind of expense it is.');
      if (type === 'Others' && !step.other_type && !(old && old.otherType)) { if (step.note) step.other_type = step.note.slice(0, 60); else no('Say what the expense was for.'); }
      const date = step.date || (old ? old.date : T); if (date > T) no('The date of an expense cannot be in the future.');
      const u = step.unit ? unitOf(step.unit) : null;
      const method = step.method ? byName(w.payMethods, step.method) : old ? old.method : (w.payMethods || [])[0] || '';
      if (step.method && !method) no('The payment method ' + step.method + ' was not found.');
      const payer = step.paid_by ? person(w, step.paid_by) : null; if (step.paid_by && !payer) no(step.paid_by + ' is not on the team.');
      if (old && old.claimStatus && (step.method || step.paid_by)) no('This is a staff claim: change how it was paid in Expenses.');
      if (old && step.method && method === w.claimMethod) no('Turning an expense into a staff claim is done in Expenses.');
      const cls = step.cost_class || (old && type === old.type ? old.costClass || 'opex' : w.expenseClass ? w.expenseClass(type) : 'opex');
      r.resolved = { type: type, date: date, unitId: u ? u.id : null, method: method, paidBy: payer ? payer.id : null, cls: cls };
      if (!old) {
        r.text = 'Add an expense: ' + money(step.amount || 0) + ' ' + (type === 'Others' ? step.other_type || type : type) + ', ' + (u ? H.unitLabel(u) : 'company') + ', ' + fmt(date) + ' ' + date.slice(0, 4) + (method ? ', ' + method : '') + (payer ? ', paid by ' + payer.name : '') + (cls === 'capex' ? ' (capital expense)' : '');
        if (step.amount > 5000) r.risky = true;
        if (r.ok && (w.expenses || []).some((e) => e.date === date && e.type === type && Math.abs(e.amount - step.amount) < 0.01 && (e.propertyId || null) === (u ? u.id : null))) { r.risky = true; r.warn.push('The same expense is already recorded for that day. Adding it counts it twice.'); }
        if (r.ok) w.expenses.push({ id: '_new' + w.expenses.length, date: date, type: type, amount: step.amount, propertyId: u ? u.id : null });
      } else {
        const bits = [];
        if (step.amount !== undefined && step.amount !== old.amount) bits.push(money(old.amount) + ' → ' + money(step.amount));
        if (type !== old.type) bits.push('type → ' + type);
        if (date !== old.date) bits.push('date → ' + fmt(date) + ' ' + date.slice(0, 4));
        if (u && u.id !== old.propertyId) bits.push('unit → ' + H.unitLabel(u));
        if (method !== old.method) bits.push('paid with → ' + method);
        if (payer && payer.id !== old.paidBy) bits.push('paid by → ' + payer.name);
        if (cls !== (old.costClass || 'opex')) bits.push(cls === 'capex' ? 'capital expense' : 'running cost');
        if (step.note !== undefined && step.note !== (old.note || '')) bits.push('note');
        r.text = 'Change the expense ' + old.type + ' ' + money(old.amount) + ' (' + fmt(old.date) + (old.propertyId ? ', ' + label(old.propertyId) : '') + '): ' + (bits.join(', ') || 'nothing to change');
        if (!bits.length) no('Nothing would change on this expense.');
        r.risky = true;
      }
      break;
    }
    case 'delete_expense': {
      const e = byId(w.expenses, step.expense); if (!e) { no('Expense ' + (step.expense || '(not named)') + ' was not found.'); break; }
      r.risky = true; r.private = true;
      r.text = 'Delete the expense ' + e.type + ' ' + money(e.amount) + ' (' + fmt(e.date) + ' ' + e.date.slice(0, 4) + (e.propertyId ? ', ' + label(e.propertyId) : '') + ')';
      w.expenses = w.expenses.filter((x) => x !== e);
      break;
    }

    /* ---------------------------------------------------------------- money of a booking */
    case 'record_payment': {
      const b = bookingFor(); if (!b) break;
      r.private = true;
      const method = step.method ? byName(w.bookingPayMethods, step.method) : 'Bank transfer';
      if (!method) no('The payment method ' + step.method + ' was not found. Use one of: ' + (w.bookingPayMethods || []).join(', ') + '.');
      const date = step.date || T; if (date > T) no('The payment date cannot be in the future.');
      r.text = 'Record the payment of ' + guest(b) + ' (' + H.fmtRange(b.checkIn, b.checkOut) + '): ' + (b.isNew ? 'the whole amount' : money(b.total || 0)) + ', ' + (method || step.method) + ', ' + fmt(date);
      if (b.status === 'cancelled') no(guest(b) + "'s booking is cancelled.");
      if (b.paidAt) no(guest(b) + "'s payment is already recorded (" + fmt(String(b.paidAt).slice(0, 10)) + ').');
      if (b.channel && b.channel !== 'direct') r.warn.push('This guest paid ' + siteName(b.channel) + ', not you.');
      r.resolved = { method: method, date: date };
      if (r.ok) b.paidAt = date;
      break;
    }
    case 'set_booking_price': {
      const b = bookingFor(); if (!b) break;
      r.private = true; r.risky = true;
      const direct = !b.channel || b.channel === 'direct', hasT = step.total !== undefined, hasP = step.price !== undefined;
      if (b.isNew) no('Give the price of a new booking when it is made.');
      if (b.status === 'cancelled') no(guest(b) + "'s booking is cancelled: its amounts stay as they were.");
      if (!direct && b.channex) no('The price of a ' + siteName(b.channel) + ' booking comes from that site and cannot change here.');
      if (hasT === hasP) no('Give the nightly price or the total, not both.');
      else if (!((hasT ? step.total : step.price) > 0)) no('Say the new price.');
      if (!direct && hasP) no('For a booking copied from ' + siteName(b.channel) + ', give the total the guest paid there.');
      if (direct && hasT && b.extraBed) no('This booking has an extra bed charge: change its price in the booking itself.');
      else if (direct && hasT && (b.charges || []).length) no('This booking has extra charges: change its price in the booking itself.');
      let fee = null;
      if (!direct && hasT) {
        fee = step.fee !== undefined ? step.fee : round2(step.total * (b.total > 0 ? (b.platformFee || 0) / b.total : 0));
        if (fee < 0 || fee > step.total) no('The commission should be between 0 and what the guest paid.');
        else r.warn.push('Commission ' + money(fee) + (step.fee === undefined ? ' (the same share as before)' : '') + ', so you get ' + money(step.total - fee) + '.');
      }
      r.text = 'Change the price of ' + guest(b) + "'s booking (" + H.fmtRange(b.checkIn, b.checkOut) + '): ' + (hasT ? 'total ' + money(b.total || 0) + ' → ' + money(step.total) : money(b.nightly || 0) + ' → ' + money(step.price) + ' a night, plus the cleaning fee and any tax');
      if (b.paidAt) r.warn.push('This booking is marked paid: settle the difference with the guest.');
      if (b.invoiceSent) r.warn.push('The guest already has an invoice with the old price.');
      r.resolved = { fee: fee };
      break;
    }
    case 'set_still_charged': {
      const b = bookingFor(); if (!b) break;
      r.private = true;
      const p = step.charged_percent;
      if (b.status !== 'cancelled') no('Only a cancelled booking can be marked as still charged.');
      if (!(p >= 0 && p <= 100)) { no('Still charged should be between 0 and 100%.'); break; }
      r.text = guest(b) + "'s cancelled booking (" + H.fmtRange(b.checkIn, b.checkOut) + '): ' + (p ? p + '% still charged, ' + money((b.total || 0) * p / 100) + ' of ' + money(b.total || 0) : 'nothing charged');
      if (Math.round((Number(b.keptPct) || 0) * 100) === p) no('It is already marked that way.');
      break;
    }

    /* ---------------------------------------------------------------- prices up or down */
    case 'change_price': {
      const keys = step.unit_types || (step.unit_type ? [step.unit_type] : []);
      const real = w.types.filter((t) => !t.listingOf && !t.archived && t.status !== 'archived' && (!w.hasPlan || w.hasPlan(t.id)));
      if (!keys.length) { no('Say which room types, or all of them.'); break; }
      const every = keys.some((k) => /^all$/i.test(k)), ts = every ? real : keys.map((k) => H.findType(w, k));
      ts.forEach((t, i) => { if (!t) no('Room type ' + keys[i] + ' was not found.'); else if (w.hasPlan && !w.hasPlan(t.id)) no(t.name + ' has no main rate plan yet (Channels), so its price cannot be set here.'); });
      const pct = step.percent, amt = step.amount_change, from = step.from, to = step.to || step.from;
      if ((pct === undefined) === (amt === undefined)) no('Say by how much: a percentage, or an amount in RM.');
      if (pct !== undefined && (pct === 0 || pct < -50 || pct > 100)) no('A price can go down by at most 50% or up by at most 100% in one step.');
      if (amt === 0) no('Say by how much.');
      if (!from) { no('Say which nights.'); break; }
      if (to < from) { no('The last night is before the first.'); break; }
      if (from < T) no('Prices can only change from today on.');
      if (w.lastDay && to > w.lastDay) no('Prices can be set up to ' + fmt(w.lastDay) + ' only.');
      const nights = H.nightsIn(from, to, step.weekdays);
      if (!nights.length) no('No nights match.');
      if (nights.length > MAX_PRICE_NIGHTS) no('One step can change at most ' + MAX_PRICE_NIGHTS + ' nights.');
      if (!r.ok) break;
      const uniq = ts.filter((t, i) => ts.indexOf(t) === i);
      const hit = (w.priced || []).find((p) => uniq.some((t) => t.id === p.typeId) && p.from <= to && from <= p.to);
      if (hit) { no('Another step already changes the price of ' + (byId(w.types, hit.typeId) || {}).name + ' on some of these nights. Ask for one at a time.'); break; }
      r.risky = true;
      const jobs = []; r.lines = [];
      uniq.forEach((t) => {
        const runs = [], at = {}; let missing = 0, low = null;
        nights.forEach((n) => {
          const was = w.rateOf ? w.rateOf(t.id, n) : null; if (!(was > 0)) { missing++; return; }
          const now = Math.round(pct !== undefined ? was * (100 + pct) / 100 : was + amt);
          if (low === null || now < low) low = now;
          if (now > 0) (at[now] = at[now] || []).push(n);
          const last = runs[runs.length - 1];
          if (last && last.was === was && last.now === now && H.addDays(last.to, 1) === n) last.to = n; else runs.push({ from: n, to: n, was: was, now: now });
        });
        if (missing) no(t.name + ' has no price yet on ' + missing + (missing === 1 ? ' of these nights.' : ' of these nights.'));
        if (low !== null && low < 50) no(t.name + ' would go down to ' + money(low) + ' a night.'); else if (low !== null && low < 100) r.warn.push(t.name + ' goes down to ' + money(low) + ' a night.');
        Object.keys(at).forEach((p) => jobs.push({ typeId: t.id, dates: at[p], rate: +p }));
        runs.slice(0, 40).forEach((x) => r.lines.push(t.name + ', ' + H.fmtRange(x.from, x.to) + ': ' + money(x.was) + ' → ' + money(x.now)));
        if (runs.length > 40) r.lines.push(t.name + ': and ' + (runs.length - 40) + ' more price steps');
        w.priced = (w.priced || []).concat({ typeId: t.id, from: from, to: to, cut: true });
      });
      const up = pct !== undefined ? pct > 0 : amt > 0;
      r.text = (up ? 'Raise' : 'Lower') + ' the price of ' + (every ? 'every room type' : uniq.map((t) => t.name).join(', ')) + ' by ' + (pct !== undefined ? Math.abs(pct) + '%' : money(Math.abs(amt))) + ' for ' + H.fmtRangeY(from, to) + (step.weekdays ? ' (' + step.weekdays.map((x) => H.DOW[x]).join(', ') + ' only)' : '') + ', ' + nights.length + (nights.length === 1 ? ' night' : ' nights') + ' (every booking site, rounded to the ringgit)';
      r.resolved = { jobs: jobs };
      break;
    }

    /* ---------------------------------------------------------------- stock */
    case 'move_stock': {
      const it = byId(w.items, step.item) || (w.items || []).find((x) => String(x.name).toLowerCase() === String(step.item || '').toLowerCase());
      if (!it) { no('Stock item ' + (step.item || '(not named)') + ' was not found.'); break; }
      const mv = step.move, q = step.quantity; let size = '';
      if (!mv) no('Say if it came in, was used, was counted or is written off.');
      if (q === undefined || q < 0 || (q === 0 && mv !== 'count')) { no('Say how many.'); break; }
      if (it.sized) {
        size = step.size || ''; const known = (it.sizes || []).find((x) => x.toLowerCase() === size.toLowerCase());
        if (known) size = known;
        if (!size) no('Say the size of ' + it.name + ((it.sizes || []).length ? ' (' + it.sizes.join(', ') + ')' : '') + '.');
      }
      const u = step.unit ? unitOf(step.unit) : null; if (mv === 'used' && !step.unit) no('Say which unit it was used for.');
      if (mv === 'write_off' && !step.note) no('Say why it is written off.');
      const date = step.date || T; if (date > T) no('The date cannot be in the future.');
      if (step.cost !== undefined && step.cost < 0) no('The cost cannot be below zero.');
      const key = it.id + '|' + size, have = (w.onHand ? w.onHand(it.id, size) : 0) + (w.stockDelta[key] || 0);
      const change = mv === 'in' ? q : mv === 'count' ? round2(q - have) : -q, left = round2(have + change);
      const nm = q + ' ' + it.name + (size ? ' ' + size : '');
      r.text = 'Stock: ' + (mv === 'in' ? nm + ' came in' + (step.cost !== undefined ? ' for ' + money(step.cost) : '') : mv === 'used' ? nm + ' used' + (u ? ' in ' + H.unitLabel(u) : '') : mv === 'count' ? it.name + (size ? ' ' + size : '') + ' counted: ' + q : nm + ' written off') + (date !== T ? ', ' + fmt(date) : '') + ' (' + round2(have) + ' → ' + left + ')';
      if (mv === 'count' && change === 0) no(it.name + ' is already at ' + q + '.');
      if (left < 0) r.warn.push('The records show only ' + round2(have) + ' in stock, so this goes below zero. Count it when you can.');
      if (mv === 'in' && step.cost !== undefined) r.private = true;
      r.resolved = { itemId: it.id, size: size, change: change, date: date, unitId: u ? u.id : null };
      if (r.ok) w.stockDelta[key] = (w.stockDelta[key] || 0) + change;
      break;
    }

    /* ---------------------------------------------------------------- only shows something */
    case 'show_numbers': {
      const from = step.from, to = step.to || step.from;
      if (!from) { no('Say which dates.'); break; }
      if (to < from) { no('The last day is before the first.'); break; }
      if (H.diff(from, to) > 800) { no('Ask for at most two years at a time.'); break; }
      r.text = 'Numbers for ' + H.fmtRangeY(from, to);
      if (w.report) r.table = w.report({ from: from, to: to, by: step.by || 'total' }); else no('Numbers are not available here.');
      break;
    }
    case 'show_list': {
      if (LOOK.LISTS.indexOf(step.list) < 0) { no('Say what to list.'); break; }
      const t = LOOK.run(Object.assign({}, step, { what: step.list }), w);
      if (t.problem) { no(t.problem); break; }
      r.text = t.title; r.table = t;
      break;
    }
    case 'open_page': {
      const b = step.booking ? bookingFor() : null;
      if (b && b.isNew) { no('The new booking can be opened once it is made.'); break; }
      if (!step.booking && !(w.pages && w.pages[step.page])) { no('That page was not found.'); break; }
      r.text = b ? 'Open ' + guest(b) + "'s booking" : step.booking ? '' : 'Open ' + w.pages[step.page];
      r.resolved = { bookingId: b ? b.id : null, page: b ? null : step.page };
      break;
    }
  }
  return r;
}

module.exports = { ACTIONS, READ_ONLY, TASK_TYPES, PRIORITIES, TASK_STATUS, REQUEST_KINDS, STOCK_MOVES, BY, normalize, check, copy };
