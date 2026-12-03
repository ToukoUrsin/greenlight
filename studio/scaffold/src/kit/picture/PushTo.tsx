import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

/**
 * PushTo: a camera push on a photo that LANDS on a named detail (a label, a foil edge, the latte art).
 * The photo starts as a full-frame cover shot (or `from`), the camera travels with weight and settles on `detail`
 * so that the detail fills `fill` of the frame width. A soft spring settle (no bounce unless `overshoot`) makes
 * it feel like a dolly with mass, not a zoom slider. Works at 1080x1920 and 1920x1080: framing is computed per frame size.
 *
 * Coordinates are normalised to the photo: x,y in 0..1 of its width/height, w = width of the detail as a fraction of photo width.
 */
export type Detail = { x: number; y: number; w: number };
type Cam = { x: number; y: number; zoom: number };

const src2url = (s: string) => (/^(https?:|data:|blob:|\/)/.test(s) ? s : staticFile(s));
const quartInOut = Easing.bezier(0.76, 0, 0.24, 1);
const expoOut = Easing.bezier(0.16, 1, 0.3, 1);

/** cover framing of a srcW x srcH photo in a W x H box, zoomed by `zoom` around point (x,y); never shows an edge. */
export const coverFrame = (W: number, H: number, srcW: number, srcH: number, c: Cam) => {
  const s = Math.max(W / srcW, H / srcH) * Math.max(1, c.zoom);
  const iw = srcW * s, ih = srcH * s;
  const tx = Math.min(0, Math.max(W - iw, W / 2 - c.x * iw));
  const ty = Math.min(0, Math.max(H - ih, H / 2 - c.y * ih));
  return { s, tx, ty };
};

export const PushTo: React.FC<{
  src: string; srcW: number; srcH: number;
  /** frame the camera arrives on the detail (put it on a beat) */
  at: number;
  /** frames the push takes before `at` */
  dur?: number;
  detail: Detail;
  /** fraction of frame width the detail fills when landed (0.5..0.9) */
  fill?: number;
  /** starting camera (default: whole photo, centred on the detail) */
  from?: Cam;
  /** 0 = critically damped landing, 1 = a small, weighted overshoot */
  overshoot?: number;
  /** keep creeping in after landing (scale per frame), so the hold is never dead */
  creep?: number;
  /** a soft vignette that tightens onto the detail as the camera lands (0..1) */
  vignette?: number;
  /** content drawn above the photo once landed (callout, type); receives landing progress 0..1 */
  children?: (landed: number) => React.ReactNode;
  style?: React.CSSProperties;
}> = ({ src, srcW, srcH, at, dur = 36, detail, fill = 0.7, from, overshoot = 0.35, creep = 0.0006, vignette = 0.35, children, style }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H, fps } = useVideoConfig();
  const start = at - dur;
  const base = Math.max(W / srcW, H / srcH);
  const zEnd = Math.max(1, (fill * W) / (detail.w * srcW * base));
  const f0: Cam = from ?? { x: detail.x, y: detail.y, zoom: 1 };
  // travel: quart in-out to 92 %, then a spring carries the last 8 % with optional overshoot (the weight)
  const travel = interpolate(frame, [start, at - 4], [0, 0.92], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: quartInOut });
  const sp = spring({ frame: frame - (at - 6), fps, config: { damping: overshoot > 0 ? 14 - overshoot * 6 : 200, stiffness: 140, mass: 1 } });
  const p = frame < at - 6 ? travel : 0.92 + 0.08 * sp;
  // interpolate zoom geometrically (constant perceived speed) and position linearly
  const zoom = Math.exp(Math.log(f0.zoom) + (Math.log(zEnd) - Math.log(f0.zoom)) * p) * (1 + Math.max(0, frame - at) * creep);
  const cam: Cam = { x: f0.x + (detail.x - f0.x) * Math.min(1, p), y: f0.y + (detail.y - f0.y) * Math.min(1, p), zoom };
  const { s, tx, ty } = coverFrame(W, H, srcW, srcH, cam);
  // speed blur: a touch of blur while the camera is fastest, none at rest
  const v = Math.abs(interpolate(frame + 1, [start, at - 4], [0, 0.92], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: quartInOut }) - travel);
  const blur = Math.min(2.2, v * 60);
  const landed = interpolate(frame, [at - 6, at + 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: expoOut });
  const vg = vignette * interpolate(frame, [start, at], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ overflow: 'hidden', ...style }}>
      <Img src={src2url(src)} style={{ position: 'absolute', left: 0, top: 0, width: srcW, height: srcH, transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${s})`, filter: blur > 0.15 ? `blur(${blur / s}px)` : undefined }} />
      {vg > 0 ? <AbsoluteFill style={{ background: `radial-gradient(ellipse 70% 60% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,${vg}) 100%)` }} /> : null}
      {children ? children(landed) : null}
    </AbsoluteFill>
  );
};

/** A photo, cover-fitted, with an optional slow camera between two framings. The plain picture layer the other kit parts sit on. */
export const CoverPhoto: React.FC<{ src: string; srcW: number; srcH: number; from?: Cam; to?: Cam; at?: number; dur?: number; style?: React.CSSProperties }> = ({ src, srcW, srcH, from = { x: 0.5, y: 0.5, zoom: 1 }, to, at = 0, dur = 90, style }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const t = to ? interpolate(frame, [at, at + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.33, 0, 0.2, 1) }) : 0;
  const e = to ?? from;
  const cam = { x: from.x + (e.x - from.x) * t, y: from.y + (e.y - from.y) * t, zoom: Math.exp(Math.log(from.zoom) + (Math.log(e.zoom) - Math.log(from.zoom)) * t) };
  const { s, tx, ty } = coverFrame(W, H, srcW, srcH, cam);
  return (
    <AbsoluteFill style={{ overflow: 'hidden', ...style }}>
      <Img src={src2url(src)} style={{ position: 'absolute', left: 0, top: 0, width: srcW, height: srcH, transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${s})` }} />
    </AbsoluteFill>
  );
};
