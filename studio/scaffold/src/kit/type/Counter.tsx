import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// A number that counts up (or down) with an expo-out curve, tabular digits so the width never jitters, a vertical
// smear while it moves fast, and a small weighted pop on landing. `at` = frame the count STARTS, lands at at+dur.

export type CounterProps = {
  from?: number;
  to: number;
  at: number;
  dur?: number;
  decimals?: number;
  prefix?: string; // e.g. '£'
  suffix?: string; // e.g. '%', ' km'
  thousands?: string; // separator, e.g. ',' or ' ' (thin space for fi)
  decimalMark?: string;
  fontSize: number;
  fontFamily?: string;
  fontWeight?: number | string;
  color?: string;
  affixScale?: number; // prefix/suffix size relative to the number
  affixColor?: string;
  pop?: boolean;
  style?: React.CSSProperties;
};

const fmt = (v: number, decimals: number, th: string, dm: string) => {
  const [i, d] = Math.abs(v).toFixed(decimals).split('.');
  const ii = i.replace(/\B(?=(\d{3})+(?!\d))/g, th);
  return (v < 0 ? '-' : '') + ii + (d ? dm + d : '');
};

export const Counter: React.FC<CounterProps> = ({
  from = 0, to, at, dur = 36, decimals = 0, prefix = '', suffix = '', thousands = ',', decimalMark = '.', fontSize, fontFamily,
  fontWeight = 800, color = '#fff', affixScale = 0.55, affixColor, pop = true, style,
}) => {
  const frame = useCurrentFrame();
  const e = Easing.bezier(0.16, 1, 0.3, 1);
  const t = interpolate(frame, [at, at + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });
  const tPrev = interpolate(frame - 1, [at, at + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });
  const v = from + (to - from) * t;
  const speed = Math.abs(t - tPrev); // 0..~0.1
  const blur = Math.min(10, speed * 140);
  const land = frame - (at + dur * 0.55);
  const s = pop ? 1 + 0.06 * Math.exp(-Math.max(0, land) / 5) * Math.sin(Math.max(0, land) / 2.2) : 1;
  const enter = interpolate(frame, [at - 8, at], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });
  const affix = (x: string) => x ? <span style={{ fontSize: `${affixScale}em`, color: affixColor ?? color, verticalAlign: '0.62em', fontWeight }}>{x}</span> : null;
  return (
    <div style={{ fontSize, fontFamily, fontWeight, color, lineHeight: 1, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
      transform: `translateY(${(1 - enter) * 0.25}em) scale(${s})`, opacity: enter, transformOrigin: '50% 70%', ...style }}>
      {affix(prefix)}
      <span style={{ display: 'inline-block', filter: blur > 0.3 ? `blur(${blur * 0.25}px)` : undefined, textShadow: blur > 0.3 ? `0 ${blur}px 0 ${color}33, 0 ${-blur}px 0 ${color}33` : undefined }}>
        {fmt(v, decimals, thousands, decimalMark)}
      </span>
      {affix(suffix)}
    </div>
  );
};
