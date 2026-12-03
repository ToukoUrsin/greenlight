// Readings for our own console. Everything here is computed from the snapshot or the sheet
// service; nothing is invented, and a number that is not in the data is not shown.

import type { Business } from '../types';
import { foundAt } from './facts';
import type { Order, SheetRow } from './sheet';

/** Where one business stands. Every business is in exactly one stage. */
export type Stage = 'found' | 'making' | 'film' | 'bought' | 'failed';

export const STAGES: { key: Stage; label: string; means: string }[] = [
  { key: 'found', label: 'Found', means: 'Researched, no film started' },
  { key: 'making', label: 'In production', means: 'Storyboard or edit under way' },
  { key: 'film', label: 'Film ready', means: 'Finished film on a private page' },
  { key: 'bought', label: 'Bought', means: 'The owner gave the green light' },
  { key: 'failed', label: 'Failed', means: 'Stopped before a film existed' },
];

export function stageOf(b: Business): Stage {
  if (b.paid) return 'bought';
  if (b.has_preview) return 'film';
  const s = b.status?.stage || '';
  if (s === 'failed') return 'failed';
  if (['storyboard', 'edit', 'shots', 'audio', 'director'].includes(s)) return 'making';
  return 'found';
}

/** One GPU machine on Verda, as nvidia-smi reported it when the snapshot was taken. */
export interface Machine {
  name: string;
  role: string;
  lane: string;
  gpu: string;
  usd_per_h: number;
  up: boolean;
  serving: boolean;
  engine?: string;
  util: number;
  mem_used: number;
  mem_total: number;
  power_w: number;
  temp: number;
  gpus: number;
}

export interface Fleet {
  at: number;
  slots: number;
  running: number;
  queued: number;
  done: number;
  failed: number;
  ads_total: number;
  ads_running: number;
  machines: Machine[];
}

/** An ad ordered through the agent API (the snapshot holds the sandbox ones made on 3 Dec). */
export interface AgentOrder {
  id: string;
  url: string;
  agent: string;
  status: string;
  slug: string;
  payment_state: string;
  credits_left: number;
  sandbox: boolean;
  created_at: string;
}

export interface Extras {
  generated_at: string | null;
  fleet: Fleet | null;
  orders: AgentOrder[];
}

/** The parts of the snapshot the public pages never read: the fleet and the agent orders. */
export async function loadExtras(): Promise<Extras> {
  try {
    const res = await fetch('/data/snapshot.json');
    if (!res.ok) throw new Error('no snapshot');
    const s = (await res.json()) as { generated_at?: string; fleet?: Fleet; orders?: AgentOrder[] };
    return {
      generated_at: s.generated_at || null,
      fleet: s.fleet && Array.isArray(s.fleet.machines) ? s.fleet : null,
      orders: Array.isArray(s.orders) ? s.orders : [],
    };
  } catch {
    return { generated_at: null, fleet: null, orders: [] };
  }
}

/** Something that happened, with the time it happened. */
export interface Happening {
  at: string;
  kind: 'found' | 'film' | 'bought' | 'change' | 'order';
  slug: string | null;
  title: string;
  detail: string;
}

/** The day as a list, newest first: found, film finished, bought, an owner's change, an order. */
export function happenings(businesses: Business[], rows: SheetRow[], orders: Order[]): Happening[] {
  const out: Happening[] = [];
  const name = new Map(businesses.map((b) => [b.slug, b.name]));
  for (const b of businesses) {
    const found = foundAt(b);
    if (found) {
      out.push({
        at: found,
        kind: 'found',
        slug: b.slug,
        title: `Found ${b.name}`,
        detail: `${b.keenable?.calls ?? 0} Keenable lookups, score ${b.signals?.score ?? 0}`,
      });
    }
    if (b.has_preview && b.status?.updated_at) {
      out.push({ at: b.status.updated_at, kind: 'film', slug: b.slug, title: `Film finished for ${b.name}`, detail: b.status.note || '' });
    }
    if (b.paid?.at) {
      out.push({
        at: b.paid.at,
        kind: 'bought',
        slug: b.slug,
        title: `${b.name} bought its ad`,
        detail: b.paid.test ? 'Test payment through CREEM' : 'Paid through CREEM',
      });
    }
  }
  for (const r of rows) {
    if (r.edits > 0 && r.changedAt) {
      const how =
        r.lastTake?.status === 'ready'
          ? `re-cut in ${Math.round(r.lastTake.seconds * 10) / 10} s`
          : r.waiting > 0
          ? `${r.waiting} waiting for a re-cut`
          : 'recorded';
      out.push({
        at: r.changedAt,
        kind: 'change',
        slug: r.slug,
        title: `${name.get(r.slug) || r.slug} changed its sheet`,
        detail: `${r.edits} ${r.edits === 1 ? 'change' : 'changes'}, ${how}`,
      });
    }
  }
  for (const o of orders) {
    out.push({
      at: o.at,
      kind: 'order',
      slug: null,
      title: `Asked for an ad: ${o.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}`,
      detail: `Answer to ${o.contact}`,
    });
  }
  return out.filter((h) => !Number.isNaN(new Date(h.at).getTime())).sort((a, b) => b.at.localeCompare(a.at));
}

/** How the facts we kept were read: one count per Keenable method, largest first. */
export function methodCounts(businesses: Business[]): { method: string; n: number }[] {
  const counts = new Map<string, number>();
  for (const b of businesses) {
    for (const e of b.evidence || []) {
      const m = (e.via || 'keenable-fetch').replace(/^keenable-/, '').replace(/-/g, ' ');
      counts.set(m, (counts.get(m) || 0) + 1);
    }
  }
  return [...counts.entries()].map(([method, n]) => ({ method, n })).sort((a, b) => b.n - a.n);
}

/** Businesses per trade, largest first, with how many of each have a film and how many are bought. */
export function byTrade(businesses: Business[]): { trade: string; found: number; films: number; bought: number }[] {
  const rows = new Map<string, { trade: string; found: number; films: number; bought: number }>();
  for (const b of businesses) {
    const key = (b.segment || 'other').split('--')[0];
    const row = rows.get(key) || { trade: key.replace(/-+/g, ' '), found: 0, films: 0, bought: 0 };
    row.found += 1;
    if (b.has_preview) row.films += 1;
    if (b.paid) row.bought += 1;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.found - a.found);
}
