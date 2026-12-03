import React, { useEffect, useRef, useState } from 'react';
import { continueRender, delayRender, interpolate, useCurrentFrame } from 'remotion';
import { fontsReady } from './fonts';
import { clamp, easeOut, rise } from './util';

export interface StackStyle { family: string; weight: number; italic?: boolean; track?: number; lh: number }

// Explicit lines set as large as the measure allows: the widest line is measured in the real font at 100 px, then the size is solved
// for maxW (and maxH) under a cap. So display type fills its width in every family, and never runs off the frame.
export const useFit = (lines: string[], st: StackStyle, o: { est: number; maxW: number; maxH?: number; cap: number }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<number | null>(null);
  const [handle] = useState(() => delayRender('fit type'));
  const key = lines.join('|') + st.family + st.weight + o.maxW + o.cap + (o.maxH ?? 0);
  useEffect(() => {
    let live = true;
    fontsReady().then(() => {
      if (!live) return;
      let s = Math.min(o.est, o.cap);
      try { const w = ref.current ? ref.current.offsetWidth : 0; if (w > 0) s = Math.min(o.cap, (100 * o.maxW) / w); } catch {}
      if (o.maxH) s = Math.min(s, o.maxH / (lines.length * st.lh));
      setSize(Math.max(12, Math.floor(s)));
    });
    return () => { live = false; continueRender(handle); };
  }, [key]);
  useEffect(() => { if (size != null) continueRender(handle); }, [size, handle]);
  const probe = (
    <div ref={ref} style={{ position: 'absolute', visibility: 'hidden', pointerEvents: 'none', left: 0, top: 0, width: 'max-content', whiteSpace: 'nowrap', fontFamily: st.family, fontWeight: st.weight, fontStyle: st.italic ? 'italic' : 'normal', fontSize: 100, lineHeight: 1, letterSpacing: `${st.track ?? 0}em` }}>
      {lines.map((l, i) => (<div key={i}>{l}</div>))}
    </div>
  );
  return { size: size ?? Math.floor(Math.min(o.est, o.cap)), probe };
};

// Masked line: slides up from behind its own baseline in a few frames and then holds (snap), or rises and fades (soft).
export const Line: React.FC<{ at: number; snap: boolean; children: React.ReactNode; style?: React.CSSProperties }> = ({ at, snap, children, style }) => {
  const frame = useCurrentFrame();
  return (
    <div style={{ overflow: 'hidden', paddingTop: '0.06em', marginTop: '-0.06em', paddingBottom: '0.14em', marginBottom: '-0.14em', ...style }}>
      <div style={{ whiteSpace: 'nowrap', translate: `0px ${interpolate(frame, [at, at + (snap ? 5 : 11)], [snap ? 118 : 40, 0], { ...clamp, easing: easeOut })}%`, opacity: snap ? 1 : interpolate(frame, [at, at + 7], [0, 1], clamp) }}>{children}</div>
    </div>
  );
};

// A stack of display lines. snap: one masked slide per line on the beat. soft: every word rises on its own, in reading order.
export const Stack: React.FC<{ lines: string[]; size: number; st: StackStyle; snap: boolean; at: number; step: number; color?: string; lastColor?: string; align?: 'left' | 'center' }> = ({ lines, size, st, snap, at, step, color, lastColor, align }) => {
  const frame = useCurrentFrame();
  const nW = lines.reduce((n, l) => n + l.split(' ').length, 0);
  const wstep = (lines.length * step) / Math.max(1, nW);
  let gi = 0;
  return (
    <div style={{ fontFamily: st.family, fontWeight: st.weight, fontStyle: st.italic ? 'italic' : 'normal', fontSize: size, lineHeight: st.lh, letterSpacing: `${st.track ?? 0}em`, color, display: 'flex', flexDirection: 'column', alignItems: align === 'center' ? 'center' : 'flex-start' }}>
      {lines.map((l, i) => {
        const c = lastColor && i === lines.length - 1 && lines.length > 1 ? lastColor : undefined;
        if (snap) return (<Line key={i} at={at + i * step} snap><span style={{ color: c }}>{l}</span></Line>);
        const ws = l.split(' ');
        return (
          <div key={i} style={{ whiteSpace: 'nowrap', color: c }}>
            {ws.map((w, j) => { const a = at + gi++ * wstep; return (<span key={j} style={{ display: 'inline-block', whiteSpace: 'pre', ...rise(frame, a, 10, size * 0.3) }}>{w + (j < ws.length - 1 ? ' ' : '')}</span>); })}
          </div>
        );
      })}
    </div>
  );
};
