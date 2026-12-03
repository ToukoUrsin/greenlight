// shared helpers for round 3 (copied from ../keenable/common.ts, OUT changed)
import { Ledger } from '../../../hunter/lib/keenable.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'fs';
export const OUT = process.env.OUT || '/bulk3/runs/arctichack/learn/ads-round3/keenable';
mkdirSync(OUT, { recursive: true });
export const now = () => new Date().toISOString();
export function readJsonl(f: string): any[] { if (!existsSync(f)) return []; return readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
export const append = (f: string, rows: any[]) => { if (rows.length) appendFileSync(f, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); };
export async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch (e) { console.error('pool', String(e).slice(0, 200)); out[k] = null as any; } } }));
  return out;
}
export const normName = (s: string) => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export async function retry<T>(fn: () => Promise<T>, tries = 6): Promise<T> {
  let last: any; for (let k = 0; k < tries; k++) { try { return await fn(); } catch (e) { last = e; if (!/ 429|rate limit| 5\d\d:|timed? ?out|aborted/i.test(String(e))) throw e; await Bun.sleep(2000 * (k + 1) + Math.random() * 1500); } } throw last;
}
const BASE: any = existsSync(OUT + '/ledger.json') ? JSON.parse(readFileSync(OUT + '/ledger.json', 'utf8')) : { calls: 0, cost_usd: 0, per_feature: {} };
export function saveLedger(L: Ledger, script: string) {
  const per: Record<string, { calls: number; cost_usd: number; errors: number }> = JSON.parse(JSON.stringify(BASE.per_feature || {})); let cost = BASE.cost_usd || 0;
  for (const e of L.entries) { const k = e.endpoint.replace(/\/v1\//, ''); per[k] ||= { calls: 0, cost_usd: 0, errors: 0 }; per[k].calls++; per[k].cost_usd += e.cost_usd; if (!e.ok) per[k].errors++; cost += e.cost_usd; }
  for (const v of Object.values(per)) v.cost_usd = Math.round(v.cost_usd * 10000) / 10000;
  writeFileSync(OUT + '/ledger.json', JSON.stringify({ updated_at: now(), script, calls: (BASE.calls || 0) + L.calls, cost_usd: Math.round(cost * 10000) / 10000, per_feature: per, note: 'cost as Keenable reported it in usage.cost per response' }, null, 1));
}
export const num = (s: string) => { const m = String(s).replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i); if (!m) return null; return Math.round(Number(m[1]) * (({ K: 1e3, M: 1e6, B: 1e9 } as any)[(m[2] || '').toUpperCase()] || 1)); };
