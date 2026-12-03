import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// A swing tag on a string: it drops in on `at` and swings on its hole like a real tag (damped pendulum),
// then on `flipAt` it turns over on its string (3D, lifts towards camera, small overshoot) and shows the price on its back.
// Price and line verbatim from the business (PLAN.md / DEEP.md). No invented discount.

const E = { out: Easing.bezier(0.16, 1, 0.3, 1), inOut: Easing.bezier(0.76, 0, 0.24, 1), exit: Easing.bezier(0.7, 0, 0.84, 0) };
const prog = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

export type PriceTagProps = {
  /** frame the tag lands on its string (a beat) */
  at: number;
  /** frame the flip lands (a beat); omit for no flip */
  flipAt?: number;
  /** front words, e.g. the product name ("Rhubarb\nCurd") */
  front: string;
  /** small line above the front words (optional) */
  kicker?: string;
  /** back: the price exactly as the business writes it */
  price: string;
  /** small line under the price (optional), verbatim */
  sub?: string;
  color: string;
  fg: string;
  /** back face colours (default: swapped) */
  backColor?: string;
  backFg?: string;
  font: string;
  width?: number;
  height?: number;
  /** length of the visible string above the hole, px (it runs up to the top of the box) */
  string?: number;
  out?: number;
  style?: React.CSSProperties;
};

export const PriceTag: React.FC<PriceTagProps> = ({
  at, flipAt, front, kicker, price, sub, color, fg, backColor, backFg, font, width = 440, height = 600, string = 260, out, style,
}) => {
  const frame = useCurrentFrame();
  const drop = 12;
  if (frame < at - drop) return null;
  if (out !== undefined && frame > out + 14) return null;
  const d = prog(frame, at - drop, at, E.out);
  const t = frame - at;
  const cut = width * 0.2; // clipped corners at the top
  const holeY = cut * 0.95;
  const hole = width * 0.075;
  // pendulum about the hole: kick on landing, a smaller one from the flip
  let swing = t >= 0 ? 9 * Math.exp(-t / 11) * Math.sin(t * 0.3 + 0.9) : 12 * (1 - d);
  const ft = flipAt === undefined ? -999 : frame - flipAt;
  if (ft >= -12) { const k = ft + 12; swing += -4 * Math.exp(-k / 10) * Math.sin(k * 0.3); }
  const flip = flipAt === undefined ? 0 : prog(frame, flipAt - 12, flipAt, E.inOut);
  const lift = Math.sin(flip * Math.PI);
  const settle = ft >= 0 ? 10 * Math.exp(-ft / 3.2) * Math.sin(ft * 0.85) : 0;
  const ex = out === undefined ? 0 : prog(frame, out, out + 12, E.exit);
  const wrap: React.CSSProperties = { position: 'absolute', inset: 0, backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' };
  const shadow = `drop-shadow(${10 + lift * 30}px ${16 + lift * 26}px ${22 + lift * 24}px rgba(0,0,0,0.3))`;
  const face: React.CSSProperties = {
    position: 'absolute', inset: 0,
    clipPath: `polygon(${cut}px 0, calc(100% - ${cut}px) 0, 100% ${cut}px, 100% 100%, 0 100%, 0 ${cut}px)`,
    display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: `0 ${width * 0.1}px ${width * 0.12}px`, fontFamily: font,
  };
  const holeEl = (ring: string) => (
    <div style={{ position: 'absolute', left: width / 2 - hole / 2, top: holeY - hole / 2, width: hole, height: hole, borderRadius: '50%',
      background: 'rgba(0,0,0,0.45)', boxShadow: `0 0 0 ${hole * 0.22}px ${ring}` }} />
  );
  return (
    <div style={{ position: 'absolute', width, height: height + string, perspective: 2000, ...style }}>
      <div style={{ position: 'absolute', inset: 0, transformOrigin: `${width / 2}px ${string + holeY}px`,
        transform: `translateY(${(1 - d) * -(height + string) * 1.3 - ex * 80}px) rotate(${swing}deg)`, opacity: 1 - ex }}>
        <div style={{ position: 'absolute', left: width / 2 - 1.5, top: -400, width: 3, height: string + holeY + 400, background: fg, opacity: 0.75 }} />
        <div style={{ position: 'absolute', left: 0, top: string, width, height, transformStyle: 'preserve-3d',
          transform: `translateZ(${lift * 120}px) rotateY(${-flip * 180 - settle}deg)` }}>
          {/* each face: an unclipped wrapper that hides its back and carries the shadow, the clipped card inside */}
          <div style={{ ...wrap, filter: shadow }}>
          <div style={{ ...face, background: color, color: fg }}>
            {holeEl(fg)}
            {kicker ? <div style={{ fontSize: width * 0.06, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', marginBottom: width * 0.04, opacity: 0.85 }}>{kicker}</div> : null}
            <div style={{ fontSize: width * 0.15, fontWeight: 700, lineHeight: 0.98, letterSpacing: '-0.02em', whiteSpace: 'pre-line' }}>{front}</div>
          </div>
          </div>
          <div style={{ ...wrap, filter: shadow, transform: 'rotateY(180deg)' }}>
          <div style={{ ...face, background: backColor ?? fg, color: backFg ?? color }}>
            {holeEl(backFg ?? color)}
            <div style={{ fontSize: width * 0.3, fontWeight: 700, lineHeight: 0.9, letterSpacing: '-0.04em' }}>{price}</div>
            {sub ? <div style={{ fontSize: width * 0.058, fontWeight: 400, lineHeight: 1.25, marginTop: width * 0.05, opacity: 0.9 }}>{sub}</div> : null}
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};
