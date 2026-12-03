
import { Ledger, search } from '../../../hunter/lib/keenable.ts';
const L = new Ledger();
for (const q of process.argv.slice(2)) { const s:any = await search(L, q, { max_results: 50, site: process.env.SITE || 'tiktok.com' });
console.log('==', q, s.results?.length); for (const r of (s.results||[]).slice(0,50)) console.log(r.url, '|', String(r.snippet).replace(/\s+/g,' ').slice(0,160)); }
