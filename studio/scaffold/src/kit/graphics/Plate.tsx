import React from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

// Plate: a slab of brand colour that wipes in from one side with weight and carries type.
// The plate's leading edge travels in on expo-out, the slab settles with a 2 % overshoot,
// and its content rides in a few frames behind, inside the plate's mask (parallax).
// Exit: the content leaves first, then the plate wipes off in the same direction it travelled.

type Dir = 'left' | 'right' | 'top' | 'bottom';
const E = { out: Easing.bezier(0.16, 1, 0.3, 1), in: Easing.bezier(0.7, 0, 0.84, 0) };
const prog = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });
const opposite: Record<Dir, Dir> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
const axis = (d: Dir) => (d === 'left' || d === 'right' ? 'X' : 'Y');
const sign = (d: Dir) => (d === 'left' || d === 'top' ? -1 : 1); // where the side is, relative to the box

export type PlateProps = {
  /** frame the plate is fully in (a beat) */
  at: number;
  /** frame the exit starts (optional) */
  out?: number;
  /** side it comes in from */
  from?: Dir;
  color: string;
  /** entrance length in frames */
  dur?: number;
  outDur?: number;
  /** frames the content lags the plate */
  contentDelay?: number;
  /** degrees of slant on the leading edge while it moves (0 = square) */
  slant?: number;
  radius?: number;
  /** position and size of the plate: left/top/right/bottom/width/height/padding */
  style?: React.CSSProperties;
  children?: React.ReactNode;
};

export const Plate: React.FC<PlateProps> = ({
  at, out, from = 'left', color, dur = 14, outDur = 10, contentDelay = 3, slant = 0, radius = 0, style, children,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const start = at - dur;
  if (frame < start) return null;
  if (out !== undefined && frame >= out + outDur + 2) return null;

  const travel = opposite[from]; // direction of motion
  const reveal = prog(frame, start, at, E.out);
  const settle = spring({ frame: frame - start, fps, config: { damping: 14, stiffness: 140, mass: 0.9 }, durationInFrames: dur + 8 });
  const exitP = out === undefined ? 0 : prog(frame, out + 2, out + 2 + outDur, E.in);
  const contentIn = prog(frame, start + contentDelay, at + contentDelay + 4, E.out);
  const contentOut = out === undefined ? 0 : prog(frame, out, out + outDur - 2, E.in);

  // clip: hide the travel side while entering, hide the entry side while leaving
  const ins: Record<Dir, number> = { top: 0, right: 0, bottom: 0, left: 0 };
  ins[travel] = (1 - reveal) * 100;
  ins[from] = exitP * 100;
  const clip = `inset(${ins.top}% ${ins.right}% ${ins.bottom}% ${ins.left}% round ${radius}px)`;

  const ax = axis(from);
  const s = sign(from);
  const plateShift = (1 - settle) * 14 * s + exitP * 6 * -s; // % of own size
  const skew = slant * (1 - reveal) + slant * exitP;
  const contentShift = (1 - contentIn) * 45 * s + contentOut * 45 * -s;

  return (
    <div
      style={{
        position: 'absolute',
        background: color,
        borderRadius: radius,
        clipPath: clip,
        transform: `translate${ax}(${plateShift}%) skew${ax === 'X' ? 'X' : 'Y'}(${-s * skew}deg)`,
        overflow: 'hidden',
        ...style,
      }}
    >
      <div style={{ transform: `translate${ax}(${contentShift}%)`, width: '100%', height: '100%' }}>{children}</div>
    </div>
  );
};
