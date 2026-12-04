import { useEffect } from 'react';

// Two worlds on one build. The studio's own site (tomorrowsstudio.com: the landing page, the owners' pages, the
// work) and the partner side (the reseller hub, the co-branded partner pages). Nothing on the studio's pages links
// to the partner side. The partner side answers in two places:
//
//   partners.tomorrowsstudio.com  or  sell.tomorrowsstudio.com     its own host name, once DNS points there
//       /                 the reseller hub
//       /<tag>            a partner's page          /<tag>/stats    that partner's earnings
//   tomorrowsstudio.com                                            unlinked paths, working today
//       /sell             the reseller hub
//       /p/<tag>          a partner's page          /p/<tag>/stats  that partner's earnings

export const isPartnerHost = /^(partners|sell)\./i.test(window.location.hostname);

// First path segments the page server answers itself, or that belong to the studio's pages: never a partner's tag.
const RESERVED = new Set([
  'v', 'on', 's', 'p', 'sell', 'stats', 'api', 'm', 'go', 'data', 'media', 'live', 'wall', 'sheet', 'sheets', 'portal',
  'studio', 'studio-key', 'how', 'login', 'work', 'brand', 'fonts', 'assets', 'src', 'favicon.svg', 'index.html',
]);
export const okPartnerTag = (tag: string) => /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(tag) && !RESERVED.has(tag.toLowerCase());

/** The studio's own site: this origin, or on a partner host the same domain without its first label. */
export function studioOrigin(): string {
  const { protocol, hostname, port, origin } = window.location;
  if (!isPartnerHost) return origin;
  return `${protocol}//${hostname.replace(/^[^.]+\./, '')}${port ? `:${port}` : ''}`;
}

/** Where a partner's page lives on the host this page was opened on. */
export function partnerPath(tag: string, stats = false): string {
  return `${isPartnerHost ? '' : '/p'}/${encodeURIComponent(tag)}${stats ? '/stats' : ''}`;
}
export const partnerUrl = (tag: string, stats = false) => `${window.location.origin}${partnerPath(tag, stats)}`;
export const sellPath = () => (isPartnerHost ? '/' : '/sell');

/** 'https://www.Shop.com/en?x' -> 'shop.com/en'; a bare word that is no site address gives ''. */
export function cleanSite(raw: string): string {
  const bare = raw.trim().replace(/^[a-z]+:\/\//i, '').replace(/^www\./i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  const host = bare.split('/')[0].toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*\.)+[a-z]{2,}$/.test(host)) return '';
  return host + bare.slice(host.length);
}

/**
 * Keeps a page out of search engines while it is open: <meta name="robots" content="noindex, nofollow">, taken away
 * again when the page is left. The partner pages and the private screening room share a domain with the studio's
 * public site and must not be listed next to it.
 */
export function useNoIndex(): void {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    meta.dataset.tsNoindex = '1';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}
