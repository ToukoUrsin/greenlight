import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

/**
 * MatchCut: a cut on a shape. Mark a round (or any) shape in each photo: the cup rim in A, the bag's logo circle or a cherry in B.
 * A's camera accelerates onto its shape until the shape sits at `point` with radius `radius`; on frame `at` it cuts to B with
 * B's shape at exactly the same place and size, and B's camera carries the motion on and decelerates out to its own framing.
 * The eye stays on the shape, the picture changes under it. Put `at` on a strong beat.
 * Shapes: x, y normalised to the photo; r = radius as a fraction of photo WIDTH.
 */
const src2url = (s: string) => (/^(https?:|data:|blob:|\/)/.test(s) ? s : staticFile(s));
type Pic = { src: string; srcW: number; srcH: number; x: number; y: number; r: number };
type Cam = { x: number; y: number; zoom: number };

const cover = (W: number, H: number, p: Pic, c: Cam) => {
  const s = Math.max(W / p.srcW, H / p.srcH) * c.zoom;
  const iw = p.srcW * s, ih = p.srcH * s;
  const tx = Math.min(0, Math.max(W - iw, W / 2 - c.x * iw)), ty = Math.min(0, Math.max(H - ih, H / 2 - c.y * ih));
  // where the shape centre sits on screen in this framing
  return { s, ax: tx + p.x * iw, ay: ty + p.y * ih };
};

const Layer: React.FC<{ p: Pic; s: number; ax: number; ay: number }> = ({ p, s, ax, ay }) => {
  const { width: W, height: H } = useVideoConfig();
  const iw = p.srcW * s, ih = p.srcH * s;
  // keep the photo covering the frame (edges never show); the shape stays put unless the photo's edge is reached
  const tx = Math.min(0, Math.max(W - iw, ax - p.x * iw)), ty = Math.min(0, Math.max(H - ih, ay - p.y * ih));
  return <Img src={src2url(p.src)} style={{ position: 'absolute', left: 0, top: 0, width: p.srcW, height: p.srcH, maxWidth: 'none', transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${s})` }} />;
};

export const MatchCut: React.FC<{
  a: Pic; b: Pic; at: number;
  /** frames A travels onto its shape before the cut */
  pre?: number;
  /** frames B travels out after the cut */
  post?: number;
  /** A's starting framing (default: whole photo, cover, around its shape) */
  aFrom?: Cam;
  /** B's resting framing (default: whole photo, cover, around its shape) */
  bTo?: Cam;
  /** shape centre on screen at the cut, normalised to the frame */
  point?: { x: number; y: number };
  /** shape radius at the cut as a fraction of the frame's short side */
  radius?: number;
  /** 0..1: a one-frame light flare on the cut (reads as a camera flash on a beat); 0 = clean cut */
  flash?: number;
  /** how far A pushes in past its cover framing before the cut (1.2 subtle .. 2 strong) */
  push?: number;
}> = ({ a, b, at, pre = 24, post = 30, aFrom, bTo, point = { x: 0.5, y: 0.5 }, radius = 0.3, flash = 0, push = 1.4 }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  // never smaller than a cover framing of either photo (that would show the frame edge): push at least 12 % past cover
  const coverR = (p: Pic) => p.r * p.srcW * Math.max(W / p.srcW, H / p.srcH) * 1.12;
  const R = Math.max(radius * Math.min(W, H), coverR(a) * push, coverR(b));
  const PX = point.x * W, PY = point.y * H;
  if (frame < at) {
    const f0 = cover(W, H, a, aFrom ?? { x: a.x, y: a.y, zoom: 1 });
    const sCut = R / (a.r * a.srcW);
    // ease in: slow start, fastest at the cut
    const t = interpolate(frame, [at - pre, at], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.55, 0, 0.85, 0.45) });
    const s = Math.exp(Math.log(f0.s) + (Math.log(sCut) - Math.log(f0.s)) * t);
    return <AbsoluteFill style={{ overflow: 'hidden', background: '#000' }}><Layer p={a} s={s} ax={f0.ax + (PX - f0.ax) * t} ay={f0.ay + (PY - f0.ay) * t} /></AbsoluteFill>;
  }
  const f1 = cover(W, H, b, bTo ?? { x: b.x, y: b.y, zoom: 1 });
  const sCut = R / (b.r * b.srcW);
  const t = interpolate(frame, [at, at + post], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.15, 0.55, 0.3, 1) });
  const s = Math.exp(Math.log(sCut) + (Math.log(f1.s) - Math.log(sCut)) * t);
  const fl = flash * interpolate(frame, [at, at + 3], [1, 0], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: '#000' }}>
      <Layer p={b} s={s} ax={PX + (f1.ax - PX) * t} ay={PY + (f1.ay - PY) * t} />
      {fl > 0 ? <AbsoluteFill style={{ background: `radial-gradient(circle at ${point.x * 100}% ${point.y * 100}%, rgba(255,255,255,${fl}) 0%, rgba(255,255,255,${fl * 0.4}) 35%, rgba(255,255,255,0) 70%)` }} /> : null}
    </AbsoluteFill>
  );
};
