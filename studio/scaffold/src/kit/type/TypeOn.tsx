import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// A line typed on with a human rhythm (uneven but deterministic), a block/bar cursor that is solid while typing
// and blinks when idle. `at` = frame the first character appears. Optional erase (backspace) at `eraseAt`.

const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export type TypeOnProps = {
  text: string;
  at: number;
  cps?: number; // characters per second at 30 fps (average)
  fps?: number;
  jitter?: number; // 0..1, how uneven the rhythm is
  pauseAfter?: string; // characters after which the typist pauses a little (e.g. ',.!?')
  eraseAt?: number; // frame the backspacing starts
  eraseCps?: number;
  cursor?: 'bar' | 'block' | 'none';
  cursorColor?: string;
  hideCursorAt?: number;
  fontSize: number;
  fontFamily?: string;
  fontWeight?: number | string;
  color?: string;
  letterSpacing?: string;
  style?: React.CSSProperties;
};

export const typeOnDoneFrame = (text: string, at: number, cps = 18, fps = 30, jitter = 0.6, pauseAfter = ',.!?') => {
  let t = at; const chars = Array.from(text);
  chars.forEach((c, i) => { t += (fps / cps) * (1 - jitter / 2 + rnd(i) * jitter) + (pauseAfter.includes(c) ? fps * 0.18 : 0); });
  return Math.ceil(t);
};

export const TypeOn: React.FC<TypeOnProps> = ({
  text, at, cps = 18, fps = 30, jitter = 0.6, pauseAfter = ',.!?', eraseAt, eraseCps = 40, cursor = 'bar', cursorColor,
  hideCursorAt, fontSize, fontFamily, fontWeight = 600, color = '#fff', letterSpacing = '-0.01em', style,
}) => {
  const frame = useCurrentFrame();
  const chars = Array.from(text);
  // frame each char appears
  const times: number[] = []; let t = at;
  chars.forEach((c, i) => { times.push(t); t += (fps / cps) * (1 - jitter / 2 + rnd(i) * jitter) + (pauseAfter.includes(c) ? fps * 0.18 : 0); });
  let n = times.filter((x) => frame >= x).length;
  if (eraseAt !== undefined && frame >= eraseAt) n = Math.max(0, chars.length - Math.floor(((frame - eraseAt) * eraseCps) / fps));
  const lastT = n > 0 ? times[n - 1] : at;
  const typing = frame >= at - 1 && (n < chars.length || frame - lastT < 8) && !(eraseAt !== undefined && frame >= eraseAt && n === 0);
  const blinkOn = typing || Math.floor((frame - lastT) / 15) % 2 === 0;
  const showCursor = cursor !== 'none' && frame >= at - 12 && (hideCursorAt === undefined || frame < hideCursorAt) && blinkOn;
  const cIn = interpolate(frame, [at - 12, at - 4], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const cursorEl = (
    <span style={{
      display: 'inline-block', verticalAlign: 'baseline', marginLeft: cursor === 'bar' ? '0.04em' : '0.02em',
      width: cursor === 'block' ? '0.55em' : '0.075em', height: '0.9em', transform: `translateY(0.1em) scaleY(${cIn})`,
      background: cursorColor ?? color, opacity: showCursor ? 1 : 0,
    }} />
  );
  // group typed glyphs into words: no break inside a word, no leading space on a wrapped line, cursor sticks to the last word
  const groups: React.ReactNode[][] = [[]];
  const breaks = new Set<number>();
  chars.slice(0, n).forEach((c, i) => {
    if (c === ' ') { groups.push([]); return; }
    if (c === '\n') { groups.push([]); breaks.add(groups.length - 1); return; }
    const age = frame - times[i];
    const erasing = eraseAt !== undefined && frame >= eraseAt;
    const s = erasing ? 1 : interpolate(age, [0, 3], [1.18, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
    groups[groups.length - 1].push(<span key={i} style={{ display: 'inline-block', transform: `scale(${s})`, transformOrigin: '50% 80%' }}>{c}</span>);
  });
  return (
    <div style={{ fontSize, fontFamily, fontWeight, color, letterSpacing, lineHeight: 1.1, ...style }}>
      {groups.map((g, gi) => (
        <React.Fragment key={gi}>
          {breaks.has(gi) ? <br /> : gi > 0 ? ' ' : null}
          <span style={{ whiteSpace: 'nowrap' }}>{g}{gi === groups.length - 1 ? cursorEl : null}</span>
        </React.Fragment>
      ))}
    </div>
  );
};
