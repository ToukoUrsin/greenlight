import { useEffect, useRef, useState } from 'react';
import type { Business } from '../types';
import { localMediaUrl } from '../data/localMedia';
import { placeOf } from '../data/facts';
import { COPY, type Lang } from '../copy';
import { Film } from './Film';
import '../styles/hero.css';

/**
 * The landing page's one moment: the visitor gives the green light themselves.
 *
 * One film stands large and slightly turned, with its watermark, as an owner first sees it. One green
 * button. Pressing it does what a purchase does on the owner's page: the green line crosses the film,
 * the watermark is gone, the sound comes up, and the film turns to face you. It is labelled as a
 * demonstration and nothing is bought; "show me again" puts the watermark back.
 *
 * It needs the film's clean copy on this machine. Without one there is nothing true to reveal, so the
 * film just plays and no button is offered.
 */
export function GreenlightHero({ business: b, lang }: { business: Business; lang: Lang }) {
  const t = COPY[lang].landing;
  const clean = localMediaUrl(b.slug, 'final.mp4');
  const [lit, setLit] = useState(false);
  const [wiping, setWiping] = useState(false);
  const [muted, setMuted] = useState(true);
  const root = useRef<HTMLDivElement | null>(null);
  const tilt = useRef<HTMLDivElement | null>(null);
  const wipeTimer = useRef(0);
  const place = placeOf(b);

  // The film leans toward the pointer. Only with a mouse, and never when less motion is asked for.
  useEffect(() => {
    const node = tilt.current;
    const stage = root.current;
    if (!node || !stage || typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    let x = 0;
    let y = 0;
    const apply = () => {
      frame = 0;
      node.style.setProperty('--px', x.toFixed(3));
      node.style.setProperty('--py', y.toFixed(3));
    };
    const onMove = (e: PointerEvent) => {
      const r = stage.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;
      // -1 to 1 across the window, measured from the film's centre.
      x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2)));
      y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2)));
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => () => window.clearTimeout(wipeTimer.current), []);

  // Films off screen do not play.
  useEffect(() => {
    const stage = root.current;
    if (!stage || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const on = entries[0]?.isIntersecting ?? true;
        stage.querySelectorAll('video').forEach((v) => {
          if (on) v.play().catch(() => {});
          else v.pause();
        });
      },
      { threshold: 0.15 }
    );
    io.observe(stage);
    return () => io.disconnect();
  }, []);

  const greenlight = () => {
    if (lit) return;
    // The press is the gesture that lets the sound start.
    root.current?.querySelectorAll('video').forEach((v) => v.play().catch(() => {}));
    setMuted(false);
    setLit(true);
    setWiping(true);
    window.clearTimeout(wipeTimer.current);
    wipeTimer.current = window.setTimeout(() => setWiping(false), 1250);
  };

  const again = () => {
    window.clearTimeout(wipeTimer.current);
    setWiping(false);
    setLit(false);
  };

  return (
    <div className={`gh ${lit ? 'is-lit' : ''} ${wiping ? 'is-wiping' : ''}`} ref={root}>
      <div className="gh-stage">
        <span className="gh-glow" aria-hidden />
        <div className="gh-tilt" ref={tilt}>
          <div className={`film-wrap ${wiping ? 'wiping' : ''}`}>
            <Film
              slug={b.slug}
              muted={muted}
              onToggleSound={() => setMuted((m) => !m)}
              cleanSrc={clean || undefined}
              paid={lit}
              wiping={wiping}
              onPaper
            />
            <div className="sweep-clip">
              <i className="sweep" />
              <i className="gh-sheen" />
            </div>
            <span className="gh-sound">{muted ? t.tapForSound : t.soundOn}</span>
          </div>

          {clean &&
            (lit ? (
              <span className="gh-yes" role="status">
                <i />
                {t.tryLit}
              </span>
            ) : (
              <button type="button" className="gh-go" onClick={greenlight}>
                {t.tryIt}
              </button>
            ))}
        </div>
      </div>

      <div className="gh-cap">
        <p className="gh-who">
          <strong>{b.name}</strong>
          {place && <span>{place}</span>}
        </p>
        {clean &&
          (lit ? (
            <p className="gh-note">
              {t.tryLitNote}{' '}
              <button type="button" className="gh-again" onClick={again}>
                {t.tryAgain}
              </button>
            </p>
          ) : (
            <p className="gh-note">{t.tryNote}</p>
          ))}
      </div>
    </div>
  );
}
