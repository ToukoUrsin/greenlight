// Small pure readings of a business record. Nothing here invents a value:
// each helper returns what the snapshot holds or an empty answer.

import type { Business } from '../types';
import { extractDistrict } from './live';
import { TRADES_FI, type Lang } from '../copy';

const HELSINKI = 'Europe/Helsinki';

/** One business's brief, as the brief lane delivers it in public/data/briefs.json. */
export interface Brief {
  confidence: 'inferred' | 'weak';
  pushing_now?: { what: string; evidence_ids: string[] };
  proposition?: string;
  proof?: { text: string; evidence_id: string }[];
  opening_fi?: string;
  opening_en?: string;
}

/** The brief's own opening paragraph for the letter, only when the brief stands on evidence. */
export function briefOpening(brief: Brief | null | undefined, lang: Lang): string {
  if (!brief || brief.confidence !== 'inferred') return '';
  return ((lang === 'fi' ? brief.opening_fi : brief.opening_en) || '').trim();
}

/** What the owner asked to change. Kept in this browser under gl.direct.<slug>; the paper trail reads it. */
export interface DirectRequest {
  at: string;
  language: Lang | null;
  quoteIndex: number | null;
  endCard: string | null;
  note: string;
}

export function readDirect(slug: string): DirectRequest | null {
  try {
    const raw = window.localStorage.getItem(`gl.direct.${slug}`);
    return raw ? (JSON.parse(raw) as DirectRequest) : null;
  } catch {
    return null;
  }
}

export function writeDirect(slug: string, request: DirectRequest): void {
  try {
    window.localStorage.setItem(`gl.direct.${slug}`, JSON.stringify(request));
  } catch {
    // Private mode or a full store: the request still shows on the page for this visit.
  }
}

export function placeOf(b: Business): string {
  return extractDistrict(b.address) || b.city || '';
}

export function isSponsor(b: Business): boolean {
  return b.kind === 'tech' || b.segment === 'tech-launch';
}

/** 'coffee-roastery' -> 'Coffee roastery' or 'Kahvipaahtimo'. Long hunter phrases keep their first clause. */
export function tradeOf(b: Business, lang: Lang): string {
  if (lang === 'fi' && TRADES_FI[b.segment]) return TRADES_FI[b.segment];
  if (isSponsor(b)) return 'Hackathon sponsor';
  const first = (b.segment || '').split('--')[0].replace(/-+/g, ' ').trim();
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : '';
}

/**
 * The business's own fresh line, as the hunter recorded it from their site
 * ("Joulukahvi on täällä!"). 14 of the 38 films have one.
 */
export function freshLine(b: Business): string {
  const fromWhy = (b.signals?.why || []).find((w) => /^fresh trigger:/i.test(w));
  const fromSite = (b.evidence || []).find((e) => /^on their homepage now:/i.test(e.claim));
  const raw = fromWhy
    ? fromWhy.replace(/^fresh trigger:\s*/i, '')
    : fromSite
    ? fromSite.claim.replace(/^on their homepage now:\s*/i, '')
    : '';
  // Drop a trailing date the hunter appends, e.g. "(2026-09-17)".
  return raw.replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, '').trim();
}

/**
 * The fresh line only when it reads as a sentence from their site. Page titles
 * ("Special Delight - Wonders of Ikebana - Helsinki Flower Studio") are not something
 * a person would quote back in a letter: they carry the business name, a title
 * separator, or run long. Those fall back to the plain opening.
 */
export function quotableFreshLine(b: Business): string {
  const line = freshLine(b);
  if (!line || line.length > 60) return '';
  if (/ [-|–·:] | \| /.test(line) || / - /.test(line)) return '';
  if (b.name && line.toLowerCase().includes(b.name.toLowerCase())) return '';
  return line;
}

/** Real lines of the business's own that could close the film: its headline, its fresh line, its address, its site. */
export function endCardOptions(b: Business): string[] {
  const street = (b.address || '').split(',')[0].trim();
  const options = [
    b.headline && b.headline.length <= 48 ? b.headline : '',
    quotableFreshLine(b),
    street,
    hostOf(b.url),
  ].filter(Boolean);
  return [...new Set(options)].slice(0, 4);
}

/** '3.12.2026' or '3 December 2026', Helsinki time. The date on the letter is the day the film was finished. */
export function letterDate(iso: string | null | undefined, lang: Lang): string {
  const d = valid(iso);
  if (!d) return '';
  return lang === 'fi'
    ? d.toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: HELSINKI })
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: HELSINKI });
}

/** Length of the finished film in seconds, from the film lane's own note, else the storyboard. */
export function filmSeconds(b: Business): number | null {
  const noted = /([\d.]+)\s*s\b/.exec(b.status?.note || '');
  if (noted && /finished/i.test(b.status.note)) return Number(noted[1]);
  return b.storyboard?.duration_s ?? null;
}

export function formatSeconds(n: number, lang: Lang): string {
  const s = Number.isInteger(n) ? String(n) : n.toFixed(1);
  return lang === 'fi' ? s.replace('.', ',') : s;
}

/** 79.2 -> '79,20 €' in Finnish, 'EUR 79.20' in English (as the pitch screen and the live page write it). Whole amounts drop the decimals. */
export function euro(amount: number, lang: Lang): string {
  const whole = Number.isInteger(amount);
  if (lang === 'fi') return `${whole ? amount : amount.toFixed(2).replace('.', ',')} €`;
  return `EUR ${whole ? amount : amount.toFixed(2)}`;
}

function valid(iso?: string | null): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** '14:03', Helsinki time. */
export function clock(iso?: string | null): string {
  const d = valid(iso);
  if (!d) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: HELSINKI });
}

/** '3.12.2026 klo 14.03' or '3 Dec 2026, 14:03', Helsinki time. */
export function dayClock(iso: string | null | undefined, lang: Lang): string {
  const d = valid(iso);
  if (!d) return '';
  if (lang === 'fi') {
    const day = d.toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: HELSINKI });
    return `${day} klo ${clock(iso).replace(':', '.')}`;
  }
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: HELSINKI });
  return `${day}, ${clock(iso)}`;
}

/** 'la 5.12. klo 14.00' or 'Sat 5 Dec, 14:00', for the launch price deadline. */
export function deadline(iso: string, lang: Lang): string {
  const d = valid(iso);
  if (!d) return '';
  if (lang === 'fi') {
    const day = d.toLocaleDateString('fi-FI', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: HELSINKI });
    return `${day} klo ${clock(iso).replace(':', '.')}`;
  }
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: HELSINKI });
  return `${day}, ${clock(iso)}`;
}

export function hostOf(url: string): string {
  return (url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');
}

/** 'keenable-time-machine' -> 'time machine'. */
export function methodOf(via: string): string {
  return (via || 'keenable-fetch').replace(/^keenable-/, '').replace(/-/g, ' ');
}

/** The moment the hunter first touched this business: its earliest fetch, else its record. */
export function foundAt(b: Business): string | null {
  const times = (b.evidence || [])
    .map((e) => e.fetched_at)
    .filter(Boolean)
    .sort();
  return times[0] || b.created_at || null;
}
