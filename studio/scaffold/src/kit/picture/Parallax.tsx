import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

/**
 * Parallax: a photo made 2.5D. The background plate (product painted out) and the cut-out product move at different
 * speeds as the camera travels, the product can lift off the table (shadow spreads, background goes soft = rack focus),
 * and a light sweep can run across the product only. Make plate + cut with kit/picture/cutout.py; both are the photo's size.
 *
 * Camera framings are normalised to the photo (x, y = point at frame centre, zoom >= 1 over a cover fit).
 * depth: how much more the product moves than the background (0.25 subtle .. 0.8 strong).
 */
type Cam = { x: number; y: number; zoom: number };
const src2url = (s: string) => (/^(https?:|data:|blob:|\/)/.test(s) ? s : staticFile(s));
const camEase = Easing.bezier(0.45, 0, 0.15, 1); // weighted start, long glide in
const outEase = Easing.bezier(0.16, 1, 0.3, 1);

export const Parallax: React.FC<{
  plate: string; cut: string; srcW: number; srcH: number;
  /** frame the move starts (on a beat) */
  at: number;
  /** frames the camera travels */
  dur?: number;
  from?: Cam; to?: Cam;
  depth?: number;
  /** product centre (normalised); scale and lift happen around it. Take it from NAME-cut.json "centre". */
  centre?: [number, number];
  /** 0..1: the product rises off the surface toward camera (scale, shadow, background defocus) */
  lift?: number;
  /** frame the lift lands (default at + 12) */
  liftAt?: number;
  /** degrees the product turns during the move (small: 1..4) */
  turn?: number;
  /** max background blur in px when lifted (rack focus) */
  defocus?: number;
  /** light sweep across the product only */
  sweep?: { at: number; dur?: number; angle?: number; width?: number; color?: string; strength?: number };
  shadow?: string;
  children?: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ plate, cut, srcW, srcH, at, dur = 75, from = { x: 0.5, y: 0.5, zoom: 1.04 }, to = { x: 0.5, y: 0.48, zoom: 1.22 }, depth = 0.5, centre = [0.5, 0.5], lift = 0, liftAt, turn = 0, defocus = 10, sweep, shadow = 'rgba(40,25,15,0.38)', children, style }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const t = interpolate(frame, [at, at + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: camEase });
  const la = liftAt ?? at + 12;
  const l = lift * interpolate(frame, [la - 18, la], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: outEase });
  const zoom = Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * t);
  const cx = from.x + (to.x - from.x) * t, cy = from.y + (to.y - from.y) * t;
  const base = Math.max(W / srcW, H / srcH);
  // background: the camera at depth 1
  const sB = base * zoom;
  const txB = W / 2 - cx * srcW * sB, tyB = H / 2 - cy * srcH * sB;
  // product: same camera, plus extra scale and travel by depth (closer things move more), plus lift
  const zP = 1 + (zoom - from.zoom) * depth + l * 0.08;
  const dx = -(cx - from.x) * srcW * sB * depth, dy = -(cy - from.y) * srcH * sB * depth - l * 0.02 * H;
  const pcx = centre[0] * srcW, pcy = centre[1] * srcH;
  const rot = turn * t;
  // light sweep position
  let sweepEl: React.ReactNode = null;
  if (sweep) {
    const sd = sweep.dur ?? 32;
    const p = interpolate(frame, [sweep.at, sweep.at + sd], [-0.2, 1.2], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.42, 0, 0.3, 1) });
    const w = (sweep.width ?? 0.14) * 100, c = sweep.color ?? '255,250,240', k = sweep.strength ?? 0.9;
    const pos = p * 100;
    if (p > -0.2 && p < 1.2) {
      const ang = 90 + (sweep.angle ?? 18);
      const lay = (mask: string, op: number): React.CSSProperties => ({ position: 'absolute', inset: 0, width: '100%', height: '100%', filter: 'brightness(0) invert(1) sepia(0.15)', opacity: op, mixBlendMode: 'screen', WebkitMaskImage: mask, maskImage: mask });
      sweepEl = (
        <>
          <Img src={src2url(cut)} style={lay(`linear-gradient(${ang}deg, rgba(0,0,0,0) ${pos - w}%, rgba(0,0,0,0.35) ${pos - w * 0.45}%, rgba(0,0,0,1) ${pos}%, rgba(0,0,0,0.35) ${pos + w * 0.45}%, rgba(0,0,0,0) ${pos + w}%)`, k * 0.6)} />
          <Img src={src2url(cut)} style={lay(`linear-gradient(${ang}deg, rgba(0,0,0,0) ${pos + w * 0.5}%, rgba(0,0,0,1) ${pos + w * 0.6}%, rgba(0,0,0,0) ${pos + w * 0.7}%)`, k * 0.5)} />
        </>
      );
    }
  }
  return (
    <AbsoluteFill style={{ overflow: 'hidden', ...style }}>
      <Img src={src2url(plate)} style={{ position: 'absolute', left: 0, top: 0, width: srcW, height: srcH, transformOrigin: '0 0', transform: `translate(${txB}px, ${tyB}px) scale(${sB * (1 + l * 0.02)})`, filter: l > 0.01 ? `blur(${(defocus * l) / sB}px)` : undefined }} />
      <div style={{ position: 'absolute', left: 0, top: 0, width: srcW, height: srcH, transformOrigin: '0 0', transform: `translate(${txB + dx}px, ${tyB + dy}px) scale(${sB})` }}>
        <div style={{ position: 'absolute', inset: 0, transformOrigin: `${pcx}px ${pcy}px`, transform: `scale(${zP}) rotate(${rot}deg)` }}>
          <Img src={src2url(cut)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', filter: `drop-shadow(0px ${(8 + l * 60) / sB}px ${(10 + l * 70) / sB}px ${shadow})` }} />
          {sweepEl}
        </div>
      </div>
      {children}
    </AbsoluteFill>
  );
};
