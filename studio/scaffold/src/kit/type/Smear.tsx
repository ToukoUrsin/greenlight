import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// A word, line or wordmark that SMEARS in from one side with a directional streak (ghost copies + blur + skew) and
// smears out the other way. Fast: 6 f in, 8 f out, like the logo/wordmark moves in real social ads.
// `at` = frame it LANDS sharp (put it on the beat). Works on any children (text or an <Img> logo).

const expoOut = Easing.bezier(0.16, 1, 0.3, 1);
const expoIn = Easing.bezier(0.7, 0, 0.84, 0);

export type SmearProps = {
  at: number;
  dur?: number;
  from?: 'left' | 'right';
  distance?: number; // px travelled on entry
  exitAt?: number;
  exitDur?: number;
  streak?: number; // px length of the ghost streak at full speed
  color?: string; // colour of the streak ghosts (match the text)
  children: React.ReactNode;
  style?: React.CSSProperties;
};

export const Smear: React.FC<SmearProps> = ({ at, dur = 6, from = 'left', distance = 420, exitAt, exitDur = 8, streak = 90, color = 'rgba(255,255,255,1)', children, style }) => {
  const frame = useCurrentFrame();
  const s = from === 'left' ? -1 : 1;
  const pIn = interpolate(frame, [at - dur, at], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: expoOut });
  const pOut = exitAt === undefined ? 0 : interpolate(frame, [exitAt, exitAt + exitDur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: expoIn });
  if (frame < at - dur) return null;
  const x = s * (1 - pIn) * distance - s * pOut * distance * 1.4;
  const speed = Math.max(1 - pIn, pOut); // 1 = fastest
  const len = speed * streak;
  const ghosts = len > 2 ? [0.25, 0.5, 0.75, 1].map((k) => `${s * len * k}px 0 ${len * 0.12}px ${color.startsWith('#') && color.length === 7 ? color + Math.round(60 * (1 - k * 0.8)).toString(16).padStart(2, '0') : color}`).join(', ') : undefined;
  return (
    <div style={{ display: 'inline-block', transform: `translateX(${x}px) skewX(${-s * speed * 14}deg)`, opacity: Math.min(1, pIn * 3) * (1 - pOut * pOut),
      filter: len > 2 ? `blur(${speed * 3}px)` : undefined, textShadow: ghosts, ...style }}>
      {children}
    </div>
  );
};
