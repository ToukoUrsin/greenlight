// Readings for our own console. Everything here is computed from the snapshot, the day's records or
// the sheet service; nothing is invented, and a number that is not in the data is not shown.

import type { Business } from '../types';
import { foundAt, placeOf, tradeOf } from './facts';
import type { Order, SheetRow } from './sheet';
import type { CityKey, DayEvent, World, WorldBiz } from './world';

/** Where one business stands. Every business is in exactly one stage. */
export type Stage = 'found' | 'making' | 'film' | 'bought' | 'failed';

export const STAGES: { key: Stage; label: string; means: string }[] = [
  { key: 'found', label: 'Researched', means: 'A full dossier, no film started' },
  { key: 'making', label: 'In production', means: 'Planned, storyboard or edit under way' },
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

// Greater Helsinki. A snapshot business outside this box is real but in another town.
export const inHelsinki = (b: { lat: number | null; lon: number | null }) =>
  typeof b.lat === 'number' && typeof b.lon === 'number' && b.lon > 24.5 && b.lon < 25.4 && b.lat > 60.05 && b.lat < 60.35;

/**
 * One business as the console sees it: the snapshot's record (evidence, reviews, sheet, payment)
 * and the day's record (three cities, what the lanes did), joined on the slug. Either may be missing.
 */
export interface Biz {
  slug: string;
  name: string;
  city: CityKey | 'other';
  place: string;
  trade: string;
  url: string;
  lat: number | null;
  lon: number | null;
  stage: Stage;
  foundAt: string | null;
  score: number | null;
  lookups: number | null;
  ads: { running: number; hasVideo: boolean; source: string } | null;
  snap: Business | null;
  world: WorldBiz | null;
}

const CITY_NAME: Record<CityKey, string> = { helsinki: 'Helsinki', 'new-york': 'New York', boston: 'Boston' };
const words = (s: string) => {
  const first = (s || '').split('--')[0].replace(/-+/g, ' ').trim();
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : '';
};

/** Every business known on this machine, once. Snapshot records first, then the day's that it lacks. */
export function joinBusinesses(snapshot: Business[], world: World | null): Biz[] {
  const pinned = new Map((world?.businesses || []).map((w) => [w.slug, w]));
  const out: Biz[] = [];
  for (const b of snapshot) {
    // Stand-ins and the editor lane's test fixture ('_editor-standin-video') are not businesses.
    if (b.standin || b.slug.startsWith('_')) continue;
    const w = pinned.get(b.slug) || null;
    pinned.delete(b.slug);
    out.push({
      slug: b.slug,
      name: b.name,
      city: w ? w.city : inHelsinki(b) ? 'helsinki' : 'other',
      place: placeOf(b) || b.city || '',
      trade: tradeOf(b, 'en'),
      url: b.url,
      lat: w?.lat ?? b.lat,
      lon: w?.lon ?? b.lon,
      stage: stageOf(b),
      foundAt: w?.foundAt || foundAt(b),
      score: b.signals?.score ?? null,
      lookups: b.keenable?.calls ?? world?.extra[b.slug]?.keenableCalls ?? null,
      ads: b.own_ads ? { running: b.own_ads.running, hasVideo: b.own_ads.has_video_ads, source: b.own_ads.source_url } : w?.ownAds ?? null,
      snap: b,
      world: w,
    });
  }
  for (const w of pinned.values()) {
    const x = world?.extra[w.slug];
    out.push({
      slug: w.slug,
      name: w.name,
      city: w.city,
      place: x?.borough || CITY_NAME[w.city],
      trade: words(x?.segmentLabel || w.segment),
      url: w.url,
      lat: w.lat,
      lon: w.lon,
      stage: w.status === 'filmed' ? 'film' : w.status === 'planned' ? 'making' : 'found',
      foundAt: w.foundAt,
      score: null,
      lookups: x?.keenableCalls ?? null,
      ads: w.ownAds,
      snap: null,
      world: w,
    });
  }
  return out;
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
  kind: 'found' | 'researched' | 'film' | 'bought' | 'change' | 'order';
  slug: string | null;
  title: string;
  detail: string;
}

/**
 * The day as a list, newest first. From the day's records when they are here (found, researched,
 * film finished, in three cities), else from the snapshot; payments, owners' changes and orders always.
 */
export function happenings(list: Biz[], dayEvents: DayEvent[] | null, rows: SheetRow[], orders: Order[]): Happening[] {
  const out: Happening[] = [];
  const bySlug = new Map(list.map((b) => [b.slug, b]));
  const name = (slug: string) => bySlug.get(slug)?.name || slug;
  if (dayEvents) {
    for (const e of dayEvents) {
      if (e.kind === 'page') continue;
      // 'found' is every candidate the hunt saw; the list keeps the ones that became a business we hold.
      if (e.kind === 'found' && !bySlug.has(e.slug)) continue;
      out.push({
        at: e.t,
        kind: e.kind,
        slug: bySlug.has(e.slug) ? e.slug : null,
        title: e.kind === 'found' ? `Found ${name(e.slug)}` : e.kind === 'researched' ? `Dossier finished for ${name(e.slug)}` : `Film finished for ${name(e.slug)}`,
        detail: e.city.replace('-', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      });
    }
  } else {
    for (const b of list) {
      if (b.foundAt) out.push({ at: b.foundAt, kind: 'found', slug: b.slug, title: `Found ${b.name}`, detail: `${b.lookups ?? 0} Keenable lookups` });
      if (b.snap?.has_preview && b.snap.status?.updated_at) {
        out.push({ at: b.snap.status.updated_at, kind: 'film', slug: b.slug, title: `Film finished for ${b.name}`, detail: b.snap.status.note || '' });
      }
    }
  }
  for (const b of list) {
    if (b.snap?.paid?.at) {
      out.push({
        at: b.snap.paid.at,
        kind: 'bought',
        slug: b.slug,
        title: `${b.name} bought its ad`,
        detail: b.snap.paid.test ? 'Test payment through CREEM' : 'Paid through CREEM',
      });
    }
  }
  for (const r of rows) {
    if (r.edits > 0 && r.changedAt) {
      const how =
        r.lastTake?.status === 'ready' ? `re-cut in ${Math.round(r.lastTake.seconds * 10) / 10} s` : r.waiting > 0 ? `${r.waiting} waiting for a re-cut` : 'recorded';
      out.push({ at: r.changedAt, kind: 'change', slug: r.slug, title: `${name(r.slug)} changed its sheet`, detail: `${r.edits} ${r.edits === 1 ? 'change' : 'changes'}, ${how}` });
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

/** Businesses per trade, largest first, with how many of each have a film. */
export function byTrade(list: Biz[]): { trade: string; found: number; films: number }[] {
  const rows = new Map<string, { trade: string; found: number; films: number }>();
  for (const b of list) {
    const key = (b.trade || 'Other').toLowerCase();
    const row = rows.get(key) || { trade: b.trade || 'Other', found: 0, films: 0 };
    row.found += 1;
    if (b.stage === 'film' || b.stage === 'bought') row.films += 1;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.found - a.found);
}

// ---------------------------------------------------------------- the day, replayed

/** The day's events in time order with running counts, so any moment can be read off at once. */
export interface Timeline {
  start: number;
  end: number;
  times: number[];
  events: DayEvent[];
  /** Counts up to and including event i: found, pages read, dossiers, films. */
  counts: { found: number; page: number; researched: number; film: number }[];
  /** Per business: when it was found, researched and filmed (milliseconds), where known. */
  marks: Map<string, { found?: number; researched?: number; film?: number }>;
}

export function buildTimeline(events: DayEvent[]): Timeline | null {
  const sorted = events
    .map((e) => ({ e, ms: new Date(e.t).getTime() }))
    .filter((x) => !Number.isNaN(x.ms))
    .sort((a, b) => a.ms - b.ms);
  if (sorted.length === 0) return null;
  const counts: Timeline['counts'] = [];
  const marks: Timeline['marks'] = new Map();
  const run = { found: 0, page: 0, researched: 0, film: 0 };
  for (const { e, ms } of sorted) {
    run[e.kind] += 1;
    counts.push({ ...run });
    if (e.kind !== 'page') {
      const m = marks.get(e.slug) || {};
      if (m[e.kind] === undefined) m[e.kind] = ms;
      marks.set(e.slug, m);
    }
  }
  return { start: sorted[0].ms, end: sorted[sorted.length - 1].ms, times: sorted.map((x) => x.ms), events: sorted.map((x) => x.e), counts, marks };
}

/** The index of the last event at or before a moment, or -1 when none has happened yet. */
export function indexAt(tl: Timeline, ms: number): number {
  let lo = 0;
  let hi = tl.times.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tl.times[mid] <= ms) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at;
}

/** What mark a business wears on the map at a moment: nothing yet, found, researched, film, or bought. */
export type MapMark = 'none' | 'found' | 'researched' | 'film' | 'bought' | 'failed';

export function markAt(b: Biz, tl: Timeline | null, ms: number): MapMark {
  const paidAt = b.snap?.paid?.at ? new Date(b.snap.paid.at).getTime() : null;
  if (!tl) return b.stage === 'bought' ? 'bought' : b.stage === 'film' ? 'film' : b.stage === 'failed' ? 'failed' : b.stage === 'making' ? 'researched' : 'found';
  const m = tl.marks.get(b.slug);
  const found = m?.found ?? (b.foundAt ? new Date(b.foundAt).getTime() : tl.start);
  if (ms < found) return 'none';
  if (paidAt !== null && ms >= paidAt) return 'bought';
  // At the end of the day the business wears what it is now, whatever the event log caught of it.
  if (ms >= tl.end) return b.stage === 'bought' ? 'bought' : b.stage === 'film' ? 'film' : b.stage === 'failed' ? 'failed' : 'researched';
  if (m?.film !== undefined && ms >= m.film) return 'film';
  if (m?.researched !== undefined && ms >= m.researched) return 'researched';
  return 'found';
}
