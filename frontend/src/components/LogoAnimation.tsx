import type { CSSProperties } from 'react';
import { useEffect } from 'react';
import { LOGO_GLYPHS, LOGO_VIEWBOX } from './logoGlyphs';
import '../styles/logo.css';

type Props = {
  /** Fill colour of the letters. Defaults to currentColor, so it follows the text colour. */
  color?: string;
  /** Keep a gentle wave going after the intro. */
  idle?: boolean;
  /** Seconds before the first letter moves. */
  delay?: number;
  /** Multiplies the speed of the whole animation (2 = twice as fast). */
  speed?: number;
  /** Called once the intro has settled (the i-dot has landed). */
  onDone?: () => void;
  className?: string;
  style?: CSSProperties;
};

// Per-glyph stagger and line gap, in seconds at speed 1. Keep in step with logo.css.
const STEP = 0.07;
const LINE_GAP = 0.12;
const POP = 0.9;
const DOT = 0.75;

/**
 * The Tomorrows Studio wordmark, animated: the letters bounce up one after another with squash and stretch,
 * "Studio" follows "Tomorrows", and the dot of the i drops in last. To replay, change the component's `key`.
 * With prefers-reduced-motion the logo shows at once, without movement.
 */
export function LogoAnimation({ color = 'currentColor', idle = false, delay = 0, speed = 1, onDone, className, style }: Props) {
  const letters = LOGO_GLYPHS.filter((g) => !g.dot);
  const introEnd = delay + ((letters.length - 1) * STEP + LINE_GAP + POP) / speed;
  const dotAt = delay + ((letters.length - 1) * STEP + LINE_GAP + POP * 0.55) / speed;
  const total = dotAt + DOT / speed;

  useEffect(() => {
    if (!onDone) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(onDone, reduced ? 0 : total * 1000);
    return () => window.clearTimeout(t);
  }, [onDone, total]);

  let i = 0;
  return (
    <svg
      className={['ts-logo', idle ? 'ts-logo--idle' : '', className].filter(Boolean).join(' ')}
      viewBox={LOGO_VIEWBOX}
      role="img"
      aria-label="Tomorrows Studio"
      style={{ ...style, '--ts-speed': speed, '--ts-idle-start': `${Math.max(introEnd, total)}s` } as CSSProperties}
    >
      {LOGO_GLYPHS.map((g, k) => {
        const at = g.dot ? dotAt : delay + (i * STEP + g.line * LINE_GAP) / speed;
        const n = g.dot ? i : i++;
        return (
          <path
            key={k}
            className={g.dot ? 'ts-logo__dot' : 'ts-logo__glyph'}
            d={g.d}
            fill={color}
            fillRule="evenodd"
            style={{ '--ts-at': `${at}s`, '--ts-n': n } as CSSProperties}
          />
        );
      })}
    </svg>
  );
}
