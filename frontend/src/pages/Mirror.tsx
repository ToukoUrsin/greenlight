import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Business, UnlockInfo } from '../types';
import { checkoutUrl, checkoutWithToken, fetchUnlock, mediaUrl, posterImageUrl, widePreviewUrl } from '../data/live';
import { fetchLivePage, type LaunchOffer } from '../data/offer';
import { pageBeacon, sessionId } from '../data/events';
import { sendFeedback } from '../data/sheet';
import { brandInk, eur, flashPrice, FLASH_UNTIL, inkOn, looksLikeEmail, siteHost } from '../data/wall';
import { LIST_PRICE_EUR, PACK_PRICE_EUR, PACK_SIZE, STUDIO, type Lang } from '../copy';
import { Film } from '../components/Film';
import '../styles/mirror.css';

// The brand mirror, /on/<slug>: the film we made for a business, placed where its customers would meet it
// (a reel, a sponsored post, the front of its own site), with a switch between the still and the film.
// It is an owner's page like /v/<slug>: nothing here says how the film was made, and nothing links to the
// studio or the live wall. The same page events are sent (data/events.ts) and a payment landing while it is
// open crosses the film with the green line.
//
//   /on/<slug>                         the launch price, or the list price
//   /on/<slug>?code=TRAIN29&s=ig       today's price with a code (data/wall.ts), s tags where the visit came from
//   /on/<slug>?view=site&mode=still     which surface it opens on (reel, feed, site), and film or still
//   /on/<slug>?suite=hospitality&price=990&cuts=5&checkout=<CREEM link>&label=…
//                                      a suite: no single-film prices and no link to /v/, one button to the given
//                                      checkout, or a reservation form when there is none

type Surface = 'reel' | 'feed' | 'site';
type Mode = 'film' | 'still';

const SUITES: Record<string, { en: [string, string[]]; fi: [string, string[]] }> = {
  hospitality: {
    en: ['Gift-voucher and direct-booking suite', ['Vertical film for Reels and Stories', 'Wide film for the front of your website', 'Cuts in the languages your guests read', 'Licence to run them as paid ads']],
    fi: ['Lahjakortti- ja suoravarauspaketti', ['Pystyfilmi Reelsiin ja Storiesiin', 'Leveä filmi verkkosivunne etusivulle', 'Versiot vieraidenne kielillä', 'Lisenssi maksettuun mainontaan']],
  },
  listing: {
    en: ['Listing film suite', ['Vertical film for social', 'Wide film for the listing page', 'One film per listing, same look', 'Licence to run them as paid ads']],
    fi: ['Kohde-esittelypaketti', ['Pystyfilmi someen', 'Leveä filmi kohdesivulle', 'Oma filmi jokaiselle kohteelle, sama ilme', 'Lisenssi maksettuun mainontaan']],
  },
  wrapped: {
    en: ['Year-in-review film suite', ['Vertical film for social', 'Wide film for your website and newsletter', 'Your own numbers and words on screen', 'Licence to run them as paid ads']],
    fi: ['Vuosikatsauspaketti', ['Pystyfilmi someen', 'Leveä filmi verkkosivulle ja uutiskirjeeseen', 'Omat lukunne ja sananne ruudulla', 'Lisenssi maksettuun mainontaan']],
  },
  cohort: {
    en: ['Cohort launch suite', ['One film for every company in the cohort', 'Vertical and wide cuts of each', 'A shared look across the set', 'Licence to run them as paid ads']],
    fi: ['Kohorttipaketti', ['Oma filmi jokaiselle kohortin yritykselle', 'Pysty- ja leveä versio jokaisesta', 'Yhtenäinen ilme koko sarjalle', 'Lisenssi maksettuun mainontaan']],
  },
  agency: {
    en: ['Studio suite for your clients', ['Films under your own name', 'Vertical and wide cuts of each', 'Changes turned around the same day', 'Licence to run them as paid ads']],
    fi: ['Studiopaketti asiakkaillenne', ['Filmit omalla nimellänne', 'Pysty- ja leveä versio jokaisesta', 'Muutokset saman päivän aikana', 'Lisenssi maksettuun mainontaan']],
  },
};
const PLAIN_SUITE = {
  en: ['Campaign suite', ['Vertical film for Reels and Stories', 'Wide film for your website', 'Changes until it is right', 'Licence to run them as paid ads']] as [string, string[]],
  fi: ['Kampanjapaketti', ['Pystyfilmi Reelsiin ja Storiesiin', 'Leveä filmi verkkosivulle', 'Muutokset, kunnes se on kohdallaan', 'Lisenssi maksettuun mainontaan']] as [string, string[]],
};

interface Words {
  prepared: (n: string) => string; title: (n: string) => string; sub: string; tabs: Record<Surface, string>;
  film: string; still: string; buyShort: string; sponsored: string; shop: string; sound: string; mock: string;
  ads: (n: number) => string; adsSource: string; buy: (p: string) => string; until: (when: string) => string;
  gets: (wide: boolean) => string; pack: (n: number, p: string) => string; full: string;
  yours: string; yoursLine: string; files: string; suiteCuts: (n: number) => string; reserve: string; ask: string;
  email: string; note: string; send: string; sending: string; sent: (e: string) => string; failed: string;
  badEmail: string; switchTo: string;
}

const T: Record<'en' | 'fi', Words> = {
  en: {
    prepared: (n: string) => `Prepared for ${n}`,
    title: (n: string) => `${n}, where your customers are.`,
    sub: 'The film we made for you, placed where people would meet it. Switch between a still image and the film.',
    tabs: { reel: 'Reels', feed: 'Sponsored post', site: 'Your website' } as Record<Surface, string>,
    film: 'With the film',
    still: 'As a still image',
    sponsored: 'Sponsored',
    shop: 'Shop now',
    sound: 'Tap the film for sound',
    mock: 'A mock-up of how the film would sit there. Nothing has been posted anywhere.',
    ads: (n: number) => `You have ${n} ${n === 1 ? 'ad' : 'ads'} running on Meta right now, and none of them is a video.`,
    adsSource: 'Source: Meta Ad Library',
    buy: (p: string) => `Get the clean film · ${p}`,
    buyShort: 'Get the clean film',
    until: (when: string) => `This price until ${when} today.`,
    gets: (wide: boolean) => (wide ? 'Vertical and wide, no watermark, yours to run as an ad.' : 'No watermark, yours to run as an ad.'),
    pack: (n: number, p: string) => `Or ${n} films for ${p}`,
    full: 'Ask for a change, or see the whole page',
    yours: 'It is yours.',
    yoursLine: 'The clean files and your licence key are on your page.',
    files: 'Open my files',
    suiteCuts: (n: number) => `${n} films in the set`,
    reserve: 'Reserve the suite',
    ask: 'Ask for an invoice',
    email: 'Your email',
    note: 'Anything we should know',
    send: 'Send',
    sending: 'Sending',
    sent: (e: string) => `Thank you. We will write to ${e} today.`,
    failed: 'That did not go through. Write to us and we will sort it out.',
    badEmail: 'An email address we can answer',
    switchTo: 'Suomeksi',
  },
  fi: {
    prepared: (n: string) => `Tehty yritykselle ${n}`,
    title: (n: string) => `${n} siellä, missä asiakkaanne ovat.`,
    sub: 'Teille tekemämme filmi paikoissa, joissa ihmiset sen näkisivät. Vaihtakaa pysäytyskuvan ja filmin välillä.',
    tabs: { reel: 'Reels', feed: 'Sponsoroitu julkaisu', site: 'Verkkosivunne' } as Record<Surface, string>,
    film: 'Filmin kanssa',
    still: 'Pysäytyskuvana',
    sponsored: 'Sponsoroitu',
    shop: 'Osta nyt',
    sound: 'Napauttakaa filmiä, niin ääni kuuluu',
    mock: 'Havainnekuva siitä, miltä filmi näyttäisi. Mitään ei ole julkaistu missään.',
    ads: (n: number) => `Teillä on juuri nyt ${n} ${n === 1 ? 'mainos' : 'mainosta'} Metassa, eikä yksikään niistä ole video.`,
    adsSource: 'Lähde: Metan mainoskirjasto',
    buy: (p: string) => `Filmi ilman vesileimaa · ${p}`,
    buyShort: 'Osta filmi',
    until: (when: string) => `Tämä hinta tänään klo ${when} asti.`,
    gets: (wide: boolean) => (wide ? 'Pysty- ja leveä versio, ei vesileimaa, vapaasti mainoskäyttöön.' : 'Ei vesileimaa, vapaasti mainoskäyttöön.'),
    pack: (n: number, p: string) => `Tai ${n} filmiä hintaan ${p}`,
    full: 'Pyytäkää muutosta tai katsokaa koko sivu',
    yours: 'Se on teidän.',
    yoursLine: 'Puhtaat tiedostot ja lisenssiavain ovat sivullanne.',
    files: 'Avaa tiedostoni',
    suiteCuts: (n: number) => `${n} filmiä sarjassa`,
    reserve: 'Varaa paketti',
    ask: 'Pyydä lasku',
    email: 'Sähköpostinne',
    note: 'Mitä meidän olisi hyvä tietää',
    send: 'Lähetä',
    sending: 'Lähetetään',
    sent: (e: string) => `Kiitos. Kirjoitamme tänään osoitteeseen ${e}.`,
    failed: 'Lähetys ei onnistunut. Kirjoittakaa meille, niin hoidamme asian.',
    badEmail: 'Sähköpostiosoite, johon voimme vastata',
    switchTo: 'In English',
  },
};

/** A checkout we were given in the link: only CREEM's own pages and ours are followed. */
function safeCheckout(raw: string | null): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    const ok = u.protocol === 'https:' && /(^|\.)(creem\.io|tomorrowsstudio\.com|greenlight-arctic\.fly\.dev)$/i.test(u.hostname);
    return ok ? u.toString() : '';
  } catch {
    return '';
  }
}

interface MirrorProps {
  business: Business;
  lang: Lang;
  onLang: (lang: Lang) => void;
  wiping: boolean;
}

export function Mirror({ business: b, lang, onLang, wiping }: MirrorProps) {
  const t = T[lang === 'fi' ? 'fi' : 'en'];
  const q = useMemo(() => new URLSearchParams(window.location.search), []);
  const suiteKey = (q.get('suite') || '').toLowerCase();
  const inSuite = q.has('suite');
  const suite = inSuite ? (SUITES[suiteKey] || { en: PLAIN_SUITE.en, fi: PLAIN_SUITE.fi })[lang === 'fi' ? 'fi' : 'en'] : null;
  const suitePrice = Number(q.get('price')) > 0 ? Number(q.get('price')) : 0;
  const suiteCuts = Number(q.get('cuts')) > 1 ? Math.min(99, Math.round(Number(q.get('cuts')))) : 0;
  const suiteLabel = (q.get('label') || '').slice(0, 90);
  const suiteCheckout = safeCheckout(q.get('checkout'));
  const flash = inSuite ? null : flashPrice(q.get('code'));
  const tag = (q.get('s') || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 24);

  // ?view=feed|site opens on that surface, ?mode=still on the still image.
  const [surface, setSurface] = useState<Surface>(() => (q.get('view') === 'feed' ? 'feed' : q.get('view') === 'site' && b.has_wide ? 'site' : 'reel'));
  const [mode, setMode] = useState<Mode>(() => (q.get('mode') === 'still' ? 'still' : 'film'));
  const [muted, setMuted] = useState(true);
  const [hasWide, setHasWide] = useState(Boolean(b.has_wide));
  const [unlock, setUnlock] = useState<UnlockInfo | null>(null);
  const [offer, setOffer] = useState<LaunchOffer | null>(null);
  const [goHref, setGoHref] = useState('');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const beacon = useMemo(() => pageBeacon(b.slug), [b.slug]);
  const mutedNow = useRef(muted);
  mutedNow.current = muted;
  const paid = Boolean(b.paid);

  const host = siteHost(b.url) || b.slug;
  const handle = host.split('.')[0];
  const ink = brandInk(b.brand_primary);
  const onInk = inkOn(ink);
  const caption = b.headline || b.one_liner || b.name;
  const body = b.one_liner && b.one_liner !== caption ? b.one_liner : '';

  useEffect(() => {
    let live = true;
    fetchUnlock(b.slug).then((u) => live && setUnlock(u));
    fetchLivePage(b.slug).then((page) => {
      if (!live) return;
      setOffer(page.offer);
      beacon.setToken(page.pageToken);
    });
    // The record says whether a wide cut exists; older records do not, so the file itself is asked.
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    probe.onloadedmetadata = () => {
      if (!live) return;
      setHasWide(true);
      if (q.get('view') === 'site') setSurface('site');
    };
    probe.src = widePreviewUrl(b.slug);
    return () => {
      live = false;
      probe.removeAttribute('src');
    };
  }, [b.slug, beacon, q]);

  useEffect(() => {
    const previous = document.title;
    document.title = `${b.name} · ${STUDIO.name}`;
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    const og = document.createElement('meta');
    og.setAttribute('property', 'og:image');
    og.content = posterImageUrl(b.slug);
    document.head.append(robots, og);
    return () => {
      document.title = previous;
      robots.remove();
      og.remove();
    };
  }, [b.slug, b.name]);

  // Today's code when the link carries one, else the launch code the live page gave.
  const code = flash?.code || offer?.code;
  useEffect(() => {
    let live = true;
    checkoutWithToken(b.slug, code).then((href) => live && setGoHref(href));
    return () => {
      live = false;
    };
  }, [b.slug, code]);

  // The same events as the owner's page: played (with sound or without), half seen, nearly all seen.
  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const onPlaying = (e: Event) => {
      if (!(e.target instanceof HTMLVideoElement)) return;
      if (mutedNow.current) beacon.once('play', 0);
      else beacon.once('play', 1, 'play-sound');
    };
    const onTime = (e: Event) => {
      const v = e.target;
      if (!(v instanceof HTMLVideoElement) || !Number.isFinite(v.duration) || v.duration <= 0 || document.visibilityState !== 'visible') return;
      const seen = v.currentTime / v.duration;
      if (seen >= 0.5) beacon.once('progress', 50);
      if (seen >= 0.9) beacon.once('complete', 100);
    };
    node.addEventListener('playing', onPlaying, true);
    node.addEventListener('timeupdate', onTime, true);
    return () => {
      node.removeEventListener('playing', onPlaying, true);
      node.removeEventListener('timeupdate', onTime, true);
    };
  }, [beacon]);
  useEffect(() => {
    if (!muted) beacon.once('play', 1, 'play-sound');
  }, [muted, beacon]);

  const wasPaid = useRef(paid);
  useEffect(() => {
    if (paid && !wasPaid.current) fetchUnlock(b.slug).then((u) => u && setUnlock(u));
    wasPaid.current = paid;
  }, [paid, b.slug]);

  const price = flash ? flash.price : offer ? offer.price_eur : LIST_PRICE_EUR;
  const session = `${tag ? `${tag}.` : ''}${sessionId()}`.slice(0, 60);
  const withSession = (href: string) => `${href}${href.includes('?') ? '&' : '?'}s=${encodeURIComponent(session)}`;
  const buyHref = withSession(goHref || checkoutUrl(b.slug) + (code ? `?code=${encodeURIComponent(code)}` : ''));
  const packHref = withSession(`${checkoutUrl(b.slug)}?plan=pack`);
  const letterHref = `/v/${encodeURIComponent(b.slug)}`;
  const until = new Date(flash ? FLASH_UNTIL : offer?.expires_at || '').toLocaleTimeString(lang === 'fi' ? 'fi-FI' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

  const wide = surface === 'site';
  const film = (
    <div className={`film-wrap ${wiping ? 'wiping' : ''}`}>
      {mode === 'film' ? (
        <Film
          key={wide ? 'w' : 'v'}
          slug={b.slug}
          wide={wide}
          muted={muted}
          onToggleSound={() => setMuted((m) => !m)}
          cleanSrc={wide ? unlock?.stream_wide : unlock?.stream}
          paid={paid}
          wiping={wiping}
        />
      ) : (
        <div className={`film-frame ${wide ? 'wide' : ''}`}>
          <img
            className="mr-still"
            src={wide ? mediaUrl(b.slug, 'poster-16x9.jpg') : posterImageUrl(b.slug)}
            onError={(e) => {
              const img = e.currentTarget;
              if (!img.dataset.fell) {
                img.dataset.fell = '1';
                img.src = posterImageUrl(b.slug);
              }
            }}
            alt=""
          />
        </div>
      )}
      <div className="sweep-clip">
        <i className="sweep" />
      </div>
    </div>
  );

  const adsRunning = b.own_ads?.running > 0 && !b.own_ads?.has_video_ads ? b.own_ads.running : 0;

  return (
    <div className="page mr" lang={lang}>
      <header className="top">
        <span className="mark">
          <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </span>
        <span className="top-r">
          <span>{t.prepared(b.name)}</span>
          <button type="button" className="link" onClick={() => onLang(lang === 'fi' ? 'en' : 'fi')}>
            {t.switchTo}
          </button>
        </span>
      </header>

      <main className="mr-main">
        <section className="mr-show">
          <div className="mr-bar">
            <div className="mr-tabs" role="tablist">
              {(['reel', 'feed', ...(hasWide ? (['site'] as const) : [])] as Surface[]).map((s) => (
                <button key={s} type="button" role="tab" aria-selected={surface === s} className={surface === s ? 'on' : ''} onClick={() => setSurface(s)}>
                  {t.tabs[s]}
                </button>
              ))}
            </div>
            <div className="mr-switch" role="group">
              <button type="button" className={mode === 'still' ? 'on' : ''} aria-pressed={mode === 'still'} onClick={() => setMode('still')}>
                {t.still}
              </button>
              <button type="button" className={mode === 'film' ? 'on' : ''} aria-pressed={mode === 'film'} onClick={() => setMode('film')}>
                {t.film}
              </button>
            </div>
          </div>

          <div className={`mr-stage is-${surface}`} ref={stageRef}>
            {surface === 'reel' && (
              <div className="mr-phone">
                {film}
                <div className="mr-rail" aria-hidden>
                  <Glyph d="M12 20.5s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.9c0 5.6-7.5 10-7.5 10z" />
                  <Glyph d="M20.5 11.5a8.2 8.2 0 0 1-12 7.3L3.5 20l1.3-4.6a8.2 8.2 0 1 1 15.7-3.9z" />
                  <Glyph d="M21 3.5 10.5 14M21 3.5l-6.5 17-4-6.5-6.5-4z" />
                </div>
                <div className="mr-reel-foot">
                  <p className="mr-who">
                    <Avatar host={host} name={b.name} ink={ink} onInk={onInk} />
                    <b>{handle}</b>
                    <span>{t.sponsored}</span>
                  </p>
                  <p className="mr-cap">{caption}</p>
                  <span className="mr-cta" style={{ background: ink, color: onInk }}>
                    {t.shop} <i aria-hidden>›</i>
                  </span>
                </div>
              </div>
            )}

            {surface === 'feed' && (
              <div className="mr-post">
                <p className="mr-who">
                  <Avatar host={host} name={b.name} ink={ink} onInk={onInk} />
                  <span className="mr-who-n">
                    <b>{b.name}</b>
                    <span>{t.sponsored}</span>
                  </span>
                </p>
                <p className="mr-post-text">{caption}</p>
                <div className="mr-post-media">{film}</div>
                <p className="mr-post-foot">
                  <span>
                    <small>{host}</small>
                    <b>{body || b.name}</b>
                  </span>
                  <span className="mr-post-btn">{t.shop}</span>
                </p>
              </div>
            )}

            {surface === 'site' && (
              <div className="mr-browser">
                <p className="mr-chrome">
                  <i /> <i /> <i />
                  <span>{host}</span>
                </p>
                <p className="mr-nav" style={{ borderColor: ink }}>
                  <Avatar host={host} name={b.name} ink={ink} onInk={onInk} />
                  <b>{b.name}</b>
                </p>
                {/* The film carries its own words, so the site's words sit under it, not over it. */}
                <div className="mr-hero">{film}</div>
                <div className="mr-hero-words-wrap">
                  <div className="mr-hero-words">
                    <h2>{caption}</h2>
                    {body && <p>{body}</p>}
                    <span className="mr-cta" style={{ background: ink, color: onInk }}>
                      {t.shop}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
          <p className="mr-fine">
            {mode === 'film' && muted ? `${t.sound}. ` : ''}
            {t.mock}
          </p>
        </section>

        <section className="mr-side">
          <h1>{t.title(b.name)}</h1>
          <p className="mr-sub">{t.sub}</p>

          {adsRunning > 0 && (
            <p className="mr-fact">
              {t.ads(adsRunning)}{' '}
              {b.own_ads.source_url && (
                <a className="link" href={b.own_ads.source_url} target="_blank" rel="noopener noreferrer">
                  {t.adsSource}
                </a>
              )}
            </p>
          )}

          {paid ? (
            <div className="mr-buy">
              <p className="mr-yours">
                <i className="dot" /> {t.yours}
              </p>
              <p className="mr-gets">{t.yoursLine}</p>
              <a className="go-btn" href={letterHref}>
                {t.files}
              </a>
            </div>
          ) : suite ? (
            <div className="mr-buy">
              <p className="mr-suite-name">{suiteLabel || suite[0]}</p>
              <ul className="mr-list">
                {suiteCuts > 0 && <li>{t.suiteCuts(suiteCuts)}</li>}
                {suite[1].map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {suitePrice > 0 && (
                <p className="mr-price">
                  <b>{eur(suitePrice)}</b>
                </p>
              )}
              {suiteCheckout ? (
                <a className="go-btn" href={suiteCheckout} onClick={() => beacon.once('checkout_start', suitePrice || undefined, 'checkout-suite')}>
                  {t.reserve}
                </a>
              ) : (
                <SuiteForm
                  t={t}
                  onSend={(contact, note) => {
                    beacon.once('checkout_start', suitePrice || undefined, 'checkout-suite');
                    return sendFeedback(b.slug, {
                      contact,
                      note: `SUITE ${suiteKey || 'campaign'}${suitePrice ? ` ${eur(suitePrice)}` : ''}${suiteCuts ? `, ${suiteCuts} films` : ''}${tag ? `, via ${tag}` : ''}: ${note || 'asks for an invoice'}`,
                    });
                  }}
                />
              )}
            </div>
          ) : (
            <div className="mr-buy">
              <p className="mr-price">
                <b>{eur(price)}</b>
                {price < LIST_PRICE_EUR && <s>{eur(LIST_PRICE_EUR)}</s>}
              </p>
              {(flash || offer) && <p className="mr-until">{t.until(until)}</p>}
              <a className="go-btn" href={buyHref} onClick={() => beacon.once('checkout_start', price, 'checkout-single')}>
                {t.buy(eur(price))}
              </a>
              <p className="mr-gets">{t.gets(hasWide)}</p>
              <p className="mr-more">
                <a className="link" href={packHref} onClick={() => beacon.once('checkout_start', PACK_PRICE_EUR, 'checkout-pack')}>
                  {t.pack(PACK_SIZE, eur(PACK_PRICE_EUR))}
                </a>
                <a className="link" href={`${letterHref}#changes`}>
                  {t.full}
                </a>
              </p>
            </div>
          )}
        </section>
      </main>

      {/* On a phone the price sits under the film; this keeps the one button in reach. */}
      {!paid && !suite && (
        <div className="mr-dock">
          <span>
            <b>{eur(price)}</b>
            {price < LIST_PRICE_EUR && <s>{eur(LIST_PRICE_EUR)}</s>}
          </span>
          <a className="go-btn" href={buyHref} onClick={() => beacon.once('checkout_start', price, 'checkout-single')}>
            {t.buyShort}
          </a>
        </div>
      )}
    </div>
  );
}

function Glyph({ d }: { d: string }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** The site's own icon when it has one, else its first letter on its colour. */
function Avatar({ host, name, ink, onInk }: { host: string; name: string; ink: string; onInk: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="mr-av" style={{ background: broken ? ink : '#FFFFFF', color: onInk }}>
      {broken ? (
        name.trim().charAt(0).toUpperCase()
      ) : (
        <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`} alt="" onError={() => setBroken(true)} referrerPolicy="no-referrer" />
      )}
    </span>
  );
}

function SuiteForm({ t, onSend }: { t: Words; onSend: (contact: string, note: string) => Promise<boolean> }) {
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'bad' | 'sending' | 'sent' | 'failed'>('idle');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!looksLikeEmail(email)) return setState('bad');
    setState('sending');
    setState((await onSend(email.trim(), note.trim())) ? 'sent' : 'failed');
  };
  if (state === 'sent') return <p className="mr-thanks" role="status">{t.sent(email.trim())}</p>;
  return (
    <form className="mr-form" onSubmit={submit} noValidate>
      <label>
        <span>{t.email}</span>
        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={state === 'bad'} />
        {state === 'bad' && <em>{t.badEmail}</em>}
      </label>
      <label>
        <span>{t.note}</span>
        <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="submit" className="go-btn" disabled={state === 'sending'}>
        {state === 'sending' ? t.sending : t.ask}
      </button>
      {state === 'failed' && <p className="mr-failed" role="alert">{t.failed}</p>}
    </form>
  );
}

export default Mirror;
