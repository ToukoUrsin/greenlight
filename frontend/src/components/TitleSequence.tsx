import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * The opening titles of the screening page: kinetic type in the Matinee colours.
 * The first word fills the screen; each next word slams in from the next edge (right, bottom,
 * left, top, right), squeezing everything before it, and every word is stretched to fill its
 * own box exactly. Then the whole composition lifts away and the page is underneath.
 *
 * Each word is an SVG <text> with preserveAspectRatio="none" and a viewBox cut tight to the
 * word's ink, so it fills any box at any moment of the animation without measuring per frame.
 */

type Side = 'right' | 'bottom' | 'left' | 'top';
const SIDES: Side[] = ['right', 'bottom', 'left', 'top', 'right'];
// The share of the box each new word takes.
const SHARE = [0.34, 0.38, 0.3, 0.28, 0.26];
const STEP_MS = 300;
const HOLD_MS = 380;
const COLLAPSE_MS = 300;
const LAND_MS = 650;
const LEAVE_MS = 550;

// Matinee: tomato, blush, dusk blue.
const TOMATO = '#E2552E';
const BLUSH = '#EFCDB8';
const DUSK = '#2E5C8C';
const COLOURS: Array<[bg: string, fg: string]> = [
  [TOMATO, BLUSH],
  [BLUSH, DUSK],
  [DUSK, TOMATO],
  [BLUSH, TOMATO],
  [DUSK, BLUSH],
  [TOMATO, BLUSH],
];

const FONT_FAMILY = '"Bricolage Grotesque", "Archivo", sans-serif';

function Word({ text, bg, fg, name = false }: { text: string; bg: string; fg: string; name?: boolean }) {
  const ref = useRef<SVGTextElement | null>(null);
  const [box, setBox] = useState(`0 -80 ${Math.max(1, text.length) * 55} 82`);

  useLayoutEffect(() => {
    let live = true;
    const measure = () => {
      const node = ref.current;
      if (!node || !live) return;
      // Width from the SVG itself (it knows the narrow cut); height from the ink, so the letters touch the box.
      const bb = node.getBBox();
      const ctx = document.createElement('canvas').getContext('2d');
      let asc = 74;
      let desc = 1;
      if (ctx) {
        ctx.font = `800 100px ${FONT_FAMILY}`;
        const m = ctx.measureText(text);
        asc = m.actualBoundingBoxAscent || asc;
        desc = m.actualBoundingBoxDescent || desc;
      }
      if (bb.width > 0) setBox(`${bb.x} ${-asc} ${bb.width} ${asc + desc}`);
    };
    measure();
    document.fonts?.ready.then(measure);
    return () => {
      live = false;
    };
  }, [text]);

  return (
    <div className={`ts-cell ${name ? 'ts-name' : ''}`} style={{ background: bg }}>
      <svg viewBox={box} preserveAspectRatio="none" aria-hidden>
        <text ref={ref} x="0" y="0" style={{ fill: fg }}>
          {text}
        </text>
      </svg>
    </div>
  );
}

interface TitleSequenceProps {
  words: string[];
  label: string;
  /** The page's own title: the first word lands on it at the end. */
  target: () => HTMLElement | null;
  /** The landing has started: the page can come in underneath. */
  onLand: () => void;
  /** The titles are gone. */
  onDone: () => void;
}

export function TitleSequence({ words, label, target, onLand, onDone }: TitleSequenceProps) {
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<'build' | 'land' | 'leave'>('build');
  const [landAt, setLandAt] = useState<React.CSSProperties | undefined>(undefined);
  const ending = useRef(false);
  const timers = useRef<number[]>([]);
  const list = words.slice(0, SIDES.length + 1);
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  // Fold every word back into the first one, then fly that word onto the page's title.
  // If the title is not on screen (a phone, scrolled), lift the titles away instead.
  const finish = (fast = false) => {
    if (ending.current) return;
    ending.current = true;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setStep(0);
    later(() => {
      const el = target();
      const r = el?.getBoundingClientRect();
      const onScreen = r && r.width > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
      onLand();
      if (!r || !onScreen) {
        setPhase('leave');
        later(onDone, LEAVE_MS);
        return;
      }
      setLandAt({
        transformOrigin: '0 0',
        transform: `translate(${r.left}px, ${r.top}px) scale(${r.width / window.innerWidth}, ${r.height / window.innerHeight})`,
      });
      setPhase('land');
      later(onDone, LAND_MS);
    }, fast ? 160 : COLLAPSE_MS);
  };

  useEffect(() => {
    let cancelled = false;
    const start = () => {
      if (cancelled) return;
      for (let k = 1; k < list.length; k++) later(() => setStep(k), 120 + STEP_MS * k);
      later(() => finish(), 120 + STEP_MS * (list.length - 1) + HOLD_MS);
    };
    // Wait for the face (briefly) so the first word does not jump when it arrives.
    Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => setTimeout(r, 500))]).then(start);
    const skip = () => finish(true);
    window.addEventListener('keydown', skip);
    window.addEventListener('wheel', skip, { passive: true });
    window.addEventListener('touchmove', skip, { passive: true });
    return () => {
      cancelled = true;
      timers.current.forEach((t) => window.clearTimeout(t));
      window.removeEventListener('keydown', skip);
      window.removeEventListener('wheel', skip);
      window.removeEventListener('touchmove', skip);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Built inside out: level k holds level k-1 and word k, side by side along SIDES[k-1].
  const build = (k: number): React.ReactNode => {
    const [bg, fg] = COLOURS[k % COLOURS.length];
    const word = <Word text={list[k]} bg={bg} fg={fg} name={k === 0} />;
    if (k === 0) return word;
    const side = SIDES[k - 1];
    const share = step >= k ? SHARE[k - 1] : 0;
    const inner = (
      <div className="ts-part" style={{ flexBasis: `${(1 - share) * 100}%` }}>
        {build(k - 1)}
      </div>
    );
    const fresh = (
      <div className="ts-part" style={{ flexBasis: `${share * 100}%` }}>
        {word}
      </div>
    );
    const first = side === 'left' || side === 'top';
    return (
      <div className="ts-split" style={{ flexDirection: side === 'left' || side === 'right' ? 'row' : 'column' }}>
        {first ? fresh : inner}
        {first ? inner : fresh}
      </div>
    );
  };

  return (
    <div className={`ts is-${phase}`} style={landAt} role="img" aria-label={label} onClick={() => finish(true)}>
      {build(list.length - 1)}
    </div>
  );
}
