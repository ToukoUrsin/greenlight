// Opens a CREEM checkout for SLUG (nothing is paid) and screenshots it at desktop size, prints the visible text: what the buyer reads at checkout.
//   bun web/tools/checkout-look.ts SLUG
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const slug = process.argv[2] || 'kaiuku'; const KEY = readFileSync('/bulk3/runs/arctichack/env/web_key', 'utf8').trim();
const link: any = await fetch('https://greenlight-arctic.fly.dev/api/admin/link/' + slug, { headers: { 'x-gl-key': KEY } }).then(r => r.json());
const url = 'https://greenlight-arctic.fly.dev/go/' + slug + '?t=' + link.t;
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(url, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {}); await p.waitForTimeout(4000);
await p.screenshot({ path: '/bulk3/runs/arctichack/review/web/v2-checkout-' + slug + '-desktop.png' });
console.log(p.url().slice(0, 60)); console.log((await p.innerText('body')).slice(0, 1500)); await b.close();
