import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Business } from '../types';
import { posterImageUrl, previewVideoUrl, tileVideoUrl } from '../data/live';
import { localMediaUrl } from '../data/localMedia';
import { filmSeconds, hostOf, isSponsor, placeOf } from '../data/facts';
import { COPY, STUDIO, type Lang } from '../copy';
import { GreenlightHero } from '../components/GreenlightHero';
import { LogoAnimation } from '../components/LogoAnimation';
import { takeUrl, tryLine } from '../data/sheet';
import '../styles/landing.css';
import '../styles/matinee-fonts.css';
import '../styles/landing-matinee.css';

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
// How many films drift past in the row under the opening.
const ROW_FILMS = 16;
// The film a visitor can direct: one whose end card can be re-cut on this machine (recut/endcards.json).
const DIRECT = 'kaffaroastery';
// The longest last line an end card takes (contracts/sheet.ts LIMITS.closing).
const LINE_MAX = 40;

/**
 * The hue of a business's own colour, as a clear mid-tone the page can be washed with. A brand colour that
 * is near white, black or grey has no hue to speak of and gives nothing; a very dark or very pale one keeps
 * its hue and is brought to the same lightness as the others, so the wash never turns muddy.
 */
function tintOf(b: Business): string {
  for (const hex of [b.brand_primary, b.brand_accent]) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) continue;
    const n = parseInt(m[1], 16);
    const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const max = Math.max(r, g, bl);
    const min = Math.min(r, g, bl);
    if (max < 50 || (max - min) / max < 0.3) continue;
    const d = max - min;
    const hue = max === r ? ((g - bl) / d + 6) % 6 : max === g ? (bl - r) / d + 2 : (r - g) / d + 4;
    return `hsl(${Math.round(hue * 60)} 72% 56%)`;
  }
  return '';
}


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
  // The worked example: the same business, with what was read about it. Two of its real reviews, the shorter ones first.
  const example = businesses.find((b) => b.slug === EXAMPLE && b.has_preview) || null;
  const exampleReviews = [...(example?.reviews || [])].sort((a, b) => a.quote.length - b.quote.length).slice(0, 2);
  const exampleSeconds = example ? filmSeconds(example) : null;
  const quote = (text: string) => (lang === 'fi' ? `”${text}”` : `“${text}”`);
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

  // The page reacts to the work: the opening takes a soft tint from the film passing the middle of the row,
  // or from the one under the pointer. A film with no colour of its own leaves the tint where it was.
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const page = root.current;
    if (!page) return;
    const paint = (el: Element | null) => {
      const tint = (el?.closest('[data-tint]') as HTMLElement | null)?.dataset.tint;
      if (tint) page.style.setProperty('--tint', tint);
    };
    const look = () => {
      const view = page.querySelector('.ld-row-view');
      if (!view) return;
      const box = view.getBoundingClientRect();
      if (box.bottom < 0 || box.top > window.innerHeight) return;
      paint(document.elementFromPoint(box.left + box.width / 2, Math.min(window.innerHeight - 4, box.top + 48)));
    };
    const over = (e: Event) => paint(e.target as Element);
    look();
    const timer = window.setInterval(look, 1400);
    const row = page.querySelector('.ld-row-view');
    row?.addEventListener('pointerover', over);
    return () => {
      window.clearInterval(timer);
      row?.removeEventListener('pointerover', over);
    };
  }, [businesses.length]);

  const directFilm = businesses.find((b) => b.slug === DIRECT && b.has_preview) || null;
  const toOrder = () => document.getElementById('order')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const toHow = () => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="ld" lang={lang} ref={root}>
      <header className="ld-top ld-top-bare">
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
        {/* 1. The opening: the studio's own wordmark, what it does in two lines, one button; and under it the work,
            many small films in their own tall shape, drifting past. */}
        <section className="ld-open2">
          <div className="ld-wrap ld-open2-text">
            <LogoAnimation className="ld-open2-logo" />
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
              <button type="button" className="ld-textlink" onClick={onSignIn}>
                {t.seeOwnerPage} <span aria-hidden>→</span>
              </button>
            </div>
            <p className="ld-note">{t.heroNote}</p>
          </div>
          <FilmRow businesses={businesses} lang={lang} onAll={onWork} />
        </section>

        {/* 2. The thing only this studio's page can do: the visitor changes a film's last line and watches it come back. */}
        {directFilm && <DirectIt business={directFilm} lang={lang} />}

        {/* 3. The promise, said once. */}
        <section className="ld-band ld-promise">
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
            {example && <p className="ld-case-sub">{t.caseSub(example.name, [placeOf(example), example.city].filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).join(', '))}</p>}
            <ol className={`ld-case ${example ? '' : 'is-plain'}`}>
              {t.steps.map((step, i) => (
                <li key={step.title}>
                  {/* What was read: the business's own headline and two real reviews, each with its source. */}
                  {example && i === 0 && (
                    <div className="ld-case-vis ld-clip">
                      {example.headline && (
                        <>
                          <p className="ld-clip-label">{t.caseOwn(hostOf(example.url))}</p>
                          <p className="ld-clip-own">{quote(example.headline)}</p>
                        </>
                      )}
                      {exampleReviews.length > 0 && <p className="ld-clip-label">{t.caseReviews}</p>}
                      {exampleReviews.map((r) => (
                        <blockquote key={r.quote}>
                          {quote(r.quote)}
                          <cite>{[r.author, r.source].filter(Boolean).join(', ')}</cite>
                        </blockquote>
                      ))}
                    </div>
                  )}
                  {/* The film that came of it. */}
                  {example && i === 1 && (
                    <div className="ld-case-vis ld-case-film">
                      <figure>
                        <video src={tileVideoUrl(example.slug)} poster={posterImageUrl(example.slug)} autoPlay muted loop playsInline preload="metadata" aria-label={example.name} />
                        {exampleSeconds && <figcaption>{t.caseFilm(String(Math.round(exampleSeconds)))}</figcaption>}
                      </figure>
                    </div>
                  )}
                  {/* The page its owner gets, live. */}
                  {example && i === 2 && (
                    <div className="ld-case-vis ld-case-page">
                      <OwnerPagePreview slug={EXAMPLE} title={t.ownerTitle} />
                    </div>
                  )}
                  <span className="ld-num" aria-hidden>
                    {i + 1}
                  </span>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                  {example && i === 2 && (
                    <button type="button" className="ld-textlink ld-case-open" onClick={onSignIn}>
                      {t.ownerOpen} <span aria-hidden>→</span>
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 5. Buying it: the one button, tried on a real film, with the price and what comes with it beside it. */}
        <section className="ld-section ld-buy" id="price">
          <div className="ld-wrap ld-buy-grid">
            {heroFilm && (
              <div className="ld-buy-film">
                <GreenlightHero business={heroFilm} lang={lang} />
              </div>
            )}
            <div className="ld-buy-text">
              <h2>{t.buyTitle}</h2>
              <p className="ld-amount">
                {t.price.replace(' ', ' ')}
                <span>{t.priceNote}</span>
              </p>
              <ol className="ld-buy-steps">
                {t.next.map((line, i) => (
                  <li key={line}>
                    <b aria-hidden>{i + 1}</b>
                    <span>{line}</span>
                  </li>
                ))}
              </ol>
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
          <p className="ld-foot-note">
            {t.footerLine}
          </p>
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

/**
 * Direct it yourself. The visitor writes a new last line for one film; the cutting service puts it on the
 * film's end card and the film comes back, starting just before the ending so their words are on screen
 * within two seconds. It is what an owner does on their own page. Nothing written here is kept: the
 * service cuts the take and stores no revision (sheets/server.ts, POST /sheets/try/:slug).
 */
function DirectIt({ business: b, lang }: { business: Business; lang: Lang }) {
  const t = COPY[lang].landing;
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'cutting' | 'ready' | 'problem'>('idle');
  const [take, setTake] = useState<{ url: string; seconds: number; at: number | null; line: string } | null>(null);
  const [problem, setProblem] = useState('');
  const [muted, setMuted] = useState(true);
  const video = useRef<HTMLVideoElement | null>(null);
  const src = take ? takeUrl(take.url) : previewVideoUrl(b.slug);
  const place = placeOf(b);

  useEffect(() => {
    if (video.current) video.current.muted = muted;
  }, [muted, src]);

  // A new take starts shortly before its end card; the first film just plays from the top.
  const toEnding = () => {
    const v = video.current;
    if (!v) return;
    if (take?.at) v.currentTime = Math.max(0, take.at - 1.6);
    v.play().catch(() => {});
  };

  const cut = async (line: string) => {
    const words = line.replace(/\s+/g, ' ').trim();
    if (!words || state === 'cutting') return;
    setText(words);
    setState('cutting');
    setProblem('');
    const out = await tryLine(b.slug, words);
    if (!out) {
      setProblem(t.directDown);
      setState('problem');
    } else if (out.status === 'ready') {
      setTake(out);
      setState('ready');
      // On a phone the film stands above the field: bring it back into view, or the visitor misses their own words.
      const box = video.current?.getBoundingClientRect();
      if (box && (box.top < 0 || box.bottom > window.innerHeight)) video.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else {
      setProblem(/characters|too long/i.test(out.why) ? t.directTooLong : t.directFailed);
      setState('problem');
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    cut(text);
  };

  return (
    <section className="ld-section ld-direct" id="direct">
      <div className="ld-wrap ld-direct-grid">
        <figure className="ld-direct-film">
          <button
            type="button"
            className="ld-direct-frame"
            onClick={() => {
              setMuted((m) => !m);
              video.current?.play().catch(() => {});
            }}
            aria-label={t.sound(b.name)}
          >
            <video key={src} ref={video} src={src} poster={posterImageUrl(b.slug)} autoPlay muted loop playsInline preload="auto" onLoadedMetadata={toEnding} />
            <span className="ld-direct-sound">{muted ? t.tapForSound : t.soundOn}</span>
            {state === 'cutting' && <span className="ld-direct-busy">{t.directCutting}</span>}
          </button>
          <figcaption>
            <b>{b.name}</b>
            {place && <span>{place}</span>}
          </figcaption>
        </figure>

        <div className="ld-direct-text">
          <h2>{t.directTitle}</h2>
          <p className="ld-lead">{t.directText}</p>
          <form onSubmit={submit}>
            <label>
              <span>{t.directLabel}</span>
              <span className="ld-direct-field">
                <input type="text" value={text} maxLength={LINE_MAX} placeholder={t.directPlaceholder} onChange={(e) => setText(e.target.value)} autoComplete="off" />
                <i aria-hidden>
                  {text.length} / {LINE_MAX}
                </i>
              </span>
            </label>
            <button type="submit" className="ld-btn" disabled={state === 'cutting' || !text.trim()}>
              {state === 'cutting' ? t.directCutting : t.directCut}
            </button>
          </form>
          <p className="ld-direct-try">
            {t.directOr}{' '}
            {t.directTry.map((line) => (
              <button type="button" key={line} className="ld-direct-chip" onClick={() => cut(line)} disabled={state === 'cutting'}>
                {line}
              </button>
            ))}
          </p>
          <p className="ld-direct-says" role="status">
            {state === 'ready' && take && (
              <>
                {take.seconds > 0 ? t.directReady(String(take.seconds).replace('.', lang === 'fi' ? ',' : '.')) : t.directAgain}{' '}
                <button type="button" className="ld-navlink" onClick={toEnding}>
                  {t.directReplay}
                </button>
              </>
            )}
            {state === 'problem' && problem}
          </p>
          <p className="ld-note">{t.directNote}</p>
        </div>
      </div>
    </section>
  );
}

/** One film on the sheet: its poster, and the small silent film while it is on screen. */
function SheetFilm({ business: b }: { business: Business }) {
  const holder = useRef<HTMLDivElement | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const node = holder.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setOnScreen(true);
      return;
    }
    const io = new IntersectionObserver((entries) => setOnScreen(entries[0]?.isIntersecting ?? false), { rootMargin: '120px' });
    io.observe(node);
    return () => io.disconnect();
  }, []);
  return (
    <figure className="ld-sheet-film" data-tint={tintOf(b) || undefined}>
      <div className="ld-sheet-frame" ref={holder}>
        <img src={posterImageUrl(b.slug)} alt="" loading="lazy" />
        {onScreen && <video src={tileVideoUrl(b.slug)} autoPlay muted loop playsInline preload="metadata" aria-label={b.name} />}
      </div>
      <figcaption>
        <b>{b.name}</b>
        <span>{placeOf(b)}</span>
      </figcaption>
    </figure>
  );
}

/**
 * The work, as a row of small films drifting slowly past: each in the tall shape it was made in, each with
 * the business it was made for under it. The demo's business first, then the bought ones, then by how strong
 * the case for an ad was; the sponsors' ads last. The row is written out twice so it can loop without a seam;
 * the second copy is hidden from screen readers. It stops while the pointer is on it, and does not move at
 * all for a visitor who asked their device for less motion (they scroll it sideways).
 */
function FilmRow({ businesses, lang, onAll }: { businesses: Business[]; lang: Lang; onAll: () => void }) {
  const t = COPY[lang].landing;
  const all = businesses
    .filter((b) => b.has_preview && !b.standin && !b.slug.startsWith('_'))
    .sort((a, b) => {
      const rank = (x: Business) => (x.slug === HERO ? 5000 : 0) + (x.paid ? 2000 : 0) + (isSponsor(x) ? -1000 : 0) + (x.signals?.score ?? 0);
      return rank(b) - rank(a);
    });
  if (all.length === 0) return null;
  const films = all.slice(0, ROW_FILMS);
  return (
    <div className="ld-row">
      <div className="ld-row-view">
        <div className="ld-row-track" style={{ animationDuration: `${films.length * 5}s` }}>
          {films.map((b) => (
            <SheetFilm key={b.slug} business={b} />
          ))}
          <div className="ld-row-again" aria-hidden>
            {films.map((b) => (
              <SheetFilm key={b.slug} business={b} />
            ))}
          </div>
        </div>
      </div>
      <div className="ld-wrap ld-row-cap">
        <p>{t.sheetLine(all.length)}</p>
        <button type="button" className="ld-textlink" onClick={onAll}>
          {t.seeWork} <span aria-hidden>→</span>
        </button>
      </div>
    </div>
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
