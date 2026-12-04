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

/**
 * What the owner asked to change. Sent to the sheet service (sendFeedback) and kept in this browser under
 * gl.direct.<slug> as well; the paper trail reads it. `reached` says whether the service took it.
 */
export interface DirectRequest {
  at: string;
  language: Lang | null;
  quoteIndex: number | null;
  endCard: string | null;
  note: string;
  contact?: string;
  reached?: boolean;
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

/** The viewer's own time zone and locale, as their browser gives them. Helsinki and English when it gives nothing. */
function viewer(): { zone: string; locale: string } {
  let zone = HELSINKI;
  let locale = 'en-GB';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || HELSINKI;
    locale = (typeof navigator !== 'undefined' && navigator.language) || 'en-GB';
  } catch {
    // an old browser: Helsinki
  }
  return { zone, locale };
}

/**
 * The short name of a time zone at a moment, the way people there write it: 'EST', 'PST', 'AEDT', 'EET',
 * 'GMT'. A locale that only knows 'GMT-5' is asked again in the English locales that name it.
 */
function zoneName(d: Date, zone: string, locale: string): string {
  const named = (loc: string) => {
    try {
      return new Intl.DateTimeFormat(loc, { timeZone: zone, timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value || '';
    } catch {
      return '';
    }
  };
  let fallback = '';
  for (const loc of [locale, 'en-US', 'en-GB', 'en-AU', 'en-NZ', 'en-CA', 'en-IN']) {
    const n = named(loc);
    if (n && !/^(GMT|UTC)([+\-\u2212]|$)/.test(n)) return n;
    if (!fallback && n) fallback = n.replace('UTC', 'GMT');
  }
  return fallback;
}

/**
 * The launch price deadline. Finnish: 'la 5.12. klo 14.00', Helsinki time, as before. English: in the
 * viewer's own time zone with its name, so nobody abroad does sums against Helsinki:
 * 'Sat 5 Dec, 7:00 AM EST' in New York, 'Sat 5 Dec, 23:00 AEDT' in Sydney, 'Sat 5 Dec, 14:00 EET' in Helsinki.
 */
export function deadline(iso: string, lang: Lang): string {
  const d = valid(iso);
  if (!d) return '';
  if (lang === 'fi') {
    const day = d.toLocaleDateString('fi-FI', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: HELSINKI });
    return `${day} klo ${clock(iso).replace(':', '.')}`;
  }
  const { zone, locale } = viewer();
  try {
    let h12 = false;
    try {
      h12 = Boolean(new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12);
    } catch {
      h12 = false;
    }
    const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone });
    const time = h12
      ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: zone })
      : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone });
    return [`${day}, ${time}`, zoneName(d, zone, locale)].filter(Boolean).join(' ');
  } catch {
    const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: HELSINKI });
    return `${day}, ${clock(iso)} EET`;
  }
}

/**
 * Rough euro rates for the price cue next to a euro price, written 4.12.2026. Only a cue: CREEM charges
 * in euros, and the card's bank does the real conversion. Correct these when they drift.
 */
const PER_EURO: Record<string, number> = { USD: 1.08, CAD: 1.5, AUD: 1.65, NZD: 1.82, GBP: 0.85 };

/** The currency a viewer abroad counts in, read from their time zone. None for the euro countries. */
function homeCurrency(zone: string): string | null {
  if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns|Montreal|Moncton|Whitehorse|Yellowknife|Iqaluit|Glace_Bay|Goose_Bay|Swift_Current|Dawson_Creek|Fort_Nelson|Rankin_Inlet|Cambridge_Bay|Inuvik)$/.test(zone)) return 'CAD';
  if (/^(America|US|Pacific\/Honolulu)/.test(zone)) return 'USD';
  if (/^Australia\//.test(zone)) return 'AUD';
  if (/^(Pacific\/Auckland|Pacific\/Chatham|NZ)/.test(zone)) return 'NZD';
  if (/^(Europe\/London|Europe\/Belfast|Europe\/Guernsey|Europe\/Jersey|Europe\/Isle_of_Man|GB)$/.test(zone)) return 'GBP';
  if (/^(Europe|Atlantic\/(Canary|Madeira|Azores)|Africa\/Ceuta)/.test(zone)) return null;
  return 'USD';
}

/**
 * A rough price in the viewer's own money for English readers abroad: '~$86', '~CA$119', '~A$131',
 * '~£67'. Empty for Finnish, for a viewer in a euro country, and when the browser cannot say.
 */
export function localCue(amount: number, lang: Lang): string {
  if (lang === 'fi' || !Number.isFinite(amount) || amount <= 0) return '';
  try {
    const cur = homeCurrency(viewer().zone);
    if (!cur || !PER_EURO[cur]) return '';
    const n = Math.round(amount * PER_EURO[cur]);
    const text = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(n);
    return `~${text}`;
  } catch {
    return '';
  }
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
