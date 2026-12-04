// Keenable HTTP client with per-dossier call/cost ledger. Key is read from ~/.keenable/config.json (never logged).
import { readFileSync } from 'fs';
import { homedir } from 'os';

let KEY = process.env.KEENABLE_API_KEY || JSON.parse(readFileSync(homedir() + '/.keenable/config.json', 'utf8')).api_key;
// out of credits: switch once to KEENABLE_FALLBACK_API_KEY when the caller gave one, else fail at once (no 40 s of retries); kstat lets a dossier say that Keenable failed
// 4.12. 13:00 UTC: with no env key the fallback is ~/.keenable/fallback.json (the second account, written from hsec KEENABLE2_API_KEY), so no caller has to pass it
const FALLBACK = process.env.KEENABLE_FALLBACK_API_KEY || (() => { try { return JSON.parse(readFileSync(homedir() + '/.keenable/fallback.json', 'utf8')).api_key || ''; } catch { return ''; } })();
export const kstat = { failed: 0, dry: 0, fallback: false };
const DRY = /insufficient credits|out of credits|payment required|quota exceeded/i;
const BASE = 'https://api.keenable.ai';

export interface LedgerEntry { at: string; endpoint: string; arg: string; ms: number; cost_usd: number; ok: boolean; error?: string }
export class Ledger {
  entries: LedgerEntry[] = [];
  features = new Set<string>();
  get calls() { return this.entries.length; }
  get cost() { return Math.round(this.entries.reduce((a, e) => a + e.cost_usd, 0) * 10000) / 10000; }
}

export async function kpost(ledger: Ledger | null, path: string, body: any, feature: string, timeoutMs = 120000): Promise<any> {
  const t0 = Date.now();
  let status = 0, text = '';
  // 429: the org limit is 10 requests/s shared by every hunter on the box -> retry up to 10 times with jitter (about 40 s at most)
  for (let attempt = 0, rl = 0; attempt < 3 + rl; attempt++) {
    try {
      const r = await fetch(BASE + path, { method: 'POST', headers: { 'X-API-Key': KEY, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
      status = r.status; text = await r.text();
      if (status === 402 || (status >= 400 && DRY.test(text.slice(0, 500)))) { kstat.dry++; if (FALLBACK && KEY !== FALLBACK) { KEY = FALLBACK; kstat.fallback = true; continue; } break; }
      if (status === 429 && rl < 10) { rl++; await Bun.sleep(1200 + Math.random() * 2500 + rl * 400); continue; }
      if (status >= 500) { await Bun.sleep(1500 * (attempt + 1)); continue; }
      break;
    } catch (e: any) { status = 0; text = String(e?.message || e); await Bun.sleep(1000); }
  }
  let j: any = null; try { j = JSON.parse(text); } catch {}
  const cost = sumCost(j);
  const arg = String(body.query || (body.urls || []).join(',') || body.url || '').slice(0, 200);
  ledger?.entries.push({ at: new Date().toISOString(), endpoint: path, arg, ms: Date.now() - t0, cost_usd: cost, ok: status >= 200 && status < 300, error: status >= 300 || !status ? text.slice(0, 300) : undefined });
  ledger?.features.add(feature);
  if (!(status >= 200 && status < 300)) kstat.failed++;
  if (!(status >= 200 && status < 300)) throw new Error(`keenable ${path} ${status}: ${text.slice(0, 300)}`);
  return j;
}

function sumCost(j: any): number {
  if (!j) return 0;
  let c = 0;
  const visit = (o: any) => {
    if (!o || typeof o !== 'object') return;
    if (o.usage?.cost?.amount != null) { c += Number(o.usage.cost.amount) || 0; return; }
    if (o.usage?.total?.amount != null) { c += Number(o.usage.total.amount) || 0; return; }
    if (Array.isArray(o)) o.forEach(visit); else for (const k of ['results', 'pages']) if (Array.isArray(o[k])) o[k].forEach(visit);
  };
  if (j.usage?.cost?.amount != null) return Number(j.usage.cost.amount) || 0;
  if (j.usage?.total?.amount != null) return Number(j.usage.total.amount) || 0;
  visit(j);
  return c;
}

export const search = (l: Ledger | null, query: string, opts: any = {}) => kpost(l, '/v1/search', { query, ...opts }, 'search');
export const tmVersions = (l: Ledger | null, url: string, from: string, to: string, collapse = 'year') => kpost(l, '/v1/time-machine/versions', { url, from, to, collapse, limit: 20 }, 'time-machine');
export async function kget(path: string): Promise<any> {
  const r = await fetch(BASE + path, { headers: { 'X-API-Key': KEY } });
  const t = await r.text(); if (!r.ok) throw new Error(`keenable GET ${path} ${r.status}: ${t.slice(0, 300)}`); return JSON.parse(t);
}
export async function kreq(method: string, path: string, body?: any, headers: Record<string, string> = {}): Promise<any> {
  const r = await fetch(BASE + path, { method, headers: { 'X-API-Key': KEY, 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`keenable ${method} ${path} ${r.status}: ${t.slice(0, 400)}`); return t ? JSON.parse(t) : {};
}
export const fetchPages = (l: Ledger | null, urls: string[], opts: any = {}) => kpost(l, '/v1/fetch', { urls, ...opts }, opts.content?.schema ? 'fetch-schema' : opts.content?.prompt ? 'fetch-prompt' : 'fetch');
export const tmSearch = (l: Ledger | null, query: string, as_of: string, opts: any = {}) => kpost(l, '/v1/time-machine/search', { query, as_of, ...opts }, 'time-machine');
export const tmFetch = (l: Ledger | null, urls: string[], as_of: string, opts: any = {}) => kpost(l, '/v1/time-machine/fetch', { urls, as_of, ...opts }, 'time-machine');
