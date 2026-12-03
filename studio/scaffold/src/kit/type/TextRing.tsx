import React from 'react';
import { Easing, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';

// A ring of text around the product (e.g. their own line "BAKE-OFF · BRØD MED STOLTHED ·"): it draws around the circle
// clockwise from the top (a conic wipe, ease-out), then keeps turning slowly for the hold. Put the product cut-out or a
// photo in the middle as children. `at` = frame the draw STARTS; it closes at at+dur. Glyphs are spaced evenly round the whole ring.

export type TextRingProps = {
  text: string; // include your separators, e.g. 'RYE CHOCOLATES · HANDMADE IN RYE · '
  at: number;
  dur?: number;
  radius: number; // px to the baseline of the text
  degPerSec?: number; // slow turn after the draw (negative = anticlockwise)
  exitAt?: number;
  exitDur?: number;
  fontSize: number;
  fontFamily?: string;
  fontWeight?: number | string;
  color?: string;
  children?: React.ReactNode;
  style?: React.CSSProperties;
};

export const TextRing: React.FC<TextRingProps> = ({
  text, at, dur = 14, radius, degPerSec = 20, exitAt, exitDur = 10, fontSize, fontFamily, fontWeight = 700, color = '#fff', children, style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = interpolate(frame, [at, at + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.16, 1, 0.3, 1) });
  const x = exitAt === undefined ? 0 : interpolate(frame, [exitAt, exitAt + exitDur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.7, 0, 0.84, 0) });
  // turn: a small lead-in during the draw, then constant; never a dead stop
  const rot = -30 * (1 - p) + Math.max(0, frame - at) * (degPerSec / fps);
  const size = (radius + fontSize) * 2;
  const chars = Array.from(text.endsWith(' ') ? text : text + ' ');
  const c = size / 2;
  const mask = `conic-gradient(from 0deg at 50% 50%, #000 ${p * 360}deg, transparent ${p * 360 + 0.01}deg)`;
  return (
    <div style={{ position: 'relative', width: size, height: size, ...style }}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{children}</div>
      <div style={{ position: 'absolute', inset: 0, WebkitMaskImage: mask, maskImage: mask, transform: `rotate(${rot}deg) scale(${1 + x * 0.25})`, opacity: 1 - x }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ overflow: 'visible' }}>
          {/* one glyph per equal angle: the seam where the text meets its own start is as even as every other gap */}
          {chars.map((ch, i) => (
            <text key={i} x={c} y={c - radius} textAnchor="middle" fill={color} transform={`rotate(${(i * 360) / chars.length} ${c} ${c})`}
              style={{ fontSize, fontFamily, fontWeight }}>{ch}</text>
          ))}
        </svg>
      </div>
    </div>
  );
};
