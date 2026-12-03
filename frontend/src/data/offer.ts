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

export interface LaunchOffer {
  price_eur: number;
  list_eur: number;
  code: string;
  expires_at: string;
}

export async function fetchOffer(slug: string): Promise<LaunchOffer | null> {
  try {
    const res = await fetch(`/live/v/${encodeURIComponent(slug)}`);
    if (!res.ok) return null;
    const html = await res.text();
    const code = /\/go\/[^"?]+\?code=([^"&]+)/.exec(html)?.[1];
    const price = /data-price="([\d.]+)"/.exec(html)?.[1];
    const until = /data-until="([^"]+)"/.exec(html)?.[1];
    const list = /<s>EUR\s*([\d.]+)<\/s>/.exec(html)?.[1];
    if (!code || !price || !until) return null;
    if (Date.parse(until) < Date.now()) return null;
    return {
      code: decodeURIComponent(code),
      price_eur: Number(price),
      list_eur: Number(list || 99),
      expires_at: until,
    };
  } catch {
    return null;
  }
}
