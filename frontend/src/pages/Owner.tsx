import { useEffect, useRef, useState } from 'react';
import type { Business } from '../types';
import { checkoutUrl, posterImageUrl, previewVideoUrl, widePreviewUrl } from '../data/live';
import { fetchOffer, type LaunchOffer } from '../data/offer';
import { rememberMine } from '../data/demo';
import { euro } from '../data/facts';
import { LIST_PRICE_EUR, STUDIO, type Lang } from '../copy';
import { track } from '../analytics';
import '../styles/ownerpage.css';

/**
 * The owner's page (Touko, 4.12.2026): their film, one price, one button. Nothing else.
 *
 * - The film plays without a watermark (the server's /api/watch stream). It is a stream only: no controls, no menu,
 *   no link to the file. The download belongs to the buyer.
 * - One price, EUR 99. An owner whose message already promised the 48 hour price still gets it (data/offer.ts
 *   returns it only for them), with its end in the reader's own time.
 * - No form on the page. A change is asked for by answering our message (mail or LinkedIn), so the page names no address.
 * - Tracking (src/analytics.ts) finds the film inside .film-frame and the buy link by its /go/ address; keep both.
 */

const WORDS = {
  en: {
    title: (name: string) => `An ad for ${name}`,
    made: 'We made you this ad.',
    buy: (price: string) => `Buy the ad · ${price}`,
    get: 'One payment. The video file is yours to run anywhere.',
    getWide: 'One payment. You get it vertical and wide, yours to run anywhere.',
    change: 'Want something changed? Just reply to our message.',
    until: (when: string) => `The price in our message holds until ${when}.`,
    sound: 'Tap for sound',
    play: 'Play the film',
    soundOff: 'Sound off',
    vertical: 'Vertical',
    wide: 'Wide',
    yours: 'It’s yours.',
    thanks: 'Thank you. Your files are below.',
    bought: 'This ad has been bought. The files are on the buyer’s own link.',
    dlVertical: 'Download vertical',
    dlWide: 'Download wide',
    key: 'Licence key',
    copy: 'Copy',
    copied: 'Copied',
    receipt: 'Receipt',
    foot: `${STUDIO.name}, ${STUDIO.place}. Payments by CREEM.`,
  },
  fi: {
    title: (name: string) => `Mainos: ${name}`,
    made: 'Teimme teille tämän mainoksen.',
    buy: (price: string) => `Osta mainos · ${price}`,
    get: 'Yksi maksu. Videotiedosto on teidän, ja sitä saa käyttää missä vain.',
    getWide: 'Yksi maksu. Saatte pysty- ja vaakaversion, ja niitä saa käyttää missä vain.',
    change: 'Haluatteko muuttaa jotain? Vastatkaa viestiimme.',
    until: (when: string) => `Viestimme hinta on voimassa ${when} asti.`,
    sound: 'Napauta, niin ääni tulee',
    play: 'Toista video',
    soundOff: 'Ääni pois',
    vertical: 'Pysty',
    wide: 'Vaaka',
    yours: 'Se on teidän.',
    thanks: 'Kiitos. Tiedostot ovat alla.',
    bought: 'Tämä mainos on ostettu. Tiedostot ovat ostajan omassa linkissä.',
    dlVertical: 'Lataa pystyversio',
    dlWide: 'Lataa vaakaversio',
    key: 'Lisenssiavain',
    copy: 'Kopioi',
    copied: 'Kopioitu',
    receipt: 'Kuitti',
    foot: `${STUDIO.name}, ${STUDIO.place}. Maksut hoitaa CREEM.`,
  },
} as const;

interface Watch {
  src: string | null;
  wide: string | null;
}

interface Bought {
  locked: boolean;
  key?: string;
  receipt?: string;
  vertical?: string;
  wide?: string;
}

async function readJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function SoundIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z" fill="currentColor" stroke="none" />
      {on ? <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" /> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}
    </svg>
  );
}

export function Owner({ business: b, lang }: { business: Business; lang: Lang }) {
  const w = WORDS[lang];
  const token = useRef(new URLSearchParams(window.location.search).get('t') || '').current;
  // undefined while the clean stream is being asked for: the frame waits rather than show the marked preview first
  const [watch, setWatch] = useState<Watch | null | undefined>(undefined);
  const [offer, setOffer] = useState<LaunchOffer | null>(null);
  const [bought, setBought] = useState<Bought | null>(null);
  const [wantWide, setWantWide] = useState(false);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [needTap, setNeedTap] = useState(false);
  const [copied, setCopied] = useState(false);
  const video = useRef<HTMLVideoElement | null>(null);
  const heard = useRef(false);
  const retried = useRef(false);

  useEffect(() => {
    let live = true;
    setWatch(undefined);
    setOffer(null);
    setBought(null);
    setWantWide(false);
    setMuted(true);
    setPlaying(false);
    heard.current = false;
    retried.current = false;
    rememberMine(b.slug);
    const slug = encodeURIComponent(b.slug);
    readJson(`/api/watch/${slug}`).then((r) => {
      if (!live) return;
      const next = r && (r.src || r.wide) ? { src: r.src || null, wide: r.wide || null } : null;
      setWatch(next);
      track('owner_page', { slug: b.slug, variant: 'film-and-button', clean_film: !!next?.src });
    });
    fetchOffer(b.slug).then((o) => live && setOffer(o));
    readJson(`/api/unlock/${slug}${token ? `?t=${encodeURIComponent(token)}` : ''}`).then((u) => {
      if (!live || !u?.paid) return;
      setBought({
        locked: !!u.locked,
        key: u.license_key || undefined,
        receipt: u.receipt_url || undefined,
        vertical: u.files?.['9:16'] || undefined,
        wide: u.files?.['16:9'] || undefined,
      });
    });
    return () => {
      live = false;
    };
  }, [b.slug, token]);

  // A forwarded link previews as their own film, and a private page stays out of search.
  useEffect(() => {
    const previous = document.title;
    document.title = b.name ? w.title(b.name) : STUDIO.name;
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
  }, [b.slug, b.name, w]);

  const paid = Boolean(b.paid) || Boolean(bought);
  const hasWide = Boolean(watch?.wide) || Boolean(b.has_wide);
  const wide = wantWide && hasWide;
  const src = watch === undefined ? undefined : wide ? watch?.wide || widePreviewUrl(b.slug) : watch?.src || previewVideoUrl(b.slug);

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
      // sound refused: play it silent, the sound pill then offers the sound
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

  const price = offer ? offer.price_eur : LIST_PRICE_EUR;
  const query = [offer ? `code=${encodeURIComponent(offer.code)}` : '', token ? `t=${encodeURIComponent(token)}` : ''].filter(Boolean).join('&');
  const goHref = checkoutUrl(b.slug) + (query ? `?${query}` : '');
  const until = offer
    ? new Date(offer.expires_at).toLocaleString(lang === 'fi' ? 'fi-FI' : undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '';

  const pickFormat = (toWide: boolean) => {
    if (toWide === wantWide) return;
    setWantWide(toWide);
    track('format_switched', { slug: b.slug, to: toWide ? 'wide' : 'vertical' });
  };

  const copyKey = () => {
    if (!bought?.key) return;
    navigator.clipboard?.writeText(bought.key);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="op">
      <header className="op-top">
        <img src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
      </header>

      <main className={`op-main ${wide ? 'is-wide' : ''}`}>
        <section className="op-stage">
          <div
            className={`film-frame op-film ${wide ? 'wide' : ''} ${playing ? 'is-playing' : ''} ${needTap ? 'need-tap' : ''}`}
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
                aria-label={w.title(b.name)}
                onPlaying={() => setPlaying(true)}
                onError={onFilmError}
              />
            )}
            {needTap && (
              <span className="op-play" role="button" aria-label={w.play}>
                <svg viewBox="0 0 24 24" width="38" height="38" aria-hidden>
                  <path d="M8.5 5.2v13.6L19.5 12z" fill="currentColor" />
                </svg>
              </span>
            )}
            {playing && muted && !needTap && (
              <span className="op-sound">
                <SoundIcon on />
                {w.sound}
              </span>
            )}
            {playing && !muted && (
              <span className="op-mute" role="img" aria-label={w.soundOff}>
                <SoundIcon on={false} />
              </span>
            )}
          </div>
          {hasWide && (
            <div className="op-fmt" role="group">
              <button type="button" aria-pressed={!wide} onClick={() => pickFormat(false)}>
                {w.vertical}
              </button>
              <button type="button" aria-pressed={wide} onClick={() => pickFormat(true)}>
                {w.wide}
              </button>
            </div>
          )}
        </section>

        <section className="op-side">
          <h1>{b.name}</h1>
          {!paid && (
            <>
              <p className="op-made">{w.made}</p>
              <a className="op-buy" href={goHref} data-plan="single" data-price={price}>
                {w.buy(euro(price, lang))}
              </a>
              {offer && <p className="op-until">{w.until(until)}</p>}
              <p className="op-note">{hasWide ? w.getWide : w.get}</p>
              <p className="op-note">{w.change}</p>
            </>
          )}
          {paid && bought && !bought.locked && (
            <>
              <p className="op-made">
                <b>{w.yours}</b> {w.thanks}
              </p>
              {bought.vertical && (
                <a className="op-buy" href={bought.vertical} download={`${b.slug}-1080x1920.mp4`}>
                  {w.dlVertical}
                </a>
              )}
              {bought.wide && (
                <a className="op-line-btn" href={bought.wide} download={`${b.slug}-1920x1080.mp4`}>
                  {w.dlWide}
                </a>
              )}
              {bought.key && (
                <p className="op-key">
                  <span>{w.key}</span>
                  <code>{bought.key}</code>
                  <button type="button" onClick={copyKey}>
                    {copied ? w.copied : w.copy}
                  </button>
                </p>
              )}
              {bought.receipt && (
                <p className="op-note">
                  <a href={bought.receipt} target="_blank" rel="noopener">
                    {w.receipt}
                  </a>
                </p>
              )}
            </>
          )}
          {paid && (!bought || bought.locked) && <p className="op-made">{w.bought}</p>}
        </section>
      </main>

      <footer className="op-foot">{w.foot}</footer>
    </div>
  );
}
