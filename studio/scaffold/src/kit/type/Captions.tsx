import React from 'react';
import { Easing, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';

// Captions that follow a voice word by word. Words come from transcribe: [{word, from, to}] in SECONDS
// (or frames with unit='frame'), relative to `at` = the frame the voice track starts in this Sequence.
// Words are grouped into short pages (max words / max chars / a pause ends a page). Each word pops up on the
// frame it is spoken; the word being said is lit (colour + a plate that slides under it); the page lifts away
// as the next page starts. Works muted: every word is on screen while it is said.

export type CaptionWord = { word: string; from: number; to: number };
export type CaptionsProps = {
  words: CaptionWord[];
  at?: number;
  unit?: 'sec' | 'frame';
  maxWords?: number;
  maxChars?: number;
  pauseBreak?: number; // seconds of silence that end a page
  lead?: number; // frames a word appears BEFORE it is spoken (2 reads naturally)
  fontSize: number;
  fontFamily?: string;
  fontWeight?: number | string;
  color?: string; // words already said / not yet lit
  activeColor?: string; // the word being said
  plateColor?: string; // plate under the word being said; 'none' for no plate
  upcomingOpacity?: number;
  align?: 'left' | 'center';
  uppercase?: boolean;
  // pop: each word pops up as said, the said word is lit on a plate (voice-over over product)
  // cut: each word cuts on (1 frame, no motion) as said and the line builds; page cuts away (recipe "word-by-word build")
  // pill: the phrase sits in one rounded plateColor pill that comes in with blur 8->0 and scale 0.9->1 in 3 f, cut per phrase (speaker on screen)
  mode?: 'pop' | 'cut' | 'pill';
  style?: React.CSSProperties;
};

const back = Easing.bezier(0.34, 1.5, 0.64, 1);
const expoOut = Easing.bezier(0.16, 1, 0.3, 1);
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

export const Captions: React.FC<CaptionsProps> = ({
  words, at = 0, unit = 'sec', maxWords = 4, maxChars = 18, pauseBreak = 0.35, lead = 2, fontSize, fontFamily, fontWeight = 800,
  color = '#fff', activeColor = '#111', plateColor = '#ffd400', upcomingOpacity = 0, align = 'center', uppercase = false, mode = 'pop', style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const toF = (t: number) => at + (unit === 'sec' ? t * fps : t);
  const W = words.map((w) => ({ ...w, f0: toF(w.from), f1: toF(w.to) }));
  // pages
  const pages: (typeof W)[] = [];
  let cur: typeof W = [];
  W.forEach((w, i) => {
    const chars = cur.reduce((s, x) => s + x.word.length + 1, 0) + w.word.length;
    const gap = i > 0 ? (w.f0 - W[i - 1].f1) / fps : 0;
    if (cur.length && (cur.length >= maxWords || chars > maxChars || gap > pauseBreak)) { pages.push(cur); cur = []; }
    cur.push(w);
  });
  if (cur.length) pages.push(cur);
  return (
    <div style={{ position: 'relative', width: '100%', height: fontSize * 2.6, ...style }}>
      {pages.map((pg, pi) => {
        const start = pg[0].f0 - lead - 4;
        const nextStart = pi < pages.length - 1 ? pages[pi + 1][0].f0 - lead - 4 : pg[pg.length - 1].f1 + 18;
        if (frame < start || frame > nextStart + 8) return null;
        const exit = interpolate(frame, [nextStart, nextStart + 7], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
        const txt: React.CSSProperties = { fontSize, fontFamily, fontWeight, lineHeight: 1.05, letterSpacing: '-0.02em', textTransform: uppercase ? 'uppercase' : undefined };
        if (mode !== 'pop') {
          if (frame >= nextStart) return null; // cut away on the next phrase
          const justify = align === 'center' ? 'center' : 'flex-start';
          if (mode === 'cut') {
            return (
              <div key={pi} style={{ position: 'absolute', inset: 0, display: 'flex', flexWrap: 'wrap', alignContent: 'center', justifyContent: justify, fontSize, columnGap: '0.28em', rowGap: '0.06em' }}>
                {pg.map((w, wi) => <span key={wi} style={{ ...txt, color, opacity: frame >= w.f0 - 1 ? 1 : upcomingOpacity }}>{w.word}</span>)}
              </div>
            );
          }
          const pin = interpolate(frame, [start + 4 - lead, start + 7 - lead], [0, 1], { ...clamp, easing: expoOut });
          return (
            <div key={pi} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: justify }}>
              <div style={{ ...txt, color, background: plateColor === 'none' ? undefined : plateColor, padding: '0.16em 0.42em 0.2em', borderRadius: '0.28em',
                maxWidth: '100%', textAlign: align, transform: `scale(${0.9 + 0.1 * pin})`, filter: pin < 1 ? `blur(${(1 - pin) * 8}px)` : undefined, opacity: Math.min(1, pin * 2) }}>
                {pg.map((w) => w.word).join(' ')}
              </div>
            </div>
          );
        }
        return (
          <div key={pi} style={{
            position: 'absolute', inset: 0, display: 'flex', flexWrap: 'wrap', alignContent: 'center', fontSize, columnGap: '0.3em', rowGap: '0.1em',
            justifyContent: align === 'center' ? 'center' : 'flex-start',
            transform: `translateY(${-exit * 40}%) scale(${1 - exit * 0.06})`, opacity: 1 - exit,
          }}>
            {pg.map((w, wi) => {
              const p = interpolate(frame, [w.f0 - lead - 4, w.f0 - lead + 3], [0, 1], { ...clamp, easing: back });
              const on = frame >= w.f0 - lead && frame < (wi < pg.length - 1 ? pg[wi + 1].f0 - lead : w.f1 + 6);
              const plateIn = interpolate(frame, [w.f0 - lead, w.f0 - lead + 4], [0, 1], { ...clamp, easing: expoOut });
              const appeared = frame >= w.f0 - lead - 4;
              return (
                <span key={wi} style={{ position: 'relative', display: 'inline-block', fontSize, fontFamily, fontWeight, lineHeight: 1.05,
                  letterSpacing: '-0.02em', textTransform: uppercase ? 'uppercase' : undefined,
                  opacity: appeared ? interpolate(p, [0, 0.4], [0, 1], clamp) : upcomingOpacity,
                  transform: `translateY(${(1 - p) * 35}%) scale(${0.82 + 0.18 * p})`, transformOrigin: '50% 100%' }}>
                  {plateColor !== 'none' && on ? (
                    <span style={{ position: 'absolute', left: '-0.12em', right: '-0.12em', top: '0.02em', bottom: '-0.02em', background: plateColor,
                      borderRadius: '0.12em', transform: `scale(${0.7 + 0.3 * plateIn}, ${0.5 + 0.5 * plateIn}) rotate(-1.5deg)`, opacity: plateIn }} />
                  ) : null}
                  <span style={{ position: 'relative', color: on ? activeColor : color }}>{w.word}</span>
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};
