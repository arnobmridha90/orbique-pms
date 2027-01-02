/* POST /api/channex-worker  {task: 'tick' | 'nightly' | 'push'}   the Channex sending job (plan section 4)
 *
 * Called by pg_cron through pg_net (migration 0007) every minute ('tick') and at 03:00 Malaysia time ('nightly'),
 * or locally by scripts/dev.mjs --worker. Authorization: "Bearer <CHANNEX_WORKER_SECRET>" (compared in constant time).
 *
 * tick (budget about 15 s):
 *   1. retry booking events not handled yet, and revisions that were saved but not acknowledged
 *   2. poll /booking_revisions/feed when 15 minutes have passed (the backup to webhooks)
 *   3. website holds nobody paid for in time are released (api/_lib/website.js)
 *   4. setup queue (edits to buildings, unit types and rate plans of connected buildings)
 *   5. every property with marks or a full-sync request: availability, then rates and restrictions
 *   6. booking alerts that are due (email, WhatsApp, phone app; api/_lib/alerts.js)
 *   7. timed guest messages that are due (api/_lib/journey.js), then booking-site chats not linked to their booking
 *      yet (api/_lib/inbox.js relinkChats), each only with the time that is left
 *   8. from 9 AM, the owner's alert about booking-site payouts coming up (api/_lib/payout-alert.js), once a day
 *   9. every MARKET_EVERY_MIN minutes, competitor prices that are due (api/_lib/market.js), when there is time left
 *  10. once a day, the next 90 nights at the booking sites against Orbique, night by night (api/_lib/nightcheck.js)
 * push (migration 0033: the database pokes it after each new bell notification):
 *   the bell's new notifications as phone notifications (api/_lib/notify-push.js); the tick sends any left over
 * nightly:
 *   mark the day that just came into the 500-day window (a delta, never a full sync), the nights inside a last-minute
 *   deal's window (blob lastMinuteDeal), today's exchange rates for plans sold in another currency (blob fxRates),
 *   refresh channel lists,
 *   prune the call log and events older than 60 days, raise needs_unit alerts for unassigned arrivals within 48 h,
 *   re-run unit assignment for stays starting in the next 14 days, renew WhatsApp Embedded Signup tokens a week old
 *   (api/_lib/whatsapp-connect.js; they expire after 60 days), remove inbox chats that have been in Deleted for 30 days
 *   (api/_lib/inbox.js purgeTrash; opening the inbox does it too, for workspaces without a channel manager), then a
 *   normal tick.
 * Answers {ok, task, ...summary}. Never returns keys or payloads.
 */
import { send, cors, readJson, bearer } from './_lib/http.js';
import { requireAdminClient } from './_lib/supabase.js';
import { channexConfig, safeEqual, channelView } from './_lib/channex.js';
import { must, tracked, records, addAlert, todayMY, addDays } from './_lib/channex-db.js';
import { runWorker, markLastDay, markLastMinute, refreshFx, CONNECTED } from './_lib/channex-sync.js';
import { retryInbound, pollFeed, reassignUpcoming } from './_lib/channex-bookings.js';
import { processOutbox } from './_lib/alerts.js';
import { releaseHolds } from './_lib/website.js';
import { renewTokens } from './_lib/whatsapp-connect.js';
import { waConfig } from './_lib/whatsapp.js';
import { purgeTrash, relinkChats, postNotice } from './_lib/inbox.js';
import { googleConfig } from './_lib/google.js';
import { syncDue } from './_lib/google-reviews.js';
import { processJourney } from './_lib/journey.js';
import { watchHealth } from './_lib/healthcheck.js';
import { nightsDue } from './_lib/nightcheck.js';
import { processNotifyPush } from './_lib/notify-push.js';
import { payoutAlerts } from './_lib/payout-alert.js';
import { marketConfig, syncDue as marketDue } from './_lib/market.js';

export const TICK_BUDGET_MS = 15000;
/* Timed guest messages are checked every JOURNEY_EVERY_MIN minutes, not every tick: each check reads the workspace's
   bookings and units, and every minute was too much download for the database plan (2026-11-22). */
export const JOURNEY_EVERY_MIN = 5;
/* Competitor prices (api/_lib/market.js) are checked every MARKET_EVERY_MIN minutes: each listing is fetched once in
   the workspace's refresh period (1, 3 or 7 days), so a check usually finds nothing due and reads two small blobs. */
export const MARKET_EVERY_MIN = 30;
/* Whether the daily night by night check is due is looked at every NIGHTS_EVERY_MIN minutes. */
export const NIGHTS_EVERY_MIN = 10;
const PRUNE_DAYS = 60;

/* ---------- bookings inbound (api/_lib/channex-bookings.js) ---------- */
// Replaceable for tests. retryInbound: stored webhook events not handled yet, then revisions saved but not acknowledged.
// pollFeed: /booking_revisions/feed when 15 minutes have passed. reassignUpcoming: nightly unit assignment for 14 days.
export const bookingHooks = {
  retryInbound: (sb, opts) => retryInbound(sb, opts),
  pollFeed: (sb, opts) => pollFeed(sb, opts),
  reassignUpcoming: (sb, opts) => reassignUpcoming(sb, opts),
  alerts: (sb, opts) => processOutbox(sb, opts),
  holds: (sb, opts) => releaseHolds(sb, opts),
  waTokens: (sb, opts) => renewTokens(sb, Object.assign({ config: waConfig() }, opts)),
  inboxTrash: (sb) => purgeTrash(sb, null),
  journey: (sb, opts) => processJourney(sb, opts),
  relink: (sb, opts) => relinkChats(sb, opts),
  nights: (sb, opts) => nightsDue(sb, opts),
  health: (sb, opts) => watchHealth(sb, opts),
  notifyPush: (sb, opts) => processNotifyPush(sb, opts),
  payouts: (sb, opts) => payoutAlerts(sb, opts),
  google: (sb, opts) => syncDue(sb, googleConfig(), Object.assign({ notice: postNotice }, opts)),
  market: (sb, opts) => marketDue(sb, marketConfig(), opts)
};

/** Run a hook; a failure is logged and reported, never stops the tick (ARI still goes out). */
async function safely(what, fn) {
  try { return await fn(); } catch (e) {
    console.error('[channex] ' + what + ':', e && e.message ? e.message : String(e));
    return { error: true };
  }
}

export async function tick(sb, opts = {}) {
  const cfg = opts.config || channexConfig();
  const start = Date.now();
  const out = {
    inbound: await safely('retry inbound', () => bookingHooks.retryInbound(sb, { config: cfg, request: opts.request, budgetMs: 5000, olderThanMs: opts.eventsOlderThanMs })),
    feed: await safely('feed', () => bookingHooks.pollFeed(sb, { config: cfg, request: opts.request, budgetMs: 5000, force: opts.forceFeed }))
  };
  // released holds open their nights again: before the send below, so it goes out in this tick
  out.holds = await safely('website holds', () => bookingHooks.holds(sb, {}));
  const budget = Math.max(3000, (opts.budgetMs || TICK_BUDGET_MS) - (Date.now() - start));
  out.ari = summary(await runWorker(sb, { config: cfg, budgetMs: budget, request: opts.request, quietMs: opts.quietMs }));
  // the bookings above may have queued alerts: send them in the same tick
  out.alerts = await safely('alerts', () => bookingHooks.alerts(sb, { budgetMs: 6000 }));
  // bell notifications the straight-away poke (task 'push', migration 0033) did not send
  out.notifyPush = await safely('phone notifications', () => bookingHooks.notifyPush(sb, { budgetMs: 4000 }));
  // timed guest messages (api/_lib/journey.js) and booking-site chats not linked to their booking yet, with what is left
  const left = () => 22000 - (Date.now() - start);
  const journeyDue = opts.journey === true || (opts.journey !== false && Math.floor(start / 60000) % JOURNEY_EVERY_MIN === 0);
  if (journeyDue && left() > 4000) out.journey = await safely('timed messages', () => bookingHooks.journey(sb, { channexConfig: cfg, deadline: Date.now() + Math.min(8000, left() - 2000) }));
  if (left() > 3000) out.relink = await safely('link chats', () => bookingHooks.relink(sb, { config: cfg, deadline: Date.now() + Math.min(4000, left() - 1500) }));
  // Google Business Profile reviews (api/_lib/google-reviews.js): each connected workspace every 30 minutes
  if (left() > 6000 && bookingHooks.google) out.google = await safely('google reviews', () => bookingHooks.google(sb, { deadline: Date.now() + Math.min(5000, left() - 4000) }));
  // the owner's morning alert about payouts coming up (api/_lib/payout-alert.js): every 30 minutes from 9 AM to noon until sent
  if ((opts.payouts === true || (opts.payouts !== false && Math.floor(start / 60000) % 30 === 17)) && left() > 5000 && bookingHooks.payouts) out.payouts = await safely('payout alert', () => bookingHooks.payouts(sb, { deadline: Date.now() + Math.min(5000, left() - 2000) }));
  // competitor prices for the Pricing page (api/_lib/market.js): AirROI and Google Hotels, when their keys are set
  const marketDueNow = opts.market === true || (opts.market !== false && Math.floor(start / 60000) % MARKET_EVERY_MIN === 7);
  if (marketDueNow && left() > 14000 && bookingHooks.market) out.market = await safely('market prices', () => bookingHooks.market(sb, { deadline: Date.now() + Math.min(13000, left() - 1000) }));
  // once a day: are the same nights open at the booking sites as in Orbique (api/_lib/nightcheck.js)
  const nightsDueNow = opts.nights === true || (opts.nights !== false && Math.floor(start / 60000) % NIGHTS_EVERY_MIN === 3);
  if (nightsDueNow && left() > 14000 && bookingHooks.nights) out.nights = await safely('night check', () => bookingHooks.nights(sb, { config: cfg, request: opts.request, deadline: Date.now() + left() - 2000 }));
  // the health check (api/_lib/healthcheck.js): at most once every 15 minutes per workspace; safe fixes, and a warning when something turns red
  if (left() > 9000 && bookingHooks.health) out.health = await safely('health check', () => bookingHooks.health(sb, {}));
  return out;
}

const summary = (r) => ({ properties: r.properties, calls: r.calls, sent: r.sent, waiting: r.waiting, errors: r.errors, pending: r.pending, waitingUntil: r.waitingUntil, setup: r.setup || null });

export async function nightly(sb, opts = {}) {
  const cfg = opts.config || channexConfig();
  const out = {};
  out.marked = await markLastDay(sb, { config: cfg });
  out.lastMinute = await safely('last minute', () => markLastMinute(sb, { config: cfg }));
  out.fx = await safely('exchange rates', () => refreshFx(sb, { config: cfg }));
  out.reassign = await safely('reassign', () => bookingHooks.reassignUpcoming(sb, { config: cfg }));
  out.channels = await refreshChannels(sb, cfg, opts);
  out.pruned = await prune(sb);
  out.needsUnit = await flagNeedsUnit(sb, cfg);
  out.whatsappTokens = await safely('WhatsApp tokens', () => bookingHooks.waTokens(sb, {}));
  out.inboxTrash = await safely('inbox Deleted', () => bookingHooks.inboxTrash(sb));
  // the nightly marks are not someone's edit in progress: no quiet window
  out.tick = await tick(sb, Object.assign({}, opts, { budgetMs: 10000, quietMs: 0 }));
  return out;
}

/** Refresh the cached channel list of every connected property (skipped on errors; tomorrow tries again). */
async function refreshChannels(sb, cfg, opts) {
  const props = must(await sb.from('channex_properties').select('org_id, channex_property_id, channels').eq('env', cfg.env).in('status', CONNECTED), 'load properties') || [];
  let n = 0;
  for (const p of props.slice(0, 30)) {
    try {
      const res = await tracked(sb, cfg, { method: 'GET', path: '/channels', query: { 'filter[property_id]': p.channex_property_id, 'pagination[limit]': 100 }, orgId: p.org_id, propertyId: p.channex_property_id, source: 'channels', request: opts.request });
      const list = (Array.isArray(res.data) ? res.data : []).map(channelView);
      const before = new Map((Array.isArray(p.channels) ? p.channels : []).map((c) => [c.id, c]));
      for (const c of before.values()) {
        const now = list.find((x) => x.id === c.id);
        if (c.isActive && (!now || !now.isActive)) {
          await addAlert(sb, { orgId: p.org_id, kind: 'channel_disconnected', message: `${c.title || c.channel || 'A channel'} is no longer active.`, ref: { key: 'channel:' + c.id, channelId: c.id, propertyId: p.channex_property_id } });
        }
      }
      must(await sb.from('channex_properties').update({ channels: list }).eq('channex_property_id', p.channex_property_id), 'save channels');
      n++;
    } catch (e) {
      console.error('[channex] channels', p.channex_property_id + ':', e && e.message ? e.message : String(e));
    }
  }
  return n;
}

async function prune(sb) {
  const before = new Date(Date.now() - PRUNE_DAYS * 86400000).toISOString();
  const calls = await sb.from('channex_calls').delete({ count: 'exact' }).lt('at', before);
  const events = await sb.from('channex_events').delete({ count: 'exact' }).lt('received_at', before).in('status', ['done', 'ignored']);
  if (calls.error) console.error('[channex] prune calls:', calls.error.message);
  if (events.error) console.error('[channex] prune events:', events.error.message);
  return { calls: calls.count || 0, events: events.count || 0 };
}

/** Bookings without a unit arriving within 48 hours, for workspaces with a connected building. */
async function flagNeedsUnit(sb, cfg) {
  const props = must(await sb.from('channex_properties').select('org_id').eq('env', cfg.env).in('status', CONNECTED), 'load properties') || [];
  const t0 = todayMY();
  const t2 = addDays(t0, 2);
  let n = 0;
  for (const orgId of [...new Set(props.map((p) => p.org_id))]) {
    const list = await records(sb, orgId, 'bookings', (q) => q.eq('data->>needsUnit', 'true').gte('data->>checkIn', t0).lte('data->>checkIn', t2));
    for (const b of list) {
      if (['cancelled', 'deleted'].includes(b.status) || b.propertyId) continue;
      if (await addAlert(sb, { orgId, kind: 'needs_unit', message: `Booking ${b.reservationCode || b.id} arrives on ${b.checkIn} and has no unit yet.`, ref: { key: 'needs_unit:' + b.id, bookingId: b.id, urgent: true } })) n++;
    }
  }
  return n;
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return send(res, 405, { ok: false, error: 'method', message: 'Use POST for this address.' });
    }
    const cfg = channexConfig();
    // no secret configured -> nobody gets in (safeEqual refuses empty strings)
    if (!safeEqual(bearer(req), cfg.workerSecret)) return send(res, 401, { ok: false, error: 'not-signed-in', message: 'Not allowed.' });
    const body = await readJson(req);
    const task = body.task === 'nightly' ? 'nightly' : body.task === 'push' ? 'push' : body.task === 'tick' || body.task === undefined ? 'tick' : null;
    if (!task) return send(res, 400, { ok: false, error: 'bad-task', message: 'Unknown task.' });
    // a new bell notification (migration 0033): its phone notifications now, without the Channex work
    if (task === 'push') return send(res, 200, Object.assign({ ok: true, task }, await bookingHooks.notifyPush(requireAdminClient(), { budgetMs: 12000 })));
    if (!cfg.key) return send(res, 200, { ok: true, task, skipped: 'not-configured' });
    const sb = requireAdminClient();
    const result = task === 'nightly' ? await nightly(sb, { config: cfg }) : await tick(sb, { config: cfg });
    return send(res, 200, Object.assign({ ok: true, task }, result));
  } catch (err) {
    console.error('[channex] worker:', err && err.message ? err.message : String(err));
    return send(res, 500, { ok: false, error: 'server', message: 'The worker failed; it runs again in a minute.' });
  }
}
