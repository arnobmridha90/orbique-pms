/* System health (api/_lib/healthcheck.js, /api/alerts 'health', migration 0027): the checks say what is wrong in plain English,
 * the safe fixes only run when switched on and are logged, and the watch warns the owner once per new set of red items.
 *
 *   node --test tests/healthcheck.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { runHealth, autoFix, applyFix, healthSettings, saveHealthSettings, healthLog, watchHealth, WATCH_EVERY_MS } from '../api/_lib/healthcheck.js';

const ORG = '00000000-0000-4000-8000-000000000001';
const NOW = Date.parse('2026-11-18T12:00:00Z');
const MIN = 60000, HOUR = 3600000;
const iso = (agoMs) => new Date(NOW - agoMs).toISOString();

/* a small stand-in for the Supabase client: tables as arrays, filters eq / is / lt / gt / not / or (or is not applied), update, upsert, rpc */
function fake(tables, rpcs = {}) {
  const T = JSON.parse(JSON.stringify(tables));
  const get = (r, k) => (k.startsWith('data->>') ? (r.data || {})[k.slice(7)] : r[k]);
  function from(name) {
    T[name] = T[name] || [];
    const f = [];
    let patch = null, orderKey = null, orderAsc = true, lim = Infinity, rng = null, upsertRow = null;
    const q = {
      select() { return q; },
      eq(k, v) { f.push((r) => get(r, k) === v); return q; },
      in(k, vs) { f.push((r) => vs.includes(get(r, k))); return q; },
      is(k, v) { f.push((r) => (v === null ? get(r, k) == null : get(r, k) === v)); return q; },
      lt(k, v) { f.push((r) => get(r, k) != null && String(get(r, k)) < String(v)); return q; },
      gt(k, v) { f.push((r) => get(r, k) != null && (typeof get(r, k) === 'number' ? get(r, k) > v : String(get(r, k)) > String(v))); return q; },
      not(k, op, v) { f.push((r) => !(get(r, k) == null && v === null)); return q; },
      or() { return q; },
      order(k, o) { orderKey = k; orderAsc = !(o && o.ascending === false); return q; },
      limit(n) { lim = n; return q; },
      range(a, b) { rng = [a, b]; return q; },
      update(p) { patch = p; return q; },
      upsert(row) { upsertRow = row; return q; },
      maybeSingle() { return run().then((r) => ({ data: r.data && r.data[0] ? r.data[0] : null, error: null })); },
      then(res, rej) { return run().then(res, rej); }
    };
    async function run() {
      if (upsertRow) {
        const keyOf = (r) => [r.org_id, r.key].join('|');
        const i = T[name].findIndex((r) => keyOf(r) === keyOf(upsertRow));
        if (i >= 0) T[name][i] = Object.assign({}, T[name][i], upsertRow); else T[name].push(Object.assign({}, upsertRow));
        return { data: null, error: null };
      }
      let rows = T[name].filter((r) => f.every((fn) => fn(r)));
      if (patch) { rows.forEach((r) => Object.assign(r, patch)); return { data: rows.map((r) => Object.assign({}, r)), error: null }; }
      if (orderKey) rows = rows.slice().sort((a, b) => (String(a[orderKey]) < String(b[orderKey]) ? -1 : 1) * (orderAsc ? 1 : -1));
      if (rng) rows = rows.slice(rng[0], rng[1] + 1);
      return { data: rows.slice(0, lim).map((r) => Object.assign({}, r)), error: null };
    }
    return q;
  }
  return { T, from, rpc: (n) => Promise.resolve(rpcs[n] ? { data: rpcs[n], error: null } : { data: null, error: { message: 'not found' } }) };
}

const blobRow = (key, v) => ({ org_id: ORG, key, data: { v } });
const okFetch = (domains) => async (url) => {
  if (String(url).includes('resend.com')) return { ok: true, status: 200, json: async () => ({ data: domains }) };
  return { ok: true, status: 200, json: async () => ({}) };
};
const env = { RESEND_API_KEY: 're_x', ALERT_EMAIL_FROM: 'Orbique <a@b.co>', ANTHROPIC_API_KEY: 'sk-ant-abc123', VERCEL_GIT_COMMIT_SHA: 'abcdef1234' };
const cron = [
  { jobname: 'channex-tick', schedule: '* * * * *', active: true, last_start: iso(30000), last_status: 'succeeded', last_end: iso(29000) },
  { jobname: 'channex-nightly', schedule: '0 19 * * *', active: true, last_start: iso(10 * HOUR), last_status: 'succeeded', last_end: iso(10 * HOUR) }
];
const healthy = () => ({
  channex_properties: [{ org_id: ORG, channex_property_id: 'P1', status: 'live', paused_until: null, backoff_level: 0, last_error: null, last_error_at: null, lease_until: null, updated_at: iso(MIN), channels: [{ id: 'c1', title: 'Airbnb - Vortex', channel: 'Airbnb', isActive: true }] }],
  channex_outbox: [], channex_alerts: [], inbound_emails: [{ org_id: ORG, received_at: iso(2 * HOUR), status: 'done', error: null }],
  inbound_addresses: [{ org_id: ORG, address: 'hello@x.co' }], alert_outbox: [], push_devices: [{ org_id: ORG, token: 't', booking_alerts: true }],
  whatsapp_numbers: [], translation_fixes: [], team_message_translations: [{ created_at: iso(HOUR) }], blobs: [blobRow('alertSettings', { emails: ['owner@x.co'] })],
  records: []
});
const find = (rep, id) => rep.items.find((i) => i.id === id);
const run = (sb, extra = {}) => runHealth(sb, ORG, Object.assign({ now: NOW, env, fetch: okFetch([{ name: 'staykozi.com', status: 'verified' }]) }, extra));

test('a healthy workspace is green; unset-up parts are grey, not red', async () => {
  const rep = await run(fake(healthy(), { health_cron: cron, health_net: [{ status_code: 200, created: iso(30000), timed_out: false }] }));
  assert.equal(rep.overall, 'ok', JSON.stringify(rep.items.filter((i) => i.status !== 'ok' && i.status !== 'off')));
  assert.equal(find(rep, 'job-tick').status, 'ok');
  assert.equal(find(rep, 'domain-staykozi.com').status, 'ok');
  assert.equal(find(rep, 'stripe').status, 'off');
  assert.equal(find(rep, 'whatsapp').status, 'off');
  assert.equal(find(rep, 'translate').status, 'ok');
});

test('every kind of break shows as its own red or amber row, in plain English', async () => {
  const t = healthy();
  t.channex_outbox = [{ org_id: ORG, id: 1, created_at: iso(HOUR), claimed_at: iso(40 * MIN) }];
  t.channex_alerts = [{ org_id: ORG, kind: 'rate_warning', message: 'x', resolved_at: null }];
  t.inbound_emails = [{ org_id: ORG, received_at: iso(120 * HOUR), status: 'done', error: null }];
  t.alert_outbox = [{ org_id: ORG, id: 1, created_at: iso(HOUR), next_at: iso(50 * MIN), finished_at: null }];
  t.records = [{ org_id: ORG, coll: 'journeySent', id: 'BK1:welcome', deleted: false, data: { id: 'BK1:welcome', state: 'failed', at: '2026-11-17T10:00', error: 'The email service refused it' } }];
  const sb = fake(t, { health_cron: [Object.assign({}, cron[0], { last_start: iso(20 * MIN) }), cron[1]], health_net: [{ status_code: 500, created: iso(MIN), timed_out: false }] });
  const rep = await run(sb, { fetch: okFetch([{ name: 'staykozi.com', status: 'failed' }]), env: Object.assign({}, env, { ANTHROPIC_API_KEY: 'sk-ant bad key' }) });
  assert.equal(rep.overall, 'bad');
  assert.equal(find(rep, 'job-tick').status, 'bad');
  assert.equal(find(rep, 'worker-answers').status, 'bad');
  assert.equal(find(rep, 'queue').status, 'warn');
  assert.equal(find(rep, 'queue').fix, 'unstick-queue');
  assert.match(find(rep, 'sync-alerts').detail, /rate_warning|rates or availability a booking site refused/);
  assert.equal(find(rep, 'mail-in').status, 'bad');
  assert.equal(find(rep, 'domain-staykozi.com').status, 'bad');
  assert.equal(find(rep, 'timed').status, 'bad');
  assert.match(find(rep, 'timed').detail, /email service refused/);
  assert.equal(find(rep, 'alerts').fix, 'retry-alerts');
  assert.equal(find(rep, 'translate').status, 'bad');
});

test('a check that breaks becomes a red row, never a crash', async () => {
  const sb = fake(healthy());
  const bad = await run(sb, { fetch: async () => { throw new Error('boom'); } });
  assert.equal(find(bad, 'check-resend').status, 'bad');
  assert.match(find(bad, 'check-resend').detail, /could not run/);
  assert.ok(bad.items.length > 5);
});

test('safe fixes run only when switched on, change only stale items, and are logged', async () => {
  const t = healthy();
  t.channex_outbox = [{ org_id: ORG, id: 1, created_at: iso(HOUR), claimed_at: iso(40 * MIN) }, { org_id: ORG, id: 2, created_at: iso(MIN), claimed_at: iso(MIN) }];
  const sb = fake(t);
  const items = [{ id: 'queue', fix: 'unstick-queue' }];
  assert.deepEqual((await healthSettings(sb, ORG)).auto, { 'unstick-queue': true, 'clear-pause': true, 'learn-translation': true, 'retry-alerts': true });
  await saveHealthSettings(sb, ORG, { auto: { 'unstick-queue': false } });
  assert.deepEqual(await autoFix(sb, ORG, items, { now: NOW }), []);
  assert.equal(sb.T.channex_outbox[0].claimed_at, iso(40 * MIN), 'switched off: untouched');
  await saveHealthSettings(sb, ORG, { auto: { 'unstick-queue': true } });
  const done = await autoFix(sb, ORG, items, { now: NOW });
  assert.equal(done.length, 1);
  assert.equal(sb.T.channex_outbox[0].claimed_at, null);
  assert.equal(sb.T.channex_outbox[1].claimed_at, iso(MIN), 'a recent lock is left alone');
  const log = await healthLog(sb, ORG);
  assert.equal(log.length, 1);
  assert.match(log[0].detail, /automatic/);
  await applyFix(sb, ORG, 'retry-alerts', { now: NOW });
  await assert.rejects(() => applyFix(sb, ORG, 'send-guest-messages', { now: NOW }), /Unknown fix/);
});

test('the watch tells the owner once per problem: two checks in a row, then never again while it lasts or flaps', async () => {
  const cron = [{ jobname: 'channex-tick', active: true, last_start: iso(-9 * HOUR), last_status: 'succeeded' }, { jobname: 'channex-nightly', active: true, last_start: iso(-9 * HOUR), last_status: 'succeeded' }]; // fresh for the whole test
  const down = [{ org_id: ORG, received_at: iso(120 * HOUR), status: 'done', error: null }];
  const up = [{ org_id: ORG, received_at: iso(-30 * HOUR), status: 'done', error: null }];
  const mk = () => fake(Object.assign(healthy(), { inbound_emails: down }), { health_cron: cron, health_net: [{ status_code: 200, created: iso(1000), timed_out: false }] });
  const sb = mk();
  const sent = [];
  const opts = { env, fetch: okFetch([{ name: 'a.co', status: 'verified' }]), sendEmail: async (c, to, msg) => { sent.push([to, msg]); return 'sent'; } };
  const at = (i, o = opts, s = sb) => watchHealth(s, Object.assign({}, o, { now: NOW + i * (WATCH_EVERY_MS + MIN) }));
  const bell = (s = sb) => s.T.blobs.find((b) => b.key === 'healthState').data.v.bellAt;
  assert.equal((await at(0)).alerted, 0, 'red once is not a fault yet');
  assert.equal(bell(), null);
  assert.equal((await watchHealth(sb, Object.assign({}, opts, { now: NOW + 5 * MIN }))).checked, 0, 'at most every 15 minutes');
  assert.equal((await at(1)).alerted, 1);
  assert.deepEqual(sent[0][0], ['owner@x.co']);
  assert.match(sent[0][1].title, /1 thing not working/);
  const rang = bell();
  assert.ok(rang);
  assert.equal((await at(2)).alerted, 0, 'still red: not told again');
  // it clears and comes back a few times within a day: still quiet
  for (let i = 3; i < 15; i++) { sb.T.inbound_emails = i % 4 === 0 ? up : down; await at(i); }
  assert.equal(sent.length, 1);
  assert.equal(bell(), rang);
  // a second problem is told on its own, without repeating the first
  sb.T.inbound_emails = down;
  const dom = Object.assign({}, opts, { fetch: okFetch([{ name: 'a.co', status: 'failed' }]) });
  await at(15, dom); await at(16, dom);
  assert.equal(sent.length, 2);
  assert.match(sent[1][1].text, /a\.co/);
  assert.doesNotMatch(sent[1][1].text, /Booking emails/);
  // an email that could not go out is tried again; the bell rings once
  const sb2 = mk();
  const failing = Object.assign({}, opts, { sendEmail: async () => 'failed: no' });
  await at(0, failing, sb2); await at(1, failing, sb2);
  const rang2 = bell(sb2), n = sent.length;
  await at(2, opts, sb2); await at(3, opts, sb2);
  assert.equal(sent.length, n + 1);
  assert.equal(bell(sb2), rang2);
  // switched off by the owner: nothing
  const sb3 = mk();
  await saveHealthSettings(sb3, ORG, { alert: false });
  await at(0, opts, sb3); await at(1, opts, sb3);
  assert.equal(bell(sb3), null);
  assert.equal(sent.length, n + 1);
});

test('a schedule that cannot be read is no sign that the minute job stopped', async () => {
  const t = healthy();
  t.channex_properties[0].updated_at = iso(6 * HOUR); // nothing had to be sent for 6 hours: normal on a quiet day
  t.blobs.push(blobRow('healthState', { at: iso(10 * MIN) }));
  assert.equal(find(await run(fake(t)), 'job-tick').status, 'ok');
  t.blobs[t.blobs.length - 1] = blobRow('healthState', { at: iso(3 * HOUR) });
  assert.equal(find(await run(fake(t)), 'job-tick').status, 'bad', 'the check itself stopped running: the job did stop');
  assert.equal(find(await run(fake(t), { watch: true }), 'job-tick').status, 'ok', 'the job is running this very check');
});

test('a guest whose booking site takes no messages is not a fault', async () => {
  const t = healthy();
  t.records = [{ org_id: ORG, coll: 'journeySent', id: 'B:welcome', deleted: false, data: { state: 'failed', refused: true, at: '2026-11-17T10:00', error: 'x' } }];
  const it = find(await run(fake(t)), 'timed');
  assert.equal(it.status, 'ok');
  assert.match(it.detail, /by hand/);
});

test('translation learning: corrections show as waiting, the fix folds them into style notes once and marks them learned', async () => {
  const t = healthy();
  t.translation_fixes = [
    { id: 'f1', org_id: ORG, lang: 'ms', original: 'Check-in is at 3 pm', was: 'Daftar masuk pukul 3', fixed: 'Daftar masuk (check-in) pukul 3 petang', learned: false, created_at: iso(HOUR) },
    { id: 'f2', org_id: ORG, lang: 'ms', original: 'Wi-Fi password', was: 'x', fixed: 'Kata laluan Wi-Fi', learned: true, created_at: iso(2 * HOUR) }
  ];
  const sb = fake(t);
  let rep = await run(sb);
  const it = find(rep, 'translate-learn');
  assert.equal(it.fix, 'learn-translation');
  assert.match(it.detail, /2 corrections/);
  const asked = [];
  const { learn } = await import('../api/_lib/translate-learn.js');
  const r = await learn(sb, ORG, { env, now: NOW, complete: async (c, p) => { asked.push(p.user); return '{"notes":["Keep check-in in brackets after the Malay word."]}'; } });
  assert.equal(r.learned, 1);
  assert.match(asked[0], /Daftar masuk \(check-in\)/);
  assert.equal(sb.T.translation_fixes[0].learned, true);
  assert.deepEqual(sb.T.blobs.find((b) => b.key === 'translateStyle').data.v.notes.ms, ['Keep check-in in brackets after the Malay word.']);
  assert.equal((await learn(sb, ORG, { env, complete: async () => { throw new Error('should not be asked'); } })).learned, 0, 'nothing left to learn');
  rep = await run(sb);
  assert.equal(find(rep, 'translate-learn').fix, undefined);
});

test('the learned style notes and latest corrections go into the translation prompt', async () => {
  const sb = fake({ blobs: [blobRow('translateStyle', { notes: { ms: ['Use "Tuan" for male guests.'] } })], translation_fixes: [{ org_id: ORG, lang: 'ms', original: 'Hi', fixed: 'Hai', created_at: iso(MIN) }] });
  const { loadStyle } = await import('../api/_lib/translate-learn.js');
  const { requestBody } = await import('../api/_lib/translate.js');
  const style = await loadStyle(sb, ORG, 'ms');
  assert.match(style, /Tuan/);
  assert.match(style, /"Hi" -> "Hai"/);
  assert.match(requestBody({ model: 'm' }, 'Hello', 'ms', style).system, /Tuan/);
  assert.equal(await loadStyle(sb, ORG, 'zh'), '', 'nothing learned for another language');
});
