// Films mirrored to public/media by tools/mirror_media.py.
// The venue link measured about 150 KB/s on 3 Dec, which is 3 minutes to fill a wall
// of 38 tiles and 25 seconds before a buyer-page film starts. With a mirror on this
// machine every film plays from disk; without one, everything streams from the live
// site exactly as before.

let local = new Set<string>();

/** Call once before the first render. Never throws: no mirror just means no local files. */
export async function initLocalMedia(): Promise<void> {
  try {
    const res = await fetch('/media/manifest.json', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return;
    const list: unknown = await res.json();
    // Added to what is known, not swapped for it: an owner's page may have seeded its own files first.
    if (Array.isArray(list)) for (const x of list) if (typeof x === 'string') local.add(x);
  } catch {
    // The dev server answers a missing manifest with index.html; that lands here.
  }
}

/**
 * One business's mirrored files, as /data/biz/<slug>.json lists them. An owner's page knows its own
 * films this way without the whole manifest.
 */
export function seedLocalMedia(slug: string, files: unknown): void {
  if (!Array.isArray(files)) return;
  for (const f of files) if (typeof f === 'string' && f && !f.includes('/')) local.add(`${slug}/${f}`);
}

/** '/media/<slug>/<file>' when that file is mirrored, otherwise null. */
export function localMediaUrl(slug: string, file: string): string | null {
  const key = `${slug}/${file}`;
  return local.has(key) ? `/media/${key}` : null;
}

export function localMediaCount(): number {
  return local.size;
}
