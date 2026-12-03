import React from 'react';
import { useCurrentFrame } from 'remotion';
import { ease, prog } from './motion';

/** Words rise out of a mask, one after another. Real type, real font. `at` is the frame the first word lands (put it on a beat). */
export const MaskWords: React.FC<{
  text: string; at: number; stagger?: number; dur?: number; style?: React.CSSProperties; lineHeight?: number; dim?: (i: number, word: string) => React.CSSProperties | undefined;
}> = ({ text, at, stagger = 2, dur = 12, style, lineHeight = 0.95, dim }) => {
  const frame = useCurrentFrame();
  const lines = text.split('\n');
  let i = 0;
  return (
    <div style={{ ...style, lineHeight }}>
      {lines.map((line, li) => (
        <div key={li} style={{ display: 'flex', flexWrap: 'wrap', gap: '0 0.24em', justifyContent: (style?.textAlign as string) === 'center' ? 'center' : 'flex-start' }}>
          {line.split(' ').map((w) => {
            const k = i++;
            const p = prog(frame, at + k * stagger - dur + 1, at + k * stagger, ease.out);
            return (
              <span key={k} style={{ display: 'inline-block', overflow: 'hidden', paddingBottom: '0.08em', marginBottom: '-0.08em' }}>
                <span style={{ display: 'inline-block', transform: `translateY(${(1 - p) * 105}%)`, ...(dim ? dim(k, w) : undefined) }}>{w}</span>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};

/** One line that is simply there on the cut, then leaves. For hard, on-the-beat statements. */
export const Hold: React.FC<{ from: number; to: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ from, to, children, style }) => {
  const frame = useCurrentFrame();
  if (frame < from || frame >= to) return null;
  return <div style={style}>{children}</div>;
};
