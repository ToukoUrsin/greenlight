import React from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

// A review card: the card rises with weight and a small rotation settle, a big quote mark punches in,
// the quote types on with a caret, then a short rule draws and the attribution slides in.
// Exit: the card lifts and wipes away upward. Quote and attribution verbatim from DEEP.md / dossier.

const E = { out: Easing.bezier(0.16, 1, 0.3, 1), in: Easing.bezier(0.7, 0, 0.84, 0), inOut: Easing.bezier(0.65, 0, 0.35, 1) };
const prog = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

/** frame on which the typing of `quote` ends, to place the next beat */
export const typedEnd = (quote: string, typeAt: number, cps = 30, fps = 30) => typeAt + Math.ceil((quote.length / cps) * fps);

export type ReviewCardProps = {
  quote: string;
  /** attribution as the source shows it, e.g. "Autumn K. on Google" */
  by: string;
  /** frame the card lands (a beat) */
  at: number;
  /** frame typing starts (default at - 2) */
  typeAt?: number;
  /** characters per second (default 30: about 6 words a second) */
  cps?: number;
  out?: number;
  bg: string;
  fg: string;
  accent: string;
  font: string;
  /** quote font size in px */
  size?: number;
  /** card width in px */
  width?: number;
  radius?: number;
  /** quote font weight */
  weight?: number;
  style?: React.CSSProperties;
};

export const ReviewCard: React.FC<ReviewCardProps> = ({
  quote, by, at, typeAt, cps = 30, out, bg, fg, accent, font, size = 58, width = 880, radius = 28, weight = 700, style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = 16;
  if (frame < at - dur) return null;
  if (out !== undefined && frame > out + 14) return null;
  const tAt = typeAt ?? at - 2;
  const land = spring({ frame: frame - (at - dur), fps, config: { damping: 13, stiffness: 120, mass: 1 }, durationInFrames: dur + 10 });
  const show = prog(frame, at - dur, at - dur + 6, E.out);
  const ex = out === undefined ? 0 : prog(frame, out, out + 12, E.in);

  const n = Math.max(0, Math.min(quote.length, Math.floor(((frame - tAt) * cps) / fps)));
  const typing = n > 0 && n < quote.length;
  const done = typedEnd(quote, tAt, cps, fps);
  const caretOn = typing || (frame >= tAt && (Math.floor((frame - done) / 8) % 2 === 0) && frame < done + 32);
  const mark = spring({ frame: frame - (at - 6), fps, config: { damping: 10, stiffness: 200, mass: 0.7 } });
  const ruleP = prog(frame, done + 2, done + 12, E.inOut);
  const byP = prog(frame, done + 5, done + 17, E.out);

  return (
    <div style={{ position: 'absolute', width, ...style }}>
      <div
        style={{
          background: bg, color: fg, borderRadius: radius, padding: `${size * 1.5}px ${size * 1}px ${size * 0.9}px`, position: 'relative',
          boxShadow: `0 ${30 * land}px ${80 * land}px rgba(0,0,0,${0.28 * land})`,
          opacity: show,
          transform: `translateY(${(1 - land) * 220 - ex * 120}px) rotate(${(1 - land) * -4}deg) scale(${1 - ex * 0.04})`,
          clipPath: `inset(0 0 ${ex * 100}% 0 round ${radius}px)`,
          fontFamily: font,
        }}
      >
        <div style={{ position: 'absolute', left: size * 0.8, top: -size * 0.45, fontSize: size * 3, lineHeight: 1, color: accent, fontWeight: 700,
          transform: `scale(${Math.max(0, mark)}) rotate(${(1 - Math.min(1, mark)) * -30}deg)`, transformOrigin: '30% 60%' }}>{'\u201C'}</div>
        <div style={{ fontSize: size, fontWeight: weight, lineHeight: 1.16, letterSpacing: '-0.015em' }}>
          <span>{quote.slice(0, n)}</span>
          <span style={{ display: 'inline-block', width: 0, position: 'relative' }}>
            <span style={{ position: 'absolute', left: size * 0.04, top: '-0.85em', width: size * 0.08, height: '1.05em', background: accent, opacity: caretOn ? 1 : 0 }} />
          </span>
          <span style={{ opacity: 0 }}>{quote.slice(n)}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: size * 0.3, marginTop: size * 0.6 }}>
          <div style={{ height: Math.max(3, size * 0.06), width: size * 0.9 * ruleP, background: accent }} />
          <div style={{ overflow: 'hidden' }}>
            <div style={{ fontSize: size * 0.5, fontWeight: 400, opacity: byP, transform: `translateX(${(1 - byP) * -40}px)`, letterSpacing: '0.01em' }}>{by}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
