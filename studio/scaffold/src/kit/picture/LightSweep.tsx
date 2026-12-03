import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

/**
 * LightSweep: a band of light travels across the PRODUCT ONLY (masked by its cut-out), the way a studio light rakes over foil,
 * glass or a glossy bag. Use it on its own (photo cover-fitted, optional slow push) or put <Sheen> inside any box that shows the
 * cut-out photo at 100 % x 100 %. Several passes: give `at` as an array of beat frames.
 */
const src2url = (s: string) => (/^(https?:|data:|blob:|\/)/.test(s) ? s : staticFile(s));
const sweepEase = Easing.bezier(0.42, 0, 0.3, 1);

export const Sheen: React.FC<{ cut: string; at: number | number[]; dur?: number; angle?: number; width?: number; color?: string; strength?: number; blend?: React.CSSProperties['mixBlendMode'] }> = ({ cut, at, dur = 32, angle = 18, width = 0.12, color = '255,250,240', strength = 0.75, blend = 'screen' }) => {
  const frame = useCurrentFrame();
  const ats = Array.isArray(at) ? at : [at];
  const a = ats.filter((x) => x <= frame).pop();
  if (a === undefined || frame > a + dur) return null;
  const p = interpolate(frame, [a, a + dur], [-0.2, 1.2], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: sweepEase });
  const w = width * 100, pos = p * 100, k = strength;
  const m = src2url(cut);
  // The light is a white copy of the cut-out (its own alpha keeps it on the product) shown through a gradient mask.
  // Gradient masks are synchronous and <Img> is awaited by the renderer, so the sweep never drops a frame.
  const band = (a0: number, peak: number, core: number) => `linear-gradient(${90 + angle}deg, rgba(0,0,0,0) ${pos - a0}%, rgba(0,0,0,${peak * 0.35}) ${pos - a0 * 0.45}%, rgba(0,0,0,${peak}) ${pos - core}%, rgba(0,0,0,${peak}) ${pos + core}%, rgba(0,0,0,${peak * 0.35}) ${pos + a0 * 0.45}%, rgba(0,0,0,0) ${pos + a0}%)`;
  const layer = (mask: string, op: number): React.CSSProperties => ({ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', filter: `brightness(0) invert(1) sepia(${color === '255,250,240' ? 0.15 : 0})`, opacity: op, mixBlendMode: blend, WebkitMaskImage: mask, maskImage: mask });
  return (
    <>
      <Img src={m} style={layer(band(w, 1, w * 0.06), k * 0.75)} />
      <Img src={m} style={layer(`linear-gradient(${90 + angle}deg, rgba(0,0,0,0) ${pos + w * 0.5}%, rgba(0,0,0,1) ${pos + w * 0.6}%, rgba(0,0,0,0) ${pos + w * 0.7}%)`, k * 0.6)} />
    </>
  );
};

/** Whole layer: photo (cover, centred on `focus`, slow push from zoom to zoom * 1.06) with the sweep on the product. */
export const LightSweep: React.FC<{
  src: string; cut: string; srcW: number; srcH: number;
  at: number | number[]; dur?: number; angle?: number; width?: number; color?: string; strength?: number; blend?: React.CSSProperties['mixBlendMode'];
  focus?: { x: number; y: number; zoom: number };
  /** frames of the slow push under the sweep (starts at the first `at` minus 10) */
  push?: number;
  children?: React.ReactNode; style?: React.CSSProperties;
}> = ({ src, cut, srcW, srcH, at, dur, angle, width, color, strength, blend, focus = { x: 0.5, y: 0.5, zoom: 1.05 }, push = 60, children, style }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const a0 = (Array.isArray(at) ? at[0] : at) - 10;
  const zp = focus.zoom * (1 + 0.06 * interpolate(frame, [a0, a0 + push], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.33, 0, 0.2, 1) }));
  const s = Math.max(W / srcW, H / srcH) * zp;
  const iw = srcW * s, ih = srcH * s;
  const tx = Math.min(0, Math.max(W - iw, W / 2 - focus.x * iw)), ty = Math.min(0, Math.max(H - ih, H / 2 - focus.y * ih));
  return (
    <AbsoluteFill style={{ overflow: 'hidden', ...style }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: srcW, height: srcH, transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${s})` }}>
        <Img src={src2url(src)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
        <Sheen cut={cut} at={at} dur={dur} angle={angle} width={width} color={color} strength={strength} blend={blend} />
      </div>
      {children}
    </AbsoluteFill>
  );
};
