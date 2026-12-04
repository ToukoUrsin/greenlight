import { useEffect, useMemo, useRef, useState } from 'react';
import type { Business } from '../types';
import { checkoutUrl, fetchBought, posterImageUrl, previewVideoUrl, widePreviewUrl, type Bought } from '../data/live';
import { localMediaUrl } from '../data/localMedia';
import { fetchLivePage, fetchOffer, type LaunchOffer } from '../data/offer';
import { pageBeacon, sessionId } from '../data/events';
import { dayClock, deadline, euro, filmSeconds } from '../data/facts';
import { COPY, LIST_PRICE_EUR, STUDIO, type Lang } from '../copy';
import { TitleSequence } from '../components/TitleSequence';
import { rememberMine } from '../data/demo';
import { track } from '../analytics';
import '../styles/matinee-fonts.css';
import '../styles/screening.css';

interface ScreeningProps {
  business: Business;
  lang: Lang;
  onLang: (lang: Lang) => void;
  wiping: boolean;
  onHome: () => void;
}

/** The film as the server hands it to this page: the clean stream, vertical and wide. */
interface Watch {
  src: string | null;
  wide: string | null;
}

async function readJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * The owner's page, Matinee look (brand/concepts/01-matinee.html): their film on the left, their
 * name as a poster title, the price as a ticket and one button. Changes go by replying to our
 * message, so there is no console here (the older console stays at #changes, #files, #about).
 *
 * What it keeps from the page before it (pages/Owner.tsx, Touko 4.12.2026):
 * - The film plays without a watermark (the server's /api/watch stream). It is a stream only: no controls, no menu,
 *   no link to the file. The download belongs to the buyer. If the stream cannot be had, the marked preview plays.
 * - A phone that does not start the film by itself gets a play button; the tap starts it with sound.
 * - One price, EUR 99. An owner whose message already promised the 48 hour price still gets it (data/offer.ts
 *   returns it only for them), with its end in the reader's own time.
 * - The buyer's own link (?t=) shows the files and the key; anybody else sees that the ad has been bought.
 * - Tracking (src/analytics.ts) finds the film inside .film-frame and the buy link by its /go/ address; keep both.
 *   The page itself reports owner_page, film_autoplay_blocked, film_play_tapped and format_switched.
 * - The live site's own page events (data/events.ts: opened, played, half seen, nearly all seen, buy pressed), which the
 *   call lists are made from.
 * The business may be a stub with only its slug (App.tsx, when its record is slow): the film and the button need no more.
 */
export function Screening({ business: b, lang, onLang, wiping, onHome }: ScreeningProps) {
  const s = COPY[lang].screening;
  const t = COPY[lang].offer;
  const token = useRef(new URLSearchParams(window.location.search).get('t') || '').current;
  // undefined while the clean stream is being asked for: the frame waits rather than show the marked preview first
  const [watch, setWatch] = useState<Watch | null | undefined>(undefined);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [needTap, setNeedTap] = useState(false);
  const [duration, setDuration] = useState(0);
  const [bought, setBought] = useState<Bought | null>(null);
  const [offer, setOffer] = useState<LaunchOffer | null>(null);
  const [probedWide, setProbedWide] = useState(false);
  const [wantWide, setWantWide] = useState(false);
  const [copied, setCopied] = useState(false);
  const [buyInView, setBuyInView] = useState(true);
  const buyRef = useRef<HTMLAnchorElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const heard = useRef(false);
  const retried = useRef(false);
  // The opening titles play once per visit to a page, never for reduced motion. ?titles in the address plays them again.
  const nameRef = useRef<HTMLHeadingElement | null>(null);
  const [titles, setTitles] = useState<boolean | 'landing'>(() => {
    const key = `scr-titles:${b.slug}`;
    // the titles open on the business's name: without it (the record is slow) the page opens plain
    if (!b.name) return false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    if (new URLSearchParams(window.location.search).has('titles')) return true;
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, '1');
    } catch {
      // storage off: play them
    }
    return true;
  });
  const openedWithTitles = useRef(Boolean(titles)).current;

  // What happens on this page, told to the live site once each (data/events.ts), as the console page does:
  // opened, played (with sound or without), half seen, nearly all seen, buy pressed. The call lists are made from these.
  const beacon = useMemo(() => pageBeacon(b.slug), [b.slug]);
  const mutedNow = useRef(true);
  mutedNow.current = muted;

  useEffect(() => {
    let live = true;
    setWatch(undefined);
    setBought(null);
    setOffer(null);
    setProbedWide(false);
    setWantWide(false);
    setMuted(true);
    setPlaying(false);
    setDuration(0);
    heard.current = false;
    retried.current = false;
    rememberMine(b.slug);
    readJson(`/api/watch/${encodeURIComponent(b.slug)}`).then((r) => {
      if (!live) return;
      const next = r && (r.src || r.wide) ? { src: r.src || null, wide: r.wide || null } : null;
      setWatch(next);
      track('owner_page', { slug: b.slug, variant: 'matinee', clean_film: !!next?.src, titles: openedWithTitles });
    });
    fetchBought(b.slug, token).then((u) => live && setBought(u));
    fetchOffer(b.slug).then((o) => live && setOffer(o));
    // The same one read of the live page as the offer: its page token lets this page's events count.
    fetchLivePage(b.slug).then((page) => live && beacon.setToken(page.pageToken));
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    probe.onloadedmetadata = () => live && setProbedWide(true);
    probe.src = widePreviewUrl(b.slug);
    return () => {
      live = false;
      probe.removeAttribute('src');
    };
  }, [b.slug, token, openedWithTitles, beacon]);

  useEffect(() => {
    const filmOf = (e: Event) => (e.target instanceof HTMLVideoElement && e.target.closest('.film-frame') ? e.target : null);
    const onPlaying = (e: Event) => {
      if (!filmOf(e)) return;
      if (mutedNow.current) beacon.once('play', 0);
      else beacon.once('play', 1, 'play-sound');
    };
    const onTime = (e: Event) => {
      const v = filmOf(e);
      if (!v || !Number.isFinite(v.duration) || v.duration <= 0 || document.visibilityState !== 'visible') return;
      const seen = v.currentTime / v.duration;
      if (seen >= 0.5) beacon.once('progress', 50);
      if (seen >= 0.9) beacon.once('complete', 100);
    };
    // Media events do not bubble; the capture phase hears the film wherever it sits on the page.
    document.addEventListener('playing', onPlaying, true);
    document.addEventListener('timeupdate', onTime, true);
    return () => {
      document.removeEventListener('playing', onPlaying, true);
      document.removeEventListener('timeupdate', onTime, true);
    };
  }, [beacon]);

  useEffect(() => {
    if (!muted) beacon.once('play', 1, 'play-sound');
  }, [muted, beacon]);

  // A forwarded link previews as their own film, and a private page stays out of search.
  useEffect(() => {
    const previous = document.title;
    document.title = b.name ? t.title(b.name) : STUDIO.name;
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
  }, [b.slug, b.name, t]);

  // Bought as our record says, or as the live site says right now (the record can be hours behind).
  const paid = Boolean(b.paid) || Boolean(bought);
  const hasWide = Boolean(watch?.wide) || Boolean(b.has_wide) || probedWide;
  const wide = wantWide && hasWide;
  const src = watch === undefined ? undefined : wide ? watch?.wide || widePreviewUrl(b.slug) : watch?.src || previewVideoUrl(b.slug);

  // On a phone the bar at the bottom shows only while the ticket's button is off screen.
  useEffect(() => {
    const node = buyRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => setBuyInView(entries[0]?.isIntersecting ?? false));
    io.observe(node);
    return () => io.disconnect();
  }, [paid, b.slug]);

  // React does not keep the muted attribute in step with the element.
  useEffect(() => {
    if (video.current) video.current.muted = muted;
  }, [muted, src]);

  // Some phones (low power mode, data saver) do not start a film by themselves. When it still stands a second
  // after it could play, the frame shows a play button, and the tap starts it with sound.
  useEffect(() => {
    setNeedTap(false);
    if (!src) return;
    let waited = 0;
    let told = false;
    const id = window.setInterval(() => {
      const v = video.current;
      if (!v) return;
      waited += 1;
      const stuck = v.paused && !v.ended && (v.readyState >= 2 || waited >= 3);
      setNeedTap(stuck);
      if (stuck && !told) {
        told = true;
        track('film_autoplay_blocked', { slug: b.slug, ready_state: v.readyState, waited_s: waited });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [src, b.slug]);

  const toggleSound = () => {
    const v = video.current;
    if (!v) return;
    if (muted) {
      v.muted = false;
      // the first time, the film starts over so it is heard from its first second
      if (!heard.current) {
        heard.current = true;
        try {
          v.currentTime = 0;
        } catch {
          /* not seekable yet */
        }
      }
      v.play().catch(() => {});
      setMuted(false);
    } else {
      v.muted = true;
      setMuted(true);
    }
  };

  const onFrame = () => {
    const v = video.current;
    if (!v) return;
    if (!v.paused) {
      toggleSound();
      return;
    }
    track('film_play_tapped', { slug: b.slug });
    v.muted = false;
    setMuted(false);
    if (!heard.current) {
      heard.current = true;
      try {
        v.currentTime = 0;
      } catch {
        /* not seekable yet */
      }
    }
    setNeedTap(false);
    v.play().catch(() => {
      // sound refused: play it silent, the sound button then offers the sound
      v.muted = true;
      setMuted(true);
      v.play().catch(() => {});
    });
  };

  // A stream address lasts six hours. If it stops answering, ask for a new one once, then fall back to the preview.
  const onFilmError = () => {
    if (!watch) return;
    if (retried.current) {
      setWatch(null);
      return;
    }
    retried.current = true;
    readJson(`/api/watch/${encodeURIComponent(b.slug)}`).then((r) => setWatch(r && r.src ? { src: r.src, wide: r.wide || null } : null));
  };

  const pickFormat = (toWide: boolean) => {
    if (toWide === wantWide) return;
    setWantWide(toWide);
    track('format_switched', { slug: b.slug, to: toWide ? 'wide' : 'vertical' });
  };

  const price = offer ? offer.price_eur : LIST_PRICE_EUR;
  const priceText = euro(price, lang);
  // The tab's session rides along to the checkout (web/server.ts passes it to CREEM), so a payment can be tied to its visit.
  const query = [offer ? `code=${encodeURIComponent(offer.code)}` : '', token ? `t=${encodeURIComponent(token)}` : '', `s=${encodeURIComponent(sessionId())}`]
    .filter(Boolean)
    .join('&');
  const goHref = `${checkoutUrl(b.slug)}?${query}`;
  const startCheckout = () => beacon.once('checkout_start', price, 'checkout-single');
  const seconds = filmSeconds(b) || (duration > 0 ? duration : null);

  // The buyer's files: the live site's signed links for the holder of the buyer's link, or the clean films on this machine.
  const files = bought && !bought.locked ? bought : null;
  const cleanFile = files?.download || files?.stream || localMediaUrl(b.slug, 'final.mp4');
  const cleanWideFile = files?.download_wide || files?.stream_wide || localMediaUrl(b.slug, 'final-16x9.mp4');
  const licenceKey = files?.license_key || b.paid?.license_key;
  const paidWhen = dayClock(bought?.paid_at || b.paid?.at, lang);

  const copyKey = () => {
    if (!licenceKey) return;
    navigator.clipboard?.writeText(licenceKey);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className={`scr ${paid ? 'is-paid' : ''} ${titles && !paid ? (titles === 'landing' ? 'is-landing' : 'is-intro') : ''}`} lang={lang}>
      {titles && !paid && (
        <TitleSequence
          words={[b.name.toUpperCase(), ...s.titles]}
          label={`${b.name}. ${s.made}`}
          target={() => nameRef.current}
          onLand={() => setTitles('landing')}
          onDone={() => setTitles(false)}
        />
      )}
      <header className="scr-top">
        <button type="button" className="scr-logo" onClick={onHome}>
          <img src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </button>
        <button type="button" className="scr-lang" onClick={() => onLang(lang === 'fi' ? 'en' : 'fi')}>
          {COPY[lang].switchTo}
        </button>
      </header>

      <main className={`scr-main ${wide ? 'is-wide' : ''}`}>
        <section className="scr-film">
          <div className={`film-wrap ${wiping ? 'wiping' : ''}`}>
            <div
              className={`film-frame on-paper ${wide ? 'wide' : ''} ${playing ? 'is-playing' : ''} ${needTap ? 'need-tap' : ''}`}
              style={needTap && !playing && !wide ? { backgroundImage: `url(${posterImageUrl(b.slug)})` } : undefined}
              onClick={onFrame}
              onContextMenu={(e) => e.preventDefault()}
              onDragStart={(e) => e.preventDefault()}
            >
              {src && (
                <video
                  key={src}
                  ref={video}
                  src={src}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  controlsList="nodownload noplaybackrate noremoteplayback"
                  disablePictureInPicture
                  disableRemotePlayback
                  draggable={false}
                  aria-label={b.name ? t.title(b.name) : undefined}
                  onPlaying={() => setPlaying(true)}
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) setDuration(d);
                  }}
                  onError={onFilmError}
                />
              )}
              {needTap && (
                <span className="scr-play" role="button" aria-label={s.play}>
                  <svg viewBox="0 0 24 24" width="38" height="38" aria-hidden>
                    <path d="M8.5 5.2v13.6L19.5 12z" fill="currentColor" />
                  </svg>
                </span>
              )}
            </div>
            <div className="sweep-clip">
              <i className="sweep" />
            </div>
            {src && !needTap && (
              <button type="button" className={`scr-sound ${muted ? '' : 'is-on'}`} onClick={toggleSound}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                  <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
                  {muted ? (
                    <path d="M16 9.5l5 5M21 9.5l-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
                  ) : (
                    <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
                  )}
                </svg>
                {muted ? s.tap : s.soundOn}
              </button>
            )}
          </div>
          {hasWide && (
            <div className="scr-fmt" role="group" aria-label={s.format}>
              <button type="button" aria-pressed={!wide} onClick={() => pickFormat(false)}>
                {s.tall}
              </button>
              <button type="button" aria-pressed={wide} onClick={() => pickFormat(true)}>
                {s.wide}
              </button>
            </div>
          )}
        </section>

        <section className="scr-side">
          <h1 className="scr-name" ref={nameRef}>{b.name}</h1>
          <p className="scr-made">{paid ? s.yours : s.made}</p>

          {!paid ? (
            <>
              <div className="scr-ticket">
                <span className="tk-label">{s.price}</span>
                <span className="tk-price">
                  <b>{priceText}</b>
                  {offer && offer.list_eur > offer.price_eur && <s>{euro(offer.list_eur, lang)}</s>}
                </span>
                <span className="tk-meta">
                  {seconds ? `${s.runtime} 0:${String(Math.round(seconds)).padStart(2, "0")} · ` : ''}
                  {`${s.formats} ${hasWide ? '9:16 + 16:9' : '9:16'}`}
                </span>
              </div>
              <a ref={buyRef} className="scr-buy" href={goHref} data-plan="single" data-price={price} data-where="ticket" onClick={startCheckout}>
                <span>{s.buy}</span>
                <span className="scr-buy-r">
                  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
                    <path d="M5 12h13M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                  </svg>
                </span>
              </a>
              {offer && <p className="scr-until">{s.until(deadline(offer.expires_at, lang))}</p>}
              <p className="scr-fine">{hasWide ? s.termsBoth : s.termsOne}</p>
              <p className="scr-fine">{s.change}</p>
            </>
          ) : (
            <div className="scr-yours">
              {paidWhen && <p className="scr-fine">{s.paidAt(paidWhen)}</p>}
              {cleanFile ? (
                <div className="scr-dls">
                  <a className="scr-buy" href={cleanFile} download={`${b.slug}-1080x1920.mp4`} target="_blank" rel="noopener">
                    <span>{s.downloadTall}</span>
                    <span className="scr-buy-r">1080 × 1920</span>
                  </a>
                  {hasWide && cleanWideFile && (
                    <a className="scr-line" href={cleanWideFile} download={`${b.slug}-1920x1080.mp4`} target="_blank" rel="noopener">
                      {s.downloadWide} <span>1920 × 1080</span>
                    </a>
                  )}
                </div>
              ) : (
                // bought, and this is not the buyer's own link: no key and no files here
                <p className="scr-fine">{s.bought}</p>
              )}
              {licenceKey && (
                <div className="scr-key">
                  <span className="tk-label">{s.key}</span>
                  <code>{licenceKey}</code>
                  <span className="scr-key-row">
                    <button type="button" onClick={copyKey}>
                      {copied ? s.copied : s.copy}
                    </button>
                    {files?.receipt_url && (
                      <a href={files.receipt_url} target="_blank" rel="noopener">
                        {s.receipt}
                      </a>
                    )}
                  </span>
                </div>
              )}
              <p className="scr-fine">{s.change}</p>
            </div>
          )}
        </section>
      </main>

      <footer className="scr-foot">{s.foot}</footer>

      {!paid && (
        <div className={`scr-bar ${buyInView ? 'is-away' : ''}`} aria-hidden={buyInView}>
          <b>{priceText}</b>
          <a className="scr-buy" href={goHref} data-plan="single" data-price={price} data-where="bar" tabIndex={buyInView ? -1 : 0} onClick={startCheckout}>
            <span>{s.buy}</span>
          </a>
        </div>
      )}
    </div>
  );
}
