import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

/**
 * ProductWipe: the product itself wipes the frame. The cut-out product, big, sweeps across the picture; scene B is revealed
 * exactly behind it (its trailing edge is the wipe line), A is pushed on a little as the product passes, the product leans into
 * the move and streaks with motion blur at peak speed, with a soft shadow on the frame under it.
 * `at` = the frame the product's centre crosses the middle of the frame (put it on the beat). Total move = `dur` frames.
 * bbox from NAME-cut.json (normalised 0..1) so only the product is drawn.
 */
const src2url = (s: string) => (/^(https?:|data:|blob:|\/)/.test(s) ? s : staticFile(s));
const wipeEase = Easing.bezier(0.65, 0, 0.35, 1);

export const ProductWipe: React.FC<{
  a: React.ReactNode; b: React.ReactNode;
  cut: string; srcW: number; srcH: number; bbox: [number, number, number, number];
  at: number; dur?: number;
  dir?: 'left' | 'right' | 'up' | 'down';
  /** product size: its long side as a fraction of the frame's short side (0.7..1.6; >1 fills the frame) */
  size?: number;
  /** degrees the product leans into the move at peak speed */
  lean?: number;
  /** base rotation of the product (e.g. 90 to lay a bar across a vertical wipe) */
  rotate?: number;
  blur?: number;
  shadow?: string;
  id?: string;
}> = ({ a, b, cut, srcW, srcH, bbox, at, dur = 20, dir = 'left', size = 1.0, lean = 6, rotate = 0, blur = 40, shadow = 'rgba(0,0,0,0.35)', id = 'pw' }) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const s = at - dur / 2, e = at + dur / 2;
  if (frame < s) return <AbsoluteFill>{a}</AbsoluteFill>;
  if (frame > e + 1) return <AbsoluteFill>{b}</AbsoluteFill>;
  const horiz = dir === 'left' || dir === 'right';
  const [x0, y0, x1, y1] = bbox;
  const bw = (x1 - x0) * srcW, bh = (y1 - y0) * srcH;
  const k = (size * Math.min(W, H)) / Math.max(bw, bh);
  const pw = bw * k, ph = bh * k;
  // extent of the product along the move, after rotation (90/270 swap)
  const rotSwap = Math.abs(Math.round(rotate / 90)) % 2 === 1;
  const along = horiz ? (rotSwap ? ph : pw) : (rotSwap ? pw : ph);
  const L = horiz ? W : H;
  const p = interpolate(frame, [s, e], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: wipeEase });
  const pn = interpolate(frame + 1, [s, e], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: wipeEase });
  const speed = Math.abs(pn - p);
  const forward = dir === 'right' || dir === 'down' ? 1 : -1;
  // product centre along the axis: from fully off one side to fully off the other
  const startC = forward > 0 ? -along / 2 - 40 : L + along / 2 + 40;
  const endC = forward > 0 ? L + along / 2 + 40 : -along / 2 - 40;
  const c = startC + (endC - startC) * p;
  // reveal: B shows on the trailing side of the product centre
  const clip = horiz
    ? forward > 0 ? `inset(0 ${Math.max(0, W - c)}px 0 0)` : `inset(0 0 0 ${Math.max(0, c)}px)`
    : forward > 0 ? `inset(0 0 ${Math.max(0, H - c)}px 0)` : `inset(${Math.max(0, c)}px 0 0 0)`;
  const push = p * 0.08 * L * forward;
  const bFrom = (1 - p) * -0.06 * L * forward;
  const tr = (d: number) => (horiz ? `translateX(${d}px)` : `translateY(${d}px)`);
  const bl = Math.min(blur, speed * L * 0.25);
  const fid = 'pwblur-' + id;
  const cx = horiz ? c : W / 2, cy = horiz ? H / 2 : c;
  const leanDeg = lean * forward * Math.sin(Math.PI * p) * (horiz ? 1 : -1);
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <svg width={0} height={0} style={{ position: 'absolute' }}>
        <filter id={fid} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation={horiz ? `${bl} ${bl * 0.08}` : `${bl * 0.08} ${bl}`} />
        </filter>
      </svg>
      <AbsoluteFill style={{ transform: tr(push) }}>{a}</AbsoluteFill>
      <AbsoluteFill style={{ clipPath: clip }}>
        <AbsoluteFill style={{ transform: tr(bFrom) }}>{b}</AbsoluteFill>
      </AbsoluteFill>
      <div style={{ position: 'absolute', left: cx - pw / 2, top: cy - ph / 2, width: pw, height: ph, transform: `rotate(${rotate + leanDeg}deg)`, filter: `drop-shadow(${-forward * (horiz ? 30 : 0)}px ${horiz ? 40 : 30 * -forward}px 50px ${shadow})${bl > 0.6 ? ` url(#${fid})` : ''}` }}>
        <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
          <Img src={src2url(cut)} style={{ position: 'absolute', left: -x0 * srcW * k, top: -y0 * srcH * k, width: srcW * k, height: srcH * k, maxWidth: 'none' }} />
        </div>
      </div>
    </AbsoluteFill>
  );
};
