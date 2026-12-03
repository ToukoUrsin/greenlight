import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';
import { getLength } from '@remotion/paths';

// Lines that draw themselves on, then retract from their start (the line "leaves" forward).
// DrawLine takes any SVG path; Underline, Rule and BoxDraw are ready-made shapes.

const E = { out: Easing.bezier(0.16, 1, 0.3, 1), inOut: Easing.bezier(0.65, 0, 0.35, 1), in: Easing.bezier(0.7, 0, 0.84, 0) };
const prog = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

export type DrawLineProps = {
  /** SVG path in the viewBox's units */
  d: string;
  /** frame the line is fully drawn (a beat) */
  at: number;
  /** draw length in frames */
  dur?: number;
  /** frame it starts to retract (optional) */
  out?: number;
  outDur?: number;
  color: string;
  /** stroke width in px of the viewBox */
  width?: number;
  w: number;
  h: number;
  cap?: 'round' | 'butt' | 'square';
  style?: React.CSSProperties;
};

export const DrawLine: React.FC<DrawLineProps> = ({ d, at, dur = 16, out, outDur = 10, color, width = 8, w, h, cap = 'round', style }) => {
  const frame = useCurrentFrame();
  const len = getLength(d);
  const p = prog(frame, at - dur, at, E.inOut);
  const q = out === undefined ? 0 : prog(frame, out, out + outDur, E.in);
  if (p <= 0 || q >= 1) return null;
  // visible segment runs from q*len to p*len
  const visible = Math.max(0, (p - q) * len);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', overflow: 'visible', ...style }}>
      <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap={cap} strokeLinejoin="round"
        strokeDasharray={`${visible} ${len * 2}`} strokeDashoffset={-q * len} />
    </svg>
  );
};

/** A hand-weighted underline with a slight bow: put it under a word. w = width in px. */
export const Underline: React.FC<Omit<DrawLineProps, 'd' | 'h'> & { bow?: number }> = ({ w, bow = 10, width = 10, ...rest }) => {
  const h = bow * 2 + width * 2;
  const y = h / 2;
  const d = `M ${width} ${y + bow * 0.4} C ${w * 0.3} ${y - bow} ${w * 0.65} ${y + bow * 0.6} ${w - width} ${y - bow * 0.3}`;
  return <DrawLine d={d} w={w} h={h} width={width} {...rest} />;
};

/** A straight rule from left to right (or top to bottom with vertical). */
export const Rule: React.FC<Omit<DrawLineProps, 'd' | 'h' | 'w'> & { length: number; vertical?: boolean }> = ({ length, vertical, width = 6, cap = 'butt', ...rest }) => {
  const d = vertical ? `M ${width / 2} 0 L ${width / 2} ${length}` : `M 0 ${width / 2} L ${length} ${width / 2}`;
  return <DrawLine d={d} w={vertical ? width : length} h={vertical ? length : width} width={width} cap={cap} {...rest} />;
};

/** A rectangle outline that draws from the top-left corner both ways and closes at the bottom-right. Frame a product or a line. */
export const BoxDraw: React.FC<Omit<DrawLineProps, 'd'> & { radius?: number }> = ({ w, h, width = 6, radius = 0, ...rest }) => {
  const i = width / 2, r = radius;
  const a = `M ${i} ${i + r} L ${i} ${h - i - r} Q ${i} ${h - i} ${i + r} ${h - i} L ${w - i} ${h - i}`;
  const b = `M ${i + r} ${i} L ${w - i - r} ${i} Q ${w - i} ${i} ${w - i} ${i + r} L ${w - i} ${h - i}`;
  return (
    <>
      <DrawLine d={a} w={w} h={h} width={width} cap="square" {...rest} />
      <DrawLine d={b} w={w} h={h} width={width} cap="square" {...rest} />
    </>
  );
};
