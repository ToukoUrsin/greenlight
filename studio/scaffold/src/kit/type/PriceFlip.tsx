import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// A split-flap price: every digit/letter sits on its own card and flips (top leaf falls, bottom leaf lands with a
// small bounce) through a few characters to the real one, right to left like a departures board settling.
// `at` = the frame the LAST card lands (the "clack" beat). `value` is the price exactly as the business writes it.
// `from` (optional) is an earlier price exactly as published; without it the cards start blank. Never invent either.

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const rnd = (i: number) => { const x = Math.sin(i * 91.7 + 17.3) * 43758.5453; return x - Math.floor(x); };
const isCard = (c: string) => /[0-9A-Za-z£€$¥]/.test(c);

export type PriceFlipProps = {
  value: string;
  from?: string;
  at: number;
  spins?: number; // intermediate characters each card passes through (0 = straight flip)
  flipDur?: number; // frames per flip (4 keeps the spin digits unreadable, so no false price is ever legible)
  stagger?: number; // frames between cards landing (right to left)
  fontSize: number;
  fontFamily?: string;
  fontWeight?: number | string;
  color?: string;
  cardColor?: string;
  seamColor?: string;
  radius?: number; // px
  gap?: number; // em between cards
  style?: React.CSSProperties;
};

const Half: React.FC<{ ch: string; part: 'top' | 'bottom'; card: string; color: string; radius: number; style?: React.CSSProperties; shade?: number }> = ({ ch, part, card, color, radius, style, shade = 0 }) => (
  <div style={{
    position: 'absolute', left: 0, right: 0, height: '50%', overflow: 'hidden', background: card, color,
    top: part === 'top' ? 0 : '50%',
    borderRadius: part === 'top' ? `${radius}px ${radius}px 0 0` : `0 0 ${radius}px ${radius}px`, ...style,
  }}>
    <div style={{ position: 'absolute', left: 0, right: 0, height: '200%', top: part === 'top' ? 0 : '-100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{ch}</div>
    {shade > 0 ? <div style={{ position: 'absolute', inset: 0, background: `rgba(0,0,0,${shade})` }} /> : null}
  </div>
);

export const PriceFlip: React.FC<PriceFlipProps> = ({
  value, from, at, spins = 2, flipDur = 4, stagger = 3, fontSize, fontFamily, fontWeight = 800, color = '#fff', cardColor = '#1a1a1a',
  seamColor = 'rgba(0,0,0,0.35)', radius = 10, gap = 0.06, style,
}) => {
  const frame = useCurrentFrame();
  const chars = Array.from(value);
  const fromChars = from ? Array.from(from.padStart(chars.length, ' ')) : [];
  const cardIdx = chars.map((c, i) => (isCard(c) ? i : -1)).filter((i) => i >= 0);
  const nCards = cardIdx.length;
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: `${gap}em`, fontSize, fontFamily, fontWeight, lineHeight: 1, fontVariantNumeric: 'tabular-nums', ...style }}>
      {chars.map((c, i) => {
        if (!isCard(c)) {
          const k = cardIdx.filter((j) => j < i).length; // appears with the card before it
          const land = at - (nCards - k) * stagger;
          const o = interpolate(frame, [land - 2, land + 3], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
          return <span key={i} style={{ color: cardColor === 'transparent' ? color : cardColor, opacity: o, margin: '0 -0.02em', alignSelf: 'flex-end', transform: 'translateY(-0.08em)' }}>{c}</span>;
        }
        const k = cardIdx.indexOf(i);
        const land = at - (nCards - 1 - k) * stagger;
        const digit = /[0-9]/.test(c);
        const seq = [fromChars[i] && fromChars[i] !== ' ' ? fromChars[i] : '',
          ...Array.from({ length: spins }, (_, s) => (digit ? String(Math.floor(rnd(i * 7 + s) * 10)) : c)), c];
        const flips = seq.length - 1;
        const start = land - flips * flipDur;
        // which flip are we in?
        const t = (frame - start) / flipDur;
        const fi = Math.max(0, Math.min(flips - 1, Math.floor(t)));
        const q = frame < start ? 0 : frame >= land ? 1 : Math.min(1, t - fi);
        const a = frame < start ? seq[0] : frame >= land ? c : seq[fi];
        const b = frame < start ? seq[0] : frame >= land ? c : seq[fi + 1];
        const e = Easing.in(Easing.quad)(q);
        // last landing gets a damped bounce of the bottom leaf
        const since = frame - land;
        const bounce = since >= 0 && since < 10 ? -16 * Math.exp(-since / 2.5) * Math.sin(since * 1.2) : 0;
        const cardIn = interpolate(frame, [start - 6, start], [0, 1], { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) });
        const w = digit ? '0.7em' : '0.78em';
        return (
          <div key={i} style={{ position: 'relative', width: w, height: '1.18em', transform: `translateY(${(1 - cardIn) * 0.2}em) scale(${0.9 + 0.1 * cardIn})`, opacity: cardIn }}>
            {/* static: top shows the next char, bottom the current one */}
            <Half ch={q < 1 ? b : c} part="top" card={cardColor} color={color} radius={radius} />
            <Half ch={q < 1 ? a : c} part="bottom" card={cardColor} color={color} radius={radius} shade={q > 0 && q < 0.5 ? 0.25 * (e * 2) : 0} />
            {/* the moving leaf */}
            {q > 0 && q < 1 ? (e < 0.5 ? (
              <Half ch={a} part="top" card={cardColor} color={color} radius={radius} shade={e * 0.6}
                style={{ transformOrigin: '50% 100%', transform: `perspective(6em) rotateX(${-e * 2 * 90}deg)`, zIndex: 2 }} />
            ) : (
              <Half ch={b} part="bottom" card={cardColor} color={color} radius={radius} shade={(1 - e) * 0.5}
                style={{ transformOrigin: '50% 0%', transform: `perspective(6em) rotateX(${(1 - e) * 2 * 90}deg)`, zIndex: 2 }} />
            )) : null}
            {bounce !== 0 ? (
              <Half ch={c} part="bottom" card={cardColor} color={color} radius={radius}
                style={{ transformOrigin: '50% 0%', transform: `perspective(6em) rotateX(${bounce}deg)`, zIndex: 2 }} />
            ) : null}
            <div style={{ position: 'absolute', left: 0, right: 0, top: 'calc(50% - 1px)', height: 2, background: seamColor, zIndex: 3 }} />
          </div>
        );
      })}
    </div>
  );
};
