import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// Review stars that fill one by one: the outlines rise in together, then each star fills left to right
// and pops (scale 1 -> 1.2 -> 1 with a small settle). Only show a rating that the source states exactly.

const E = { out: Easing.bezier(0.16, 1, 0.3, 1), inOut: Easing.bezier(0.65, 0, 0.35, 1) };
const prog = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

const starPath = (s: number) => {
  const c = s / 2, R = s / 2, r = R * 0.45;
  const pts: string[] = [];
  for (let k = 0; k < 10; k++) {
    const ang = -Math.PI / 2 + (k * Math.PI) / 5;
    const rad = k % 2 === 0 ? R : r;
    pts.push(`${(c + rad * Math.cos(ang)).toFixed(2)},${(c + rad * Math.sin(ang) + s * 0.03).toFixed(2)}`);
  }
  return `M${pts.join(' L')} Z`;
};

export type StarsProps = {
  /** frame the FIRST star is full (a beat); star i is full at at + i*stagger */
  at: number;
  /** how many stars are filled (may be fractional, e.g. 4.8); must be the source's number */
  filled: number;
  count?: number;
  size?: number;
  gap?: number;
  stagger?: number;
  color: string;
  /** outline / empty colour */
  empty?: string;
  out?: number;
  style?: React.CSSProperties;
};

export const Stars: React.FC<StarsProps> = ({ at, filled, count = 5, size = 72, gap = 14, stagger = 4, color, empty = 'rgba(0,0,0,0.25)', out, style }) => {
  const frame = useCurrentFrame();
  const d = starPath(size);
  if (frame < at - 16) return null;
  if (out !== undefined && frame > out + count * 1.5 + 10) return null;
  return (
    <div style={{ display: 'flex', gap, ...style }}>
      {Array.from({ length: count }).map((_, i) => {
        const rise = prog(frame, at - 16 + i * 2, at - 4 + i * 2, E.out);
        const fullAt = at + i * stagger;
        const amount = Math.max(0, Math.min(1, filled - i));
        const fill = prog(frame, fullAt - 5, fullAt, E.inOut) * amount;
        // damped pop the moment the star is full: up ~14 %, a small dip, rest
        const t = frame - (fullAt - 1);
        const bump = amount > 0 && t > 0 ? 1 + 0.24 * Math.exp(-t / 3.5) * Math.sin(t * 0.9) : 1;
        const e = out === undefined ? 0 : prog(frame, out + i * 1.5, out + i * 1.5 + 8, Easing.bezier(0.7, 0, 0.84, 0));
        return (
          <svg key={i} width={size} height={size} viewBox={`0 0 ${size} ${size}`}
            style={{ overflow: 'visible', opacity: rise * (1 - e), transform: `translateY(${(1 - rise) * size * 0.6 - e * size * 0.5}px) scale(${(0.7 + 0.3 * rise) * bump}) rotate(${(1 - rise) * -20}deg)` }}>
            <defs>
              <clipPath id={`starfill-${i}-${at}`}><rect x={0} y={0} width={size * fill} height={size} /></clipPath>
            </defs>
            <path d={d} fill="none" stroke={empty} strokeWidth={size * 0.045} strokeLinejoin="round" />
            <path d={d} fill={color} clipPath={`url(#starfill-${i}-${at})`} stroke={color} strokeWidth={size * 0.045} strokeLinejoin="round" />
          </svg>
        );
      })}
    </div>
  );
};
