import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

// A badge that STAMPS: it drops from 2.4x on an accelerating curve, hits on `at`, squashes and recovers,
// a shock ring leaves the edge, then the ring text turns slowly while it holds. Exit: shrinks away with a twist.
// Words must be the business's own ("Made in Rye", "Free UK shipping over £30"), never an invented award.

const E = { in: Easing.bezier(0.55, 0, 1, 0.45), out: Easing.bezier(0.16, 1, 0.3, 1), exit: Easing.bezier(0.7, 0, 0.84, 0) };
const prog = (f: number, a: number, b: number, e: (t: number) => number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e });

export type BadgeProps = {
  /** impact frame (a beat; put a thump sfx here) */
  at: number;
  /** big words in the middle; \n for a second line */
  text: string;
  /** small words around the rim (optional), e.g. "HANDMADE IN RYE · EAST SUSSEX ·" */
  ring?: string;
  size?: number;
  color: string;
  fg: string;
  font: string;
  /** resting angle in degrees */
  angle?: number;
  /** font size of the centre text (default size * 0.2) */
  textSize?: number;
  out?: number;
  /** 'stamp' (default): drops and hits. 'spin': rotates in from -90 deg and scales 0.6 to 1 with a small overshoot (a sticker on the product) */
  entry?: 'stamp' | 'spin';
  style?: React.CSSProperties;
};
const back = Easing.bezier(0.34, 1.56, 0.64, 1);

export const Badge: React.FC<BadgeProps> = ({ at, text, ring, size = 360, color, fg, font, angle = -10, textSize, out, entry = 'stamp', style }) => {
  const frame = useCurrentFrame();
  const fall = 7;
  if (frame < at - fall) return null;
  if (out !== undefined && frame > out + 12) return null;
  const p = prog(frame, at - fall, at, E.in); // accelerating drop
  const t = frame - at;
  const squash = t >= 0 ? 1 - 0.085 * Math.exp(-t / 3.2) * Math.sin(t * 0.95 + 0.6) / Math.sin(0.6 + 0.95) : 1;
  const ex = out === undefined ? 0 : prog(frame, out, out + 10, E.exit);
  const spin = entry === 'spin';
  const sp = prog(frame, at - 8, at, back);
  const scale = spin ? (0.6 + 0.4 * sp) * (1 - ex) : (2.4 - 1.4 * p) * squash * (1 - ex);
  const rot = spin ? angle - 90 * (1 - sp) + ex * -90 : angle - 20 * (1 - p) + (t > 0 ? t * 0.03 : 0) + ex * 40;
  const op = prog(frame, at - fall, at - fall + 3, E.out) * (1 - ex);
  const shock = !spin && t >= 0 ? prog(frame, at, at + 14, E.out) : 0;
  const ringTurn = Math.max(0, t) * 0.6; // about 18 degrees a second
  const ringDraw = prog(frame, at - 2, at + 10, E.out); // the rim text writes itself around
  const r = size / 2;
  const circ = 2 * Math.PI * r * 0.76;
  const id = `badge-ring-${at}-${size}`;
  const ts = textSize ?? size * 0.2;
  return (
    <div style={{ position: 'absolute', width: size, height: size, ...style }}>
      {!spin && t >= 0 && shock < 1 ? (
        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: `${Math.max(1, size * 0.02 * (1 - shock))}px solid ${color}`,
          transform: `scale(${1 + shock * 0.6})`, opacity: (1 - shock) * 0.8 }} />
      ) : null}
      <div style={{ position: 'absolute', inset: 0, opacity: op, transform: `rotate(${rot}deg) scale(${scale})`,
        filter: `drop-shadow(0 ${size * 0.03 * p}px ${size * 0.05}px rgba(0,0,0,${0.25 * p}))` }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
          <circle cx={r} cy={r} r={r} fill={color} />
          <circle cx={r} cy={r} r={r * 0.9} fill="none" stroke={fg} strokeWidth={Math.max(1.5, size * 0.006)} opacity={0.7} />
          <circle cx={r} cy={r} r={r * 0.62} fill="none" stroke={fg} strokeWidth={Math.max(1.5, size * 0.006)} opacity={0.7} />
          {ring ? (
            <g transform={`rotate(${ringTurn} ${r} ${r})`}>
              <defs>
                <mask id={id + '-m'}>
                  <circle cx={r} cy={r} r={r * 0.76} fill="none" stroke="#fff" strokeWidth={size * 0.16}
                    strokeDasharray={`${circ * ringDraw} ${circ}`} transform={`rotate(180 ${r} ${r})`} />
                </mask>
                <path id={id} d={`M ${r} ${r} m ${-r * 0.76} 0 a ${r * 0.76} ${r * 0.76} 0 1 1 ${r * 1.52} 0 a ${r * 0.76} ${r * 0.76} 0 1 1 ${-r * 1.52} 0`} />
              </defs>
              <text mask={`url(#${id}-m)`} fill={fg} fontFamily={font} fontWeight={700} fontSize={size * 0.075} letterSpacing={size * 0.012} dominantBaseline="central">
                <textPath href={`#${id}`} startOffset="0" textLength={2 * Math.PI * r * 0.76 * 0.985} lengthAdjust="spacing">{ring}</textPath>
              </text>
            </g>
          ) : null}
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center',
          color: fg, fontFamily: font, fontWeight: 700, fontSize: ts, lineHeight: 0.98, letterSpacing: '-0.02em', whiteSpace: 'pre-line' }}>
          {text}
        </div>
      </div>
    </div>
  );
};
