#!/usr/bin/env bun
// Public pages at phone and desktop size into RUNS/review/web/v2-*.png (front page and one buyer page).
//   bun web/tools/shots-v2.ts --url https://greenlight-arctic.fly.dev --slug SLUG --tag before [--wide] [--full]
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
const arg = (n: string, d = '') => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : '1'; };
const url = arg('url', 'http://localhost:8861').replace(/\/$/, ''), slug = arg('slug', 'kaffaroastery'), tag = arg('tag', 'live'), only = arg('only', '');
const out = '/bulk3/runs/arctichack/review/web/'; mkdirSync(out, { recursive: true });
// the buyer's private link token (/api/admin/link, keyed); --ops opens the console cookie first, so / shows the whole reel (stage view)
const KEY = readFileSync('/bulk3/runs/arctichack/env/web_key', 'utf8').trim();
const T = ((await fetch(url + '/api/admin/link/' + slug, { headers: { 'x-gl-key': KEY } }).then(r => r.json()).catch(() => ({}))) as any).t || '';
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errs: string[] = [];
const sizes = (arg('stage') ? [['stage', 1920, 1080, 1], ['small', 375, 667, 3]] : [['desktop', 1440, 900, 1], ['phone', 390, 844, 3]]) as readonly (readonly [string, number, number, number])[];
for (const [dev, w, h, dpr] of sizes) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr === 3 ? 2 : 1, isMobile: dev === 'phone', hasTouch: dev === 'phone' });
  if (arg('ops')) { const p0 = await ctx.newPage(); await p0.goto(url + '/ops?key=' + KEY, { waitUntil: 'domcontentloaded' }).catch(() => {}); await p0.close(); }
  const pages: [string, string][] = [];
  if (!only || only === 'front') pages.push(['front', '/']);
  if (!only || only === 'buyer') pages.push(['buyer-' + slug, '/v/' + slug + '?t=' + T + (arg('q') !== '1' && arg('q') ? '&' + arg('q') : '')]);
  for (const [n, path] of pages) {
    const p = await ctx.newPage(); p.on('pageerror', (e: any) => errs.push(dev + ' ' + n + ': ' + e.message));
    await p.goto(url + path, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
    await p.waitForTimeout(4500);
    await p.screenshot({ path: out + 'v2-' + n + '-' + dev + '-' + tag + '.png' });
    if (arg('full')) await p.screenshot({ path: out + 'v2-' + n + '-' + dev + '-' + tag + '-full.png', fullPage: true });
    if (n.startsWith('buyer') && arg('wide') && await p.locator('.fmt button[data-f="w"]').count()) {
      await p.click('.fmt button[data-f="w"]'); await p.waitForTimeout(3500);
      await p.screenshot({ path: out + 'v2-' + n + '-' + dev + '-' + tag + '-wide.png' });
    }
    await p.close();
  }
  await ctx.close();
}
await b.close();
console.log(JSON.stringify({ errors: errs }));
