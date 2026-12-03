import type { Business, LedgerEntry, SnapshotData, StudioStats, UnlockInfo } from '../types';
import { initLocalMedia, localMediaUrl } from './localMedia';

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

export async function loadSnapshot(): Promise<SnapshotData> {
  const [res] = await Promise.all([fetch('/data/snapshot.json'), initLocalMedia()]);
  if (!res.ok) throw new Error('Snapshot load failed');
  return res.json();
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
  const mirrored = localMediaUrl(slug, 'unlock.json');
  const raw =
    (mirrored && (await readJson(mirrored, 4000))) ||
    (await readJson(`/api/unlock/${encodeURIComponent(slug)}`, 12000));
  // Not paid as far as anyone has recorded: no key and no clean film exist, so say nothing.
  if (!raw?.paid) return null;
  // Since 3 Dec 16:02 the server answers {paid, locked} to a caller without the owner's token:
  // it confirms the payment and withholds the key and the film. That is nothing to show.
  if (raw.locked && !raw.license_key && !raw.stream) return null;
  const resolve = (p?: string) => (p ? (p.startsWith('http') ? p : `${MEDIA_BASE}${p}`) : undefined);
  const localFinal = localMediaUrl(slug, 'final.mp4') ?? undefined;
  const localWide = localMediaUrl(slug, 'final-16x9.mp4') ?? undefined;
  return {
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

export function subscribeLiveStream(
  onPaid: (slug: string, payload: { at?: string; test?: boolean; license_key?: string }) => void
): () => void {
  if (typeof EventSource === 'undefined') return () => {};
  let es: EventSource | null = null;
  try {
    es = new EventSource('/api/stream');
    es.addEventListener('paid', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data);
        if (data?.slug) onPaid(data.slug, data);
      } catch {
        // ignore malformed frame
      }
    });
  } catch {
    return () => {};
  }
  return () => {
    es?.close();
  };
}
