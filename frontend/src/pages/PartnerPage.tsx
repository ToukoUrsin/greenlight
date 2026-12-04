import { useEffect, useRef, useState, type FormEvent } from 'react';
import { STUDIO } from '../copy';
import { partnerUrl as partnerUrlOf, useNoIndex } from '../data/partnerHost';
import '../styles/partner.css';

interface PartnerSample {
  slug: string;
  name: string;
  url?: string;
  preview: string;
  poster?: string | null;
}

interface PartnerConfig {
  tag: string;
  displayName: string;
  kind: string;
  code: string;
  priceEur: number;
  listPriceEur: number;
  splitPct: number;
  headline: string;
  samplesTitle?: string;
  cutoffIso: string;
  samples: PartnerSample[];
}

interface PreviewResult {
  matched: boolean;
  slug?: string;
  domain: string;
  url?: string;
  name: string;
  tagline?: string;
  heroImage?: string;
  accent?: string;
  favicon?: string;
  preview?: string;
  poster?: string | null;
  paid?: boolean;
}

interface PartnerStats {
  tag: string;
  displayName: string;
  kind: string;
  code: string;
  priceEur: number;
  splitPct: number;
  cutoffIso: string;
  paidCount: number;
  grossEur: number;
  partnerEarningsEur: number;
  orders: {
    id: string;
    brand: string;
    slug: string;
    plan: string;
    amount_eur: number;
    partner_eur: number;
    status: string;
    at: string;
    test: boolean;
  }[];
}

function useCountdown(iso: string): string {
  const [label, setLabel] = useState('');
  useEffect(() => {
    const tick = () => {
      const ms = Date.parse(iso) - Date.now();
      if (!Number.isFinite(ms) || ms <= 0) {
        setLabel('Closing soon');
        return;
      }
      const h = Math.floor(ms / 3600000);
      const m = Math.floor((ms % 3600000) / 60000);
      const s = Math.floor((ms % 60000) / 1000);
      setLabel(`${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s left`);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [iso]);
  return label;
}

// The film that is playing with its sound on: starting another one stops it.
let loud: HTMLVideoElement | null = null;

/**
 * One film in its own 9:16 shape, as on the landing page's sheet: the poster, and the film itself once it is asked
 * for. A pointer resting on it plays it silently; a press plays it with sound, and a second press stops it. Nothing
 * is downloaded before that, so a grid of fifty stays light.
 */
export function PartnerFilm({ src, poster, name }: { src: string; poster?: string | null; name: string }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<'idle' | 'quiet' | 'sound'>('idle');
  // A film whose poster is missing shows its own first frame instead of an empty frame.
  const [noPoster, setNoPoster] = useState(!poster);

  const play = (withSound: boolean) => {
    const v = video.current;
    if (!v) return;
    if (withSound) {
      if (loud && loud !== v) loud.pause();
      loud = v;
    }
    v.muted = !withSound;
    v.play().catch(() => {});
    setState(withSound ? 'sound' : 'quiet');
  };

  return (
    <button
      type="button"
      className={`pt-frame ${state === 'idle' ? '' : 'is-on'}`}
      aria-label={state === 'sound' ? `Stop the film for ${name}` : `Play the film for ${name} with sound`}
      onPointerEnter={(e) => e.pointerType === 'mouse' && state === 'idle' && play(false)}
      onPointerLeave={() => state === 'quiet' && video.current?.pause()}
      onClick={() => (state === 'sound' ? video.current?.pause() : play(true))}
    >
      {poster && !noPoster && <img src={poster} alt="" loading="lazy" onError={() => setNoPoster(true)} />}
      <video ref={video} src={src} muted loop playsInline preload={noPoster ? 'metadata' : 'none'} onPause={() => setState('idle')} />
      <span className="pt-frame-hint">{state === 'sound' ? 'Sound on' : state === 'quiet' ? 'Click for sound' : 'Play'}</span>
    </button>
  );
}

const LOGO = '/brand/tomorrow-studio-logo-ink.svg';

// Two pages for two readers, and they are kept apart.
//   The member page (/p/<tag>): what a partner's member or a closer's prospect opens. It is an offer and nothing
//   else: the perk, their own film, the price. It never says what the partner earns and never links to the hub
//   or to the earnings page.
//   The earnings page (/p/<tag>/stats): the partner's own. The rev-share, the orders and the posts to paste live here.
//
//   /p/<tag>?url=somebrand.com   opens with that site's preview already loaded (a film from the vault when we have
//                                 made one), so a closer's prospect types nothing.
export function PartnerPage({
  tag,
  showStats,
  onSell,
  onOpenOffer,
}: {
  tag: string;
  showStats: boolean;
  onSell: () => void;
  onOpenOffer: (tag: string) => void;
}) {
  useNoIndex();
  const [cfg, setCfg] = useState<PartnerConfig | null>(null);
  const [fallbackSamples, setFallbackSamples] = useState<PartnerSample[]>([]);
  const [stats, setStats] = useState<PartnerStats | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewErr, setPreviewErr] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const params = new URLSearchParams(window.location.search);
  const ordered = params.get('ordered') === '1';
  const orderedUrl = params.get('url') || '';
  const orderedPlan = params.get('plan') || 'single';

  useEffect(() => {
    let live = true;
    fetch(`/api/partner/config/${encodeURIComponent(tag)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (live && data) setCfg(data);
      })
      .catch(() => {});
    fetch('/api/ads')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (live && Array.isArray(data?.ads)) {
          setFallbackSamples(
            data.ads.slice(0, 3).map((a: any) => ({
              slug: a.slug,
              name: a.name,
              preview: `/m/${encodeURIComponent(a.slug)}/preview.mp4`,
              poster: `/m/${encodeURIComponent(a.slug)}/poster.jpg`,
            }))
          );
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [tag]);

  useEffect(() => {
    if (!showStats) return;
    let live = true;
    const load = () => {
      fetch(`/api/partner/stats/${encodeURIComponent(tag)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => live && d && setStats(d))
        .catch(() => {});
    };
    load();
    const id = window.setInterval(load, 8000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [tag, showStats]);

  const displayName = cfg?.displayName || tag.replace(/[-_]+/g, ' ');
  const priceEur = cfg?.priceEur ?? 49.5;
  const code = cfg?.code || 'TODAY49';
  const splitPct = cfg?.splitPct ?? 50;
  const countdown = useCountdown(cfg?.cutoffIso || '2026-12-04T15:30:00Z');
  const samples = cfg?.samples?.length ? cfg.samples : fallbackSamples;
  const partnerUrl = partnerUrlOf(tag);
  const statsUrl = partnerUrlOf(tag, true);

  useEffect(() => {
    document.title = showStats
      ? `${displayName} Partner Earnings · ${STUDIO.name}`
      : `${STUDIO.name} × ${displayName}`;
  }, [displayName, showStats]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((c) => (c === key ? '' : c)), 2200);
  };

  const loadPreview = async (site: string) => {
    const clean = site.trim();
    if (!clean) return;
    setPreviewBusy(true);
    setPreviewErr('');
    setCheckoutErr('');
    try {
      const res = await fetch(`/api/partner/preview?url=${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not inspect that URL.');
      setPreview(data);
    } catch (err: any) {
      setPreviewErr(err?.message || 'Could not inspect that URL.');
    } finally {
      setPreviewBusy(false);
    }
  };
  const runPreview = (e: FormEvent) => {
    e.preventDefault();
    loadPreview(urlInput);
  };

  // A link that names the site (?url=) opens with its preview already there. Back from checkout (?ordered=1) the
  // same parameter names what was bought, and nothing is offered again.
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (showStats || ordered || autoLoaded.current) return;
    const site = (new URLSearchParams(window.location.search).get('url') || '').trim().slice(0, 300);
    if (!site) return;
    autoLoaded.current = true;
    setUrlInput(site);
    loadPreview(site);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showStats, ordered]);

  const startCheckout = async (plan: 'single' | 'pack' = 'single') => {
    setCheckoutBusy(true);
    setCheckoutErr('');
    try {
      const res = await fetch('/api/partner/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          partner: tag,
          plan,
          code: plan === 'single' ? code : 'PACK249',
          url: preview?.url || urlInput.trim(),
          email: emailInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.checkout_url) throw new Error(data.error || 'Checkout unavailable.');
      window.location.href = data.checkout_url;
    } catch (err: any) {
      setCheckoutErr(err?.message || 'Could not start checkout.');
      setCheckoutBusy(false);
    }
  };

  if (showStats) {
    const shareEur = Math.round(priceEur * (splitPct / 100) * 100) / 100;
    const communityBlast = `@everyone Quick Friday holiday hookup (${countdown}):\nPartnered with Tomorrows Studio to get ${displayName} members 50% off (EUR ${priceEur.toFixed(2)} instead of EUR 99) on a custom 15s vertical + wide commercial cut straight from your website URL — delivered today in ~15 min with full commercial rights & 100% refund guarantee.\nCheck if your brand is already rendered or claim a slot here: ${partnerUrl}`;
    const reminderBlast = `@everyone Final 2 hours before the 17:30 EET (Helsinki) cutoff (${stats?.paidCount || 0} members already locked in): grab your custom 15s commercial for EUR ${priceEur.toFixed(2)} (50% off) right here before slots close: ${partnerUrl}`;
    const paidCount = stats?.paidCount ?? 0;

    return (
      <div className="pt">
        <header className="pt-top">
          <button type="button" className="pt-mark" onClick={onSell} aria-label="The partner hub">
            <img src={LOGO} alt={STUDIO.name} />
            <span className="pt-wide">Partner earnings</span>
          </button>
          <nav className="pt-nav">
            <button type="button" className="pt-navlink" onClick={() => onOpenOffer(tag)}>
              Member page
            </button>
            <button type="button" className="pt-navlink" onClick={onSell}>
              The vault
            </button>
          </nav>
        </header>

        <main>
          <section className="pt-open">
            <div className="pt-wrap">
              <div className="pt-open-one">
                <p className="pt-label pt-live">
                  <i />
                  Live from CREEM · {splitPct}% of every sale · {countdown}
                </p>
                <h1>{displayName}</h1>
                <p className="pt-lead">
                  Every paid order through your page or your tracked links is written here as CREEM confirms it. You
                  earn <b>EUR {shareEur.toFixed(2)}</b> on each EUR {priceEur.toFixed(2)} sale.
                </p>
              </div>
              <div className="pt-ledger pt-ledger-money">
                <div className="pt-fig">
                  <b>{paidCount}</b>
                  <span>Paid sales</span>
                </div>
                <div className="pt-fig">
                  <b>EUR {(stats?.grossEur ?? 0).toFixed(2)}</b>
                  <span>Gross</span>
                </div>
                <div className="pt-fig">
                  <b>EUR {(stats?.partnerEarningsEur ?? 0).toFixed(2)}</b>
                  <span>Your {splitPct}% payout</span>
                </div>
              </div>
            </div>
          </section>

          <div className="pt-wrap pt-split">
            <section>
              <p className="pt-label">Ready to share</p>
              <h2>Your link, and the post to go with it.</h2>
              <ul className="pt-rows">
                <li>
                  <span>Member link</span>
                  <a href={partnerUrl}>{partnerUrl.replace(/^https?:\/\//, '')}</a>
                  <button type="button" className="pt-word" onClick={() => copyText('purl', partnerUrl)}>
                    {copiedKey === 'purl' ? 'Copied' : 'Copy'}
                  </button>
                </li>
              </ul>
              <div className="pt-sub">
                <p className="pt-label">The announcement, ready to paste</p>
                <p className="pt-quote">{communityBlast}</p>
                <div className="pt-row">
                  <button type="button" className="pt-btn pt-btn-s" onClick={() => copyText('blast', communityBlast)}>
                    {copiedKey === 'blast' ? 'Copied' : 'Copy the @everyone post'}
                  </button>
                  <button type="button" className="pt-btn pt-btn-s pt-btn-quiet" onClick={() => copyText('rem', reminderBlast)}>
                    {copiedKey === 'rem' ? 'Copied' : 'Copy the final-2h reminder'}
                  </button>
                </div>
              </div>
            </section>

            <section>
              <p className="pt-label">Payout and settlement</p>
              <h2>Paid right after the 17:30 cutoff.</h2>
              <p className="pt-text">
                Every order below matches our live CREEM ledger, line for line. Payouts settle by Revolut, Wise or bank
                transfer right after the 17:30 EET (Helsinki) cutoff.
              </p>
              <ul className="pt-rows">
                <li>
                  <span>This page</span>
                  <a href={statsUrl}>{statsUrl.replace(/^https?:\/\//, '')}</a>
                  <button type="button" className="pt-word" onClick={() => copyText('surl', statsUrl)}>
                    {copiedKey === 'surl' ? 'Copied' : 'Copy'}
                  </button>
                </li>
                <li>
                  <span>Direct contact</span>
                  <a href="mailto:[email redacted]">[email redacted]</a>
                </li>
              </ul>
            </section>
          </div>

          <section className="pt-orders">
            <div className="pt-wrap">
              <div className="pt-head">
                <h2>Verified paid orders</h2>
                <p>{paidCount === 1 ? '1 order' : `${paidCount} orders`}, read from CREEM every few seconds.</p>
              </div>
              {!stats?.orders?.length ? (
                <p className="pt-empty">
                  No paid orders yet. Share your link above and each order appears here within seconds of checkout.
                </p>
              ) : (
                <div className="pt-table-wrap">
                  <table className="pt-table">
                    <thead>
                      <tr>
                        <th>Brand or store</th>
                        <th>Plan</th>
                        <th className="is-num">Gross</th>
                        <th className="is-num">Your share</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.orders.map((o) => (
                        <tr key={o.id}>
                          <td>{o.brand}</td>
                          <td>{o.plan}</td>
                          <td className="is-num">EUR {o.amount_eur.toFixed(2)}</td>
                          <td className="is-num">
                            <b>EUR {o.partner_eur.toFixed(2)}</b>
                          </td>
                          <td>
                            {/paid|complete|succe/i.test(o.status) ? (
                              <span className="pt-live">
                                <i />
                                {o.status}
                              </span>
                            ) : (
                              o.status
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </main>

        <PartnerFoot line="Payments and receipts by CREEM." />
      </div>
    );
  }

  const shareText = `I just had Tomorrows Studio make a finished 15-second commercial for my store, delivered the same day. This link gives you 50% off today (EUR ${priceEur.toFixed(2)} instead of EUR 99): ${partnerUrl}`;
  const price = `EUR ${priceEur.toFixed(2)}`;

  // The address bar. It is the page's one button until a film is on screen; after that the button is the offer's.
  const urlBar = (quiet: boolean) => (
    <form onSubmit={runPreview} className="pt-urlbar">
      <input
        type="text"
        inputMode="url"
        autoComplete="url"
        placeholder="yourstore.com"
        value={urlInput}
        onChange={(e) => setUrlInput(e.target.value)}
        aria-label="Website URL"
      />
      <button type="submit" className={`pt-btn ${quiet ? 'pt-btn-quiet' : ''}`} disabled={previewBusy || !urlInput.trim()}>
        {previewBusy ? 'Checking store…' : preview ? 'Preview another store' : 'Preview my commercial'}
      </button>
    </form>
  );

  return (
    <div className="pt">
      <header className="pt-top">
        {/* The mark stays on this page: a member is never led to the hub or to the earnings. */}
        <button type="button" className="pt-mark" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          <img src={LOGO} alt={STUDIO.name} />
          <span>× {displayName}</span>
        </button>
        <div className="pt-nav">
          <span className="pt-clock">{countdown}</span>
        </div>
      </header>

      <main>
        {ordered && (
          <section className="pt-paid">
            <div className="pt-wrap">
              <div className="pt-paid-in">
                <p className="pt-live">
                  <i />
                  Payment confirmed by CREEM{orderedUrl ? ` for ${orderedUrl}` : ''}
                </p>
                <h2>Your commercial is in priority production.</h2>
                <p className="pt-text">
                  {orderedPlan === 'pack'
                    ? 'Your 5-commercial white-label pack is active. Reply to your receipt or email [email redacted] with your 5 store URLs for same-day delivery.'
                    : 'Our Helsinki studio is cutting your clean 9:16 vertical and 16:9 wide masters right now (about 15 to 20 minutes). We will email your clean download link and commercial license key as soon as it passes review.'}
                </p>
                <div className="pt-share">
                  <p>
                    <b>Know a founder who should have one too?</b>
                    Your link gives them the same 50% off today ({price} instead of EUR 99).
                  </p>
                  <button type="button" className="pt-btn pt-btn-s" onClick={() => copyText('share', shareText)}>
                    {copiedKey === 'share' ? 'Copied. Paste it to them' : 'Share this 50% off with a founder friend'}
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {preview ? (
          <>
            <section className="pt-stage">
              <div className="pt-stage-film">
                <div className="pt-frame">
                  {preview.matched && preview.preview ? (
                    <video src={preview.preview} poster={preview.poster || undefined} controls autoPlay muted loop playsInline />
                  ) : (
                    <div className="pt-mock" style={{ background: preview.accent || '#0B0B0C' }}>
                      {preview.heroImage && <div className="pt-mock-bg" style={{ backgroundImage: `url(${preview.heroImage})` }} />}
                      <div className="pt-mock-scrim" />
                      <p className="pt-mock-site">
                        {preview.favicon && <img src={preview.favicon} alt="" width={24} height={24} />}
                        {preview.domain}
                      </p>
                      <div className="pt-mock-words">
                        <small>Live concept preview</small>
                        <b>{preview.name}</b>
                        {preview.tagline && <span>{preview.tagline}</span>}
                      </div>
                      <p className="pt-mock-foot">
                        The full render adds motion shots, voiceover, a custom score and clean 9:16 + 16:9 masters.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-letter">
                <p className="pt-label">
                  {preview.matched ? 'Already made in our studio' : 'Ready for priority production today'} · for {displayName}
                </p>
                <h1>{preview.name}</h1>
                <p className="pt-text">
                  {preview.matched
                    ? 'Your commercial is finished and playing here. Unlock the clean, watermark-free 9:16 vertical and 16:9 wide masters and your commercial license key in a few seconds.'
                    : 'We pulled your live brand assets. Lock your priority production slot now and receive both the 1080×1920 vertical for Reels and TikTok and the 1920×1080 wide clean masters within about 15 to 20 minutes.'}
                </p>

                <div className="pt-offer">
                  <p className="pt-price">
                    <b>{price}</b>
                    <s>EUR 99</s>
                    <span>
                      today · code {code} applied
                    </span>
                  </p>
                  <label>
                    <span>Where should we send your clean download links?</span>
                    <input
                      className="pt-input"
                      type="email"
                      autoComplete="email"
                      placeholder="[email redacted]"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                    />
                  </label>
                  <button type="button" className="pt-btn" disabled={checkoutBusy} onClick={() => startCheckout('single')}>
                    {checkoutBusy
                      ? 'Opening CREEM checkout…'
                      : preview.matched
                        ? `Unlock the clean commercial, ${price}`
                        : `Render my commercial today, ${price}`}
                  </button>
                  {checkoutErr && <p className="pt-bad">{checkoutErr}</p>}
                  <p className="pt-note">Paid through CREEM. A full refund if the finished commercial is not right.</p>
                  <ul className="pt-points">
                    <li>Clean 1080×1920 vertical for Meta, Reels and TikTok, and a 1920×1080 wide master</li>
                    <li>Full perpetual commercial ad rights, a CREEM VAT invoice and a license key at once</li>
                    <li>100% refund if the finished commercial does not meet your bar</li>
                  </ul>
                </div>
              </div>
            </section>

            <section className="pt-again">
              <div className="pt-wrap">
                <div className="pt-again-in">
                  <p>Not your store, or have another one?</p>
                  {urlBar(true)}
                  {previewErr && <p className="pt-bad">{previewErr}</p>}
                </div>
              </div>
            </section>
          </>
        ) : (
          <section className="pt-hello">
            <div className="pt-wrap pt-hello-text">
              <p className="pt-label">
                Exclusive for {displayName} · 50% off today ({price} instead of EUR 99)
              </p>
              <h1>{cfg?.headline || `Get a studio commercial for your store today — in 15 minutes.`}</h1>
              <p className="pt-lead">
                Paste your website address. If we already made a film for your store overnight, you watch it at once.
                Otherwise you see a 3-second storyboard of your brand and can lock a priority same-day render in 9:16
                and 16:9, with full commercial rights and a 100% refund guarantee.
              </p>
              {urlBar(ordered)}
              {previewErr && <p className="pt-bad">{previewErr}</p>}
            </div>
          </section>
        )}

        {samples.length > 0 && (
          <section className="pt-samples">
            <div className="pt-wrap">
              <div className="pt-head">
                <h2>
                  {cfg?.samplesTitle || (cfg?.kind === 'app' && cfg.samples?.length ? `Recent commercials made for ${displayName} merchants` : 'Recent studio cuts')}
                </h2>
                <p>Tap any film for sound. Every commercial is cut from the store&apos;s real products and brand.</p>
              </div>
              <div className="pt-grid">
                {samples.map((s) => (
                  <figure key={s.slug} className="pt-film">
                    <PartnerFilm src={s.preview} poster={s.poster} name={s.name} />
                    <figcaption>
                      <b>{s.name}</b>
                      {s.url && <span>{s.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')}</span>}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      <PartnerFoot line="Made in Helsinki. Payments and refunds by CREEM." />
    </div>
  );
}

/** The foot of a partner page: the wordmark and one plain line. It links nowhere. */
export function PartnerFoot({ line }: { line: string }) {
  return (
    <footer className="pt-foot">
      <div className="pt-wrap">
        <div className="pt-foot-in">
          <img src={LOGO} alt={STUDIO.name} />
          <p>{line}</p>
        </div>
      </div>
    </footer>
  );
}
