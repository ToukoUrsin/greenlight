import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Business } from '../types';
import { previewVideoUrl } from '../data/live';
import { localMediaUrl } from '../data/localMedia';
import { placeOf } from '../data/facts';
import { COPY, STUDIO, type Lang } from '../copy';
import { GreenlightHero } from '../components/GreenlightHero';
import { FilmWall } from '../components/FilmWall';
import '../styles/landing.css';

export interface LandingProps {
  businesses: Business[];
  lang: Lang;
  onLang: (lang: Lang) => void;
  onOpenLetter: (slug: string) => void;
  /** The door for an owner: the sign-in page. */
  onSignIn: () => void;
  /** Our work: every ad the studio has made (/work). */
  onWork: () => void;
  /** The page this browser last opened as its owner, when there is one. */
  mine: Business | null;
}

// The landing page shows only films an owner has given the green light to, and shows them clean.
// Unbought films are private to their owners, so they are not here.
const FILMS = ['kaffaroastery', 'kakkugalleria'];
// The business the live demo is about (world/public/data/show.json heroAd): the owner's page shown at
// phone size is theirs, so the site and the pitch screen show the same business. Like the sign-in page's
// demo owners (data/demo.ts) it has not seen its ad: fine for the stage build, not for anything public.
const HERO = 'swmsweets';
const EXAMPLE = HERO;

/**
 * The first door. Nobody finds us by searching: we find them. So whoever lands here usually holds our
 * letter already and asks who we are and what the catch is. The page answers in the order an owner
 * doubts: what this is, whether the work is any good, what the catch is, how it works, what the page
 * they got is, what it costs, and how to ask for one. Green means an owner said yes, and nothing else.
 */
export function Landing({ businesses, lang, onLang, onOpenLetter, onSignIn, onWork, mine }: LandingProps) {
  const t = COPY[lang].landing;
  const s = COPY[lang].signin;
  // An owner who has been to their page gets the way back; everyone else gets the door.
  const door = mine ? () => onOpenLetter(mine.slug) : onSignIn;
  const doorLabel = mine ? s.navMine : s.nav;
  const films = FILMS.map((slug) => businesses.find((b) => b.slug === slug)).filter(
    (b): b is Business => !!b && b.has_preview && !!b.paid
  );
  const hasExample = businesses.some((b) => b.slug === EXAMPLE && b.has_preview);
  // The one film in the hero, which the visitor can give the green light to (components/GreenlightHero.tsx).
  // It is the demo's hero once its clean film is on this machine, because giving the green light has to
  // reveal a real clean film. Until then it is the first bought film, whose clean copy is here.
  const heroSlug = localMediaUrl(HERO, 'final.mp4') ? HERO : FILMS[0];
  const heroFilm = businesses.find((b) => b.slug === heroSlug && b.has_preview) || null;

  useEffect(() => {
    document.title = t.title;
  }, [t.title]);

  // A link from an owner's page ("tell another owner") lands on the order form.
  useEffect(() => {
    if (window.location.hash === '#order') document.getElementById('order')?.scrollIntoView({ block: 'start' });
  }, []);

  const toOrder = () => document.getElementById('order')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const toHow = () => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="ld" lang={lang}>
      <header className="ld-top">
        <span className="ld-mark">
          <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </span>
        <nav className="ld-nav">
          <button type="button" className="ld-navlink ld-wide" onClick={onWork}>
            {t.navFilms}
          </button>
          <button type="button" className="ld-navlink ld-wide" onClick={toHow}>
            {t.navWork}
          </button>
          <button type="button" className="ld-navlink ld-wide" onClick={() => onLang(lang === 'fi' ? 'en' : 'fi')}>
            {COPY[lang].switchTo}
          </button>
          <button type="button" className="ld-navlink" onClick={door}>
            {doorLabel}
          </button>
          <button type="button" className="ld-btn ld-btn-s" onClick={toOrder}>
            {t.ctaShort}
          </button>
        </nav>
      </header>

      <main>
        <section className={`ld-hero ${heroFilm ? 'has-gh' : ''}`}>
          <div className="ld-hero-text">
            <h1>
              {t.headline}
              <br />
              {t.headline2}
            </h1>
            <p className="ld-lead">{t.why}</p>
            <div className="ld-actions">
              <button type="button" className="ld-btn" onClick={toOrder}>
                {t.cta}
              </button>
              <button type="button" className="ld-textlink" onClick={onWork}>
                {t.seeWork} <span aria-hidden>→</span>
              </button>
              <button type="button" className="ld-textlink" onClick={onSignIn}>
                {t.seeOwnerPage} <span aria-hidden>→</span>
              </button>
            </div>
            <p className="ld-note">{t.heroNote}</p>
          </div>

          {heroFilm ? (
            <GreenlightHero business={heroFilm} lang={lang} />
          ) : (
            <div className={`ld-films ld-films-${films.length}`}>
              {films.map((b, i) => (
                <HeroFilm key={b.slug} business={b} lang={lang} primary={i === 0} />
              ))}
            </div>
          )}
        </section>

        <FilmWall businesses={businesses} lang={lang} onOpen={onOpenLetter} />

        <section className="ld-band">
          <div className="ld-wrap">
            <p className="ld-statement">
              {t.statement.map((line, i) => (
                <span key={line} className={i === t.statement.length - 1 ? 'ld-yes' : undefined}>
                  {line}{' '}
                </span>
              ))}
            </p>
            <p className="ld-statement-note">{t.statementNote}</p>
          </div>
        </section>

        <section className="ld-section" id="how">
          <div className="ld-wrap">
            <h2>{t.howTitle}</h2>
            <ol className="ld-steps">
              {t.steps.map((step, i) => (
                <li key={step.title}>
                  <span className="ld-num" aria-hidden>
                    {i + 1}
                  </span>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {hasExample && (
          <section className="ld-section ld-owner">
            <div className="ld-wrap ld-owner-grid">
              <div className="ld-owner-text">
                <h2>{t.ownerTitle}</h2>
                <p className="ld-lead">{t.ownerText}</p>
                <ul className="ld-points">
                  {t.ownerPoints.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <button type="button" className="ld-btn ld-btn-line" onClick={onSignIn}>
                  {t.ownerOpen}
                </button>
              </div>
              <OwnerPagePreview slug={EXAMPLE} title={t.ownerTitle} />
            </div>
          </section>
        )}

        <section className="ld-section ld-price">
          <div className="ld-wrap ld-price-grid">
            <div>
              <h2>{t.priceTitle}</h2>
              <p className="ld-amount">
                {t.price.replace(' ', ' ')}
                <span>{t.priceNote}</span>
              </p>
            </div>
            <div>
              <h3>{t.getTitle}</h3>
              <ul className="ld-points">
                {t.get.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="ld-section">
          <div className="ld-wrap">
            <h2>{t.faqTitle}</h2>
            <dl className="ld-faq">
              {t.faq.map((item) => (
                <div key={item.q}>
                  <dt>{item.q}</dt>
                  <dd>{item.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="ld-band ld-order" id="order">
          <div className="ld-wrap ld-order-grid">
            <div>
              <h2>{t.orderTitle}</h2>
              <p className="ld-lead">{t.orderLine}</p>
            </div>
            <OrderForm lang={lang} />
          </div>
        </section>
      </main>

      <footer className="ld-foot">
        <div className="ld-wrap ld-foot-grid">
          <div>
            <span className="ld-mark">
              <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
            </span>
            <p>{t.footerPlace}</p>
          </div>
          <div className="ld-foot-links">
            <button type="button" className="ld-navlink" onClick={door}>
              {doorLabel}
            </button>
            <button type="button" className="ld-navlink" onClick={() => onLang(lang === 'fi' ? 'en' : 'fi')}>
              {COPY[lang].switchTo}
            </button>
          </div>
          <p className="ld-foot-note">{t.noCookies}</p>
        </div>
      </footer>
    </div>
  );
}

/** One greenlit film, clean, playing silently while on screen. A tap turns its sound on or off. */
function HeroFilm({ business: b, lang, primary }: { business: Business; lang: Lang; primary: boolean }) {
  const t = COPY[lang].landing;
  const video = useRef<HTMLVideoElement | null>(null);
  const [muted, setMuted] = useState(true);
  const src = localMediaUrl(b.slug, 'final.mp4') || previewVideoUrl(b.slug);
  const place = placeOf(b);

  useEffect(() => {
    const node = video.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) node.play().catch(() => {});
        else node.pause();
      },
      { threshold: 0.25 }
    );
    io.observe(node);
    return () => io.disconnect();
  }, []);

  const toggle = () => {
    const node = video.current;
    if (!node) return;
    node.muted = !muted;
    setMuted(!muted);
    node.play().catch(() => {});
  };

  return (
    <figure className={`ld-film ${primary ? 'ld-film-a' : 'ld-film-b'}`}>
      <button type="button" className="ld-frame" onClick={toggle} aria-label={t.sound(b.name)}>
        <video ref={video} src={src} muted loop playsInline autoPlay preload="auto" />
        <span className="ld-sound">{muted ? t.tapForSound : t.soundOn}</span>
      </button>
      <figcaption>
        <strong>{b.name}</strong>
        {place && <span>{place}</span>}
        <span className="ld-green">
          <i />
          {t.greenlit}
          {b.paid?.test && <em>{t.testPayment}</em>}
        </span>
      </figcaption>
    </figure>
  );
}

/** The real owner's page, live, at phone size. It loads only when it scrolls into view. */
function OwnerPagePreview({ slug, title }: { slug: string; title: string }) {
  const holder = useRef<HTMLDivElement | null>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const node = holder.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setShow(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setShow(true);
          io.disconnect();
        }
      },
      { rootMargin: '300px' }
    );
    io.observe(node);
    return () => io.disconnect();
  }, []);

  return (
    <div className="ld-phone" ref={holder}>
      {show && <iframe src={`/v/${encodeURIComponent(slug)}`} title={title} loading="lazy" />}
    </div>
  );
}

/** The one thing a visitor can fill in. It never pretends: a request that did not go through says so. */
function OrderForm({ lang }: { lang: Lang }) {
  const t = COPY[lang].landing;
  const [url, setUrl] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [problem, setProblem] = useState<'url' | 'email' | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const site = url.trim();
    const contact = email.trim();
    if (!/^(https?:\/\/)?[^\s/@]+\.[a-z]{2,}(\/\S*)?$/i.test(site)) return setProblem('url');
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(contact)) return setProblem('email');
    setProblem(null);
    setState('sending');
    try {
      const res = await fetch('/sheets/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: site, contact, note: note.trim() }),
      });
      const body = res.ok ? await res.json().catch(() => null) : null;
      setState(body && body.ok ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  };

  if (state === 'sent') {
    return (
      <div className="ld-form ld-thanks" role="status">
        <p>{t.orderThanks(email.trim())}</p>
      </div>
    );
  }

  return (
    <form className="ld-form" onSubmit={submit} noValidate>
      <label>
        <span>{t.orderUrl}</span>
        <input type="text" inputMode="url" autoComplete="url" placeholder="kahvila.fi" value={url} onChange={(e) => setUrl(e.target.value)} aria-invalid={problem === 'url'} />
        {problem === 'url' && <em>{t.orderBadUrl}</em>}
      </label>
      <label>
        <span>{t.orderEmail}</span>
        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={problem === 'email'} />
        {problem === 'email' && <em>{t.orderBadEmail}</em>}
      </label>
      <label>
        <span>{t.orderNote}</span>
        <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="submit" className="ld-btn ld-btn-full" disabled={state === 'sending'}>
        {state === 'sending' ? t.orderSending : t.orderButton}
      </button>
      {state === 'failed' && (
        <p className="ld-failed" role="alert">
          {t.orderFailed}
        </p>
      )}
    </form>
  );
}
