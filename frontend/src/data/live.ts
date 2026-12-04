import type { Business, LedgerEntry, SnapshotData, StudioStats, UnlockInfo } from '../types';
import { initLocalMedia, localMediaUrl, seedLocalMedia } from './localMedia';

// Same origin: the page server passes /m, /go and /api on (vite.config.ts), so no other address shows to an owner.
export const MEDIA_BASE = '';

/** A film file from the local mirror (public/media) when it is there, otherwise from the live site. */
export function mediaUrl(slug: string, path: string): string {
  return localMediaUrl(slug, path) ?? `${MEDIA_BASE}/m/${encodeURIComponent(slug)}/${path}`;
}

export function previewVideoUrl(slug: string): string {
  return mediaUrl(slug, 'preview.mp4');
}

export function widePreviewUrl(slug: string): string {
  return mediaUrl(slug, 'preview-16x9.mp4');
}

export function tileVideoUrl(slug: string): string {
  return mediaUrl(slug, 'tile.mp4');
}

export function posterImageUrl(slug: string): string {
  // The 26 KB poster is mirrored first; use it until the full one is on disk.
  return localMediaUrl(slug, 'poster.jpg') ?? localMediaUrl(slug, 'poster-s.jpg') ?? mediaUrl(slug, 'poster.jpg');
}

export function checkoutUrl(slug: string): string {
  return `${MEDIA_BASE}/go/${encodeURIComponent(slug)}`;
}

export function extractDistrict(address: string): string {
  if (!address) return '';
  const known = [
    'Punavuori',
    'Kallio',
    'Kamppi',
    'Töölö',
    'Kruununhaka',
    'Ullanlinna',
    'Eira',
    'Vallila',
    'Lauttasaari',
    'Espoo',
    'Kaartinkaupunki',
    'Kluuvi',
    'Arabianranta',
    'Hakaniemi',
  ];
  for (const d of known) {
    if (address.toLowerCase().includes(d.toLowerCase())) return d;
  }
  if (address.includes('00150') || address.includes('00120')) return 'Punavuori';
  if (address.includes('00100')) return 'Kamppi';
  if (address.includes('00530')) return 'Kallio';
  if (address.includes('00130')) return 'Kaartinkaupunki';
  if (address.includes('00170')) return 'Kruununhaka';
  if (address.includes('00140')) return 'Ullanlinna';
  return '';
}

export function bizState(b: Business): 'greenlit' | 'ready' | 'producing' | 'found' {
  if (b.paid) return 'greenlit';
  if (b.has_preview) return 'ready';
  if (b.status?.stage && ['shots', 'edit', 'audio', 'storyboard', 'director'].includes(b.status.stage)) {
    return 'producing';
  }
  return 'found';
}

export function formatShortTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatFoundDate(iso?: string | null): string {
  if (!iso) return '3 DEC';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '3 DEC';
  const day = d.getDate();
  const month = d.toLocaleString('en-GB', { month: 'short' }).toUpperCase();
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${day} ${month}, ${time}`;
}

export function formatPaidDate(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '3 Dec 2026';
  const day = d.getDate();
  const month = d.toLocaleString('en-GB', { month: 'short' });
  const year = d.getFullYear();
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${day} ${month} ${year}, ${time}`;
}

/** One read of a JSON file. The time limit covers the body too, and a read that stalls is tried again (the page server was seen to stop mid-file). */
async function readJsonRetry<T>(url: string, limits = [8000, 12000, 20000]): Promise<T> {
  let last: unknown = new Error('no answer');
  for (const ms of limits) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
      if (!res.ok) throw new Error(`${url} ${res.status}`);
      return (await res.json()) as T;
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

/** The full snapshot: every business with its evidence. Only our own console (/portal, /studio/<slug>) reads it. */
export async function loadSnapshot(): Promise<SnapshotData> {
  const [snap] = await Promise.all([readJsonRetry<SnapshotData>('/data/snapshot.json'), initLocalMedia()]);
  return snap;
}

/** What the front page, /work and /login show: one short record per film (frontend/deploy/public-data.mjs makes it from the snapshot). */
export async function loadPublic(): Promise<SnapshotData> {
  const [snap] = await Promise.all([readJsonRetry<SnapshotData>('/data/wall.json'), initLocalMedia()]);
  return snap;
}

/**
 * One owner's page reads its own business and nothing else: /data/biz/<slug>.json, about 150 bytes.
 * null = no such page (the server answered 404). A read that fails any other way throws, and the page stays on the film and the button.
 */
export async function loadOwner(slug: string): Promise<Business | null> {
  let last: unknown = new Error('no answer');
  for (const ms of [6000, 10000, 15000]) {
    try {
      const res = await fetch(`/data/biz/${encodeURIComponent(slug)}.json`, { signal: AbortSignal.timeout(ms), cache: 'no-store' });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`owner record ${res.status}`);
      const rec = (await res.json()) as Business;
      if (!rec || rec.slug !== slug) throw new Error('owner record does not match');
      return rec;
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

/**
 * One business's whole record: /data/record/<slug>.json (a couple of KB, vite.config.ts bizEndpoint) instead of
 * the whole snapshot. For the pages that show more than the film and the button: the mirror (/on/<slug>), the
 * screening room (/s/<slug>) and the console (/v/<slug>#changes). The owner's page itself reads loadOwner above.
 * Its mirrored files come with it, so the film plays from /media at once.
 * 'missing' when the server knows no such business; null when the answer could not be had (an older
 * server, the network), and the caller falls back to the snapshot.
 */
export async function loadBusiness(slug: string): Promise<Business | 'missing' | null> {
  try {
    const res = await fetch(`/data/record/${encodeURIComponent(slug)}.json`, { signal: AbortSignal.timeout(8000) });
    if (res.status === 404 && (res.headers.get('content-type') || '').includes('json')) return 'missing';
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    const body = await res.json();
    const biz = body?.biz as Business | undefined;
    if (!biz || biz.slug !== slug) return null;
    seedLocalMedia(slug, body.media);
    return biz;
  } catch {
    return null;
  }
}

export async function fetchLiveStats(): Promise<StudioStats | null> {
  try {
    const res = await fetch('/api/stats');
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function readJson(url: string, timeoutMs: number): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * What the server said about this business's payment: licence key, order, time, test flag,
 * and where the clean film is.
 *
 * The mirror keeps the server's own answer as public/media/<slug>/unlock.json
 * (tools/mirror_media.py). That record is used first: it is instant on a slow link, and the
 * live site has restarted with an empty database once already (3 Dec, 15:22), after which it
 * answered "not found" for businesses that had paid. Only a business with no mirrored record
 * asks the server.
 */
export async function fetchUnlock(slug: string): Promise<UnlockInfo | null> {
  const bought = await fetchBought(slug);
  // Since 3 Dec 16:02 the server answers {paid, locked} to a caller without the owner's token:
  // it confirms the payment and withholds the key and the film. That is nothing to show.
  return bought && !bought.locked ? bought : null;
}

/** What the live site says about a bought business. locked: it is bought, and this caller gets neither the key nor the files. */
export type Bought = UnlockInfo & { locked: boolean };

/**
 * Whether the business is bought, as the live site knows it (the snapshot can be hours behind), and what this caller may have.
 * linkToken: the buyer's own token from the page address (?t=); without one, the token this machine holds, if any.
 * null = not bought as far as anyone has recorded.
 */
export async function fetchBought(slug: string, linkToken = ''): Promise<Bought | null> {
  const mirrored = localMediaUrl(slug, 'unlock.json');
  const token = linkToken || (await ownerToken(slug));
  const raw =
    (mirrored && (await readJson(mirrored, 4000))) ||
    (await readJson(`/api/unlock/${encodeURIComponent(slug)}${token ? `?t=${encodeURIComponent(token)}` : ''}`, 12000));
  if (!raw?.paid) return null;
  const resolve = (p?: string) => (p ? (p.startsWith('http') ? p : `${MEDIA_BASE}${p}`) : undefined);
  const localFinal = localMediaUrl(slug, 'final.mp4') ?? undefined;
  const localWide = localMediaUrl(slug, 'final-16x9.mp4') ?? undefined;
  return {
    locked: Boolean(raw.locked && !raw.license_key && !raw.stream),
    license_key: raw.license_key || raw.license?.key || undefined,
    order_id: raw.order_id || undefined,
    paid_at: raw.paid_at || raw.at || undefined,
    receipt_url: raw.receipt_url || undefined,
    stream: localFinal ?? resolve(raw.stream || raw.final),
    // files[...] are the server's signed links with dl=1 that save as a file. A mirrored record
    // has none (they expire), so the download is then the clean film on disk.
    download: resolve(raw.files?.['9:16'] || raw.download) ?? localFinal ?? resolve(raw.stream || raw.final),
    stream_wide: localWide ?? resolve(raw.stream_wide),
    download_wide: resolve(raw.files?.['16:9'] || raw.download_wide) ?? localWide ?? resolve(raw.stream_wide),
    test: Boolean(raw.test),
  };
}

export function deriveRealLedger(businesses: Business[]): LedgerEntry[] {
  return businesses
    .filter((b) => b.paid)
    .sort((a, b) => (b.paid?.at || '').localeCompare(a.paid?.at || ''))
    .slice(0, 3)
    .map((b) => ({
      id: `paid-${b.slug}`,
      time: formatShortTime(b.paid?.at) || '14:03',
      name: b.name,
      slug: b.slug,
      detail: 'greenlit  EUR 99',
      test: b.paid?.test,
    }));
}

let tokens: Promise<Record<string, string>> | null = null;

/**
 * The owner's private token for a business, when this machine holds one (public/data/world/owner-tokens.json,
 * copied from the pitch screen's data). With it the live site answers with the licence key and the clean
 * films, and its payment stream can be heard. Without one, the live site still says whether it is paid.
 */
export function ownerToken(slug: string): Promise<string | null> {
  tokens ||= fetch('/data/world/owner-tokens.json')
    .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : {}))
    .catch(() => ({}));
  return tokens.then((t) => (t && typeof t[slug] === 'string' && t[slug] ? t[slug] : null));
}

/** The checkout for a business, with the owner's token when we hold it so CREEM returns them to their own link. */
export async function checkoutWithToken(slug: string, code?: string): Promise<string> {
  const token = await ownerToken(slug);
  const q = new URLSearchParams();
  if (code) q.set('code', code);
  if (token) q.set('t', token);
  const tail = q.toString();
  return `${checkoutUrl(slug)}${tail ? `?${tail}` : ''}`;
}

/**
 * Watch for a real payment landing while an owner's page is open. The live site is asked whether the
 * business is paid when the page opens; that answer is the baseline and never counts as a payment.
 * After that it is asked again every few seconds, and with the owner's token its payment stream is
 * heard as well, so the moment it turns to paid the page knows. Returns the way to stop watching.
 */
export function watchPayment(slug: string, onPaid: (payload: { at?: string; test?: boolean; license_key?: string }) => void): () => void {
  let stopped = false;
  let baseline: boolean | null = null;
  let es: EventSource | null = null;
  let timer = 0;
  const done = (payload: { at?: string; test?: boolean; license_key?: string }) => {
    if (stopped) return;
    stop();
    onPaid(payload);
  };
  const stop = () => {
    stopped = true;
    window.clearInterval(timer);
    es?.close();
  };
  ownerToken(slug).then((token) => {
    if (stopped) return;
    const q = token ? `?t=${encodeURIComponent(token)}` : '';
    const ask = async () => {
      const raw = await readJson(`/api/unlock/${encodeURIComponent(slug)}${q}`, 6000);
      if (stopped || !raw || typeof raw.paid !== 'boolean') return;
      if (baseline === null) baseline = raw.paid;
      else if (raw.paid && !baseline) done({ at: raw.paid_at || raw.at, test: raw.test !== false, license_key: raw.license_key || raw.license?.key });
    };
    ask();
    timer = window.setInterval(ask, 3000);
    if (token && typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`/api/stream?slug=${encodeURIComponent(slug)}&t=${encodeURIComponent(token)}`);
        es.onmessage = (ev) => {
          try {
            const data = JSON.parse(ev.data);
            if (data?.kind === 'paid' && baseline === false) done({ at: data.at, test: data.test !== false, license_key: data.license_key });
          } catch {
            // not a payment frame
          }
        };
      } catch {
        es = null;
      }
    }
  });
  return stop;
}
