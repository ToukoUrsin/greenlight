// RUNS/ledger.jsonl: one line per stage per ad. Cost = GPU seconds x machine price + Keenable + tokens at list price.
import { join } from 'path';
import { RUNS, appendLine, readJSON, readText, ls, round } from './common.ts';
import type { Usage } from './proc.ts';

export const LEDGER = join(RUNS, 'ledger.jsonl');
export interface LedgerLine {
  at: string; slug: string; stage: string; run_id: string; mode: string;
  seconds: number; cost_usd: number; ok: boolean; standin?: boolean; skipped?: boolean;
  gpu_seconds?: number; machine?: string; gpu_usd?: number;
  keenable_calls?: number; keenable_usd?: number;
  tokens_in?: number; tokens_out?: number; model?: string; tokens_usd?: number;
  cost_estimated?: boolean; note?: string;
}

// List prices (USD per million tokens) used to price Claude gateway tokens. Edit pipeline/prices.json to change.
const PRICES = readJSON<any>(join(import.meta.dir, '..', 'prices.json'), { tokens: { default: { in: 5, out: 25 } } });

export function machinePrices(): Record<string, number> {
  const m: Record<string, number> = {};
  for (const x of readJSON<any[]>(join(RUNS, 'gpu', 'machines.json'), [])) if (x?.name) m[x.name] = Number(x.usd_per_h) || 0;
  return m;
}
/** endpoint url -> machine name, from RUNS/gpu/endpoints.d/*.json */
export function endpointMachines(): Record<string, string> {
  const d = join(RUNS, 'gpu', 'endpoints.d'); const out: Record<string, string> = {};
  for (const f of ls(d)) { const j = readJSON<any>(join(d, f), null as any); if (j?.url) out[j.url] = j.machine || j.name; }
  return out;
}
export function machineFor(hint?: string): string | undefined {
  if (!hint) return;
  const prices = machinePrices();
  if (prices[hint] !== undefined) return hint;
  const em = endpointMachines();
  for (const [url, name] of Object.entries(em)) if (hint.includes(url) || url.includes(hint)) return name;
  const machines = readJSON<any[]>(join(RUNS, 'gpu', 'machines.json'), []);
  const byIp = machines.find(m => m.ip && hint.includes(m.ip));
  if (byIp) return byIp.name;
  for (const n of Object.keys(prices)) if (hint.includes(n)) return n;
}

export function priceUsage(u: Usage) {
  const prices = machinePrices();
  const machine = machineFor(u.machine);
  const gpu_usd = u.gpu_seconds ? (u.gpu_seconds * (prices[machine || ''] ?? 0)) / 3600 : 0;
  const tp = PRICES.tokens[u.model || ''] || PRICES.tokens.default;
  // a lane that reports its own list price (usd) already priced its tokens: do not count them twice
  const tokens_usd = u.usd !== undefined ? 0 : ((u.tokens_in || 0) * tp.in + (u.tokens_out || 0) * tp.out) / 1e6;
  const keenable_usd = u.keenable_usd ?? (u.keenable_calls ? u.keenable_calls * (PRICES.keenable_per_call ?? 0) : 0);
  return { machine, gpu_usd: round(gpu_usd), tokens_usd: round(tokens_usd), keenable_usd: round(keenable_usd), total: round(gpu_usd + tokens_usd + keenable_usd + (u.usd || 0)) };
}

export function writeLedger(l: LedgerLine) { appendLine(LEDGER, JSON.stringify(l)); }
export function readLedger(): LedgerLine[] {
  return readText(LEDGER).split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) as LedgerLine[];
}
