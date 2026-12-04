// What the brand mirror (/on/<slug>) and the live wall (/live) read and send. Neither page downloads the
// snapshot: the wall is /data/livewall.json and /data/find (vite.config.ts), reservations go to the sheet
// service (sheets/server.ts, /sheets/wall).

import { seedLocalMedia } from './localMedia';

/** Today's prices with a code. A code counts only until FLASH_UNTIL; after that the page shows the usual price. */
export const FLASH_UNTIL = '2026-12-04T17:30:00+02:00';
export const FLASH_CODES: Record<string, number> = { TRAIN29: 29.7, TODAY49: 49.5 };

/** The price a code gives now, or null when the code is unknown or its time has passed. */
export function flashPrice(code: string | null | undefined, until = FLASH_UNTIL): { code: string; price: number } | null {
  const key = (code || '').trim().toUpperCase();
  const price = FLASH_CODES[key];
  if (!price || Date.parse(until) <= Date.now()) return null;
  return { code: key, price };
}

export interface WallFilm {
  slug: string;
  name: string;
  host: string;
  city: string;
  segment: string;
  language: string;
  line: string;
  wide: boolean;
  tile: boolean;
  paid_at?: string;
  media?: string[];
}

export interface Wall {
  at: string;
  deadline: string;
  total: number;
  stage_slots: number;
  links: { express: string; pack: string; stage: string };
  greenlit: WallFilm[];
  films: WallFilm[];
}

async function getJson<T>(url: string, ms = 8000): Promise<T | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms), cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function loadWall(): Promise<Wall | null> {
  const wall = await getJson<Wall>('/data/livewall.json');
  if (!wall || !Array.isArray(wall.films)) return null;
  for (const f of [...wall.films, ...(wall.greenlit || [])]) seedLocalMedia(f.slug, f.media);
  return wall;
}

export type Found = { found: true; host: string; slug: string; name: string; wide: boolean; paid: boolean } | { found: false; host: string };

/** Is there a finished film for this site? null when the address is not a site or nobody answered. */
export async function findFilm(site: string): Promise<Found | null> {
  return getJson<Found>(`/data/find?site=${encodeURIComponent(site.trim())}`, 6000);
}

export interface PublicWall {
  now: string;
  queue: number;
  stage: { confirmed: { name: string; host: string; at: string }[]; reserved: number };
  bought?: { slug: string; name: string; at: string }[];
  recent: { kind: 'express' | 'pack' | 'stage'; at: string; status: string }[];
}

/**
 * Has this business really paid? Asked of the film site, which hears it from CREEM. The sheet service's own
 * list is what pages reported, and anybody can report; so nothing is shown as bought on its word alone.
 */
export async function reallyPaid(slug: string): Promise<boolean> {
  const got = await getJson<{ paid?: boolean; test?: boolean }>(`/api/unlock/${encodeURIComponent(slug)}`, 6000);
  return Boolean(got && got.paid === true && got.test !== true);
}

export const loadPublicWall = () => getJson<PublicWall>('/sheets/wall', 4000);

/** A reservation from the wall. True only when the service says it kept it. */
export async function reserve(entry: { kind: 'express' | 'pack' | 'stage'; url: string; contact: string; name?: string; note?: string }): Promise<boolean> {
  try {
    const res = await fetch('/sheets/wall', {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(entry),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return false;
    return Boolean((await res.json())?.ok);
  } catch {
    return false;
  }
}

/** The free request, as the landing page's form sends it. */
export async function askFree(url: string, contact: string, note = ''): Promise<boolean> {
  try {
    const res = await fetch('/sheets/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, contact, note }),
      signal: AbortSignal.timeout(12000),
    });
    return Boolean(res.ok && (await res.json().catch(() => null))?.ok);
  } catch {
    return false;
  }
}

export const looksLikeSite = (v: string) => /^(https?:\/\/)?[^\s/@]+\.[a-z]{2,}(\/\S*)?$/i.test(v.trim());
export const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v.trim());

/** '€29.70', '€990': whole euros without cents. */
export const eur = (n: number) => `€${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** A brand colour worth painting with: a real hex that is not our own green (the default 275 records carry). */
export function brandInk(hex: string | undefined | null): string {
  const h = (hex || '').trim();
  if (!/^#[0-9a-f]{6}$/i.test(h) || h.toUpperCase() === '#2BE47A') return '#0B0B0C';
  return h;
}

/** Black or white, whichever reads on this colour. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#0B0B0C' : '#FFFFFF';
}

/** 'https://www.shop.fi/en' -> 'shop.fi' */
export function siteHost(url: string): string {
  return (url || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0];
}
