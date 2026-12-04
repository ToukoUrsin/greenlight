// The sheet service: where a business's sheet lives, where the owner's edits are checked,
// kept and (when a re-cut exists) turned into a new take. Types come from the shared contract.
//
// Both calls answer null on any failure. A page that gets null behaves exactly as it did
// before the service existed: the static briefs.json and the reply slip kept in the browser.

import type { Change, Edit, Line, Sheet } from '../../../contracts/sheet';
import type { Brief } from './facts';

export type { Change, Edit, Line, Sheet };

export const SHEET_SERVICE: string =
  // Same origin by default: vite.config.ts proxies /sheet to the service, in dev and in the built preview.
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_SHEET_SERVICE || '').replace(/\/$/, '');

export type Take =
  | { status: 'ready'; url: string; seconds: number }
  | { status: 'recorded'; why: string }
  | { status: 'failed'; why: string };

export type Recut = 'none' | 'tail' | 'full';

export interface Revision {
  rev: number;
  at: string;
  changes: Change[];
  recut: Recut;
  take: Take;
}

export interface SheetRecord {
  sheet: Sheet;
  takes: Revision[];
}

export interface EditResult {
  sheet: Sheet;
  changes: Change[];
  refused: { edit: Edit; why: string }[];
  recut: Recut;
  take: Take;
}

const isSheet = (x: unknown): x is Sheet =>
  !!x && typeof x === 'object' && typeof (x as Sheet).slug === 'string' && !!(x as Sheet).proof && !!(x as Sheet).options;

/** The sheet and its revisions. Gives up after 1.5 s so a missing service never holds the letter. */
export async function getSheet(slug: string): Promise<SheetRecord | null> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 1500);
  try {
    const res = await fetch(`${SHEET_SERVICE}/sheet/${encodeURIComponent(slug)}`, { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<SheetRecord>;
    if (!isSheet(body.sheet)) return null;
    return { sheet: body.sheet, takes: Array.isArray(body.takes) ? body.takes : [] };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Send the owner's edits and their note as one request. A re-cut can take a while, so this
 * waits up to two minutes. Sent as plain text holding JSON, so the browser asks no preflight.
 */
export async function sendEdits(slug: string, body: { edits?: Edit[]; note?: string }): Promise<EditResult | null> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 120_000);
  try {
    const res = await fetch(`${SHEET_SERVICE}/sheet/${encodeURIComponent(slug)}/edits`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!res.ok) return null;
    const out = (await res.json()) as Partial<EditResult>;
    if (!isSheet(out.sheet) || !out.take) return null;
    return {
      sheet: out.sheet,
      changes: Array.isArray(out.changes) ? out.changes : [],
      refused: Array.isArray(out.refused) ? out.refused : [],
      recut: out.recut || 'none',
      take: out.take,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Where a take plays from: as given when absolute, this site for the film mirror, else the service. */
export function takeUrl(url: string): string {
  if (/^https?:\/\//.test(url)) return url;
  if (url.startsWith('/media/')) return url;
  return `${SHEET_SERVICE}${url.startsWith('/') ? '' : '/'}${url}`;
}

const cited = (l: Line | null): string[] => (l && l.source.by === 'evidence' ? l.source.ids : []);

/** The sheet in the shape the paper trail's brief section already reads. */
export function briefOfSheet(sheet: Sheet): Brief {
  const saw = sheet.pushing?.text || '';
  return {
    confidence: sheet.confidence,
    pushing_now: saw ? { what: saw, evidence_ids: cited(sheet.pushing) } : undefined,
    proposition: sheet.proposition.text,
    proof: sheet.options.proof.map((p) => ({ text: p.text, evidence_id: cited(p)[0] || '' })),
    opening_fi: saw ? `Näimme sivuillanne: ”${saw}”` : '',
    opening_en: saw ? `We saw this on your site: “${saw}”` : '',
  };
}

/** The takes that have a film, oldest first. Take 1 is the film we made; these are 2, 3, ... */
export function readyTakes(takes: Revision[]): { rev: number; url: string; words: string }[] {
  return takes
    .filter((t): t is Revision & { take: { status: 'ready'; url: string; seconds: number } } => t.take?.status === 'ready')
    .map((t) => ({ rev: t.rev, url: takeUrl(t.take.url), words: ownerWords(t.changes) }));
}

/** The owner's own words in a set of changes: their note. Empty when they only picked. */
export function ownerWords(changes: Change[]): string {
  return changes.find((c) => c.field === 'note' && c.to)?.to || '';
}

// ---------------------------------------------------------------- the studio's list (our own view)

/** One business on the studio list: where its sheet stands and what the owner has asked for. */
export interface SheetRow {
  slug: string;
  rev: number;
  confidence: 'inferred' | 'weak';
  pushing: string | null;
  changedAt: string | null;
  edits: number;
  lastTake: Take | null;
  waiting: number;
}

/** Every business that has a sheet, from the service. Null when the service does not answer. */
export async function listSheets(): Promise<SheetRow[] | null> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 2500);
  try {
    const res = await fetch(`${SHEET_SERVICE}/sheets`, { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as { businesses?: SheetRow[] };
    return Array.isArray(body.businesses) ? body.businesses.filter((r) => r && typeof r.slug === 'string') : null;
  } catch {
    // No service: the page server answers /sheets with index.html, which is not JSON.
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** The first sheets as the brief lane wrote them to /data/sheets.json. Empty when the file is missing. */
export async function staticSheets(): Promise<Record<string, Sheet>> {
  try {
    const res = await fetch('/data/sheets.json', { cache: 'no-store' });
    if (!res.ok) return {};
    const all: unknown = await res.json();
    const out: Record<string, Sheet> = {};
    if (all && typeof all === 'object') {
      for (const [slug, sheet] of Object.entries(all as Record<string, unknown>)) if (isSheet(sheet)) out[slug] = sheet;
    }
    return out;
  } catch {
    return {};
  }
}

/** Somebody asked us for an ad through the landing page. */
export interface Order {
  at: string;
  url: string;
  contact: string;
  note: string;
}

/** The orders, newest first. Empty when there are none or the service does not answer. */
export async function listOrders(): Promise<Order[]> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 2500);
  try {
    const res = await fetch(`${SHEET_SERVICE}/sheets/orders`, { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) return [];
    const body = (await res.json()) as { orders?: Order[] };
    return Array.isArray(body.orders) ? body.orders.filter((o) => o && typeof o.url === 'string') : [];
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- live: jobs running now, and payments

export type StepKind = 'received' | 'reading' | 'typed' | 'refused' | 'recut' | 'ready' | 'recorded' | 'failed';

/** A request from an owner's page while the service works on it: each step with the time it happened. */
export interface Job {
  id: string;
  slug: string;
  name: string;
  at: string;
  steps: { k: StepKind; at: string; note?: string }[];
  done: boolean;
  seconds?: number;
}

/** A payment as an owner's page saw it land. */
export interface Payment {
  at: string;
  slug: string;
  name: string;
  test: boolean;
  source: string;
  license_key?: string;
}

export interface Live {
  now: string;
  jobs: Job[];
  payments: Payment[];
}

/** What the service is doing right now. Null when it does not answer. */
export async function getLive(): Promise<Live | null> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 2000);
  try {
    const res = await fetch(`${SHEET_SERVICE}/sheets/live`, { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<Live>;
    if (!Array.isArray(body.jobs) || !Array.isArray(body.payments)) return null;
    return { now: body.now || new Date().toISOString(), jobs: body.jobs, payments: body.payments };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Tell the service a payment landed on an owner's page, so our own pages see it at once. */
export async function postPayment(payment: { slug: string; test: boolean; source: string; at?: string; license_key?: string }): Promise<boolean> {
  try {
    const res = await fetch(`${SHEET_SERVICE}/sheets/payments`, { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(payment) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * An owner without a sheet asked for a change on their page: sent to the service as a note for a person
 * to read (sheets/server.ts, POST /sheets/feedback/:slug). True only when the service says it kept it.
 */
export async function sendFeedback(
  slug: string,
  request: { language?: string | null; quoteIndex?: number | null; quote?: string; endCard?: string | null; note?: string; contact?: string }
): Promise<boolean> {
  try {
    const res = await fetch(`${SHEET_SERVICE}/sheets/feedback/${encodeURIComponent(slug)}`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return false;
    const body = await res.json();
    return Boolean(body?.ok);
  } catch {
    return false;
  }
}

/** Forget a business's payment (rehearsals). */
export async function deletePayment(slug: string): Promise<void> {
  try {
    await fetch(`${SHEET_SERVICE}/sheets/payments/${encodeURIComponent(slug)}`, { method: 'DELETE' });
  } catch {
    // The service is down: there is nothing to forget.
  }
}

// ---------------------------------------------------------------- trying a last line (the landing page)

/** What came back for a visitor's own last line: a film to play, or the reason there is none. */
export type Tried = { status: 'ready'; url: string; seconds: number; at: number | null; line: string } | { status: 'refused' | 'failed'; why: string };

/** A visitor's own last line on a film, cut by the service and kept nowhere. Null when the service does not answer. */
export async function tryLine(slug: string, text: string): Promise<Tried | null> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 90_000);
  try {
    const res = await fetch(`${SHEET_SERVICE}/sheets/try/${encodeURIComponent(slug)}`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ text }),
      signal: ctl.signal,
    });
    if (!res.ok) return null;
    const out = (await res.json()) as Tried;
    return out && typeof out.status === 'string' ? out : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
