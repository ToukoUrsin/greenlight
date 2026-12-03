import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';

/**
 * Whip: a whip pan between two pictures. A accelerates out, B decelerates in, the frame streaks with directional motion blur
 * at the fastest frames (SVG blur along the move only), and B lands with a small weighted settle. `at` is the frame of the
 * switch (middle of the whip, put it on the beat); the whole move is `dur` frames centred on it.
 * a / b: any layers (CoverPhoto, Parallax, a video). Each is rendered full frame.
 */
const whipEase = Easing.bezier(0.85, 0, 0.15, 1);

export const Whip: React.FC<{
  a: React.ReactNode; b: React.ReactNode; at: number; dur?: number;
  dir?: 'left' | 'right' | 'up' | 'down';
  /** max blur in px at peak speed */
  blur?: number;
  /** settle overshoot of B in px (as a fraction of frame size) */
  settle?: number;
  /** a gap colour seen between the frames at speed (brand colour reads well); null = frames touch */
  gap?: string | null;
  id?: string;
}> = ({ a, b, at, dur = 12, dir = 'left', blur = 90, settle = 0.025, gap = null, id = 'w' }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const s = at - dur / 2, e = at + dur / 2;
  if (frame < s) return <AbsoluteFill>{a}</AbsoluteFill>;
  const horiz = dir === 'left' || dir === 'right';
  const sign = dir === 'left' || dir === 'up' ? -1 : 1;
  const L = horiz ? W : H;
  const gapPx = gap ? L * 0.12 : 0;
  const p = interpolate(frame, [s, e], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: whipEase });
  const pn = interpolate(frame + 1, [s, e], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: whipEase });
  const speed = Math.abs(pn - p);
  // settle after landing: a damped swing past the rest position
  const k = frame - e;
  const swing = k > 0 ? settle * L * Math.exp(-k / 4) * Math.sin(k / 2.2) * sign : 0;
  const off = p * (L + gapPx) * sign;
  const bl = Math.min(blur, speed * L * 0.55);
  const fid = 'whipblur-' + id;
  const pos = (o: number): React.CSSProperties => ({ position: 'absolute', inset: 0, transform: horiz ? `translateX(${o}px)` : `translateY(${o}px)` });
  const sc = 1 + 0.05 * Math.sin(Math.PI * p);
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: gap ?? '#000' }}>
      <svg width={0} height={0} style={{ position: 'absolute' }}>
        <filter id={fid} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation={horiz ? `${bl} 0` : `0 ${bl}`} edgeMode="duplicate" />
        </filter>
      </svg>
      <AbsoluteFill style={{ transform: `scale(${sc})`, filter: bl > 0.5 ? `url(#${fid})` : undefined }}>
        {frame < e ? <div style={pos(off)}>{a}</div> : null}
        <div style={pos(off - (L + gapPx) * sign + swing)}>{b}</div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
