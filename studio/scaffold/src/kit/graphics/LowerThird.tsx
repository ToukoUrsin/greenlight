import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// Lower third: an accent bar grows upward, a plate slides out of the bar, the title rises out of a mask,
// the subline follows 5 frames later. Exit runs it backwards into the bar, which then collapses.
// For a place, a name, an address line. Words verbatim.

const E = { out: Easing.bezier(0.16, 1, 0.3, 1), in: Easing.bezier(0.7, 0, 0.84, 0), inOut: Easing.bezier(0.76, 0, 0.24, 1) };
const prog = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

export type LowerThirdProps = {
  /** frame the title has landed (a beat) */
  at: number;
  out?: number;
  title: string;
  sub?: string;
  accent: string;
  plate: string;
  fg: string;
  font: string;
  /** title size px; sub is 0.5x */
  size?: number;
  /** position: left/bottom (or top) of the block */
  style?: React.CSSProperties;
};

export const LowerThird: React.FC<LowerThirdProps> = ({ at, out, title, sub, accent, plate, fg, font, size = 72, style }) => {
  const frame = useCurrentFrame();
  if (frame < at - 22) return null;
  if (out !== undefined && frame > out + 20) return null;
  const o = out ?? 1e9;
  const bar = prog(frame, at - 22, at - 10, E.out) * (1 - prog(frame, o + 12, o + 20, E.in));
  const pl = prog(frame, at - 14, at - 1, E.out) * (1 - prog(frame, o + 4, o + 14, E.inOut));
  const ti = prog(frame, at - 10, at, E.out) * (1 - prog(frame, o, o + 8, E.in));
  const su = prog(frame, at - 5, at + 6, E.out) * (1 - prog(frame, o - 2, o + 6, E.in));
  const barW = Math.max(6, size * 0.14);
  const pad = size * 0.38;
  return (
    <div style={{ position: 'absolute', display: 'flex', alignItems: 'stretch', fontFamily: font, ...style }}>
      <div style={{ width: barW, background: accent, transform: `scaleY(${bar})`, transformOrigin: 'bottom', position: 'relative', zIndex: 2 }} />
      <div style={{ background: plate, clipPath: `inset(0 ${(1 - pl) * 100}% 0 0)`, padding: `${pad * 0.8}px ${pad * 1.3}px ${pad}px ${pad}px` }}>
        <div style={{ overflow: 'hidden', paddingBottom: '0.06em' }}>
          <div style={{ fontSize: size, fontWeight: 700, color: fg, lineHeight: 1.02, letterSpacing: '-0.02em', whiteSpace: 'nowrap',
            transform: `translateY(${(1 - ti) * 110}%)` }}>{title}</div>
        </div>
        {sub ? (
          <div style={{ overflow: 'hidden', marginTop: size * 0.12 }}>
            <div style={{ fontSize: size * 0.5, fontWeight: 400, color: fg, opacity: 0.85 * su, whiteSpace: 'nowrap', transform: `translateX(${(1 - su) * -30}px)`, letterSpacing: '0.01em' }}>{sub}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
