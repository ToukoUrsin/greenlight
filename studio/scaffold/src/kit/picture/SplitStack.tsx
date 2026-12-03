import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

/**
 * SplitStack: one layout for both formats. In 16:9 the picture takes one side and the type the other; in 9:16 the picture
 * sits on top and the type below. It BUILDS: the picture window opens from the seam outward while the photo inside settles
 * from a push (a window onto a moving shot, not a slide), the brand plate slides in under the type, and an accent rule
 * draws along the seam. `out` (optional) closes it: the picture window shuts toward its edge, the plate leaves.
 * Type goes in children (use the scaffold's MaskWords etc., timed after `at + 8`).
 */
const src2url = (s: string) => (/^(https?:|data:|blob:|\/)/.test(s) ? s : staticFile(s));
const expoOut = Easing.bezier(0.16, 1, 0.3, 1);
const quartIn = Easing.bezier(0.7, 0, 0.84, 0);

export const SplitStack: React.FC<{
  photo: { src: string; srcW: number; srcH: number; x?: number; y?: number; zoom?: number };
  at: number; out?: number;
  /** wide: picture on the left or right */
  side?: 'left' | 'right';
  /** share of the frame the picture takes (wide: width share, tall: height share) */
  wideShare?: number; tallShare?: number;
  bg?: string; accent?: string;
  /** frames the window takes to open */
  open?: number;
  /** a layer drawn over the photo inside the picture window (a Sheen, a sticker) */
  overPhoto?: React.ReactNode;
  children?: React.ReactNode;
  typeStyle?: React.CSSProperties;
}> = ({ photo, at, out, side = 'left', wideShare = 0.52, tallShare = 0.58, bg = '#f4efe6', accent = '#c8102e', open = 22, overPhoto, children, typeStyle }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const wide = W > H;
  const o = interpolate(frame, [at, at + open], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: expoOut });
  const c = out !== undefined ? interpolate(frame, [out, out + 14], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: quartIn }) : 0;
  // picture window
  const pw = wide ? W * wideShare : W, ph = wide ? H : H * tallShare;
  const px = wide ? (side === 'left' ? 0 : W - pw) : 0, py = 0;
  // the window opens from the seam outward (wide) or from the seam upward (tall)
  const seamFrac = 1 - o + c; // 1 = closed at the seam, 0 = fully open
  const clip = wide
    ? side === 'left' ? `inset(0 0 0 ${Math.min(1, seamFrac) * pw}px)` : `inset(0 ${Math.min(1, seamFrac) * pw}px 0 0)`
    : `inset(${Math.min(1, seamFrac) * ph}px 0 0 0)`;
  // photo inside: cover-fit to the window, settles from a push (zoom 1.25 -> 1) while it opens, then creeps
  const z0 = photo.zoom ?? 1;
  const z = z0 * (1 + 0.25 * (1 - o)) * (1 + Math.max(0, frame - at - open) * 0.0005);
  const s = Math.max(pw / photo.srcW, ph / photo.srcH) * z;
  const iw = photo.srcW * s, ih = photo.srcH * s;
  const fx = photo.x ?? 0.5, fy = photo.y ?? 0.5;
  const tx = Math.min(0, Math.max(pw - iw, pw / 2 - fx * iw)), ty = Math.min(0, Math.max(ph - ih, ph / 2 - fy * ih));
  // type plate slides in from the far side, a beat behind the window
  const tp = interpolate(frame, [at + 4, at + 4 + open], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: expoOut });
  const tw = wide ? W - pw : W, th = wide ? H : H - ph;
  const tx0 = wide ? (side === 'left' ? pw : 0) : 0, ty0 = wide ? 0 : ph;
  const slide = (1 - tp + c) * (wide ? (side === 'left' ? 1 : -1) * tw * 0.35 : th * 0.35);
  // accent rule along the seam
  const r = interpolate(frame, [at + 6, at + 6 + open], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: expoOut }) * (1 - c);
  const ruleThick = Math.round(Math.min(W, H) * 0.008);
  return (
    <AbsoluteFill style={{ background: bg, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: tx0, top: ty0, width: tw, height: th, transform: wide ? `translateX(${slide}px)` : `translateY(${slide}px)`, opacity: Math.min(1, tp * 1.6) * (1 - c), display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: wide ? '60px 96px' : '72px 96px', boxSizing: 'border-box', ...typeStyle }}>
        {children}
      </div>
      <div style={{ position: 'absolute', left: px, top: py, width: pw, height: ph, overflow: 'hidden', clipPath: clip }}>
        <Img src={src2url(photo.src)} style={{ position: 'absolute', left: 0, top: 0, width: photo.srcW, height: photo.srcH, maxWidth: 'none', transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${s})` }} />
        {overPhoto}
      </div>
      {wide ? (
        <div style={{ position: 'absolute', left: (side === 'left' ? pw : W - pw) - ruleThick / 2, top: H * (1 - r) / 2, width: ruleThick, height: H * r, background: accent }} />
      ) : (
        <div style={{ position: 'absolute', top: ph - ruleThick / 2, left: W * (1 - r) / 2, height: ruleThick, width: W * r, background: accent }} />
      )}
    </AbsoluteFill>
  );
};
