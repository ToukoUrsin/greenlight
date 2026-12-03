#!/usr/bin/env bun
// Review screenshots of every view into RUNS/review/web/.
//   bun web/tools/shots.ts [--url URL] [--slug SLUG] [--cslug SLUG] [--tag name] [--only console|preview|front|unlock]
//   the console is at /ops behind the key: the key is read from RUNS/env/web_key and sent only on the /ops request itself
//   console extras: --views hunt,factory  --q "replay=30&from=1"  --wait 9000
//   --proxy https://greenlight-arctic.fly.dev   console only: pages, js and css from --url, data and media from the proxy (try a change on live data before deploying)
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';
const RUNS = '/bulk3/runs/arctichack';
const arg = (n: string, d = '') => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1] || d; };
const url = arg('url', 'http://localhost:8841').replace(/\/$/, ''), slug = arg('slug', 'standin-web'), tag = arg('tag', ''), only = arg('only', '');
const out = RUNS + '/review/web/'; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errs: string[] = [];
const watch = (p: any, n: string) => { p.on('pageerror', (e: any) => errs.push(n + ': ' + e.message)); p.on('console', (m: any) => { if (m.type() === 'error' && !/favicon|tiles\.openfreemap|ERR_/.test(m.text())) errs.push(n + ': ' + m.text().slice(0, 200)); }); };
const name = (s: string) => out + s + (tag ? '-' + tag : '') + '.png';
const proxy = arg('proxy').replace(/\/$/, '');
const viaProxy = async (ctx: any) => { if (!proxy) return; await ctx.route((u: URL) => /^\/(api|m)\//.test(u.pathname), async (r: any) => { const u = new URL(r.request().url()); if (u.pathname === '/api/stream') return r.abort(); try { const resp = await r.fetch({ url: proxy + u.pathname + u.search }); await r.fulfill({ response: resp }); } catch { await r.abort().catch(() => {}); } }); };
if (!only || only === 'console') {
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } }); await viaProxy(ctx);
  const OPSKEY = readFileSync(RUNS + '/env/web_key', 'utf8').trim();
  await ctx.route((u: URL) => u.origin === new URL(url).origin && u.pathname === '/ops', (r: any) => r.continue({ headers: { ...r.request().headers(), 'x-gl-key': OPSKEY } }));
  for (const v of (arg('views') || 'hunt,factory,wall,learning').split(',')) {
    const p = await ctx.newPage(); watch(p, v);
    await p.goto(url + '/ops?view=' + v + (arg('cslug') ? '&slug=' + arg('cslug') : '') + (arg('q') ? '&' + arg('q') : ''), { waitUntil: 'load' }); await p.waitForTimeout(Number(arg('wait')) || (v === 'hunt' ? 5000 : 3500));
    await p.screenshot({ path: name('console-' + v) }); await p.close();
  }
  await ctx.close();
}
if (!only || only === 'preview') {
  const ph = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ph.newPage(); watch(p, 'phone');
  await p.goto(url + '/v/' + slug, { waitUntil: 'load' }); await p.waitForTimeout(2500);
  await p.screenshot({ path: name('preview-phone') });
  await p.screenshot({ path: name('preview-phone-full'), fullPage: true });
  await ph.close();
  const dk = await b.newContext({ viewport: { width: 1440, height: 900 } }); const d = await dk.newPage(); watch(d, 'desktop');
  await d.goto(url + '/v/' + slug, { waitUntil: 'load' }); await d.waitForTimeout(2000); await d.screenshot({ path: name('preview-desktop') }); await dk.close();
}
if (!only || only === 'front') {
  // the public front page: one screen on a phone (390x844) and on a projector (1920x1080); the films need a moment to start
  for (const [n, vp] of [['1080', { width: 1920, height: 1080 }], ['phone', { width: 390, height: 844 }]] as const) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: n === 'phone' ? 2 : 1, isMobile: n === 'phone', hasTouch: n === 'phone' }); await viaProxy(ctx);
    const p = await ctx.newPage(); watch(p, 'front-' + n); await p.goto(url + '/', { waitUntil: 'load' }); await p.waitForTimeout(Number(arg('wait')) || 6000);
    await p.screenshot({ path: name('front-' + n) });
    const m = await p.evaluate(() => ({ doc: document.documentElement.scrollHeight, win: innerHeight, playing: [...document.querySelectorAll('video')].filter(v => !v.paused && v.readyState > 2).length, films: document.querySelectorAll('.hf').length }));
    console.log('front-' + n, JSON.stringify(m), m.doc > m.win ? 'SCROLLS: not one screen' : 'one screen');
    await p.close(); await ctx.close();
  }
}
if (only === 'unlock') {
  // marks the stand-in paid (test) while the page is open and captures the reveal frames
  const KEY = readFileSync(RUNS + '/env/web_key', 'utf8').trim();
  await fetch(url + '/api/admin/unpay/' + slug, { method: 'POST', headers: { 'x-gl-key': KEY } });
  const ph = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ph.newPage(); watch(p, 'unlock');
  await p.goto(url + '/v/' + slug, { waitUntil: 'load' }); await p.waitForTimeout(2500);
  const t0 = Date.now(); await fetch(url + '/api/admin/paid/' + slug, { method: 'POST', headers: { 'x-gl-key': KEY } });
  await p.waitForFunction(() => document.getAnimations().length > 0 || document.body.classList.contains('paid'), null, { timeout: 8000 }).catch(() => {});
  console.log('reveal started after ms', Date.now() - t0);
  for (const [i, w] of [[1, 250], [2, 300], [3, 900], [4, 2500]] as const) { await p.waitForTimeout(w); await p.screenshot({ path: name('unlock-' + i) }); }
  await p.screenshot({ path: name('unlock-full'), fullPage: true });
  await fetch(url + '/api/admin/unpay/' + slug, { method: 'POST', headers: { 'x-gl-key': KEY } }); // leave it as it was found
  await ph.close();
}
await b.close();
console.log(errs.length ? 'ERRORS\n' + errs.join('\n') : 'no page errors');
