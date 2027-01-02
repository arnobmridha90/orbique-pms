/* send-docs (api/messages.js): the invoice and receipt emailed to the booking's guest. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { sendDocs, DOCS_MAX } from '../../api/messages.js';
import { isSiteAddress } from '../../api/_lib/email-in.js';
import { fakeSb, op } from './fake-sb.mjs';

const ORG = '00000000-0000-4000-8000-000000000001';
const me = { id: '00000000-0000-4000-8000-0000000000aa' };
const NOW = Date.parse('2027-01-02T05:00:00Z');
const EM = { key: 'k', baseUrl: 'https://mail.test', domain: 'in.test' };
const PDF = Buffer.from('%PDF-1.4 test').toString('base64');
const doc = (kind = 'invoice', data = PDF) => ({ kind, name: (kind === 'invoice' ? 'Invoice-INV-1' : 'Receipt-RCP-1') + '.pdf', data });

function setup(o = {}) {
  const conv = { id: 'C-1', bookingId: 'B-1', messages: [], em: 'ana@example.com', emRef: '<abc@example.com>' };
  const log = { rpc: [], mails: [], uploads: [] };
  const sb = fakeSb({
    handler: (t, ops) => {
      if (t === 'members') return { data: { org_id: ORG, user_id: me.id, staff_id: 's9', role: o.role || 'frontdesk', status: 'active' }, error: null };
      if (t === 'orgs') return { data: { id: ORG, name: 'Test stays', plan: 'pro', status: 'active' }, error: null };
      if (t === 'blobs') { const k = op(ops, 'eq', 'key'); return { data: o.blobs && o.blobs[k] !== undefined ? { data: { v: o.blobs[k] } } : null, error: null }; }
      if (t === 'inbound_addresses') return { data: [{ address: 'stay@in.test', kind: 'orbique' }], error: null };
      if (t === 'records') {
        const c = op(ops, 'eq', 'coll'), id = op(ops, 'eq', 'id');
        if (c === 'bookings') return { data: id === 'B-1' ? { id, data: { guest: { name: 'Ana', email: o.email === undefined ? 'ana@example.com' : o.email }, channel: 'direct' } } : null, error: null };
        if (c === 'conversations') return { data: { id, data: conv }, error: null };
      }
      return { data: null, error: null };
    },
    rpc: (name, a) => {
      log.rpc.push([name, a]);
      if (name === 'inbox_conv') return { data: 'C-1', error: null };
      if (name === 'inbox_append') { if (o.appendFails) return { data: null, error: { message: 'down' } }; conv.messages.push(a.p_msg); return { data: conv, error: null }; }
      return { data: null, error: null };
    },
    storage: (b, m, a) => { if (m === 'upload') log.uploads.push(a); return o.storageFails ? { data: null, error: { message: 'mime type not supported' } } : { data: {}, error: null }; }
  });
  const fetch = async (u, init) => { log.mails.push(JSON.parse(init.body)); return o.mailFails ? new Response(JSON.stringify({ message: 'Bad address' }), { status: 422 }) : new Response(JSON.stringify({ id: 'RE1' })); };
  const run = (b) => sendDocs(sb, Object.assign({ orgId: ORG, bookingId: 'B-1', docs: [doc()], text: 'Your invoice is attached.', subject: 'Invoice INV-1' }, b), me, { now: NOW, fetch, emailConfig: EM });
  return { run, log, conv };
}

test('emails both PDFs to the booking\'s guest and keeps them in the chat', async () => {
  const { run, log, conv } = setup();
  const r = await run({ docs: [doc(), doc('receipt')] });
  assert.deepEqual(r, { to: 'ana@example.com', conversationId: 'C-1' });
  assert.equal(log.mails.length, 1);
  const m = log.mails[0];
  assert.deepEqual(m.to, ['ana@example.com']); assert.equal(m.reply_to, 'stay@in.test'); assert.equal(m.subject, 'Invoice INV-1');
  assert.deepEqual(m.attachments, [{ filename: 'Invoice-INV-1.pdf', content: PDF }, { filename: 'Receipt-RCP-1.pdf', content: PDF }]);
  assert.equal(m.headers['In-Reply-To'], '<abc@example.com>');
  assert.equal(conv.messages.length, 2);
  assert.equal(conv.messages[0].type, 'file'); assert.equal(conv.messages[0].caption, 'Your invoice is attached.'); assert.equal(conv.messages[0].xid, 'em:out:RE1');
  assert.ok(conv.messages[0].file.path.startsWith(ORG + '/C-1/')); assert.notEqual(conv.messages[1].xid, conv.messages[0].xid);
  assert.equal(log.uploads[0][2].contentType, 'application/pdf');
});

test('a refusal by the email service is an error, and nothing goes in the chat', async () => {
  const { run, conv } = setup({ mailFails: true });
  await assert.rejects(run(), /refused it: Bad address/);
  assert.equal(conv.messages.length, 0);
});

test('once the email is out, trouble saving the copy is not an error (the guest would get it twice)', async () => {
  let s = setup({ storageFails: true });
  assert.equal((await s.run()).to, 'ana@example.com'); assert.equal(s.conv.messages[0].file, undefined); assert.equal(s.log.mails.length, 1);
  s = setup({ appendFails: true });
  assert.equal((await s.run()).to, 'ana@example.com');
});

test('an address typed for one email does not replace the one the chat answers to', async () => {
  const { run, log, conv } = setup();
  await run({ to: 'office@example.org' });
  assert.deepEqual(log.mails[0].to, ['office@example.org']); assert.equal(log.mails[0].headers, undefined);
  assert.equal(log.rpc[0][1].p_key, 'nk'); assert.equal(conv.messages[0].to, 'office@example.org');
  const none = setup({ email: '' });
  await none.run({ to: 'New@example.org' });
  assert.equal(none.log.rpc[0][1].p_key, 'em'); assert.equal(none.log.rpc[0][1].p_val, 'new@example.org');
});

test('refused before anything goes out', async () => {
  const no = async (o, b, re) => { const s = setup(o); await assert.rejects(s.run(b), re); assert.equal(s.log.mails.length, 0); };
  await no({ role: 'housekeeping' }, {}, (e) => e.status === 403 && /sending invoices/.test(e.message));
  await no({ email: '' }, {}, /no guest email/);
  await no({ email: 'lodgingsupport@trip.com' }, {}, /booking site's own address/);
  await no({}, { to: 'a@b.com, c@d.com' }, /does not look right/);
  await no({}, { to: 'stay@in.test' }, /your own address/);
  await no({}, { docs: [] }, /at least one document/);
  await no({}, { docs: [doc('invoice', Buffer.from('<html>').toString('base64'))] }, /could not be read/);
  await no({}, { docs: [doc('invoice', Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(DOCS_MAX)]).toString('base64'))] }, /too large/);
  await no({}, { bookingId: 'B-2' }, /no longer there/);
  await no({}, { text: ' ' }, /Write a message/);
});

test('an accountant may send, a demo workspace sends nothing', async () => {
  assert.equal((await setup({ role: 'accountant' }).run()).to, 'ana@example.com');
  const s = setup({ blobs: { workspaceMeta: { demo: true } } });
  assert.equal((await s.run()).demo, true); assert.equal(s.log.mails.length, 0);
});

test('booking-site addresses: relays reach the guest, the site\'s own do not', () => {
  for (const a of ['x.1@guest.trip.com', 'a-b@guest.booking.com', 'z@agoda-messaging.com', 'q@m.expediapartnercentral.com', 'me@gmail.com']) assert.equal(isSiteAddress(a), false, a);
  for (const a of ['lodgingsupport@trip.com', 'noreply@booking.com', 'x@airbnb.com']) assert.equal(isSiteAddress(a), true, a);
});
