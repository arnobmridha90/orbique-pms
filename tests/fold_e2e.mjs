#!/usr/bin/env node
// Fold arrows on section cards (app/core.js O.fold) in the built app, at desktop and phone size.
// Not part of CI (it needs a browser); run it by hand after changing O.fold or card title bars:
//
//   node scripts/build.mjs --local --out /tmp/me/index.html
//   node tests/fold_e2e.mjs file:///tmp/me/index.html /tmp/me/fold-shots
//
// Pages in O.fold.PAGES: each .card > .card-head gets one arrow (other pages get none); tapping it hides the card's body and keeps the title bar; a redraw
// keeps it folded; tapping again opens it. Exits 1 on a failed check or a page error.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [url, outDir = '/tmp/fold-shots'] = process.argv.slice(2);
if (!url) { console.error('usage: node tests/fold_e2e.mjs <app url> [screenshot folder]'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
const fails = [];
const check = (cond, what) => { if (cond) console.log('ok  ' + what); else { console.log('FAIL ' + what); fails.push(what); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(browser, size, tag) {
  const mobile = size.width <= 600;
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile });
  await ctx.addInitScript('window.ORBIQUE_NOW = "2026-10-06T10:15";');
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await pg.route(/https:\/\/(cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com)\/.*/, (r) => r.abort());
  await pg.goto(url);
  await pg.waitForFunction(() => window.O && O._started, null, { timeout: 20000 });
  const pages = await pg.evaluate(() => O.NAV.flatMap((g) => g[1]).concat(Object.keys(O.EXTRA_PAGES || {})).filter((p, i, a) => O.pages[p] && a.indexOf(p) === i));
  let total = 0;
  for (const p of pages) {
    await pg.evaluate((id) => O.go(id), p); await wait(250);
    const r = await pg.evaluate(() => {
      const heads = [...document.querySelectorAll('#page-root .card > .card-head')];
      return { heads: heads.length, arrows: heads.filter((h) => h.querySelectorAll('.card-fold').length === 1).length, extra: document.querySelectorAll('#page-root .card-fold').length - heads.length };
    });
    const on = await pg.evaluate((id) => !!O.fold.PAGES[id], p);
    if (!on) { check(r.arrows === 0 && r.extra === -r.heads, `${tag} ${p}: no arrows (not a report page)`); continue; }
    total += r.heads;
    check(r.heads === r.arrows && r.extra === 0, `${tag} ${p}: ${r.heads} section(s), one arrow each`);
    if (!r.heads) continue;
    const ok = await pg.evaluate(async () => {
      const card = document.querySelector('#page-root .card > .card-head').parentNode, head = card.querySelector(':scope > .card-head');
      const body = [...card.children].find((c) => c !== head);
      head.querySelector('.card-fold').click();
      const folded = card.classList.contains('is-folded') && (!body || getComputedStyle(body).display === 'none') && head.offsetHeight > 0;
      return { folded, title: head.querySelector('.card-fold').dataset.foldKey };
    });
    check(ok.folded, `${tag} ${p}: arrow folds "${ok.title}"`);
    await pg.evaluate(() => O.render(false)); await wait(150);
    const kept = await pg.evaluate((t) => { const b = [...document.querySelectorAll('#page-root .card-fold')].find((x) => x.dataset.foldKey === t); return !!b && b.closest('.card').classList.contains('is-folded') && b.getAttribute('aria-expanded') === 'false'; }, ok.title);
    check(kept, `${tag} ${p}: still folded after a redraw`);
    if (p === 'reports' || p === 'financials' || p === 'statistics') await pg.screenshot({ path: path.join(outDir, `${tag}-${p}-folded.png`) });
    const open = await pg.evaluate((t) => { const b = [...document.querySelectorAll('#page-root .card-fold')].find((x) => x.dataset.foldKey === t); b.click(); return !b.closest('.card').classList.contains('is-folded'); }, ok.title);
    check(open, `${tag} ${p}: arrow opens it again`);
  }
  check(total > 20, `${tag}: arrows on ${total} sections`);
  check(!errors.length, `${tag}: no page errors ${errors.join(' | ')}`);
  await ctx.close();
}
const browser = await chromium.launch();
try { await run(browser, { width: 1280, height: 860 }, 'desktop'); await run(browser, { width: 390, height: 844 }, 'phone'); }
finally { await browser.close(); }
if (fails.length) { console.log(fails.length + ' failed'); process.exit(1); }
console.log('all passed');
