import React from 'react';
import { AbsoluteFill, Sequence, interpolate, staticFile, useCurrentFrame } from 'remotion';
import type { FilmProps, FilmShot } from './types';
import { ensureFonts } from './fonts';
import { ShotView } from './Shots';
import { EndCard, Overlay } from './Overlays';
import { clamp, easeInOut, easeOut, inkPair } from './util';

// One grade over every shot (generated, 3D or photo) holds the film together: the colour chain is baked into the media in prepare,
// here a vignette over the pictures and fine grain over everything (so a type card is never a dead flat frame either).
const Vignette: React.FC<{ p: FilmProps }> = ({ p }) => {
  const g = p.grade;
  return (
    <>
      {g.tintOpacity > 0 ? <AbsoluteFill style={{ background: g.tint, mixBlendMode: 'soft-light', opacity: g.tintOpacity }} /> : null}
      {g.vignette > 0 ? <AbsoluteFill style={{ background: `radial-gradient(120% 85% at 50% 45%, rgba(0,0,0,0) 55%, rgba(0,0,0,${g.vignette}) 100%)` }} /> : null}
    </>
  );
};
const Grain: React.FC<{ p: FilmProps }> = ({ p }) => {
  const frame = useCurrentFrame();
  const g = p.grade;
  return g.grain > 0 ? <AbsoluteFill style={{ backgroundImage: `url(${staticFile('grain.png')})`, backgroundSize: '540px 540px', backgroundPosition: `${(frame * 173) % 540}px ${(frame * 311) % 540}px`, opacity: g.grain * 0.75 }} /> : null;
};

// A two-frame lift on the drop.
const Flash: React.FC<{ at: number; color: string }> = ({ at, color }) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [at - 1, at, at + 5], [0, 0.22, 0], clamp);
  return o > 0 ? <AbsoluteFill style={{ background: color, opacity: o }} /> : null;
};

// Designed transitions on the beat. A push moves both pictures: the outgoing shot plays on for a few frames and slides off while the
// incoming one slides in on the cut frame (the audio lane's effect peaks there). Everything else is a cut with a settle; the drop is a punch.
const trLen = (p: FilmProps) => (p.motion === 'snappy' ? 7 : 11);
const END_EXT = 14;
type Tr = FilmShot['trans'] | 'under';
const Layer: React.FC<{ p: FilmProps; shot: FilmShot; next?: Tr }> = ({ p, shot, next }) => {
  const frame = useCurrentFrame();
  const T = trLen(p);
  const ease = p.motion === 'snappy' ? easeOut : easeInOut;
  let translate: string | undefined;
  if ((shot.trans === 'push' || shot.trans === 'push-up') && frame < T) {
    const k = 1 - interpolate(frame, [0, T], [0, 1], { ...clamp, easing: ease });
    translate = shot.trans === 'push' ? `${(k * 100).toFixed(3)}% 0%` : `0% ${(k * 100).toFixed(3)}%`;
  } else if ((next === 'push' || next === 'push-up') && frame >= shot.dur) {
    const k = interpolate(frame, [shot.dur, shot.dur + T], [0, 1], { ...clamp, easing: ease });
    translate = next === 'push' ? `${(-k * 100).toFixed(3)}% 0%` : `0% ${(-k * 100).toFixed(3)}%`;
  }
  return (<AbsoluteFill style={translate ? { translate } : undefined}><ShotView p={p} shot={shot} ext={ext(p, next)} /></AbsoluteFill>);
};
const ext = (p: FilmProps, next?: Tr) => (next === 'push' || next === 'push-up' ? trLen(p) : next === 'under' ? END_EXT : 0);

export const Ad: React.FC<FilmProps> = (p) => {
  ensureFonts([p.fonts.display, p.fonts.text, p.fonts.condensed, p.fonts.mono]);
  const { light } = inkPair(p.palette);
  const snapEnd = p.typeMotion === 'snap' || p.template === 'tech-launch';
  // what comes after each shot: the next shot's transition, or the end card (a push up for snap looks, a wipe over the last picture otherwise)
  const nextOf = (i: number): Tr => (i < p.shots.length - 1 ? p.shots[i + 1].trans : snapEnd ? 'push-up' : 'under');
  const seq = (type: boolean) => p.shots.map((s, i) => ((s.kind === 'type') === type ? (
    <Sequence key={s.id} from={s.from} durationInFrames={s.dur + ext(p, nextOf(i))} name={`${type ? 'type' : 'shot'} ${s.id}`}>
      <Layer p={p} shot={s} next={nextOf(i)} />
    </Sequence>
  ) : null));
  const endT = trLen(p);
  return (
    <AbsoluteFill style={{ background: p.palette.bg, fontFamily: p.fonts.text }}>
      <AbsoluteFill>{seq(false)}</AbsoluteFill>
      <Vignette p={p} />
      {seq(true)}
      {p.shots.map((s) => (
        <Sequence key={'o' + s.id} from={s.from} durationInFrames={s.dur} name={`overlay ${s.id}`}>
          <Overlay p={p} shot={s} />
        </Sequence>
      ))}
      <Sequence from={p.end.from} durationInFrames={p.end.dur} name="end card">
        <EndPush on={snapEnd} len={endT} ease={p.motion === 'snappy' ? 'out' : 'inout'}><EndCard p={p} /></EndPush>
      </Sequence>
      <Grain p={p} />
      {p.dropFrame != null ? <Flash at={p.dropFrame} color={light} /> : null}
    </AbsoluteFill>
  );
};
const EndPush: React.FC<{ on: boolean; len: number; ease: 'out' | 'inout'; children: React.ReactNode }> = ({ on, len, ease, children }) => {
  const frame = useCurrentFrame();
  if (!on || frame >= len) return <AbsoluteFill>{children}</AbsoluteFill>;
  const k = 1 - interpolate(frame, [0, len], [0, 1], { ...clamp, easing: ease === 'out' ? easeOut : easeInOut });
  return <AbsoluteFill style={{ translate: `0% ${(k * 100).toFixed(3)}%` }}>{children}</AbsoluteFill>;
};
