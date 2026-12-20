#!/usr/bin/env node
// A guest chat with no booking yet (a booking-site enquiry) opens from its bell alert, can be answered and linked.
// Not part of CI (needs a browser):
//   node scripts/build.mjs --local --out /tmp/me/index.html
//   node tests/inbox_loose_e2e.mjs file:///tmp/me/index.html /tmp/me/loose-shots
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2], out = process.argv[3] || '/tmp/loose-shots';
if (!url) { console.error('usage: node tests/inbox_loose_e2e.mjs <app url> [screenshot folder]'); process.exit(2); }
(await import('node:fs')).default.mkdirSync(out, { recursive: true });
const fails = []; const check = (c, w) => { console.log((c ? 'ok   ' : 'FAIL ') + w); if (!c) fails.push(w); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch();
for (const [tag, size] of [['desk', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
  const mobile = size.width < 600;
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile });
  await ctx.addInitScript('window.ORBIQUE_NOW = "2026-10-06T10:15";');
  const pg = await ctx.newPage(); const errors = [];
  pg.on('pageerror', (e) => errors.push(e.message));
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto(url); await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  await pg.evaluate(() => {
    O.data.conversations.push({ id: 'C-LOOSE1', bookingId: null, cx: 'af86ed85-7d28-4639-a6e9-6b28cd623a60', lang: 'en', unread: 2, contact: { name: 'Guest from the booking site', phone: null }, createdAt: '2026-10-06T09:28',
      messages: [{ from: 'guest', type: 'text', text: 'Hi , Is that best price i can get it ?', time: '2026-10-06T09:28', via: 'channex', xid: 'cx:1' }] });
    O.go('dashboard');
  });
  await wait(300);
  await pg.evaluate(() => O.go('inbox', { convId: 'C-LOOSE1' })); await wait(600);
  const r = await pg.evaluate(() => ({
    head: (document.querySelector('.ib-head .ib-nm') || {}).textContent,
    sub: (document.querySelector('.ib-head .ib-who-s') || {}).textContent,
    msg: [...document.querySelectorAll('.ib-chat .bub, .ib-chat .msg')].map((x) => x.textContent).join('|'),
    thread: (document.querySelector('.ib-chat') || {}).textContent || '',
    input: !!document.querySelector('#ib-input'),
    row: !!document.querySelector('[data-conv="C-LOOSE1"]'),
    show: document.querySelector('.ib').classList.contains('show-chat')
  }));
  check(r.head === 'Booking-site guest', tag + ' head name: ' + r.head);
  check(/No booking yet/.test(r.sub || ''), tag + ' head says no booking: ' + r.sub);
  check(/best price/.test(r.thread), tag + ' message shown');
  check(r.input, tag + ' reply box shown');
  check(r.row, tag + ' chat listed in Guests');
  if (mobile) check(r.show, tag + ' phone opens straight to the chat');
  await pg.screenshot({ path: out + '/' + tag + '-chat.png' });
  // type and send (test copy: stays in Orbique)
  await pg.fill('#ib-input', 'Hello, that is our best rate for those dates.'); await wait(100);
  await pg.click('.ib-chat [data-act="send"]'); await wait(400);
  const sent = await pg.evaluate(() => O.data.conversations.find((c) => c.id === 'C-LOOSE1').messages.slice(-1)[0]);
  check(sent && sent.from === 'staff' && /best rate/.test(sent.text), tag + ' reply sent into the chat');
  // link button opens modal for this chat only
  await pg.evaluate(() => { const b = document.querySelector('.ib-stay [data-act="loose"]'); if (b) b.click(); }); await wait(400);
  const lc = await pg.evaluate(() => document.querySelectorAll('.ib-loose-list .lc').length);
  check(lc === 1, tag + ' Link to a booking shows this chat (' + lc + ')');
  await pg.screenshot({ path: out + '/' + tag + '-link.png' });
  await pg.keyboard.press('Escape'); await wait(200);
  // list page with property filter and search
  await pg.evaluate(() => O.go('inbox')); await wait(300);
  await pg.evaluate(() => { const s = document.querySelector('[data-f=q]'); s.value = 'best price'; s.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(300);
  check(await pg.evaluate(() => !!document.querySelector('[data-conv="C-LOOSE1"]')), tag + ' search finds it');
  await pg.screenshot({ path: out + '/' + tag + '-list.png' });
  check(errors.length === 0, tag + ' no page errors ' + errors.join(' / '));
  await ctx.close();
}
await browser.close();
process.exit(fails.length ? 1 : 0);
