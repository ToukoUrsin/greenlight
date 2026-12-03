// Films mirrored to public/media by tools/mirror_media.py.
// The venue link measured about 150 KB/s on 3 Dec, which is 3 minutes to fill a wall
// of 38 tiles and 25 seconds before a buyer-page film starts. With a mirror on this
// machine every film plays from disk; without one, everything streams from the live
// site exactly as before.

let local = new Set<string>();

/** Call once before the first render. Never throws: no mirror just means no local files. */
export async function initLocalMedia(): Promise<void> {
  try {
    const res = await fetch('/media/manifest.json', { cache: 'no-store' });
    if (!res.ok) return;
    const list: unknown = await res.json();
    if (Array.isArray(list)) local = new Set(list.filter((x): x is string => typeof x === 'string'));
  } catch {
    // The dev server answers a missing manifest with index.html; that lands here.
  }
}

/** '/media/<slug>/<file>' when that file is mirrored, otherwise null. */
export function localMediaUrl(slug: string, file: string): string | null {
  const key = `${slug}/${file}`;
  return local.has(key) ? `/media/${key}` : null;
}

export function localMediaCount(): number {
  return local.size;
}
