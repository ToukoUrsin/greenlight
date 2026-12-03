import React from 'react';
import { Img, staticFile, useCurrentFrame } from 'remotion';
import { ease, lerp, prog } from './motion';

/**
 * A real capture, pixel-exact, moved like a camera would move over it.
 * src: file in public/ (a capture PNG). srcW/srcH: its pixel size. The view goes from rect `from` to rect `to` (in source pixels: x, y, w)
 * between frames a and b; the height of the view follows the frame's aspect. Never show a capture above 100 % of its pixel size:
 * keep from.w and to.w at or above the width of the box in output pixels.
 */
export const Screen: React.FC<{
  src: string; srcW: number; srcH: number; a: number; b: number;
  from: { x: number; y: number; w: number }; to: { x: number; y: number; w: number };
  width: number; height: number; radius?: number; style?: React.CSSProperties; easing?: (t: number) => number;
}> = ({ src, srcW, srcH, a, b, from, to, width, height, radius = 0, style, easing = ease.inOut }) => {
  const frame = useCurrentFrame();
  const p = prog(frame, a, b, easing);
  const x = lerp(from.x, to.x, p), y = lerp(from.y, to.y, p), w = lerp(from.w, to.w, p);
  const s = width / w;
  return (
    <div style={{ width, height, overflow: 'hidden', borderRadius: radius, position: 'relative', ...style }}>
      <Img src={staticFile(src)} style={{ position: 'absolute', left: 0, top: 0, width: srcW, height: srcH, transformOrigin: '0 0', transform: `translate(${-x * s}px, ${-y * s}px) scale(${s})` }} />
    </div>
  );
};
