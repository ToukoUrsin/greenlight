import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// Words or lines rise out of a hard mask, one after another, with a small settling tilt so they land with weight.
// `at` = the frame the FIRST word/line lands (put it on a beat). `exitAt` = frame the exit starts (optional).

const expoOut = Easing.bezier(0.16, 1, 0.3, 1);
const quartIn = Easing.bezier(0.5, 0, 0.75, 0);
const p01 = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

export type MaskRevealProps = {
  text: string; // '\n' breaks lines
  at: number;
  by?: 'word' | 'line';
  stagger?: number; // frames between units (word 3, line 5 are good)
  dur?: number; // frames each unit takes to land
  from?: 'below' | 'above';
  variant?: 'mask' | 'blurDrop'; // blurDrop: no mask; each word drops ~0.2em from above with a vertical blur (social-ad build). Use dur 5, stagger 3.
  tilt?: number; // degrees the unit starts rotated; 0 for none
  exitAt?: number;
  exitDur?: number;
  exitStagger?: number;
  fontSize: number;
  fontFamily?: string;
  fontWeight?: number | string;
  color?: string;
  accentColor?: string;
  accentWords?: number[]; // word indexes (0-based, across lines) drawn in accentColor
  lineHeight?: number;
  letterSpacing?: string;
  align?: 'left' | 'center' | 'right';
  style?: React.CSSProperties;
};

export const MaskReveal: React.FC<MaskRevealProps> = ({
  text, at, by = 'word', stagger, variant = 'mask', dur: durIn, from = 'below', tilt = 5, exitAt, exitDur = 10, exitStagger = 1.5,
  fontSize, fontFamily, fontWeight = 800, color = '#fff', accentColor, accentWords = [], lineHeight = 0.98,
  letterSpacing = '-0.025em', align = 'left', style,
}) => {
  const frame = useCurrentFrame();
  const dur = durIn ?? (variant === 'blurDrop' ? 5 : 16);
  const st = stagger ?? (by === 'word' ? 3 : 5);
  const lines = text.split('\n');
  const dir = from === 'below' ? 1 : -1;
  let wi = 0;
  const unit = (k: number, children: React.ReactNode, key: React.Key, extra?: React.CSSProperties) => {
    const land = at + k * st;
    const p = p01(frame, land - dur, land, expoOut);
    const x = exitAt === undefined ? 0 : p01(frame, exitAt + k * exitStagger, exitAt + k * exitStagger + exitDur, quartIn);
    if (variant === 'blurDrop') {
      const b = (1 - p) * 10 + x * 10;
      return (
        <span key={key} style={{ display: 'inline-block', transform: `translateY(${-(1 - p) * 22 - x * 22}%)`, opacity: Math.min(1, p * 1.6) * (1 - x),
          filter: b > 0.2 ? `blur(${b * 0.25}px)` : undefined, ...extra }}>{children}</span>
      );
    }
    const y = (1 - p) * 112 * dir - x * 112 * dir;
    const r = (1 - p) * tilt * dir;
    return (
      <span key={key} style={{ display: 'inline-block', overflow: 'hidden', verticalAlign: 'top', padding: '0.06em 0.04em 0.12em', margin: '-0.06em -0.04em -0.12em' }}>
        <span style={{ display: 'inline-block', transform: `translateY(${y}%) rotate(${r}deg)`, transformOrigin: dir > 0 ? '0% 100%' : '0% 0%', willChange: 'transform', ...extra }}>{children}</span>
      </span>
    );
  };
  const justify = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
  return (
    <div style={{ fontSize, fontFamily, fontWeight, color, lineHeight, letterSpacing, textAlign: align, ...style }}>
      {lines.map((line, li) => {
        if (by === 'line') {
          const words = line.split(' ');
          const content = words.map((w, j) => {
            const k = wi++;
            return <span key={j} style={{ color: accentWords.includes(k) ? accentColor ?? color : undefined }}>{w}{j < words.length - 1 ? ' ' : ''}</span>;
          });
          return <div key={li} style={{ display: 'flex', justifyContent: justify }}>{unit(li, content, li)}</div>;
        }
        return (
          <div key={li} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: justify, columnGap: '0.24em' }}>
            {line.split(' ').map((w) => {
              const k = wi++;
              return unit(k, w, k, accentWords.includes(k) ? { color: accentColor ?? color } : undefined);
            })}
          </div>
        );
      })}
    </div>
  );
};
