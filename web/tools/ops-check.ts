// Checks the console still gets its data through the cookie that /ops sets (key sent only on the /ops request, as a header).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const url = process.argv[2] || 'https://greenlight-arctic.fly.dev'; const KEY = readFileSync('/bulk3/runs/arctichack/env/web_key', 'utf8').trim();
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
await ctx.route((u: URL) => u.pathname === '/ops', (r: any) => r.continue({ headers: { ...r.request().headers(), 'x-gl-key': KEY } }));
const p = await ctx.newPage(); await p.goto(url + (process.argv[3] === 'query' ? '/ops?view=wall&key=' + KEY : '/ops?view=wall'), { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
// the cookie comes only from ?key=; with the header alone the page answers but sets none, so ask for it the same way the team does
const codes = await p.evaluate(async () => { const o: any = {}; for (const u of ['/api/state', '/api/events?since=0&limit=1', '/api/stats']) o[u] = (await fetch(u)).status; return o; });
await p.waitForTimeout(3000); await p.screenshot({ path: '/bulk3/runs/arctichack/review/web/v2-ops-wall.png' });
console.log(JSON.stringify({ title: await p.title(), codes, cookies: (await ctx.cookies()).map(c => c.name) })); await b.close();
