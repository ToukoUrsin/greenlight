import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// Wrap any words: a hand-drawn underline, strike, circle or marker swipe draws itself across them.
// `at` = frame the stroke STARTS; it is done at at+dur (land the end on the beat: at = beat - dur).

const inOut = Easing.bezier(0.65, 0, 0.35, 1);
const out = Easing.bezier(0.16, 1, 0.3, 1);

export type DrawMarkProps = {
  kind?: 'underline' | 'strike' | 'circle' | 'highlight' | 'double';
  at: number;
  dur?: number;
  color?: string;
  thickness?: number; // stroke width in px
  swipe?: number; // highlight height in em from the baseline area up (0.98 covers caps; 0.45 = low marker band)
  dimTo?: number; // for strike: opacity the struck words fall to
  textColorTo?: string; // colour of the words once the mark has passed (e.g. dark on a highlight)
  exitAt?: number; // stroke un-draws from the left (underline/highlight)
  exitDur?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
};

const PATHS: Record<string, string> = {
  underline: 'M1 6.5 C 22 3.2, 48 7.6, 72 4.6 S 94 4.2, 99 3.6',
  double: 'M1 3.5 C 30 2.2, 60 5.2, 99 3 M5 8.4 C 35 6.8, 70 9.2, 96 7.8',
  strike: 'M0 6.2 C 25 5.4, 55 4.6, 100 3.4',
  circle: 'M52 2.5 C 80 1.6, 99 4.2, 98 10.5 C 97 17.5, 72 19.2, 48 18.8 C 20 18.4, 1.5 16.5, 2 10.2 C 2.6 3.8, 24 1.6, 60 3.4',
};

export const DrawMark: React.FC<DrawMarkProps> = ({
  kind = 'underline', at, dur = 14, color = '#ffcc00', thickness = 10, swipe = 0.98, dimTo, textColorTo, exitAt, exitDur = 10, children, style,
}) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [at, at + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: kind === 'highlight' ? out : inOut });
  const x = exitAt === undefined ? 0 : interpolate(frame, [exitAt, exitAt + exitDur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: inOut });
  const after = interpolate(frame, [at + dur * 0.35, at + dur * 0.8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const textStyle: React.CSSProperties = {
    position: 'relative', zIndex: 1,
    opacity: dimTo !== undefined ? 1 - (1 - dimTo) * after : undefined,
    color: textColorTo && after > 0.5 ? textColorTo : undefined,
  };
  if (kind === 'highlight') {
    return (
      <span style={{ position: 'relative', display: 'inline-block', ...style }}>
        <span style={{ position: 'absolute', left: '-0.1em', right: '-0.1em', bottom: '-0.02em', height: `${swipe}em`, background: color, zIndex: 0,
          transformOrigin: x > 0 ? '100% 50%' : '0% 50%', transform: `scaleX(${p * (1 - x)}) skewX(-8deg)`, borderRadius: '0.06em' }} />
        <span style={textStyle}>{children}</span>
      </span>
    );
  }
  const box: React.CSSProperties =
    kind === 'circle' ? { left: '-14%', right: '-14%', top: '-28%', bottom: '-30%' }
    : kind === 'strike' ? { left: '-4%', right: '-4%', top: '38%', height: '0.22em' }
    : kind === 'double' ? { left: '-2%', right: '-2%', bottom: '-0.2em', height: '0.3em' }
    : { left: '-2%', right: '-2%', bottom: '-0.14em', height: '0.2em' };
  const vb = kind === 'circle' ? '0 0 100 21' : '0 0 100 10';
  const visible = p * (1 - x);
  // the stroke is drawn whole and revealed along its direction: a sweep for lines, a clockwise conic wipe for the circle
  const soft = 4;
  const mask = kind === 'circle'
    ? `conic-gradient(from -8deg at 50% 50%, #000 ${p * 372}deg, transparent ${p * 372 + 0.01}deg)`
    : x > 0
      ? `linear-gradient(90deg, transparent ${x * 100}%, #000 ${x * 100 + soft}%)`
      : `linear-gradient(90deg, #000 ${p * 104 - soft}%, transparent ${p * 104}%)`;
  return (
    <span style={{ position: 'relative', display: 'inline-block', margin: kind === 'circle' ? '0 0.1em' : undefined, ...style }}>
      <span style={textStyle}>{children}</span>
      <span style={{ position: 'absolute', zIndex: kind === 'strike' ? 2 : 0, ...box, WebkitMaskImage: mask, maskImage: mask, pointerEvents: 'none' }}>
      <svg viewBox={vb} preserveAspectRatio="none" width="100%" height="100%" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
        <path d={PATHS[kind]} fill="none" stroke={color} strokeWidth={thickness} strokeLinecap="round" strokeLinejoin="round"
          vectorEffect="non-scaling-stroke" opacity={visible > 0.002 ? 1 : 0} />
      </svg>
      </span>
    </span>
  );
};
