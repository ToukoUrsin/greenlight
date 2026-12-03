import { useEffect, useMemo, useRef, useState } from 'react';
import type { Business } from '../types';
import { posterImageUrl, tileVideoUrl } from '../data/live';
import { localMediaCount, localMediaUrl } from '../data/localMedia';
import { isSponsor, placeOf } from '../data/facts';
import { COPY, type Lang } from '../copy';
import '../styles/wall.css';

interface FilmWallProps {
  businesses: Business[];
  lang: Lang;
  onOpen: (slug: string) => void;
}

/**
 * Every film the studio has made, as a wall of small screens under the hero: two rows drifting in
 * opposite directions on a plane that recedes into the page. All of them are in full focus (Henri,
 * 3.12.2026 17:00), so this is for the stage build: none of these owners has seen their ad yet, and the
 * small films still carry the preview watermark with the studio's earlier name.
 *
 * A film plays only while its screen is inside the window, so the wall costs about as much as the
 * dozen or so screens that are visible. With less motion asked for, the rows stand still, scroll by
 * hand, and show stills.
 */
export function FilmWall({ businesses, lang, onOpen }: FilmWallProps) {
  const t = COPY[lang].landing;

  const films = useMemo(() => {
    const mirrored = localMediaCount() > 0;
    // Bought first, then by how strong the case for the business was, the sponsors' films last.
    const rank = (b: Business) => (b.paid ? 2000 : 0) + (isSponsor(b) ? -1000 : 0) + (b.signals?.score ?? 0);
    return businesses
      .filter((b) => b.has_preview && !b.standin)
      // With a mirror on this machine, a film that is not in it would load from the network or not at all.
      .filter((b) => !mirrored || !!localMediaUrl(b.slug, 'tile.mp4'))
      .sort((a, b) => rank(b) - rank(a));
  }, [businesses]);

  // Dealt out alternately, so both rows hold strong and weaker films alike.
  const rows = useMemo(() => [films.filter((_, i) => i % 2 === 0), films.filter((_, i) => i % 2 === 1)], [films]);

  const still = useRef(
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  if (films.length < 6) return null;

  return (
    <section className={`fw ${still.current ? 'is-still' : ''}`} aria-label={t.wallLabel}>
      <p className="fw-line">{t.wallLine(films.length)}</p>
      <div className="fw-view">
        <div className="fw-plane">
          {rows.map((row, r) => (
            <div className="fw-row" key={r}>
              <div
                className={`fw-track ${r % 2 ? 'fw-back' : ''}`}
                style={{ animationDuration: `${Math.max(row.length, 6) * 7}s` }}
              >
                {/* The row twice over, so it can drift for ever; the second copy is hidden from readers and the keyboard. */}
                {[0, 1].map((copy) =>
                  row.map((b) => (
                    <Screen
                      key={`${copy}-${b.slug}`}
                      business={b}
                      still={still.current}
                      label={t.wallOpen(b.name)}
                      hidden={copy === 1}
                      onOpen={onOpen}
                    />
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** One small screen on the wall: its still first, its film while it is inside the window. */
function Screen({
  business: b,
  still,
  label,
  hidden,
  onOpen,
}: {
  business: Business;
  still: boolean;
  label: string;
  hidden: boolean;
  onOpen: (slug: string) => void;
}) {
  const frame = useRef<HTMLButtonElement | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  const place = placeOf(b);

  useEffect(() => {
    const node = frame.current;
    if (still || !node || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => setOnScreen(entries[0]?.isIntersecting ?? false), {
      rootMargin: '60px',
    });
    io.observe(node);
    return () => io.disconnect();
  }, [still]);

  return (
    <figure className="fw-screen" aria-hidden={hidden || undefined}>
      <button type="button" ref={frame} className="fw-frame" onClick={() => onOpen(b.slug)} aria-label={label} tabIndex={hidden ? -1 : 0}>
        <img src={localMediaUrl(b.slug, 'poster-s.jpg') ?? posterImageUrl(b.slug)} alt="" loading="lazy" />
        {onScreen && <video src={tileVideoUrl(b.slug)} autoPlay loop muted playsInline preload="metadata" />}
      </button>
      <figcaption>
        <b>{b.name}</b>
        {place && <span>{place}</span>}
      </figcaption>
    </figure>
  );
}
