import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// A run of headlines in one slot. Each one comes in (tracked in from wide letter-spacing, scaled down from big,
// or pushed up from below) and is PUSHED OUT by the next one: both move together, like one strip of film.
// Every item lands at its own `at` (put each on a beat). The last one stays unless `exitAt` is given.

const expoOut = Easing.bezier(0.16, 1, 0.3, 1);
const push = Easing.bezier(0.83, 0, 0.17, 1); // quint in-out: a heavy shove
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

export type PushItem = { text: string; at: number; color?: string };
export type PushHeadlineProps = {
  items: PushItem[];
  mode?: 'track' | 'scale' | 'push';
  dur?: number; // frames of each change
  exitAt?: number; // the last item is pushed out (up) at this frame
  height?: number; // px of the slot; default fits 2 lines
  width?: number | string;
  fontSize: number;
  fontFamily?: string;
  fontWeight?: number | string;
  color?: string;
  lineHeight?: number;
  letterSpacing?: number; // em, the resting tracking
  align?: 'left' | 'center' | 'right';
  style?: React.CSSProperties;
};

export const PushHeadline: React.FC<PushHeadlineProps> = ({
  items, mode = 'track', dur = 14, exitAt, height, width = '100%', fontSize, fontFamily, fontWeight = 800, color = '#fff',
  lineHeight = 0.95, letterSpacing = -0.03, align = 'left', style,
}) => {
  const frame = useCurrentFrame();
  const h = height ?? fontSize * lineHeight * 2 + fontSize * 0.2;
  return (
    <div style={{ position: 'relative', height: h, width, overflow: 'hidden', ...style }}>
      {items.map((it, i) => {
        const start = it.at - dur;
        if (frame < start) return null;
        const next = items[i + 1];
        const outAt = next ? next.at - dur : exitAt;
        const pIn = interpolate(frame, [start, it.at], [0, 1], { ...clamp, easing: expoOut });
        const pOut = outAt === undefined ? 0 : interpolate(frame, [outAt, outAt + dur], [0, 1], { ...clamp, easing: push });
        if (pOut >= 1) return null;
        let y = 0, sc = 1, ls = letterSpacing, op = 1, blur = 0;
        // the incoming line rides up with the push (first item: no one to push, it travels a shorter way)
        const pushIn = interpolate(frame, [start, it.at], [0, 1], { ...clamp, easing: push });
        y = (1 - pushIn) * (i === 0 && mode !== 'push' ? 40 : 100);
        // settle: tracking or scale keeps easing a little past the landing, so the line breathes into place
        const settle = interpolate(frame, [start, it.at + dur * 0.6], [0, 1], { ...clamp, easing: expoOut });
        if (mode === 'track') { ls = letterSpacing + (1 - settle) * 0.45; blur = (1 - pIn) * 10; op = interpolate(pIn, [0, 0.25], [0, 1], clamp); }
        if (mode === 'scale') { sc = 1 + (1 - settle) * 0.35; blur = (1 - pIn) * 12; op = interpolate(pIn, [0, 0.25], [0, 1], clamp); }
        // pushed out: the whole line travels up a full slot, squashes a little, and dims at the very end
        y -= pOut * 100;
        sc *= 1 - pOut * 0.08;
        op *= interpolate(pOut, [0.55, 1], [1, 0], clamp);
        blur += pOut * 6;
        return (
          <div key={i} style={{
            position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
            justifyContent: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
            transform: `translateY(${y}%) scale(${sc})`, transformOrigin: align === 'left' ? '0% 50%' : align === 'right' ? '100% 50%' : '50% 50%',
            opacity: op, filter: blur > 0.2 ? `blur(${blur}px)` : undefined,
          }}>
            <div style={{ fontSize, fontFamily, fontWeight, color: it.color ?? color, lineHeight, letterSpacing: `${ls}em`, textAlign: align, whiteSpace: 'pre-line' }}>{it.text}</div>
          </div>
        );
      })}
    </div>
  );
};
