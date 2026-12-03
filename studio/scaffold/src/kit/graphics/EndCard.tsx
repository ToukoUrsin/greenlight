import React from 'react';
import { Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { measureText } from '@remotion/layout-utils';

// The end card builds on beats: a brand-colour field sweeps up over the last shot (sweep),
// the logo opens from a circle and sharpens (`at`), a line draws out from under it,
// the offer line rises word by word (`offerAt`), the where-to-buy line tracks in and a rounded outline
// draws around it (`whereAt`). Then it holds, alive (a 2 % push), readable for 1.2 s or more.
// Logo = their file. Offer and where-to-buy verbatim from PLAN.md. Lays itself out for 9:16 and 16:9.

const E = { out: Easing.bezier(0.16, 1, 0.3, 1), inOut: Easing.bezier(0.76, 0, 0.24, 1), sweep: Easing.bezier(0.83, 0, 0.17, 1) };
const prog = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

const Words: React.FC<{ text: string; at: number; size: number; color: string; weight: number; stagger?: number }> = ({ text, at, size, color, weight, stagger = 2 }) => {
  const frame = useCurrentFrame();
  const words = text.split(' ');
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0 0.26em', fontSize: size, fontWeight: weight, color, lineHeight: 1.08, letterSpacing: '-0.015em' }}>
      {words.map((w, i) => {
        const p = prog(frame, at + i * stagger - 12, at + i * stagger, E.out); // first word lands on at
        return (
          <span key={i} style={{ display: 'inline-block', overflow: 'hidden', paddingBottom: '0.1em', marginBottom: '-0.1em' }}>
            <span style={{ display: 'inline-block', transform: `translateY(${(1 - p) * 108}%) rotate(${(1 - p) * 4}deg)`, transformOrigin: 'left bottom' }}>{w}</span>
          </span>
        );
      })}
    </div>
  );
};

export type EndCardProps = {
  /** file in public/ (their logo) */
  logo: string;
  /** logo's pixel size, to keep its aspect */
  logoW: number;
  logoH: number;
  /** frame the logo is fully open (a beat) */
  at: number;
  offer?: string;
  offerAt?: number;
  where?: string;
  whereAt?: number;
  bg: string;
  fg: string;
  accent: string;
  font: string;
  /** sweep the field up over what is under it (default true) */
  sweep?: boolean;
  /** instead of a flat field: the picture under the card stays and goes soft (backdrop blur + a light veil of bg).
      Real end cards keep the product under the type. Overrides sweep. */
  blur?: number;
  /** veil opacity in blur mode (default 0.55) */
  veil?: number;
  /** logo width on screen in px (default: 46 % of the short side) */
  logoSize?: number;
  /** offer size px (default: 6.2 % of the short side) */
  offerSize?: number;
  whereSize?: number;
};

export const EndCard: React.FC<EndCardProps> = ({
  logo, logoW, logoH, at, offer, offerAt, where, whereAt, bg, fg, accent, font, sweep = true, blur, veil = 0.55, logoSize, offerSize, whereSize,
}) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const short = Math.min(width, height);
  const wide = width > height;
  const lw = logoSize ?? short * (wide ? 0.4 : 0.5);
  const lh = (lw * logoH) / logoW;
  const os = offerSize ?? short * 0.062;
  const ws = whereSize ?? short * 0.04;
  const sw = sweep ? prog(frame, at - 20, at - 6, E.sweep) : 1;
  if (frame < at - 20) return null;
  const open = prog(frame, at - 10, at, E.out);
  const sharp = prog(frame, at - 10, at + 2, E.out);
  const hold = 1 + Math.max(0, frame - at) * 0.0007; // the card never sits dead
  const line = prog(frame, at - 2, at + 12, E.inOut);
  const wAt = whereAt ?? at + 40;
  const wp = prog(frame, wAt - 12, wAt, E.out);
  const pill = prog(frame, wAt - 6, wAt + 14, E.inOut);
  let tw = ws * (where ?? '').length * 0.62;
  try { if (where) tw = measureText({ text: where, fontFamily: font, fontSize: ws, fontWeight: '700', letterSpacing: `${0.02 * ws}px` }).width; } catch { /* estimate */ }
  const pw = tw + ws * 2.4;
  const ph = ws * 2.3;
  const per = 2 * (pw - ph) + Math.PI * ph;

  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', fontFamily: font }}>
      {blur ? (
        <div style={{ position: 'absolute', inset: 0, backdropFilter: `blur(${prog(frame, at - 20, at - 4, E.out) * blur}px)`,
          backgroundColor: `color-mix(in srgb, ${bg} ${Math.round(prog(frame, at - 20, at - 4, E.out) * veil * 100)}%, transparent)` }} />
      ) : (
        <div style={{ position: 'absolute', inset: 0, background: bg, clipPath: `inset(${(1 - sw) * 100}% 0 0 0)` }} />
      )}
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        gap: short * 0.045, transform: `scale(${hold})`, paddingBottom: wide ? 0 : height * 0.04 }}>
        <div style={{ width: lw, height: lh, clipPath: `circle(${open * 75}% at 50% 50%)`, transform: `scale(${1.14 - 0.14 * sharp})`, filter: `blur(${(1 - sharp) * 10}px)` }}>
          <Img src={staticFile(logo)} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        </div>
        <div style={{ width: lw * 0.7, height: Math.max(3, short * 0.005), background: accent, transform: `scaleX(${line})` }} />
        {offer && offerAt !== undefined ? (
          <div style={{ maxWidth: wide ? width * 0.62 : width * 0.84, textAlign: 'center' }}>
            <Words text={offer} at={offerAt} size={os} color={fg} weight={700} />
          </div>
        ) : null}
        {where ? (
          <div style={{ position: 'relative', width: pw, height: ph, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width={pw} height={ph} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
              <rect x={1.5} y={1.5} width={pw - 3} height={ph - 3} rx={(ph - 3) / 2} fill="none" stroke={accent} strokeWidth={3}
                strokeDasharray={`${per * pill} ${per}`} />
            </svg>
            <div style={{ fontSize: ws, fontWeight: 700, color: fg, opacity: wp, letterSpacing: `${0.02 + (1 - wp) * 0.35}em`, whiteSpace: 'nowrap' }}>{where}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
