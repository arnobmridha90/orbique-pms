/* The owner's payout alert: once a day, from 9 AM Malaysia time, one bell notification (and phone notification) with the
 * booking-site payouts expected in the next days (3, unless the owner chose another number or switched it off in
 * Revenue & Expenses). Server only; called by the worker's tick (api/channex-worker.js), so it also works while Orbique
 * is closed. docs/notes/money-tracker.md.
 *
 * Only account owners: the row's `staff` list holds the owners' staff ids, and the database (notif__can_read, 0031) and
 * the phone push (api/_lib/notify-push.js wants) let nobody else read it.
 * The figures are the page's own (shared/finhealth.cjs arrivals, shared/moneytrack.cjs payoutAlert). */
import { must, selectAll, addDays, todayMY } from './channex-db.js';
import FH from './shared/finhealth.cjs';
import MT from './shared/moneytrack.cjs';
import SP from './shared/stayprice.cjs';

export const KIND = 'payouts_soon';
export const FROM_HOUR = 9, TO_HOUR = 12; // Malaysia time; a missed 9 o'clock is made up for until noon

/** A saved booking as shared/finhealth.cjs wants it (the same sums as app/pages/healthreports.js). */
export function stay(b) {
  const live = b.status !== 'cancelled', k = live ? 0 : Number(b.keptPct) || 0;
  return { id: b.id, site: b.channel, unit: b.propertyId || null, in: String(b.checkIn || '').slice(0, 10), out: String(b.checkOut || '').slice(0, 10), gross: (+b.accommodation || 0) + (+b.cleaningFee || 0) + SP.extras(b), fee: +b.platformFee || 0, live, kept: k > 0 ? Math.min(k, 1) : 0, guest: (b.guest && b.guest.name) || '' };
}

/** What to tell one workspace's owners today, or null. items: finance_items' data, with the settings row as settings. */
export function alertFor(bookings, items, settings, today) {
  return MT.payoutAlert(FH.arrivals(bookings.map(stay), items, settings, today, 14), settings, today);
}

const hourMY = (now) => new Date(now + 8 * 3600000).getUTCHours();

/** opts {now, deadline, force}. -> {orgs, sent} */
export async function payoutAlerts(sb, opts = {}) {
  const now = opts.now || Date.now(), h = hourMY(now), today = opts.today || todayMY(now), out = { orgs: 0, sent: 0 };
  if (!opts.force && (h < FROM_HOUR || h >= TO_HOUR)) return out;
  const key = KIND + ':' + today;
  const owners = must(await sb.from('members').select('org_id, staff_id').eq('role', 'owner').eq('status', 'active'), 'load owners') || [];
  const had = new Set((must(await sb.from('notifications').select('org_id').eq('key', key), 'load payout alerts') || []).map((r) => r.org_id));
  const byOrg = new Map();
  for (const m of owners) if (m.staff_id && !had.has(m.org_id)) byOrg.set(m.org_id, (byOrg.get(m.org_id) || []).concat(m.staff_id));
  for (const [org, staff] of byOrg) {
    if (opts.deadline && Date.now() > opts.deadline) break;
    try {
      const fin = await selectAll(() => sb.from('finance_items').select('id, data').eq('org_id', org).order('id'), 'load finance records');
      const settings = (fin.find((r) => r.id === 'settings') || {}).data || {};
      if (!MT.alertDays(settings)) continue;
      const rows = await selectAll(() => sb.from('records').select('id, data').eq('org_id', org).eq('coll', 'bookings').eq('deleted', false).gte('data->>checkOut', addDays(today, -65)).lte('data->>checkIn', addDays(today, 15)).order('id'), 'load bookings');
      out.orgs++;
      const a = alertFor(rows.map((r) => Object.assign({}, r.data, { id: r.id })), fin.filter((r) => r.id !== 'settings').map((r) => Object.assign({}, r.data, { id: r.id })), settings, today);
      // nothing coming: nothing is said (and nothing is written, so a booking changed before noon is still noticed)
      if (!a) continue;
      must(await sb.from('notifications').upsert({ org_id: org, key, kind: KIND, vars: a, ref: { page: 'expenses', tab: 'payouts' }, staff }, { onConflict: 'org_id,key', ignoreDuplicates: true }), 'save payout alert');
      out.sent++;
    } catch (e) { console.error('[payout-alert]', e && e.message ? e.message : String(e)); }
  }
  return out;
}
