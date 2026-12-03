import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// Split-flap price or number: each character is a flap cell; digits riffle through a few values (top flap falls,
// bottom flap lands, 4 frames a flip) and settle left to right, the last one on `at`. Real ads let the object
// do the number (a flip clock); use this for a price, a date or an opening time instead of a static number.
// Value verbatim from the business. Put a soft click sfx on each landing (at - (n-1-i)*stagger).

const DIG = '0123456789';
const fall = Easing.bezier(0.55, 0, 1, 0.45);
const land = Easing.bezier(0.16, 1, 0.3, 1);
const prog = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

const seqFor = (target: string, i: number, spins: number) => {
  const d = DIG.indexOf(target);
  if (d < 0) return [' ', target];
  const out = [' '];
  for (let k = spins + i; k >= 1; k--) out.push(DIG[(d + 10 - (k % 10)) % 10]);
  out.push(target);
  return out;
};

export type SplitFlapProps = {
  value: string;
  /** frame the LAST character lands (a beat) */
  at: number;
  /** frames between the landings of neighbouring characters */
  stagger?: number;
  /** extra riffles per digit */
  spins?: number;
  /** frames per flip */
  flip?: number;
  /** cell height in px; width follows (0.68 of height, 0.4 for . , and spaces) */
  size?: number;
  bg: string;
  fg: string;
  font: string;
  radius?: number;
  out?: number;
  style?: React.CSSProperties;
};

export const SplitFlap: React.FC<SplitFlapProps> = ({ value, at, stagger = 3, spins = 3, flip = 4, size = 220, bg, fg, font, radius, out, style }) => {
  const frame = useCurrentFrame();
  const chars = value.split('');
  const n = chars.length;
  const r = radius ?? size * 0.06;
  const ex = out === undefined ? 0 : prog(frame, out, out + 10, fall);
  const first = chars.map((c, i) => at - (n - 1 - i) * stagger - (seqFor(c, i, spins).length - 1) * flip);
  if (frame < Math.min(...first) - 6) return null;
  if (out !== undefined && frame > out + 12) return null;
  const appear = prog(frame, Math.min(...first) - 6, Math.min(...first), land);
  return (
    <div style={{ display: 'flex', gap: size * 0.05, fontFamily: font, opacity: appear * (1 - ex), transform: `translateY(${(1 - appear) * size * 0.3 + ex * size * 0.4}px)`, ...style }}>
      {chars.map((c, i) => {
        const seq = seqFor(c, i, spins);
        const narrow = c === '.' || c === ',' || c === ' ' || c === ':';
        const w = size * (narrow ? 0.4 : 0.68);
        const t0 = first[i];
        const k = Math.max(0, Math.min(seq.length - 1, Math.floor((frame - t0) / flip)));
        const done = frame >= t0 + (seq.length - 1) * flip;
        const cur = done ? seq[seq.length - 1] : seq[k];
        const nxt = done ? cur : seq[Math.min(seq.length - 1, k + 1)];
        const local = done ? 1 : (frame - t0 - k * flip) / flip;
        const topA = frame < t0 ? 0 : prog(local, 0, 0.5, fall) * -90; // old top half falls
        const botA = frame < t0 ? 90 : 90 - prog(local, 0.5, 1, land) * 90; // new bottom half lands
        const glyph = (ch: string) => (
          <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: size * 0.78, fontWeight: 700, color: fg, lineHeight: 1, letterSpacing: '-0.02em' }}>{ch}</div>
        );
        const half = (ch: string, top: boolean, extra?: React.CSSProperties) => (
          <div style={{ position: 'absolute', left: 0, top: top ? 0 : size / 2, width: w, height: size / 2, overflow: 'hidden', background: bg,
            borderRadius: top ? `${r}px ${r}px 0 0` : `0 0 ${r}px ${r}px`, backfaceVisibility: 'hidden', ...extra }}>
            <div style={{ position: 'absolute', left: 0, top: top ? 0 : -size / 2 }}>{glyph(ch)}</div>
            <div style={{ position: 'absolute', inset: 0, background: top ? 'linear-gradient(rgba(255,255,255,0.06), rgba(0,0,0,0.0))' : 'linear-gradient(rgba(0,0,0,0.16), rgba(0,0,0,0))' }} />
          </div>
        );
        const before = frame < t0 ? seq[0] : cur;
        return (
          <div key={i} style={{ position: 'relative', width: w, height: size, perspective: size * 6, filter: `drop-shadow(0 ${size * 0.04}px ${size * 0.06}px rgba(0,0,0,0.3))` }}>
            {half(done ? cur : nxt, true)}
            {half(before, false)}
            {!done && frame >= t0 ? (
              <>
                {half(cur, true, { transformOrigin: '50% 100%', transform: `rotateX(${topA}deg)`, filter: `brightness(${1 - 0.3 * (-topA / 90)})` })}
                {half(nxt, false, { transformOrigin: '50% 0%', transform: `rotateX(${botA}deg)`, filter: `brightness(${1 - 0.3 * (botA / 90)})` })}
              </>
            ) : null}
            <div style={{ position: 'absolute', left: 0, top: size / 2 - Math.max(1, size * 0.006), width: w, height: Math.max(2, size * 0.012), background: 'rgba(0,0,0,0.35)' }} />
          </div>
        );
      })}
    </div>
  );
};
