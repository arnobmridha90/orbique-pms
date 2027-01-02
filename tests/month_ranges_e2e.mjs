#!/usr/bin/env node
// Month names in every date range (app/core.js U.MONTHS) in the built app, at desktop and phone size.
// Not part of CI (it needs a browser); run it by hand after changing U.dateRange, U.monthChips or a page's dates:
//
//   node scripts/build.mjs --local --out /tmp/me/index.html
//   node tests/month_ranges_e2e.mjs file:///tmp/me/index.html /tmp/me/month-shots
//
// The clock is 2 January 2027, so last month needs its year. Exits 1 on a failed check or a page error.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [url, outDir = '/tmp/month-shots'] = process.argv.slice(2);
if (!url) { console.error('usage: node tests/month_ranges_e2e.mjs <app url> [screenshot folder]'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
const fails = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const ALL = { lastMonth: ['December 2026', '1–31 Dec 2026'], thisMonth: ['January', '1–31 Jan 2027'], nextMonth: ['February', '1–28 Feb 2027'], nextMonth2: ['March', '1–31 Mar 2027'] };
const PAGES = { bookings: {}, invoices: {}, statistics: {}, financials: {}, expenses: {}, reviews: {}, inventory: { tab: 'moves' }, reports: { report: 'costs' }, pricing: {} };

async function run(browser, size, tag) {
  const mobile = size.width <= 600;
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile });
  await ctx.addInitScript('window.ORBIQUE_NOW = "2027-01-02T10:15";');
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto(url);
  await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  const go = async (p, prm) => { await pg.evaluate(([a, b]) => { document.querySelectorAll('.toast').forEach((t) => t.remove()); O.go(a, b); }, [p, prm || {}]); await wait(350); };
  const noSide = async (what) => check(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag} ${what}: no sideways scroll`);

  for (const p of Object.keys(PAGES)) {
    await go(p, PAGES[p]);
    if (p === 'inventory' && !(await pg.$('#page-root .dr-btn'))) { await pg.evaluate(() => { const b = [...document.querySelectorAll('#page-root button')].find((x) => /^Movements/.test(x.textContent.trim())); if (b) b.click(); }); await wait(300); }
    const want = p === 'pricing' ? ['thisMonth', 'nextMonth', 'nextMonth2'] : Object.keys(ALL);
    await pg.click('#page-root .dr-btn');
    const names = await pg.$$eval('#page-root .dr-pop.open .dr-presets button', (l) => l.map((b) => b.textContent));
    check(same(names.slice(0, want.length), want.map((k) => ALL[k][0])), `${tag} ${p}: months by name first (${names.slice(0, want.length).join(', ')})`);
    check(new Set(names).size === names.length && !names.some((n) => /^(This|Last|Next) month$/.test(n)), `${tag} ${p}: nothing twice`);
    await pg.screenshot({ path: path.join(outDir, `${tag}-${p}-menu.png`) });
    for (const k of want) {
      if (!(await pg.$('#page-root .dr-pop.open'))) await pg.click('#page-root .dr-btn');
      await pg.click(`#page-root .dr-pop.open [data-k=${k}]`); await wait(250);
      const got = await pg.evaluate(() => { const e = document.querySelector('#page-root .dr'); return [e.querySelector('.dr-preset').textContent, e.querySelector('.dr-lbl').textContent]; });
      const dates = p === 'pricing' && k === 'thisMonth' ? '2–31 Jan 2027' : ALL[k][1];
      check(same(got, [ALL[k][0], dates]), `${tag} ${p} ${k}: ${got.join(' · ')}`);
      if (k === 'thisMonth') check(await pg.evaluate(() => [...document.querySelectorAll('#page-root .dr-btn span')].some((x) => x.textContent && x.offsetWidth > 0)), `${tag} ${p}: the button shows the choice`);
      if (k === 'nextMonth') await pg.screenshot({ path: path.join(outDir, `${tag}-${p}-next.png`) });
    }
    await noSide(p);
  }

  await go('calendar');
  for (const [k, iso] of [['lastMonth', '2026-12-01'], ['nextMonth2', '2027-03-01'], ['thisMonth', '2027-01-01']]) {
    await pg.selectOption('[data-f=month]', k); await wait(400);
    check((await pg.inputValue('.cal-pick input')) === iso, `${tag} calendar: ${k} opens ${iso}`);
  }
  await pg.screenshot({ path: path.join(outDir, `${tag}-calendar.png`) }); await noSide('calendar');

  const chips = async (what, a, z) => {
    await pg.click('.modal [data-month=nextMonth]');
    check(same([await pg.inputValue('.modal ' + a), await pg.inputValue('.modal ' + z)], ['2027-02-01', '2027-02-28']), `${tag} ${what}: February fills both dates`);
    await pg.click('.modal [data-month=thisMonth]');
    check(same([await pg.inputValue('.modal ' + a), await pg.inputValue('.modal ' + z)], ['2027-01-02', '2027-01-31']), `${tag} ${what}: January starts today`);
    check((await pg.$$('.modal .month-chips .on')).length === 1, `${tag} ${what}: the chosen month is marked`);
    await pg.screenshot({ path: path.join(outDir, `${tag}-${what.replace(/ /g, '-')}.png`) });
    await pg.click('.modal .modal-x'); await wait(150);
  };
  await pg.click('[data-act=block]'); await wait(200); await chips('block dates', '[name=a]', '[name=z]');
  if (await pg.$('[data-view=rates]')) {
    await pg.click('[data-view=rates]'); await wait(300);
    await pg.click('[data-act=rr-add]'); await wait(200); await chips('rate editor', '[name=from]', '[name=to]');
    await pg.click('[data-act=rr-cut]'); await wait(200); await chips('price cut', '[data-rc=from]', '[data-rc=to]');
  } else check(false, `${tag} rates view is there`);

  await go('netrates');
  await pg.selectOption('[data-month]', 'nextMonth'); await wait(300);
  const cols = await pg.$$eval('table.nr thead tr:last-child th', (l) => l.length);
  check((await pg.inputValue('[data-from]')) === '2027-02-01', `${tag} net rates: February starts on the 1st (${cols} columns)`);
  await pg.screenshot({ path: path.join(outDir, `${tag}-netrates.png`) }); await noSide('net rates');
  await pg.click('[data-step="1"]'); await wait(300);
  check((await pg.inputValue('[data-from]')) === '2027-03-01' && (await pg.inputValue('[data-month]')) === '', `${tag} net rates: Later goes on from 1 March`);

  await go('planner');
  await pg.selectOption('[data-hz]', 'nextMonth'); await wait(300);
  const line = await pg.textContent('.pp-ctx');
  check(/28 Feb 2027/.test(line) && (await pg.inputValue('[data-hz]')) === 'nextMonth', `${tag} planner: to the end of February`);
  await pg.screenshot({ path: path.join(outDir, `${tag}-planner.png`) }); await noSide('planner');

  check(!errors.length, `${tag}: no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

const browser = await chromium.launch();
await run(browser, { width: 1280, height: 850 }, 'desktop');
await run(browser, { width: 390, height: 844 }, 'phone');
await browser.close();
console.log(fails.length ? `\n${fails.length} failed` : '\nall passed');
process.exit(fails.length ? 1 : 0);
