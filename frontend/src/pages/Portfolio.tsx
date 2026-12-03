import { useEffect, useMemo, useRef, useState } from 'react';
import type { Business } from '../types';
import { posterImageUrl, previewVideoUrl, tileVideoUrl } from '../data/live';
import { localMediaUrl } from '../data/localMedia';
import { isSponsor, placeOf, tradeOf } from '../data/facts';
import { COPY, STUDIO, type Lang } from '../copy';

interface PortfolioProps {
  businesses: Business[];
  lang: Lang;
  onLang: (lang: Lang) => void;
  onHome: () => void;
}

/**
 * Our work (/work): every ad the studio has made, one tile per business, to scroll through.
 * A tile plays silently while it is on screen; a tap opens the film with sound. A bought ad
 * plays clean, the others play as previews. Nothing here opens an owner's private page.
 */
export function Portfolio({ businesses, lang, onLang, onHome }: PortfolioProps) {
  const t = COPY[lang].portfolio;
  const [open, setOpen] = useState<Business | null>(null);

  // Bought first, then the local shops by how strong the case for them was, software companies last.
  const films = useMemo(() => {
    const rank = (b: Business) => (b.paid ? 2000 : 0) + (isSponsor(b) ? -1000 : 0) + (b.signals?.score ?? 0);
    return businesses.filter((b) => b.has_preview && !b.standin).sort((a, b) => rank(b) - rank(a));
  }, [businesses]);

  useEffect(() => {
    document.title = `${t.sentence} · ${STUDIO.name}`;
  }, [t.sentence]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="page" lang={lang}>
      <header className="top">
        <button type="button" className="mark" onClick={onHome}>
          <img className="logo" src="/brand/tomorrow-studio-logo-ink.svg" alt={STUDIO.name} />
        </button>
        <span className="top-r">
          <button type="button" className="link" onClick={() => onLang(lang === 'fi' ? 'en' : 'fi')}>
            {COPY[lang].switchTo}
          </button>
        </span>
      </header>

      <section className="pf-head">
        <h1>{t.sentence}</h1>
        <p className="sub">{t.sub}</p>
      </section>

      <section className="pf-grid">
        {films.map((b) => (
          <button type="button" key={b.slug} className="pf-item" onClick={() => setOpen(b)} aria-label={t.watch(b.name)}>
            <Thumb business={b} />
            <span className="pf-cap">
              <b>{b.name}</b>
              <span>
                {b.paid && (
                  <span className="bought">
                    <i className="dot" />
                    {t.bought}
                  </span>
                )}
                {[placeOf(b), isSponsor(b) ? '' : tradeOf(b, lang)].filter(Boolean).join(' · ')}
              </span>
            </span>
          </button>
        ))}
      </section>

      <section className="pf-steps">
        {t.steps.map(([title, body]) => (
          <div key={title}>
            <h2>{title}</h2>
            <p>{body}</p>
          </div>
        ))}
      </section>

      {open && (
        <div className="pf-view" role="dialog" aria-modal="true" aria-label={open.name} onClick={() => setOpen(null)}>
          <div className="pf-view-in" onClick={(e) => e.stopPropagation()}>
            <video
              key={open.slug}
              src={(open.paid && localMediaUrl(open.slug, 'final.mp4')) || previewVideoUrl(open.slug)}
              poster={posterImageUrl(open.slug)}
              autoPlay
              loop
              controls
              playsInline
            />
            <p className="pf-view-cap">
              <b>{open.name}</b>
              <button type="button" className="link" onClick={() => setOpen(null)}>
                {t.close}
              </button>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/** A film in the grid. It plays only while it is on screen, so 38 of them do not decode at once. */
function Thumb({ business: b }: { business: Business }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [onScreen, setOnScreen] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setOnScreen(true);
      return;
    }
    const io = new IntersectionObserver((entries) => setOnScreen(entries[0]?.isIntersecting ?? false), {
      rootMargin: '160px',
    });
    io.observe(node);
    return () => io.disconnect();
  }, []);

  return (
    <span className="thumb" ref={ref}>
      <img src={posterImageUrl(b.slug)} alt="" loading="lazy" />
      {onScreen && (
        <video src={tileVideoUrl(b.slug)} autoPlay loop muted playsInline preload="metadata" aria-label={b.name} />
      )}
    </span>
  );
}
