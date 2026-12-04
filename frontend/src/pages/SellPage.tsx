import { useEffect, useMemo, useState } from 'react';
import { STUDIO } from '../copy';
import { cleanSite, partnerUrl, studioOrigin, useNoIndex } from '../data/partnerHost';
import { PartnerFilm, PartnerFoot } from './PartnerPage';
import '../styles/partner.css';

interface VaultItem {
  slug: string;
  name: string;
  url: string;
  city: string;
  country: string;
  segment: string;
  running_ads: number;
  has_video_ads: boolean;
  preview: string;
  wide?: string | null;
  poster?: string | null;
}

// What a closer earns, in the numbers the page shows. One sale at today's price pays half of EUR 49.50.
const SALE_EUR = 49.5;
const SHARE_EUR = SALE_EUR / 2; // 24.75
const PACK_EUR = 247.79;
const PACK_LIST_EUR = 349;
const PACK_CODE = 'PACK249';
const RESALE_EUR = 400;
const money = (n: number) => `EUR ${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

const COUNTRY: Record<string, string> = { GB: 'United Kingdom', FI: 'Finland', US: 'United States', CA: 'Canada', AU: 'Australia' };
const bare = (url: string) => url.replace(/^https?:\/\//, '');

// The hub for closers and resellers (/sell, or / on the partner host). It is never linked from the studio's own
// pages, and search engines are told to leave it out.
export function SellPage({
  onHome,
  onOpenPartner,
  onOpenStats,
}: {
  onHome: () => void;
  onOpenPartner: (tag: string) => void;
  onOpenStats: (tag: string) => void;
}) {
  const [handle, setHandle] = useState(() => {
    try {
      return window.localStorage.getItem('ts.closer_handle') || '';
    } catch {
      return '';
    }
  });
  const [country, setCountry] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'static' | 'cards'>('static');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<VaultItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState('');
  const [packEmail, setPackEmail] = useState('');
  const [packBusy, setPackBusy] = useState(false);
  const [packErr, setPackErr] = useState('');
  const [pitchSite, setPitchSite] = useState('');
  useNoIndex();

  const cleanTag = useMemo(
    () => handle.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'closer',
    [handle]
  );

  useEffect(() => {
    document.title = `Partner & Reseller Hub · ${STUDIO.name}`;
  }, []);

  useEffect(() => {
    try {
      if (handle.trim()) window.localStorage.setItem('ts.closer_handle', handle.trim());
    } catch {}
  }, [handle]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    const sp = new URLSearchParams({ limit: '48' });
    if (country) sp.set('country', country);
    if (query.trim()) sp.set('q', query.trim());
    if (filterMode === 'static') sp.set('staticOnly', '1');
    if (filterMode === 'cards') sp.set('cardsOnly', '1');
    fetch(`/api/partner/vault?${sp.toString()}`)
      .then((r) => (r.ok ? r.json() : { total: 0, items: [] }))
      .then((d) => {
        if (!live) return;
        setItems(Array.isArray(d.items) ? d.items : []);
        setTotal(Number(d.total || 0));
        setLoading(false);
      })
      .catch(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [country, filterMode, query]);

  // Links a prospect opens are on the studio's own site; the closer's own pages are on the host this hub is on.
  const origin = studioOrigin();
  const partnerLink = partnerUrl(cleanTag);
  const statsLink = partnerUrl(cleanTag, true);

  // Any business at all: the closer's page with the prospect's site in the link, so it opens on their own preview.
  const site = cleanSite(pitchSite);
  const siteName = site ? site.split('/')[0].split('.')[0].replace(/[-_]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()) : '';
  const pitchLink = site ? `${partnerLink}?url=${encodeURIComponent(site)}` : '';
  const pitchDm = site
    ? `Hey ${siteName} team! Here is a preview of a 15-second video commercial for ${site.split('/')[0]}, built from your own site: ${pitchLink}\nIf you like it, the finished vertical + wide files with full ad rights are 50% off today (€49.50 instead of €99, until 17:30 Helsinki time), delivered the same day with a full refund if it is not right.`
    : '';

  const copy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(key);
    window.setTimeout(() => setCopied((c) => (c === key ? '' : c)), 2000);
  };

  const buyResellerPack = async () => {
    setPackBusy(true);
    setPackErr('');
    try {
      const res = await fetch('/api/partner/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          partner: cleanTag,
          plan: 'pack',
          code: PACK_CODE,
          email: packEmail.trim(),
          url: '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.checkout_url) throw new Error(data.error || 'Could not open checkout');
      window.location.href = data.checkout_url;
    } catch (e: any) {
      setPackErr(e?.message || 'Checkout failed.');
      setPackBusy(false);
    }
  };

  return (
    <div className="pt">
      <header className="pt-top">
        <button type="button" className="pt-mark" onClick={onHome}>
          <img src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </button>
        <nav className="pt-nav">
          <button type="button" className="pt-navlink" onClick={() => onOpenPartner(cleanTag)}>
            Your page
          </button>
          <button type="button" className="pt-navlink" onClick={() => onOpenStats(cleanTag)}>
            Live earnings
          </button>
        </nav>
      </header>

      <main>
        {/* The opening: what this is in two lines, and the three figures that carry it. */}
        <section className="pt-open">
          <div className="pt-wrap">
            <div className="pt-open-one">
              <p className="pt-label">Partners and resellers</p>
              <h1>
                Close finished commercials.{' '}
                <br />
                Keep 50%, or resell at 5×.
              </h1>
              <p className="pt-lead">
                We have already made a 15-second commercial, vertical and wide, for more than 1,700 real shops and
                online brands. Claim one below, send it to its owner by DM, WhatsApp or phone, and half of every sale
                is yours, tracked live through CREEM. Or buy five white-label and bill your own clients.
              </p>
            </div>
            <div className="pt-ledger">
              <div className="pt-fig">
                <b>50%</b>
                <span>Paid tonight</span>
                <small>vs. 30% in 30 days on Whop</small>
              </div>
              <div className="pt-fig">
                <b>1,700+</b>
                <span>Films already made</span>
                <small>Nothing to film, nothing to wait for</small>
              </div>
              <div className="pt-fig">
                <b>{money(PACK_EUR / 5)}</b>
                <span>White-label 5-pack, per film</span>
                <small>Resell at EUR 300–800 a client</small>
              </div>
            </div>
          </div>
        </section>

        <div className="pt-wrap pt-split">
          {/* The closer: nothing upfront, half of every sale. */}
          <section>
            <p className="pt-label">Start closing · nothing upfront</p>
            <h2>Claim your handle.</h2>
            <p className="pt-text">
              No signup and no waiting. Type your name or your community&apos;s: every link on this page is tagged to
              it, and each paid CREEM checkout shows on your earnings page within seconds.
            </p>
            <label className="pt-line">
              <span>Your handle</span>
              <input type="text" placeholder="alex, ecom-club" value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="off" />
            </label>
            <ul className="pt-rows">
              <li>
                <span>Your page</span>
                <a href={partnerLink}>{bare(partnerLink)}</a>
                <button type="button" className="pt-word" onClick={() => copy('mainlink', partnerLink)}>
                  {copied === 'mainlink' ? 'Copied' : 'Copy'}
                </button>
              </li>
              <li>
                <span>Live earnings</span>
                <a href={statsLink}>{bare(statsLink)}</a>
                <button type="button" className="pt-word" onClick={() => copy('statslink', statsLink)}>
                  {copied === 'statslink' ? 'Copied' : 'Copy'}
                </button>
              </li>
              <li>
                <span>One close</span>
                <b>{money(SHARE_EUR)}</b>
                <em>half of {money(SALE_EUR)}</em>
              </li>
              <li>
                <span>Five closes today</span>
                <b>{money(5 * SHARE_EUR)}</b>
                <em>5 × {money(SHARE_EUR)}</em>
              </li>
              <li>
                <span>Twenty closes</span>
                <b>{money(20 * SHARE_EUR)}</b>
                <em>20 × {money(SHARE_EUR)}</em>
              </li>
            </ul>

            <div className="pt-sub">
              <h3>Pitch any store not in the vault</h3>
              <p className="pt-text">
                Paste any local shop or Shopify store. Your link opens on their own preview in about three seconds
                (their finished film when we have already made one), tagged to <b>{cleanTag}</b>.
              </p>
              <div className="pt-row">
                <input
                  className="pt-input"
                  type="text"
                  inputMode="url"
                  placeholder="theirshop.com"
                  value={pitchSite}
                  onChange={(e) => setPitchSite(e.target.value)}
                  aria-label="The prospect's website"
                />
                <button type="button" className="pt-btn pt-btn-s" disabled={!site} onClick={() => copy('pitch-dm', pitchDm)}>
                  {copied === 'pitch-dm' ? 'Copied' : 'Copy link + DM'}
                </button>
                <button type="button" className="pt-btn pt-btn-s pt-btn-quiet" disabled={!site} onClick={() => copy('pitch-link', pitchLink)}>
                  {copied === 'pitch-link' ? 'Copied' : 'Copy link'}
                </button>
              </div>
              {pitchSite.trim() && !site && <p className="pt-bad">That does not look like a website address yet (try theirshop.com).</p>}
              {site && (
                <>
                  <a className="pt-url" href={pitchLink} target="_blank" rel="noopener noreferrer">
                    {pitchLink}
                  </a>
                  <p className="pt-quote">{pitchDm}</p>
                </>
              )}
            </div>
          </section>

          {/* The reseller: five films bought outright, sold on at their own price. */}
          <section>
            <p className="pt-label">White-label 5-pack · keep 100% of your markup</p>
            <p className="pt-amount">
              {money(PACK_EUR)}
              <span>
                <s>{money(PACK_LIST_EUR)}</s> · {money(PACK_EUR / 5)} per film, five films · 15 packs until 17:30 EET
              </span>
            </p>
            <ul className="pt-points">
              <li>
                Resell to local businesses, estate agents or Shopify clients at <b>EUR 300–800</b> each
              </li>
              <li>
                Five clients at {money(RESALE_EUR)} is <b>{money(5 * RESALE_EUR - PACK_EUR)} net</b>
              </li>
              <li>No Tomorrows Studio branding, full transfer rights</li>
              <li>Delivered the same day</li>
            </ul>
            <div className="pt-buy">
              <input
                className="pt-input"
                type="email"
                autoComplete="email"
                placeholder="Your email, for the delivery"
                value={packEmail}
                onChange={(e) => setPackEmail(e.target.value)}
                aria-label="Your email for white-label delivery"
              />
              <button type="button" className="pt-btn pt-btn-full" disabled={packBusy} onClick={buyResellerPack}>
                {packBusy ? 'Opening CREEM…' : `Buy the 5-pack, ${money(PACK_EUR)}`}
              </button>
              {packErr && <p className="pt-bad">{packErr}</p>}
            </div>
          </section>
        </div>

        {/* The vault: every finished film a closer can claim, each in its own 9:16 shape. */}
        <section className="pt-vault">
          <div className="pt-wrap">
            <div className="pt-head">
              <h2>The vault</h2>
              <p>
                {loading ? 'Finished films' : `${total.toLocaleString('en-US')} finished ${total === 1 ? 'film matches' : 'films match'}`}, each ready to
                play. One click copies your tracked buy link ({money(SALE_EUR)} today, {money(SHARE_EUR)} to you) and
                the DM to send with it.
              </p>
            </div>

            <div className="pt-filter">
              <div className="pt-tabs" role="tablist" aria-label="Which films">
                {(
                  [
                    ['static', 'Static Meta spenders'],
                    ['cards', 'Trading cards'],
                    ['all', 'All ready'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    aria-selected={filterMode === mode}
                    className={filterMode === mode ? 'on' : undefined}
                    onClick={() => setFilterMode(mode)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="pt-find">
                <input type="text" placeholder="Search brand, niche, city" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search the vault" />
                <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country">
                  <option value="">All countries</option>
                  <option value="GB">UK (awake now)</option>
                  <option value="FI">Finland (awake now)</option>
                  <option value="US">United States</option>
                  <option value="CA">Canada</option>
                  <option value="AU">Australia</option>
                </select>
              </div>
            </div>

            {loading ? (
              <p className="pt-empty">Loading the films…</p>
            ) : items.length === 0 ? (
              <p className="pt-empty">No finished film matches that yet. Pitch the store with its address above.</p>
            ) : (
              <div className="pt-grid">
                {items.map((item) => {
                  const previewLink = `${origin}/v/${encodeURIComponent(item.slug)}`;
                  const checkoutLink = `https://films.tomorrowsstudio.com/go/${encodeURIComponent(item.slug)}?plan=single&code=TODAY49&s=partner-${encodeURIComponent(cleanTag)}`;
                  const dmScript = `Hey ${item.name} team! ${item.running_ads >= 5 && !item.has_video_ads ? `Saw you're running ${item.running_ads} static Meta ads right now with 0 video. ` : ''}We cut a finished 15s vertical + wide holiday video ad straight from your store so you can test video this weekend — watch it here: ${previewLink}\nIf you want the clean watermark-free files + full ad rights today (expires 17:30 Helsinki time), here's the 50% off unlock (€49.50 instead of €99): ${checkoutLink}`;
                  // A public comment carries no link (links get comments hidden) and reads whole on a lock screen.
                  const igComment = `Love what you're doing at ${item.name} — we cut a surprise 15s spec commercial for your store, DM us for the preview link!`;
                  const place = [item.city, COUNTRY[item.country] || item.country].filter(Boolean).join(', ') || bare(item.url).replace(/^www\./, '').replace(/\/.*$/, '');
                  const ads =
                    item.running_ads > 0
                      ? item.has_video_ads
                        ? `${item.running_ads} Meta ${item.running_ads === 1 ? 'ad' : 'ads'}`
                        : `${item.running_ads} static ${item.running_ads === 1 ? 'ad' : 'ads'} · 0 video`
                      : '';
                  return (
                    <figure key={item.slug} className="pt-film">
                      <PartnerFilm src={item.preview} poster={item.poster} name={item.name} />
                      <figcaption>
                        <b>{item.name}</b>
                        <span>{place}</span>
                        {ads && <span>{ads}</span>}
                      </figcaption>
                      <div className="pt-acts">
                        <button type="button" className="pt-btn pt-btn-xs" onClick={() => copy('dm-' + item.slug, dmScript)}>
                          {copied === 'dm-' + item.slug ? 'Copied' : 'Copy DM'}
                        </button>
                        <button type="button" className="pt-btn pt-btn-xs pt-btn-quiet" onClick={() => copy('co-' + item.slug, checkoutLink)}>
                          {copied === 'co-' + item.slug ? 'Copied' : 'Copy link'}
                        </button>
                        <button type="button" className="pt-btn pt-btn-xs pt-btn-quiet" onClick={() => copy('ig-' + item.slug, igComment)}>
                          {copied === 'ig-' + item.slug ? 'Copied' : 'IG ping'}
                        </button>
                      </div>
                    </figure>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </main>

      <PartnerFoot line="The partner side of Tomorrows Studio, Helsinki. Sales and payouts are tracked through CREEM." />
    </div>
  );
}
