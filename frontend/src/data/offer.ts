// The launch price. The server only prints it into the live buyer page's HTML
// (discount code, price, expiry), so this reads that page through the dev proxy
// at /live.
//
// That read has a side effect: the first open of a live /v/<slug> page creates the
// business's real CREEM discount code and starts its one-time 48 hour window
// (web/server.ts, the /v/:slug handler). So the proxy in vite.config.ts answers only
// for an allowlist of slugs (GL_LIVE_OFFER_SLUGS) and 404s the rest without
// contacting the live site. A 404, no offer, or an expired one all return null, and
// the letter then shows the list price, which is what a plain /go/<slug> link charges.

import { track } from '../analytics';

export interface LaunchOffer {
  price_eur: number;
  list_eur: number;
  code: string;
  expires_at: string;
}

/**
 * What the live buyer page says, read once: the launch offer (when there is one) and the page token.
 * The page token is the `t` the live page prints into window.GL; /api/events takes a page's events
 * only with it (web/server.ts, evOK). It proves a page view and opens nothing that is paid for.
 */
export interface LivePage {
  offer: LaunchOffer | null;
  pageToken: string | null;
}

/** Each business's live page is read at most once per page load, however many parts of the page ask. */
const pages = new Map<string, Promise<LivePage>>();

export function fetchLivePage(slug: string): Promise<LivePage> {
  let page = pages.get(slug);
  if (!page) {
    page = readLivePage(slug);
    pages.set(slug, page);
  }
  return page;
}

async function readLivePage(slug: string): Promise<LivePage> {
  let page: LivePage = { offer: null, pageToken: null };
  let result = 'error';
  try {
    const res = await fetch(`/live/v/${encodeURIComponent(slug)}`);
    if (!res.ok) {
      result = 'http_' + res.status;
    } else {
      const html = await res.text();
      const [offer, why] = parseOffer(html);
      page = { offer, pageToken: parsePageToken(html, slug) };
      result = why;
    }
  } catch {
    result = 'error';
  }
  // The outreach counts this read as the owner's "open" (pipeline/night-sender.ts), so PostHog gets it as an event of its own.
  const offer = page.offer;
  track('offer_loaded', {
    slug,
    result,
    launch_price: !!offer,
    price_eur: offer?.price_eur ?? null,
    list_eur: offer?.list_eur ?? null,
    expires_at: offer?.expires_at ?? null,
    hours_left: offer ? Math.round(((Date.parse(offer.expires_at) - Date.now()) / 36e5) * 10) / 10 : null,
  });
  return page;
}

/** window.GL={...} as web/src/pages.ts prints it (every '<' escaped, so the object ends at the first </script>). */
function parsePageToken(html: string, slug: string): string | null {
  const raw = /window\.GL=(\{[\s\S]*?\})<\/script>/.exec(html)?.[1];
  if (!raw) return null;
  try {
    const gl = JSON.parse(raw) as { slug?: unknown; t?: unknown };
    if (gl.slug !== undefined && gl.slug !== slug) return null;
    return typeof gl.t === 'string' && gl.t ? gl.t : null;
  } catch {
    return null;
  }
}

/** The offer the page carries, and why there is none when there is none (paid, list_price, expired). */
function parseOffer(html: string): [LaunchOffer | null, string] {
  // The checkout link carries the code after other parameters now (/go/<slug>?t=...&amp;code=...).
  const code = /\/go\/[^"]*?[?&](?:amp;)?code=([^"&]+)/.exec(html)?.[1];
  const price = /data-price="([\d.]+)"/.exec(html)?.[1];
  const until = /data-until="([^"]+)"/.exec(html)?.[1];
  const list = /<s>EUR\s*([\d.]+)<\/s>/.exec(html)?.[1];
  if (!code || !price || !until) return [null, /class="[^"]*\bpaid\b/.test(html) ? 'paid' : 'list_price'];
  if (Date.parse(until) < Date.now()) return [null, 'expired'];
  return [
    {
      code: decodeURIComponent(code),
      price_eur: Number(price),
      list_eur: Number(list || 99),
      expires_at: until,
    },
    'launch_price',
  ];
}

/** The launch offer alone. Shares the one read of the live page with fetchLivePage. */
export async function fetchOffer(slug: string): Promise<LaunchOffer | null> {
  return (await fetchLivePage(slug)).offer;
}